/*
 * "בחירה מהירה": a box in the top row of the search page, with a drop-down list
 * for choosing a category or a book. While one is chosen the search runs only
 * in it (app.state.at = { label, scope }). "@" in a word cell moves to it.
 */
(function (root) {
  'use strict';

  const D = root.BIDom;
  const L = root.BILibrary;
  const h = D.h;
  const MAX_ITEMS = 60;

  /** All the categories and books of the tree, in library order. */
  function itemsOf(tree) {
    const categories = [];
    const books = [];
    (function walk(node, depth) {
      (node.categories || []).forEach(function (c) {
        categories.push({
          kind: 'category', depth, name: c.title, label: c.title,
          hint: depth ? L.pathLabel(node.path) : '',
          scope: { all: false, categories: [c.path], books: [], eras: [] },
        });
        walk(c, depth + 1);
      });
      (node.books || []).forEach(function (b) {
        books.push({
          kind: L.isPdfBook(b) ? 'pdf' : 'book', depth, name: b.title, label: b.title,
          hint: L.pathLabel(b.cat || node.path),
          scope: { all: false, categories: [], books: [{ id: b.id, bookId: b.bookId, type: b.type, title: b.title, cat: b.cat }], eras: [] },
        });
      });
    })(tree, 0);
    return { categories, books };
  }

  /** The corpus groups the user saved ("קבוצות מאגרים"), as items of the list. */
  function groupItems() {
    const Store = root.BIStore;
    const Corpus = root.BICorpus;
    const groups = Store && Store.data && Array.isArray(Store.data.scopeGroups) ? Store.data.scopeGroups : [];
    return groups.filter(function (g) { return g && g.name && g.scope; }).map(function (g) {
      return {
        kind: 'group', depth: 0, name: g.name, label: g.name, hint: '',
        scope: Corpus ? Corpus.normalizeScope(JSON.parse(JSON.stringify(g.scope))) : g.scope,
      };
    });
  }

  /** What the list shows: the user's groups, then the top categories; with text typed - matching names. */
  function matches(items, text) {
    const q = String(text || '').trim();
    const groups = items.groups || [];
    if (!q) return groups.concat(items.categories.filter(function (c) { return c.depth === 0; }));
    const has = function (x) { return String(x.name || '').indexOf(q) !== -1; };
    const books = L.showsPdf() ? items.books : items.books.filter(function (x) { return x.kind !== 'pdf'; });
    return groups.filter(has).concat(items.categories.filter(has), books.filter(has)).slice(0, MAX_ITEMS);
  }

  function createAtBox(app) {
    let items = null;
    let shown = [];
    let active = -1; // the item the arrow keys are on
    const list = h('div', { class: 'at-list', role: 'listbox', hidden: true });
    // dragging the list's scroll bar must not take the focus from the input
    list.addEventListener('mousedown', function (event) { event.preventDefault(); });
    const input = h('input', {
      class: 'at-input',
      type: 'text',
      dir: 'rtl',
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'בחירה מהירה',
      'aria-label': 'בחירה מהירה: סינון לקטגוריה או לספר',
      value: app.state.at && app.state.at.scope ? app.state.at.label : '',
    });
    // the mark of the chosen item: a category or a book, as in the choice of corpora
    const mark_ = h('span', { class: 'at-mark', 'aria-hidden': 'true', hidden: true });
    let marked = ''; // the kind the mark shows now

    function iconOf(kind) { return D.icon(kind === 'pdf' ? 'pdf' : kind === 'book' ? 'open' : kind === 'group' ? 'bookstack' : 'library'); }
    function chosenAt() { const at = app.state.at; return at && at.scope ? at : null; }

    /** The mark beside the name and the pressed look, by what the box holds. */
    function look() {
      const at = chosenAt();
      const on = !!(at && input.value === at.label);
      el.classList.toggle('chosen', on);
      mark_.hidden = !on;
      if (on && marked !== at.kind) { D.clear(mark_); mark_.appendChild(iconOf(at.kind)); marked = at.kind; }
    }

    function choose(item) {
      // the scope is copied: the search must not change the saved group
      app.state.at = { label: item.label, kind: item.kind, scope: JSON.parse(JSON.stringify(item.scope)) };
      input.value = item.label;
      hide();
      app.quickChanged();
    }

    // The list is "fixed" so it lies over the rest of the page and is not cut
    // off by the scrolling row of words; so it has to be placed under the input.
    function position() {
      if (list.hidden) return;
      if (!input.isConnected) { hide(); return; }
      const r = input.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      list.style.minWidth = r.width + 'px';
      list.style.top = (r.bottom + 2) + 'px';
      list.style.right = Math.max(4, width - r.right) + 'px';
      list.style.left = 'auto';
      list.style.maxWidth = (width - 8) + 'px';
      list.style.maxHeight = Math.max(90, Math.min(260, root.innerHeight - r.bottom - 8)) + 'px';
      // a long name must not push the list out of the window
      if (list.getBoundingClientRect().left < 4) { list.style.right = 'auto'; list.style.left = '4px'; }
    }

    function hide() {
      list.hidden = true;
      root.removeEventListener('scroll', position, true);
      root.removeEventListener('resize', position);
    }

    function mark(index) {
      const buttons = list.querySelectorAll('.at-item');
      if (!buttons.length) { active = -1; return; }
      active = (index + buttons.length) % buttons.length;
      buttons.forEach(function (b, i) {
        b.classList.toggle('active', i === active);
        b.setAttribute('aria-selected', i === active ? 'true' : 'false');
      });
      buttons[active].scrollIntoView({ block: 'nearest' });
    }

    function fill(all) {
      if (!items) return;
      D.clear(list);
      active = -1;
      items.groups = groupItems(); // read again every time: groups may have been saved or deleted meanwhile
      shown = matches(items, all ? '' : input.value);
      if (!shown.length) list.appendChild(h('div', { class: 'at-empty muted' }, 'לא נמצא.'));
      shown.forEach(function (item, index) {
        // a thin line between the user's groups and the rest of the categories / books
        if (index > 0 && shown[index - 1].kind === 'group' && item.kind !== 'group') list.appendChild(h('div', { class: 'at-sep', role: 'separator' }));
        list.appendChild(h('button', {
          type: 'button',
          class: 'at-item ' + item.kind,
          role: 'option',
          title: item.hint ? item.hint + ' › ' + item.label : item.label,
          // chosen at the press itself: a list that is rebuilt or scrolls between
          // the press and the release must not change what was picked
          onmousedown: function (event) {
            event.preventDefault();
            if (event.button === 0) choose(item);
          },
          onclick: function () { choose(item); },
        }, iconOf(item.kind), item.label, item.hint ? h('span', { class: 'muted small' }, ' ' + item.hint) : null));
      });
      list.hidden = false;
      list.scrollTop = 0;
      root.addEventListener('scroll', position, true);
      root.addEventListener('resize', position);
      position();
    }

    function open() {
      // With a chosen item the whole list is shown, so another one can be picked.
      const chosen = !!(app.state.at && app.state.at.scope && input.value === app.state.at.label);
      L.loadTree().then(function (tree) {
        if (!items) items = itemsOf(tree);
        items.groups = groupItems();
        if (document.activeElement === input) fill(chosen);
      }, function () {
        root.BIHost.notifyError('רשימת הספרים לא נטענה.');
      });
    }

    // entering the box selects what is written in it, so typing replaces it
    let entering = false;
    input.addEventListener('mousedown', function () { entering = document.activeElement !== input; });
    input.addEventListener('mouseup', function (event) {
      if (entering) event.preventDefault(); // the click would undo the selection
      entering = false;
    });
    input.addEventListener('focus', function () { input.select(); });
    input.addEventListener('focus', open);
    input.addEventListener('click', open);
    // text that was typed but not chosen does not filter, so it is not left there
    input.addEventListener('blur', function () { hide(); sync(true); app.quickTyped(); });
    input.addEventListener('input', function () {
      // on the results page typing alone does not run the search again: the choice
      // stays until another one is picked or the box is emptied
      if (chosenAt() && (app.state.view !== 'results' || !input.value)) {
        app.state.at = null;
        app.quickChanged();
      } else {
        look();
        app.quickTyped();
      }
      fill(false);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { hide(); event.stopPropagation(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const down = event.key === 'ArrowDown';
        if (list.hidden) { if (down) open(); return; }
        mark(active < 0 ? (down ? 0 : -1) : active + (down ? 1 : -1));
      }
      if (event.key === 'Enter') {
        // Enter picks the marked item, or the first match of the typed text;
        // with a choice made and nothing marked, or an empty box, it searches.
        event.preventDefault();
        event.stopPropagation();
        const chosen = !!(chosenAt() && input.value === chosenAt().label);
        if (!list.hidden && shown.length && (active >= 0 || (!chosen && input.value.trim()))) {
          choose(shown[Math.max(active, 0)]);
          app.backToWord();
        } else {
          hide();
          if (app.state.view === 'table') app.runSearch();
        }
      }
    });

    const clear = D.iconButton('close', 'מחיקת תוכן התיבה', function () {
      input.value = '';
      if (app.state.at) {
        app.state.at = null;
        app.quickChanged();
      } else {
        look();
        app.quickTyped();
      }
      input.focus();
      fill(false);
    }, 'at-close');
    // the X does not take the focus from the input before the click
    clear.addEventListener('mousedown', function (event) { event.preventDefault(); });

    /** true while the box holds a choice or typed text. */
    function busy() { return !!(chosenAt() || input.value); }

    /** Empties the box; the caller updates the search. */
    function reset() {
      app.state.at = null;
      input.value = '';
      hide();
      look();
    }

    /** Shows the current choice (it is removed by a new search or a corpus choice). */
    function sync(left) {
      const at = app.state.at;
      if (at && at.scope) input.value = at.label;
      else if (left || document.activeElement !== input) input.value = '';
      look();
    }

    const el = h('div', { class: 'at-box' }, mark_, input, clear, list);
    look();
    return { el, sync, hide, busy, reset, focus: function () { input.focus(); } };
  }

  root.BIAtBox = { createAtBox, itemsOf, matches };
})(window);
