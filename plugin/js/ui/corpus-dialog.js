/*
 * "ניהול המאגרים": source tree with tri-state selection (category and book
 * level), "כתיבת מקורות" (find books by name), corpus groups and eras.
 * Scope shape: { all, categories: [path], books: [{id, bookId, type, title}], eras: [] }.
 */
(function (root) {
  'use strict';

  const D = root.BIDom;
  const Dlg = root.BIDialog;
  const L = root.BILibrary;
  const Host = root.BIHost;
  const Store = root.BIStore;
  const h = D.h;

  function emptyScope() {
    return { all: true, categories: [], books: [], eras: [] };
  }

  function normalizeScope(raw) {
    const s = emptyScope();
    if (!raw || typeof raw !== 'object') return s;
    s.all = raw.all !== false;
    s.categories = Array.isArray(raw.categories) ? raw.categories.filter(function (p) { return typeof p === 'string' && p[0] === '/'; }) : [];
    s.books = Array.isArray(raw.books) ? raw.books.filter(function (b) { return b && (b.id != null || b.bookId); }) : [];
    s.eras = Array.isArray(raw.eras) ? raw.eras.filter(function (e) { return typeof e === 'string'; }) : [];
    return s;
  }

  /** Short Hebrew description for the top bar chip. */
  function describeScope(scope) {
    const parts = [];
    if (scope.all) parts.push('כל הספרייה');
    else {
      if (scope.categories.length === 1 && !scope.books.length) parts.push(L.pathLabel(scope.categories[0]));
      else if (scope.books.length === 1 && !scope.categories.length) parts.push(scope.books[0].title || scope.books[0].bookId);
      else {
        if (scope.categories.length) parts.push(scope.categories.length + ' קטגוריות');
        if (scope.books.length) parts.push(scope.books.length + ' ספרים');
        if (!parts.length) parts.push('לא נבחרו מאגרים');
      }
    }
    if (scope.eras.length) parts.push(scope.eras.join(', '));
    return parts.join(' · ');
  }

  function isUnder(path, ancestor) {
    return ancestor === '/' || path === ancestor || path.indexOf(ancestor + '/') === 0;
  }

  /** `pick` (optional): choose a scope for something else than the search itself: { title, scope, accept(scope), reset() }. */
  function openCorpus(app, pick) {
    const scope = normalizeScope(JSON.parse(JSON.stringify(pick ? pick.scope : app.state.scope)));
    const treeBox = h('div', { class: 'tree', role: 'tree', 'aria-label': 'עץ מקורות' });
    const filter = h('input', { class: 'input', type: 'text', placeholder: 'סינון לפי שם', 'aria-label': 'סינון העץ' });
    const summary = h('div', { class: 'corpus-summary muted' });
    const eraBox = h('div', { class: 'extras' });
    const expanded = {};
    let tree = null;
    const SB = root.BISourceBooks;
    // Choosing a category: 'all' = with its commentators, 'sources' = the source books only.
    let categoryMode = (Store.data.prefs && Store.data.prefs.categoryMode) === 'sources' ? 'sources' : 'all';
    const sourceCache = {};
    function sourcesOf(node) {
      if (!sourceCache[node.path]) sourceCache[node.path] = SB.sourceBooks(node);
      return sourceCache[node.path];
    }
    /** true when exactly the source books of the category are chosen (as "ספר המקור בלבד" chooses them). */
    function sourcesChosen(node) {
      const list = sourcesOf(node);
      return list.length > 0 && list.every(bookSelectedDirect);
    }

    // ── selection logic ──
    function bookKey(book) { return L.bookKey(book); }
    function bookSelectedDirect(book) {
      const key = bookKey(book);
      return scope.books.some(function (b) { return bookKey(b) === key; });
    }
    function selectedAncestor(path) {
      if (scope.all) return '/';
      for (let i = 0; i < scope.categories.length; i++) {
        if (isUnder(path, scope.categories[i])) return scope.categories[i];
      }
      return null;
    }
    function categoryState(node) {
      if (selectedAncestor(node.path)) return 'on';
      if (categoryMode === 'sources' && sourcesChosen(node)) return 'on';
      const partial = scope.categories.some(function (p) { return isUnder(p, node.path); }) ||
        scope.books.some(function (b) {
          const cat = L.categoryOf(b);
          return cat && isUnder(cat, node.path);
        });
      return partial ? 'partial' : 'off';
    }
    function bookState(book, parentPath) {
      return selectedAncestor(parentPath) || bookSelectedDirect(book) ? 'on' : 'off';
    }

    /** Replaces the selected ancestor by its children, minus the excluded item. */
    function explode(ancestorPath, exclude) {
      if (ancestorPath === '/') scope.all = false;
      else scope.categories = scope.categories.filter(function (p) { return p !== ancestorPath; });
      const node = ancestorPath === '/' ? tree : L.nodeAt(ancestorPath);
      if (!node) return;
      (node.categories || []).forEach(function (child) {
        if (exclude.path === child.path) return;
        if (isUnder(exclude.path, child.path)) explode2(child, exclude);
        else scope.categories.push(child.path);
      });
      (node.books || []).forEach(function (book) {
        if (exclude.book && bookKey(book) === bookKey(exclude.book)) return;
        scope.books.push(slimBook(book));
      });
    }
    function explode2(node, exclude) {
      (node.categories || []).forEach(function (child) {
        if (exclude.path === child.path) return;
        if (isUnder(exclude.path, child.path)) explode2(child, exclude);
        else scope.categories.push(child.path);
      });
      (node.books || []).forEach(function (book) {
        if (exclude.book && bookKey(book) === bookKey(exclude.book)) return;
        scope.books.push(slimBook(book));
      });
    }
    function slimBook(book) {
      const slim = { id: book.id != null ? book.id : undefined, bookId: book.bookId, type: book.type || 'text', title: book.title || book.bookId };
      if (book.path != null) slim.path = book.path;
      // the category is part of the identity when ids are shared (ספרים אישיים)
      const cat = book.cat != null ? book.cat : book.categoryPath;
      if (cat != null) slim.cat = cat;
      return slim;
    }

    function toggleCategory(node) {
      const ancestor = selectedAncestor(node.path);
      if (ancestor === node.path) {
        scope.categories = scope.categories.filter(function (p) { return p !== node.path; });
      } else if (ancestor) {
        explode(ancestor, { path: node.path });
      } else {
        const wasSources = categoryMode === 'sources' && sourcesChosen(node);
        scope.categories = scope.categories.filter(function (p) { return !isUnder(p, node.path); });
        scope.books = scope.books.filter(function (b) {
          const cat = L.categoryOf(b);
          return !(cat && isUnder(cat, node.path));
        });
        if (wasSources) {
          // a second click clears the category
        } else if (categoryMode === 'sources' && sourcesOf(node).length) {
          // "ספר המקור בלבד": the books of the category without its commentators.
          sourcesOf(node).forEach(function (book) { scope.books.push(slimBook(book)); });
        } else {
          scope.categories.push(node.path);
        }
      }
      render();
    }

    function toggleBook(book, parentPath) {
      const ancestor = selectedAncestor(parentPath);
      if (ancestor) {
        explode(ancestor, { path: parentPath + '/\u0000', book });
      } else if (bookSelectedDirect(book)) {
        const key = bookKey(book);
        scope.books = scope.books.filter(function (b) { return bookKey(b) !== key; });
      } else {
        scope.books.push(slimBook(book));
      }
      render();
    }

    // ── rendering ──
    function checkbox(state, label, onchange) {
      const input = h('input', { type: 'checkbox', 'aria-label': label, onchange });
      input.checked = state === 'on';
      input.indeterminate = state === 'partial';
      return input;
    }

    function categoryRow(node, depth) {
      const state = categoryState(node);
      const hasChildren = (node.categories && node.categories.length) || L.visibleBooks(node).length;
      const open = !!expanded[node.path];
      const row = h('div', { class: 'tree-row', role: 'treeitem', 'aria-expanded': hasChildren ? String(open) : null, style: '--depth:' + depth },
        hasChildren
          ? D.iconButton(open ? 'chevron' : 'next', open ? 'כיווץ' : 'הרחבה', function () { expanded[node.path] = !open; render(); }, 'tiny tree-toggle' + (open ? '' : ' closed'))
          : h('span', { class: 'tree-toggle-space' }),
        h('label', { class: 'checkbox tree-label ' + state },
          checkbox(state, node.title, function () { toggleCategory(node); }),
          D.icon('library'),
          h('span', null, node.title)));
      const frag = document.createDocumentFragment();
      frag.appendChild(row);
      if (open) {
        (node.categories || []).forEach(function (child) { frag.appendChild(categoryRow(child, depth + 1)); });
        L.visibleBooks(node).forEach(function (book) { frag.appendChild(bookRow(book, node.path, depth + 1)); });
      }
      return frag;
    }

    function bookRow(book, parentPath, depth, showPath) {
      const state = bookState(book, parentPath);
      return h('div', { class: 'tree-row', role: 'treeitem', style: '--depth:' + depth },
        h('span', { class: 'tree-toggle-space' }),
        h('label', { class: 'checkbox tree-label book ' + state },
          checkbox(state, book.title, function () { toggleBook(book, parentPath); }),
          D.icon(L.isPdfBook(book) ? 'pdf' : 'open'),
          h('span', null, book.title),
          showPath ? h('span', { class: 'muted small' }, ' · ' + L.pathLabel(parentPath)) : null));
    }

    /** "בחר הכל" at the top of the list, like Excel's filter: a click selects the whole library; a click when all is selected clears it. */
    function selectAllRow() {
      const state = scope.all ? 'on' : (scope.categories.length || scope.books.length) ? 'partial' : 'off';
      return h('div', { class: 'tree-row select-all-row', role: 'treeitem' },
        h('span', { class: 'tree-toggle-space' }),
        h('label', { class: 'checkbox tree-label ' + state },
          checkbox(state, 'בחר הכל', function () {
            scope.all = !scope.all;
            scope.categories = []; scope.books = [];
            render();
          }),
          h('span', null, 'בחר הכל')));
    }

    function renderTree() {
      D.clear(treeBox);
      if (!tree) {
        treeBox.appendChild(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'טוען את עץ הספרייה…'));
        return;
      }
      const needle = filter.value.trim();
      if (needle) {
        let shown = 0;
        (function walk(node) {
          if (shown > 300) return;
          (node.categories || []).forEach(function (c) {
            if (c.title.indexOf(needle) !== -1 && shown++ < 300) treeBox.appendChild(categoryRow(c, 0));
            walk(c);
          });
          L.visibleBooks(node).forEach(function (b) {
            if (b.title.indexOf(needle) !== -1 && shown++ < 300) treeBox.appendChild(bookRow(b, node.path, 0, true));
          });
        })(tree);
        if (!shown) treeBox.appendChild(h('p', { class: 'muted empty' }, 'לא נמצא.'));
        return;
      }
      treeBox.appendChild(selectAllRow());
      (tree.categories || []).forEach(function (c) { treeBox.appendChild(categoryRow(c, 0)); });
      L.visibleBooks(tree).forEach(function (b) { treeBox.appendChild(bookRow(b, tree.path || '/', 0)); });
    }

    function renderEras() {
      Array.prototype.forEach.call(eraBox.children, function (chip) {
        chip.setAttribute('aria-pressed', String(scope.eras.indexOf(chip.dataset.era) !== -1));
      });
    }

    /**
     * " (תנ"ך: 24 ספרים; בית שני: כולה)": where the choice lies, by top category,
     * so a leftover choice in another part of the library is seen.
     */
    function breakdown() {
      if (scope.all || !tree) return '';
      const order = [];
      const byTop = {};
      function add(top, what) {
        if (!top) top = '(לא ידוע)';
        if (!byTop[top]) { byTop[top] = { whole: false, cats: 0, books: 0 }; order.push(top); }
        byTop[top][what]++;
      }
      scope.categories.forEach(function (p) {
        const top = L.topCategory(p);
        if (top === p) { add(top, 'cats'); byTop[top].whole = true; } else add(top, 'cats');
      });
      scope.books.forEach(function (b) { add(L.topCategory(L.categoryOf(b) || b.path), 'books'); });
      if (order.length < 2 && !(order.length === 1 && scope.categories.length + scope.books.length > 1)) return '';
      return ' (' + order.map(function (top) {
        const x = byTop[top];
        const parts = [];
        if (x.whole) parts.push('כולה');
        else if (x.cats) parts.push(x.cats + (x.cats === 1 ? ' קטגוריה' : ' קטגוריות'));
        if (x.books) parts.push(x.books + (x.books === 1 ? ' ספר' : ' ספרים'));
        return L.pathLabel(top) + ': ' + parts.join(' + ');
      }).join('; ') + ')';
    }

    /** The scroll positions of the tree and of the boxes around it (the tree is rebuilt on every change). */
    function saveScroll() {
      const saved = [];
      for (let el = treeBox; el && el !== document.documentElement; el = el.parentElement) {
        if (el.scrollTop) saved.push([el, el.scrollTop]);
      }
      return saved;
    }
    function restoreScroll(saved) {
      saved.forEach(function (pair) { pair[0].scrollTop = pair[1]; });
    }

    function render() {
      // Expanding or ticking a category rebuilds the tree; without this the view jumps to the top.
      const scroll = saveScroll();
      renderTree();
      restoreScroll(scroll);
      renderEras();
      summary.textContent = 'נבחר: ' + describeScope(scope) + breakdown();
    }

    // ── כתיבת מקורות ──
    const findInput = h('input', { class: 'input', type: 'text', dir: 'rtl', placeholder: 'למשל: רש"י גיטין', 'aria-label': 'שם ספר' });
    const findList = h('div', { class: 'tree' });
    async function find() {
      const q = findInput.value.trim();
      D.clear(findList);
      if (!q) return;
      findList.appendChild(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'מחפש…'));
      let books = [];
      try {
        books = await Host.call('library.findBooks', { query: q, limit: 50 });
      } catch (error) {
        D.clear(findList).appendChild(h('p', { class: 'error-text' }, Host.describeError(error)));
        return;
      }
      D.clear(findList);
      if (!books || !books.length) {
        findList.appendChild(h('p', { class: 'muted empty' }, 'לא נמצאו ספרים.'));
        return;
      }
      books = books.filter(function (b) { return L.showsPdf() || !L.isPdfBook(b); });
      books.forEach(function (book) {
        const added = bookSelectedDirect(book);
        findList.appendChild(h('div', { class: 'tree-row' },
          h('span', { class: 'tree-label book' }, D.icon(L.isPdfBook(book) ? 'pdf' : 'open'), h('span', null, book.title),
            book.categoryPath ? h('span', { class: 'muted small' }, ' · ' + L.pathLabel(book.categoryPath)) : null),
          h('span', { class: 'spacer' }),
          D.button(added ? 'נוסף' : 'הוסף', {
            icon: added ? 'check' : 'add',
            disabled: added,
            onclick: function () {
              if (scope.all) { scope.all = false; scope.categories = []; scope.books = []; }
              scope.books.push(slimBook(book));
              render();
              find();
            },
          })));
      });
    }
    /** "אישור": false (and the window stays) when nothing is chosen. */
    function accept(close) {
      if (!scope.all && !scope.categories.length && !scope.books.length) {
        Host.notifyError('לא נבחרו מאגרים. בחרו לפחות קטגוריה או ספר, או "בחר הכל" בראש הרשימה.');
        return;
      }
      if (pick) pick.accept(scope); else app.setScope(scope);
      close();
    }
    // Enter in a text box = "אישור". In "כתיבת מקורות" the first Enter of a new
    // name still searches for it.
    let searched = '';
    function enterAccepts(event) {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      const q = findInput.value.trim();
      if (event.target === findInput && q && q !== searched) { searched = q; find(); return; }
      accept(dlg.close);
    }
    findInput.addEventListener('keydown', enterAccepts);
    filter.addEventListener('keydown', enterAccepts);

    const treePanel = h('div', { class: 'corpus-panel' }, filter, treeBox);
    const findPanel = h('div', { class: 'corpus-panel', hidden: true },
      h('div', { class: 'row-tools' }, findInput, D.button('חפש והוסף', { icon: 'search', onclick: find })),
      h('p', { class: 'muted small' }, 'הקלידו שם ספר; "הוסף" מצרף אותו לבחירה.'),
      findList);
    const tabTree = h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': 'true', onclick: function () { showTab(true); } }, 'עץ מקורות');
    const tabFind = h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': 'false', onclick: function () { showTab(false); } }, 'כתיבת מקורות');
    function showTab(treeTab) {
      tabTree.setAttribute('aria-selected', String(treeTab));
      tabFind.setAttribute('aria-selected', String(!treeTab));
      treePanel.hidden = !treeTab;
      findPanel.hidden = treeTab;
      (treeTab ? filter : findInput).focus();
    }

    // ── side buttons (Bar-Ilan's left column) ──
    function showSelected() {
      const rows = [];
      if (scope.all) rows.push(h('p', null, 'כל הספרייה.'));
      scope.categories.forEach(function (p) {
        rows.push(h('div', { class: 'tree-row' }, D.icon('library'), h('span', null, L.pathLabel(p)), h('span', { class: 'spacer' }),
          D.iconButton('close', 'הסרה', function () { scope.categories = scope.categories.filter(function (x) { return x !== p; }); render(); dlg2.close(); showSelected(); }, 'tiny')));
      });
      scope.books.forEach(function (b) {
        const where = L.categoryOf(b) || b.path;
        rows.push(h('div', { class: 'tree-row' }, D.icon(L.isPdfBook(b) ? 'pdf' : 'open'), h('span', null, b.title || b.bookId),
          where ? h('span', { class: 'muted small' }, ' · ' + L.pathLabel(where)) : null, h('span', { class: 'spacer' }),
          D.iconButton('close', 'הסרה', function () { toggleBook(b, '\u0000'); dlg2.close(); showSelected(); }, 'tiny')));
      });
      if (!rows.length) rows.push(h('p', { class: 'muted' }, 'לא נבחרו מאגרים.'));
      if (scope.eras.length) rows.push(h('p', { class: 'muted' }, 'תקופות: ' + scope.eras.join(', ')));
      const dlg2 = Dlg.openDialog({
        title: 'רשימת המאגרים שנבחרו',
        size: 'sm',
        body: h('div', { class: 'tree' }, rows),
        actions: ['spacer', { label: 'סגירה', variant: 'filled' }],
      });
    }

    function openGroups() {
      const groups = Store.data.scopeGroups.slice();
      const list = root.BIDialogs.createListbox('קבוצות מאגרים', function (g) {
        return h('div', { class: 'list-entry' }, h('strong', null, g.name), h('span', { class: 'muted small' }, describeScope(normalizeScope(g.scope))));
      }, function (i) { load(i); });
      function fill() {
        list.set(groups);
        if (!groups.length) list.el.appendChild(h('p', { class: 'muted empty' }, 'אין קבוצות שמורות.'));
      }
      function load(i) {
        if (i < 0) return;
        Object.assign(scope, normalizeScope(JSON.parse(JSON.stringify(groups[i].scope))));
        render();
        dlg3.close();
      }
      const dlg3 = Dlg.openDialog({
        title: 'קבוצות מאגרים',
        size: 'sm',
        body: list.el,
        actions: [
          { label: 'שמור בחירה', icon: 'save', onclick: function () {
            Dlg.prompt('קבוצת מאגרים חדשה', 'שם הקבוצה', '').then(function (name) {
              if (!name) return;
              const copy = groups.filter(function (g) { return g.name !== name; });
              copy.unshift({ name, scope: JSON.parse(JSON.stringify(scope)) });
              groups.length = 0;
              Array.prototype.push.apply(groups, copy);
              Store.setScopeGroups(groups);
              fill();
            });
          } },
          { label: 'מחק', icon: 'trash', onclick: function () {
            const i = list.selectedIndex();
            if (i < 0) return;
            groups.splice(i, 1);
            Store.setScopeGroups(groups);
            fill();
          } },
          'spacer',
          { label: 'ביטול' },
          { label: 'טען', variant: 'filled', onclick: function () { load(list.selectedIndex()); } },
        ],
      });
      fill();
    }

    /** Replaces every chosen category by its source books (when it has any). */
    function convertToSources() {
      if (scope.all) return;
      const keep = [];
      scope.categories.forEach(function (path) {
        const node = L.nodeAt(path);
        const list = node ? sourcesOf(node) : [];
        if (!list.length) { keep.push(path); return; }
        list.forEach(function (book) { if (!bookSelectedDirect(book)) scope.books.push(slimBook(book)); });
      });
      scope.categories = keep;
    }

    function modeRadio(value, label, hint) {
      const input = h('input', { type: 'radio', name: 'bi-category-mode', value });
      input.checked = categoryMode === value;
      input.addEventListener('change', function () {
        if (!input.checked) return;
        categoryMode = value;
        Store.setPrefs({ categoryMode: value });
        // Switching to "ספר המקור בלבד" applies to categories already chosen too:
        // a whole category (with its commentators) becomes its source books.
        if (value === 'sources') convertToSources();
        render();
      });
      return h('label', { class: 'radio', title: hint }, input, h('span', null, label));
    }
    const modeBox = h('div', { class: 'category-mode', role: 'radiogroup', 'aria-label': 'בבחירת קטגוריה' },
      modeRadio('all', 'עם הפרשנים', 'בחירת קטגוריה בוחרת את כל מה שבתוכה, כולל המפרשים'),
      modeRadio('sources', 'ספר המקור בלבד', 'בחירת קטגוריה בוחרת רק את ספרי המקור שבה, בלי המפרשים והתרגומים (למשל בתנ"ך: רק התנ"ך עצמו)'));

    const side = h('div', { class: 'corpus-side' },
      D.button('רשימת המאגרים שנבחרו', { onclick: showSelected }),
      D.button('קבוצות מאגרים', { onclick: openGroups }),
      h('span', { class: 'field-caption' }, 'בבחירת קטגוריה'),
      modeBox,
      h('span', { class: 'field-caption' }, 'תקופות'),
      eraBox);

    const dlg = Dlg.openDialog({
      title: pick ? pick.title : 'ניהול המאגרים',
      size: 'lg',
      className: 'corpus-dialog',
      initialFocus: filter,
      body: h('div', { class: 'corpus' },
        h('div', { class: 'corpus-main' },
          h('div', { class: 'tabs', role: 'tablist' }, tabTree, tabFind),
          treePanel,
          findPanel,
          summary),
        side),
      actions: [
        pick ? { label: 'כמו בחיפוש', title: 'ביטול הבחירה המיוחדת: הבדיקה תהיה במאגרים של החיפוש', onclick: function (close) { pick.reset(); close(); } } : null,
        'spacer',
        { label: 'ביטול' },
        // Opened from the results: the same query again in the chosen corpora.
        !pick && app.state.view === 'results' && app.results ? { label: 'עדכן חיפוש', icon: 'search', onclick: function (close) {
          if (!scope.all && !scope.categories.length && !scope.books.length) {
            Host.notifyError('לא נבחרו מאגרים. בחרו לפחות קטגוריה או ספר, או "בחר הכל" בראש הרשימה.');
            return;
          }
          app.updateSearchScope(scope);
          close();
        } } : null,
        { label: 'אישור', variant: 'filled', onclick: accept },
      ],
    });

    app.searchOptions().then(function (opts) {
      ((opts && opts.eras) || []).forEach(function (era) {
        eraBox.appendChild(h('button', {
          type: 'button',
          class: 'chip',
          dataset: { era },
          'aria-pressed': 'false',
          title: 'צמצום לספרי תקופה זו (בנוסף לבחירה בעץ)',
          onclick: function () {
            const at = scope.eras.indexOf(era);
            if (at === -1) scope.eras.push(era); else scope.eras.splice(at, 1);
            render();
          },
        }, era));
      });
      renderEras();
    });

    render();
    L.loadTree().then(function (loaded) {
      tree = loaded;
      render();
    }, function (error) {
      D.clear(treeBox).appendChild(h('p', { class: 'error-text' }, 'טעינת עץ הספרייה נכשלה. ' + Host.describeError(error)));
    });
    filter.addEventListener('input', D.debounce(renderTree, 200));
    return dlg;
  }

  root.BICorpus = { openCorpus, emptyScope, normalizeScope, describeScope };
})(window);
