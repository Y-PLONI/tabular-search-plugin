/*
 * Library tree for the corpus dialog ("המאגרים המשתתפים") and for grouping
 * results by category. Loaded once, on first use.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BILibrary = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  let treePromise = null;
  let index = null;
  let treeRoot = null;

  function strip(path) { return String(path || '').replace(/^\/+|\/+$/g, ''); }
  function normCat(path) { const s = strip(path); return s ? '/' + s : null; }
  /** A top category of books the user added himself ("ספרים אישיים"). */
  function isPersonalPath(path) { return /אישי/.test(strip(path).split('/')[0] || ''); }

  /**
   * A book's identity without its place. The id is kept per type (a text book
   * and a PDF book may share a number), and a book without id and bookId is
   * known by its title and place - never by "undefined".
   */
  function baseKey(book) {
    const type = book.type || 'text';
    if (book.id != null) return 'id:' + type + ':' + book.id;
    if (book.bookId != null && book.bookId !== '') return 'b:' + book.bookId + '|' + type;
    return 'n:' + (book.title || '') + '|' + (book.path || '') + '|' + type;
  }
  function namedKey(book) {
    return book.bookId != null && book.bookId !== '' ? 'b:' + book.bookId + '|' + (book.type || 'text') : null;
  }

  /**
   * The category a book stands in: its own (cat / categoryPath), else - when the
   * same identity appears in several places - the place outside "ספרים אישיים".
   */
  function catOf(book, base, idx) {
    const own = normCat(book.cat || book.categoryPath);
    if (own) return own;
    const places = idx && idx.paths[base];
    if (!places || !places.length) return null;
    // A count row has no category: when the same id stands in several places (the library and
    // "ספרים אישיים"), the book is the one whose title matches, not the first non-personal place.
    if (book.title && places.length > 1) {
      const titles = idx.titles[base] || {};
      for (let i = 0; i < places.length; i++) if (titles[places[i]] === book.title) return normCat(places[i]);
    }
    for (let i = 0; i < places.length; i++) if (!isPersonalPath(places[i])) return normCat(places[i]);
    return normCat(places[0]);
  }

  /**
   * A book's identity. Books of "ספרים אישיים" may carry the same id as books of
   * the library (a separate numbering): such an id is shared, and then the
   * category is part of the identity, so choosing or clearing one does not
   * choose or clear the other.
   */
  function keyIn(book, idx) {
    const base = baseKey(book);
    if (!idx || !idx.shared[base]) return base;
    return base + '@' + (catOf(book, base, idx) || '');
  }

  function namedKeyIn(book, idx) {
    const named = namedKey(book);
    if (!named) return null;
    if (!idx || !idx.shared[named]) return named;
    return named + '@' + (catOf(book, named, idx) || '');
  }

  function buildIndex(tree) {
    const idx = { nodes: {}, bookPaths: {}, places: {}, paths: {}, shared: {}, titles: {} };
    const all = [];
    function note(key, path, title) {
      (idx.titles[key] || (idx.titles[key] = {}))[path] = title;
      const list = idx.paths[key] || (idx.paths[key] = []);
      if (list.indexOf(path) === -1) list.push(path);
      if (list.length > 1) idx.shared[key] = true;
    }
    (function walk(node) {
      idx.nodes[node.path] = node;
      (node.books || []).forEach(function (book) {
        if (book.path == null && book.id == null && (book.bookId == null || book.bookId === '')) book.path = node.path;
        if (book.cat == null) book.cat = node.path;
        all.push([book, node.path]);
        note(baseKey(book), node.path, book.title);
        const named = namedKey(book);
        if (named && named !== baseKey(book)) note(named, node.path, book.title);
      });
      (node.categories || []).forEach(walk);
    })(tree);
    all.forEach(function (pair, place) {
      const keys = [keyIn(pair[0], idx), namedKeyIn(pair[0], idx)];
      keys.forEach(function (key) {
        if (!key) return;
        if (!(key in idx.bookPaths)) idx.bookPaths[key] = pair[1];
        if (!(key in idx.places)) idx.places[key] = place;
      });
    });
    return idx;
  }

  /**
   * Otzaria's own scope picker shows one entry per book. Its library tree may hold a book twice
   * under one category - as a text book and as a PDF of the same title (the Talmud Bavli has both).
   * A PDF has no searchable text, so when a text book of the same title stands beside it,
   * the PDF entry is dropped. A PDF without a text twin stays.
   */
  function isPdfBook(book) { return /pdf/i.test(String(book.type || '')); }
  /** The setting "הצג ספרי PDF בבחירת הספרים" (off unless turned on); it also governs the quick choice. */
  function showsPdf() {
    const store = root.BIStore || (typeof globalThis !== 'undefined' ? globalThis.BIStore : null);
    return !!(store && store.showPdf && store.showPdf());
  }
  /** The books of a category as the pickers show them: PDF books only when the setting is on. */
  function visibleBooks(node) {
    const books = (node && node.books) || [];
    return showsPdf() ? books : books.filter(function (b) { return !isPdfBook(b); });
  }
  function dropPdfTwins(node) {
    const books = node.books || [];
    if (books.length > 1) {
      const texts = {};
      books.forEach(function (b) { if (!isPdfBook(b)) texts[String(b.title || '').trim()] = true; });
      node.books = books.filter(function (b) { return !isPdfBook(b) || !texts[String(b.title || '').trim()]; });
    }
    (node.categories || []).forEach(dropPdfTwins);
    return node;
  }

  function loadTree() {
    if (!treePromise) {
      treePromise = root.BIHost.call('library.getTree', { includeBooks: true }).then(function (tree) {
        if (!tree) throw new Error('empty tree');
        // The order of Otzaria's library screen (see js/core/catalog-order.js).
        if (root.BICatalogOrder) root.BICatalogOrder.sortTree(tree);
        index = buildIndex(tree);
        treeRoot = tree;
        return tree;
      });
      treePromise.catch(function () { treePromise = null; });
    }
    return treePromise;
  }

  function nodeAt(path) {
    return index ? index.nodes[path] || null : null;
  }

  function bookKey(book) { return keyIn(book, index); }

  function categoryOf(book) {
    if (!index) return null;
    const named = namedKeyIn(book, index);
    return index.bookPaths[keyIn(book, index)] || (named && index.bookPaths[named]) || null;
  }

  /** The book's place in the library tree; unknown books come last. */
  function placeOf(book) {
    if (!index) return Number.MAX_SAFE_INTEGER;
    let place = index.places[keyIn(book, index)];
    const named = namedKeyIn(book, index);
    if (place == null && named) place = index.places[named];
    return place == null ? Number.MAX_SAFE_INTEGER : place;
  }

  /** "/תנך/תורה" -> "תנך › תורה" */
  function pathLabel(path) {
    return String(path || '').split('/').filter(Boolean).join(' › ');
  }

  function topCategory(path) {
    const first = String(path || '').split('/').filter(Boolean)[0];
    return first ? '/' + first : null;
  }

  /**
   * The top categories split into the library proper and "ספרים אישיים":
   * { main: [path], personal: [path] }, or null when the library has no personal
   * category, nothing else, or books straight under the root (a split would miss them).
   */
  function personalSplit() {
    if (!treeRoot) return null;
    if ((treeRoot.books || []).length) return null;
    const main = [];
    const personal = [];
    (treeRoot.categories || []).forEach(function (c) {
      const path = normCat(c.path);
      if (!path) return;
      (isPersonalPath(path) ? personal : main).push(path);
    });
    return main.length && personal.length ? { main: main, personal: personal } : null;
  }

  /** The paths of the top categories, in library order. */
  function topCategories() {
    if (!treeRoot) return [];
    return (treeRoot.categories || []).map(function (c) { return normCat(c.path); }).filter(Boolean);
  }

  /** For tests: an index over a given tree, without the host. */
  function useTree(tree) { index = buildIndex(tree); treeRoot = tree; return tree; }

  return { loadTree, dropPdfTwins, isPdfBook, showsPdf, visibleBooks, nodeAt, categoryOf, placeOf, bookKey, pathLabel, topCategory, personalSplit, topCategories, useTree, isLoaded: function () { return !!index; } };
});
