/*
 * Wildcard / regex search inside the plugin.
 *
 * Preferred: search.query with regex:true (scope, paging and truncation handled by the engine).
 * Fallback for an Otzaria that rejects it: search.fullText, which hands the query to the engine
 * unchanged but ignores any scope (it always searches the whole library, first 3000 lines), so the
 * scope is filtered here, client side. The `/…/@name` suffix is parsed only by Otzaria's search
 * dialog, not by the engine, so it is not sent. Callers fall back to reader.openSearchTab when
 * runRegexSearch() throws.
 *
 * Limits of the fullText path: no streaming, no cancel, no offset, no counts, pattern ≤ 300
 * characters, ~30 s RPC timeout. Hits carry only book title, type and line index.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BIRegexSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_PATTERN = 300;
  const HIT_LIMIT = 3000;
  const TIMEOUT_MS = 35000;

  class RegexSearchUnavailable extends Error {
    constructor(reason, cause) {
      super(reason);
      this.reason = reason;
      this.cause = cause;
    }
  }

  /** search.fullText row -> the hit shape the results view renders. */
  function toHit(row, categoryOf) {
    const type = row.type || 'text';
    return {
      bookId: row.book,
      book: row.book,
      type,
      index: row.index,
      text: row.text,
      textStatus: row.textStatus,
      error: row.error,
      reference: row.book + ' · שורה ' + (Number(row.index) + 1),
      categoryPath: categoryOf ? categoryOf({ bookId: row.book, type }) : null,
      mergedCount: 1,
    };
  }

  function under(path, ancestor) {
    return !!path && (path === ancestor || path.indexOf(ancestor + '/') === 0);
  }

  /**
   * Client-side corpus filter. scope: { all, categories, books }.
   * Hits whose category is unknown are kept only when the scope is "all".
   */
  function filterHits(hits, scope) {
    if (!scope || scope.all) return hits;
    const cats = scope.categories || [];
    const books = scope.books || [];
    return hits.filter(function (hit) {
      if (books.some(function (b) {
        return (b.bookId === hit.bookId || (b.title && b.title === hit.book)) && (b.type || 'text') === hit.type;
      })) return true;
      return cats.some(function (c) { return under(hit.categoryPath, c); });
    });
  }

  /**
   * Otzaria's own scope suffix for a regex query: `/…/@תנך` limits the engine to one category or
   * book. Built only when the scope is exactly one category or exactly one book (the syntax for
   * several is not known); otherwise ''. The engine applies it before its 3000-line cut.
   */
  function scopeSuffix(scope) {
    if (!scope || scope.all) return '';
    const cats = (scope.categories || []).filter(Boolean);
    const books = scope.books || [];
    let name = '';
    if (cats.length === 1 && !books.length) name = String(cats[0]).split('/').filter(Boolean).pop() || '';
    else if (books.length === 1 && !cats.length) name = books[0].title || '';
    name = name.replace(/[\s@\/]+/g, ' ').trim();
    return name ? '@' + name : '';
  }

  /** Per-book counts in the shape of search.query's bookCounts. */
  function countByBook(hits) {
    const map = {};
    const order = [];
    hits.forEach(function (hit) {
      const key = hit.bookId + '|' + hit.type;
      if (!map[key]) {
        map[key] = { bookId: hit.bookId, type: hit.type, title: hit.book, count: 0 };
        order.push(key);
      }
      map[key].count++;
    });
    return order.map(function (k) { return map[k]; });
  }

  const PAGE = 500;
  const SCOPE_KEYS = ['categories', 'books', 'authors', 'eras', 'baseBooksOnly', 'facets'];

  /** Scope fields search.query accepts next to regex:true, taken from the compiled params. */
  function scopeParamsOf(params) {
    const out = {};
    SCOPE_KEYS.forEach(function (key) {
      const v = params && params[key];
      if (Array.isArray(v) ? v.length : v) out[key] = v;
    });
    return out;
  }

  /**
   * Preferred path: search.query with regex:true (Otzaria source, docs/plugin-sdk/API_REFERENCE.md).
   * The engine applies the scope (categories/books/eras) before its own cut, pages with offset and
   * reports truncation. Throws RegexSearchUnavailable when the host rejects it (older Otzaria:
   * unknown parameter), so the caller falls back to search.fullText.
   */
  async function runViaSearchQuery(regex, opts) {
    const scope = scopeParamsOf(opts.scopeParams);
    const rows = [];
    let total = null;
    let truncated = false;
    let broken = false;
    let offset = 0;
    try {
      while (rows.length < HIT_LIMIT) {
        const request = Object.assign({ query: regex, regex: true, mode: 'exact', order: 'catalogue', limit: Math.min(PAGE, HIT_LIMIT - rows.length), offset: offset }, scope);
        const stream = opts.host.stream('search.query', request);
        const iterator = stream[Symbol.asyncIterator] ? stream[Symbol.asyncIterator]() : stream;
        let got = 0;
        for (;;) {
          const step = await iterator.next();
          if (step.done) break;
          const chunk = step.value || {};
          if (chunk.total != null) total = chunk.total;
          if (chunk.truncated) truncated = true;
          (chunk.results || []).forEach(function (r) { rows.push(r); got++; });
        }
        offset += got;
        if (!got || (total != null && offset >= total)) break;
      }
    } catch (error) {
      if (!rows.length) throw new RegexSearchUnavailable((error && (error.code || error.message)) || 'failed', error);
      broken = true;
    }
    const full = rows.length >= HIT_LIMIT;
    const short = total != null && total > rows.length;
    const capped = truncated || broken || full || short;
    const why = !capped ? [] : [full ? 'regex-limit' : broken ? 'broken' : truncated ? 'engine' : 'regex-short'];
    return { rows, capped, why, total };
  }

  /**
   * The one replaceable entry point for running a regex inside the plugin.
   * regex: '/…/'. opts: { host, scope, categoryOf, ensureCategories }.
   * Resolves { hits, capped, total }; throws RegexSearchUnavailable when the
   * host cannot run it (missing method/permission, timeout, rejected pattern).
   */
  async function runRegexSearch(regex, opts) {
    const body = String(regex || '').replace(/^\/|\/$/g, '');
    if (body.length > MAX_PATTERN) throw new RegexSearchUnavailable('pattern-too-long');
    let rows;
    let timer = 0;
    const scope = opts.scope;
    if (opts.host && typeof opts.host.stream === 'function' && !opts.noStream) {
      try {
        const viaQuery = await runViaSearchQuery(regex, opts);
        if (opts.ensureCategories) await opts.ensureCategories();
        const hits = viaQuery.rows.map(function (row) {
          const hit = toHit(row, opts.categoryOf);
          if (row.categoryPath) hit.categoryPath = row.categoryPath;
          if (row.reference) hit.reference = row.reference;
          if (row.id != null) hit.id = row.id;
          return hit;
        });
        return { hits, capped: viaQuery.capped, why: viaQuery.why, total: viaQuery.total != null ? viaQuery.total : hits.length };
      } catch (error) {
        // fall through to the search.fullText path
      }
    }
    const scoped = !!(scope && !scope.all && ((scope.categories && scope.categories.length) || (scope.books && scope.books.length)));
    async function call(params) {
      return Promise.race([
        opts.host.call('search.fullText', params),
        new Promise(function (_, reject) {
          timer = setTimeout(function () { reject(new Error('timeout')); }, TIMEOUT_MS);
        }),
      ]);
    }
    try {
      // The engine returns the first HIT_LIMIT lines of the whole library, so a search inside a
      // small part of it (only the Mishnah, say) lost its lines before the client-side filter.
      // The scope is therefore sent along; a host that rejects it gets the plain request.
      if (scoped) {
        try {
          rows = await call({ query: regex, limit: HIT_LIMIT, categories: (scope.categories || []).slice(), books: (scope.books || []).slice() });
        } catch (error) {
          clearTimeout(timer);
          rows = null;
        }
      }
      // A host that accepts the book filter but understands it differently returns an empty list;
      // then the plain request is made and the filter is applied here.
      if (!Array.isArray(rows) || (scoped && !rows.length)) rows = await call({ query: regex, limit: HIT_LIMIT });
    } catch (error) {
      throw new RegexSearchUnavailable((error && (error.code || error.message)) || 'failed', error);
    } finally {
      clearTimeout(timer);
    }
    if (!Array.isArray(rows)) throw new RegexSearchUnavailable('unexpected-response');
    // Categories are needed for the corpus filter and for grouping by category.
    if (opts.ensureCategories) await opts.ensureCategories();
    const hits = filterHits(rows.map(function (row) { return toHit(row, opts.categoryOf); }), opts.scope);
    const full = rows.length >= HIT_LIMIT;
    return { hits, capped: full, why: full ? ['regex-limit'] : [], total: hits.length };
  }

  return { runRegexSearch, scopeSuffix, scopeParamsOf, toHit, filterHits, countByBook, RegexSearchUnavailable, MAX_PATTERN, HIT_LIMIT };
});
