/*
 * Wiring: state, frame (word sheet, action column), search
 * flow, results, persistence and tab restore. Boot starts on plugin.boot.
 */
(function (root) {
  'use strict';

  const M = root.BIModel;
  const C = root.BICompile;
  const S = root.BISyntax;
  const Ch = root.BIChain;
  const F = root.BIForms;
  const Host = root.BIHost;
  const Store = root.BIStore;
  const D = root.BIDom;
  const Dlg = root.BIDialog;
  const Dialogs = root.BIDialogs;
  const Corpus = root.BICorpus;
  /** Value of the "כתבי הקודש" entry in the generation filter: the 24 books of the Tanakh only. */
  const TANAKH_ERA = '__tanakh__';
  const h = D.h;

  const RESTORE_SCHEMA = 2;
  // "חלון נוסף": needs Otzaria 0.9.99 (not released on 08/12/2026). To turn on: set true,
  // and in manifest.json add contributes.toolTab.allowMultipleInstances: true,
  // the permission "navigation.write" and minAppVersion "0.9.99".
  // Shown only when the "חלונות מרובים" option in the settings is on.
  // The top row carries no title: in the results it holds the results actions.
  const VIEW_TITLES = {
    table: '',
    results: '',
  };
  /** The search types of the side rail, in Bar-Ilan's order. */
  const FORMS = [
    ['free', 'chat', 'חיפוש בניסוח חופשי', 'ניסוח חופשי ≈ (השאלה הופכת לחיפוש שאפשר לערוך)'],
    ['easy', 'flash', 'חיפוש קל', 'חיפוש קל'],
    ['table', 'table', 'חיפוש טבלאי', 'חיפוש טבלאי'],
    ['advanced', 'code', 'חיפוש מתקדם', 'חיפוש מתקדם (שורת תחביר)'],
  ];

  const app = {
    state: {
      view: 'table', // 'table' = the search page, 'results'
      form: 'table', // the search type on the search page: table | easy | advanced | free
      layout: 'grid', // the table search: 'grid' (Bar-Ilan) | 'flow' (one row of words)
      markAll: false, // "סימון כל הרכיבים"
      table: Ch.createSheet(),
      easy: { text: '', withAdditions: true, prefixFirst: true, distance: true, plene: false },
      advanced: { text: '' },
      free: { text: '' },
      focus: { alt: null, i: 0 },
      presetName: null, // the chosen property group; null = the default one
      multi: false,
      options: { searchAll: false, includeAcronyms: false, showForms: false },
      scope: Corpus.emptyScope(),
      order: 'catalogue',
      pageSize: 10000,
      merge: 'none', // 'none' | 'range' | 'text' | 'both' (js/core/merge.js)
    },
    results: null,
    lastInput: null,
    selected: new Set(), // the chosen cells (field objects, so edits keep them)
  };

  const session = root.BISession.createSession();
  let views = {};
  let els = {};
  let optionsPromise = null;

  // ── state helpers ──────────────────────────────────────────────────────────

  app.focusedField = function () {
    const f = app.state.focus;
    const sheet = app.state.table;
    if (f.alt != null) {
      const alt = sheet.alts[f.alt];
      if (alt && alt.words[f.i]) return alt.words[f.i];
    } else if (sheet.words[f.i]) return sheet.words[f.i];
    app.state.focus = { alt: null, i: 0 };
    return sheet.words[0];
  };

  app.setFocus = function (ref, input) {
    app.state.focus = ref;
    app.lastInput = input;
    currentPage().refresh();
  };

  app.changed = function (reason) {
    if (reason === 'options' || reason === 'flags' || reason === 'families' || reason === 'distances') refreshForm();
    else if (reason === 'table' && app.state.form === 'table' && app.state.layout === 'grid') views.grid.refresh();
    else if (reason === 'table' && views.distances) views.distances.refresh();
    schedulePreview();
    scheduleRestore();
    if (reason === 'options') Store.setPrefs({ options: pickOptions() });
  };

  function pickOptions() {
    const o = app.state.options;
    return { searchAll: !!o.searchAll, includeAcronyms: !!o.includeAcronyms, showForms: !!o.showForms };
  }

  function allFields() {
    const table = app.state.table;
    let list = table.words.slice();
    table.alts.forEach(function (alt) { list = list.concat(alt.words); });
    return list;
  }

  /** The chosen cells that are still in the sheet. */
  app.selectedFields = function () {
    const list = allFields().filter(function (f) { return app.selected.has(f); });
    app.selected = new Set(list);
    return list;
  };

  /** The cells a property acts on: the chosen ones, or the focused one. */
  app.flagTargets = function () {
    const grid = app.state.layout === 'grid';
    if (grid && app.state.markAll) {
      const filled = allFields().filter(M.isFieldFilled);
      if (filled.length) return filled;
    }
    const chosen = app.selectedFields();
    if (chosen.length) return chosen;
    const field = app.focusedField();
    // a phrase of the table is one field for the user: its words act together
    const alt = grid && app.state.focus.alt != null ? app.state.table.alts[app.state.focus.alt] : null;
    return alt && !Ch.isSingleAlt(alt) ? alt.words.slice() : [field];
  };

  app.toggleFlag = function (letter) {
    const targets = app.flagTargets();
    M.applyFlag(targets, letter);
    targets.forEach(M.dropRootAffixes);
    app.changed('flags');
    if (app.lastInput && document.body.contains(app.lastInput)) app.lastInput.focus();
  };

  /** A saved property group: replaces the properties of the targets (negation is kept). */
  app.applyFlagSet = function (flags) {
    app.flagTargets().forEach(function (f) {
      const negated = f.flags.indexOf('ל') !== -1;
      f.flags = flags.filter(function (x) { return x !== 'ל'; });
      if (negated) f.flags.push('ל');
      M.dropRootAffixes(f);
    });
    app.changed('flags');
    if (app.lastInput && document.body.contains(app.lastInput)) app.lastInput.focus();
  };

  /** Opens another tab of the plugin (Otzaria 0.9.99+, allowMultipleInstances). */
  app.openNewWindow = function () {
    Host.call('plugin.openSelf', { newTab: true }).then(function (opened) {
      if (opened === false) Host.notifyError('לא נפתח חלון נוסף (אולי כבר פתוחים 10 חלונות של התוסף).');
    }, function (error) {
      Host.notifyError(error && error.code === 'error.forbidden'
        ? 'גרסת אוצריא הזו לא מאפשרת לתוסף לפתוח חלון נוסף.'
        : 'פתיחת חלון נוסף נכשלה. ' + Host.describeError(error));
    });
  };

  // ── building the current query ─────────────────────────────────────────────

  /** The category / book chosen in the "בחירה מהירה" box, or null. */
  function atScope() { return (app.state.at && app.state.at.scope) || null; }
  /** The corpora of the search: the "@" choice when there is one. */
  function activeScope() { return atScope() || app.state.scope; }

  /** -> the search plan (js/core/chain.js) for the sheet as it is now. */
  function buildCurrent(ctx) {
    const st = app.state;
    return Ch.plan(st.table, Object.assign({
      families: Store.data.families,
      scope: activeScope(),
      order: st.order,
      limit: st.pageSize,
      searchAll: !atScope() && !!st.options.searchAll,
      includeAcronyms: !!st.options.includeAcronyms,
    }, ctx || {}));
  }

  // ── preview card ───────────────────────────────────────────────────────────

  /**
   * The "!" circle of a search that is not one plain request: on hover, how many
   * searches are sent, which ones, and the kind of each. null for a plain search.
   */
  function searchTip(built) {
    const steps = built.paths.reduce(function (all, p) { return all.concat(p.steps); }, []);
    const isRegex = function (s) { return s.route === 'regex'; };
    if (steps.length < 2 && !steps.some(isRegex)) return null;
    // the same request of several combinations is sent once
    const once = Store.speed().dedupe;
    const seen = {};
    const list = [];
    steps.forEach(function (s) {
      const key = JSON.stringify(Object.assign({}, s.params, { offset: 0, limit: 0 }));
      if (once && seen[key]) return;
      seen[key] = true;
      list.push(s);
    });
    const parts = Store.perCategory().on;
    const tip = root.BIResultsView.hoverTip('!', 'אילו חיפושים יישלחו', 'search-tip');
    [
      h('strong', null, list.length === 1 ? 'יישלח חיפוש אחד:' : 'יישלחו ' + list.length + ' חיפושים:'),
      h('ol', { class: 'search-tip-list' }, list.map(function (s) {
          return h('li', null,
            h('bdi', { class: 'syntax' }, isRegex(s) ? s.tab.query : s.syntax),
            h('span', { class: 'muted small' }, isRegex(s) ? ' – ביטוי רגולרי' : ' – רגיל'));
        })),
      parts ? h('span', { class: 'muted small' }, 'לפי ההגדרה "אופן החיפוש", כל חיפוש נשלח בנפרד לכל חלק של המאגרים.') : null,
    ].forEach(function (node) { if (node) tip.body.appendChild(node); });
    return tip.el;
  }

  function createPreview() {
    // The area of "השאילתה" was removed (0.38.0). What is left: the "!" explanation and the
    // open-in-Otzaria button beside the title of "מאפייני המרכיב לחיפוש", and, only when there
    // is something to say, the error / warning lines of the query.
    const notes = h('ul', { class: 'preview-notes' });
    const el = h('section', { class: 'preview-card preview-notes-only', 'aria-live': 'polite', hidden: true }, notes);

    function refresh() {
      const tools = app.state.layout === 'grid' ? views.grid && views.grid.tipHost : views.props && views.props.tipHost;
      D.clear(notes);
      if (tools) D.clear(tools);
      el.hidden = true;
      if (app.state.form !== 'table' || Ch.isEmptySheet(app.state.table)) return;
      const built = buildCurrent();
      const tip = built.ok && searchTip(built);
      if (tip && tools) tools.appendChild(tip);
      built.errors.forEach(function (e) { notes.appendChild(h('li', { class: 'error-text' }, e)); });
      // Only which גזרות a root is searched by; the other explanations are not
      // shown here (they are still behind the "!" above the results).
      if (!built.errors.length) {
        built.warnings.filter(function (w) { return /^root-(many-)?[א-ת]/.test(w.code); })
          .forEach(function (w) { notes.appendChild(h('li', { class: 'warn-text' }, w.text)); });
      }
      // (0.39.0: the open-in-Otzaria button beside the properties title was removed; the one in the results stays)
      el.hidden = !notes.children.length;
    }
    return { el, refresh };
  }

  const schedulePreview = D.debounce(function () { if (views.preview) views.preview.refresh(); }, 150);

  // ── frame: top bar, actions ────────────────────────────────────────────────

  function buildFrame() {
    // "מאגרים:" with two toggle buttons: "הכל" (all the corpora) and the button of the
    // chosen corpora. Exactly one is pressed. A click on the pressed "הכל" gives it up for the
    // corpora button; a click on the corpora button selects it and opens the choice of corpora.
    let lastOpen = 0;
    function openCorpusOnce() {
      const now = Date.now();
      if (now - lastOpen < 600) return;
      lastOpen = now;
      app.openDialog('corpus');
    }
    // Enter on these buttons always runs the search (it used to press the button again after the dialog closed).
    function enterSearches(event) {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      if (app.state.view === 'table') app.runSearch();
    }
    // With a "בחירה מהירה" both buttons are not pressed; a press on one of them empties
    // the box. The press does not take the focus first, or typed text would be gone.
    function keepFocus(event) { if (quick.busy()) event.preventDefault(); }
    function leaveQuick(all) {
      quick.reset();
      app.state.options.searchAll = all;
      app.changed('options');
      rerunForCorpora();
    }
    const allChip = h('button', {
      type: 'button',
      class: 'topbar-chip scope-toggle scope-all',
      onkeydown: enterSearches,
      onmousedown: keepFocus,
      onclick: function () {
        if (quick.busy()) { leaveQuick(true); return; }
        if (!app.isAllCorpora()) { app.setSearchAll(); return; }
        if (app.state.options.searchAll) {
          app.state.options.searchAll = false;
          app.changed('options');
          if (!app.state.scope.all) { // specific corpora were chosen before: they are selected again
            rerunForCorpora();
            return;
          }
        }
        openCorpusOnce();
      },
    }, 'הכל');
    const scopeChip = h('button', {
      type: 'button',
      class: 'topbar-chip scope-toggle scope-pick',
      onkeydown: enterSearches,
      onmousedown: keepFocus,
      onclick: function () {
        if (quick.busy()) { leaveQuick(false); openCorpusOnce(); return; }
        if (app.state.options.searchAll) {
          app.state.options.searchAll = false;
          app.changed('options');
        }
        openCorpusOnce();
      },
    }, D.icon('library'), h('span', { class: 'topbar-chip-text' }, ''));
    const scopeLabel = h('span', { class: 'topbar-scope-label' }, 'מאגרים:');
    const quick = root.BIAtBox.createAtBox(app);
    const title = h('h1', null, VIEW_TITLES.table);
    const tools = h('div', { class: 'topbar-tools' });
    const queryHost = h('div', { class: 'topbar-query' });
    const topbar = h('header', { class: 'topbar' },
      h('div', { class: 'topbar-side' }, title, tools),
      queryHost,
      h('div', { class: 'topbar-side topbar-end' }, scopeLabel, quick.el, allChip, scopeChip));

    const formHost = h('div', { class: 'form-host' });
    const center = h('main', { class: 'center', id: 'center' }, formHost);
    const actions = h('div', { class: 'actions', role: 'toolbar', 'aria-label': 'פעולות' });
    const rail = h('nav', { class: 'rail', 'aria-label': 'סוגי החיפוש' });
    const railButtons = {};
    function railButton(icon, label, title, onclick) {
      return h('button', { type: 'button', class: 'rail-btn', title, onclick }, D.icon(icon), h('span', { class: 'rail-label' }, label));
    }
    FORMS.forEach(function (f) {
      railButtons[f[0]] = railButton(f[1], f[2], f[3], function () { app.setForm(f[0]); });
      rail.appendChild(railButtons[f[0]]);
    });
    rail.appendChild(h('span', { class: 'rail-divider' }));
    rail.appendChild(railButton('library', 'המאגרים המשתתפים', 'בחירת המאגרים שבהם יחופש', function () { app.openDialog('corpus'); }));
    const body = h('div', { class: 'frame' }, rail, center, actions);
    const scroller = h('div', { class: 'frame-scroll' }, body);
    const shell = h('div', { class: 'app-shell' }, topbar, scroller);
    document.getElementById('root').appendChild(shell);
    els = { quick, title, tools, scopeChip, allChip, queryHost, formHost, center, actions, body, scroller, railButtons };
    // the scrollbar (left side) takes its width from the free space there, so nothing moves
    function fitScrollbar() {
      let bar = scroller.offsetWidth - scroller.clientWidth;
      // only when there is free space beside the buttons, or they would go under the bar
      const edge = actions.offsetWidth ? actions : center;
      if ((scroller.offsetWidth - rail.offsetWidth - center.offsetWidth - actions.offsetWidth) / 2 + (parseFloat(getComputedStyle(edge).paddingLeft) || 0) < bar) bar = 0;
      scroller.style.setProperty('--scrollbar-w', bar + 'px');
    }
    if (typeof ResizeObserver === 'function') {
      const watch = new ResizeObserver(fitScrollbar);
      watch.observe(scroller);
      watch.observe(body);
    }
  }

  function actionList() {
    const form = app.state.form;
    const list = [
      {
        label: 'ביטול',
        title: app.results ? 'חזרה לתוצאות בלי לשנות' : 'אין תוצאות לחזור אליהן',
        disabled: !app.results,
        onclick: function () { switchView('results'); },
      },
      { label: 'עזרה', icon: 'help', onclick: function () { app.openDialog('help'); } },
      { label: 'הגדרות מתקדמות', icon: 'settings', onclick: function () { app.openDialog('settings'); } },
      { label: 'שאילתות קודמות', icon: 'history', group: 2, onclick: function () { app.openDialog('history'); } },
      { label: 'חיפושים שמורים', icon: 'star', group: 2, onclick: function () { app.openDialog('saved'); } },
      { label: 'משפחות', icon: 'family', group: 2, onclick: function () { app.openDialog('families'); } },
      { label: 'דוגמאות להרחבת מרכיב החיפוש', icon: 'bulb', group: 3, onclick: function () { app.openDialog('examples'); } },
      Store.multiWindow() && { label: 'חלון נוסף', icon: 'add', group: 3, title: 'פתיחת חלון נוסף של התוסף בכרטיסייה חדשה (נשמרים בו אותם חיפושים שמורים והגדרות)', onclick: function () { app.openNewWindow(); } },
    ].filter(Boolean);
    // as in Bar-Ilan, the simple forms offer fewer actions
    const hidden = form === 'easy' ? ['חיפושים שמורים', 'משפחות', 'דוגמאות להרחבת מרכיב החיפוש']
      : form === 'free' ? ['שאילתות קודמות', 'חיפושים שמורים', 'משפחות', 'דוגמאות להרחבת מרכיב החיפוש']
      : form === 'advanced' ? ['דוגמאות להרחבת מרכיב החיפוש'] : [];
    return list.filter(function (a) { return hidden.indexOf(a.label) === -1; });
  }

  function renderActions() {
    const view = app.state.view;
    const box = D.clear(els.actions);
    els.body.classList.toggle('no-actions', view === 'results');
    if (view === 'results') return;
    box.appendChild(D.button('בצע חיפוש', {
      variant: 'filled',
      icon: 'search',
      class: 'primary-action',
      title: 'Enter',
      onclick: function () { app.runSearch(); },
    }));
    const list = actionList();
    let group = 1;
    list.forEach(function (a) {
      if ((a.group || 1) !== group) {
        group = a.group || 1;
        box.appendChild(h('span', { class: 'actions-gap' }));
      }
      box.appendChild(D.button(a.label, { title: a.title, disabled: a.disabled, onclick: a.onclick, class: 'secondary' + (a.group === 3 ? ' multiline' : '') }));
    });
    const more = D.iconButton('more', 'עוד פעולות', function () {
      Dlg.openMenu(more, list.map(function (a) {
        return { label: a.label, icon: a.icon, disabled: a.disabled, onclick: a.onclick };
      }));
    }, 'more-btn');
    box.appendChild(more);
  }

  /** "@" in a word cell. */
  app.focusQuickBox = function () { if (app.state.view === 'table') els.quick.focus(); };

  function renderScopeChip() {
    els.quick.sync();
    const scope = app.state.scope;
    const all = app.isAllCorpora();
    const text = Corpus.describeScope(scope);
    const quickOn = els.quick.busy();
    // a corpus group chosen in "בחירה מהירה": its name and the stack-of-books mark
    const grp = app.state.at && app.state.at.scope && app.state.at.kind === 'group' && quickOn ? app.state.at : null;
    els.scopeChip.querySelector('.topbar-chip-text').textContent = grp ? grp.label : text;
    const chipIcon = els.scopeChip.querySelector('svg.icon');
    const want = grp ? 'bookstack' : 'library';
    if (chipIcon && chipIcon.getAttribute('data-icon') !== want) {
      const fresh = D.icon(want);
      fresh.setAttribute('data-icon', want);
      chipIcon.replaceWith(fresh);
    }
    els.allChip.setAttribute('aria-pressed', String(!quickOn && all));
    els.scopeChip.setAttribute('aria-pressed', String(!quickOn && !all));
    els.allChip.title = all && !quickOn ? 'חיפוש בכל המאגרים (לחוץ). לחיצה: מעבר למאגרים שנבחרו' : 'לחיצה: חיפוש בכל המאגרים';
    els.scopeChip.title = 'המאגרים המשתתפים – ' + (grp ? 'קבוצת המאגרים "' + grp.label + '"' : text) + ' – לחיצה: בחירת מאגרים';
  }

  /** Something is typed in "בחירה מהירה": only the look of the two buttons changes. */
  app.quickTyped = function () { renderScopeChip(); };
  /** A category or book was chosen in "בחירה מהירה", or the choice was removed. */
  app.quickChanged = function () {
    app.changed('options');
    rerunForCorpora();
  };

  /**
   * "הכל" / the chosen corpora pressed while the results are shown: the same query runs
   * again with that choice. Without this the results kept the corpora of the old search.
   */
  function rerunForCorpora() {
    const res = app.results;
    if (app.state.view !== 'results' || !res) return;
    res.filter = null;
    res.era = null;
    res.eraBooks = null;
    res.request.built.options = Object.assign({}, res.request.built.options || {}, pickOptions());
    app.refreshResults();
  }

  /** True when the search runs over all the corpora. */
  app.isAllCorpora = function () {
    return !!app.state.options.searchAll || !!(app.state.scope && app.state.scope.all);
  };

  /** One click on "מאגרים" while specific corpora are chosen: all the corpora. */
  app.setSearchAll = function () {
    app.state.options.searchAll = true;
    app.changed('options');
    rerunForCorpora();
  };
  app.toggleSearchAll = app.setSearchAll;

  // ── views ──────────────────────────────────────────────────────────────────

  function buildViews() {
    views.table = root.BITableView.createTableView(app);
    views.distances = root.BIDistancesView.createDistancesView(app);
    views.props = root.BIPropsView.createPropsView(app);
    views.tableSearchProps = root.BIPropsView.createSearchPropsCard(app);
    views.results = root.BIResultsView.createResultsView(app);
    views.preview = createPreview();
    views.grid = root.BIGridView.createGridView(app);
    views.easy = root.BIFormViews.createEasyView(app);
    views.advanced = root.BIFormViews.createAdvancedView(app);
    views.free = root.BIFormViews.createFreeView(app);
    const flowSwitch = h('button', {
      type: 'button', class: 'link-btn', title: 'טבלת מרכיבים וחלופות, כמו בבר-אילן',
      onclick: function () { app.setLayout('grid'); },
    }, 'תצוגת טבלה');
    views.table.el.querySelector('.card-title-row').appendChild(flowSwitch);
    views.tablePage = {
      el: h('div', { class: 'form-stack table-page' },
        views.table.el,
        // The word properties, and beside them the distances and search options.
        h('div', { class: 'side-row' },
          views.props.el,
          h('div', { class: 'side-col' }, views.distances.el, views.tableSearchProps.el))),
      refresh: function () {
        views.table.refresh();
        views.distances.refresh();
        views.props.refresh();
        views.tableSearchProps.refresh();
      },
      focusFirst: function () { views.table.focusFirst(); },
      focusRef: function (ref) { views.table.focusRef(ref); },
    };
  }

  /** The search page that is shown: a form of the rail; the table has two layouts. */
  function currentPage() {
    const form = app.state.form;
    if (form !== 'table') return views[form];
    return app.state.layout === 'grid' ? views.grid : views.tablePage;
  }

  app.setForm = function (form) {
    app.state.form = form;
    Store.setPrefs({ form });
    switchView('table');
  };

  app.setLayout = function (layout) {
    app.state.layout = layout;
    app.state.focus = { alt: null, i: 0 };
    app.state.markAll = false;
    app.selected.clear();
    if (layout === 'flow') Ch.pruneSheet(app.state.table);
    Store.setPrefs({ layout });
    app.setForm('table');
  };

  function refreshForm() {
    if (app.state.view !== 'results' && views.tablePage) currentPage().refresh();
    renderScopeChip();
  }

  function switchView(view, opts) {
    const o = opts || {};
    app.state.view = view;
    els.title.textContent = VIEW_TITLES[view];
    els.quick.hide();
    // The results actions sit in the top row.
    D.clear(els.tools);
    if (view === 'results') els.tools.appendChild(views.results.head);
    else if (app.state.form === 'table' && views.props && views.props.presets) els.tools.appendChild(views.props.presets); // saved property groups: top row, right side
    // The query with its explanation sits in the top row, beside the corpora buttons.
    D.clear(els.queryHost);
    // (the query is now shown above the results, inside the results view)
    const host = D.clear(els.formHost);
    host.appendChild(view === 'results' ? views.results.el : currentPage().el);
    Object.keys(els.railButtons).forEach(function (form) {
      els.railButtons[form].classList.toggle('active', form === app.state.form);
    });
    if (view !== 'results') host.appendChild(views.preview.el);
    els.body.classList.toggle('results-mode', view === 'results');
    renderActions();
    refreshForm();
    views.preview.refresh();
    if (!o.noFocus) {
      if (view === 'results') views.results.focusFirst();
      else currentPage().focusFirst();
    }
    els.scroller.scrollTop = 0;
    scheduleRestore();
  }

  // ── search ─────────────────────────────────────────────────────────────────

  /**
   * The only place that picks the engine path: 'plugin' = search.query (streamed),
   * 'regex' = runRegex() below (search.fullText, falls back to the native tab).
   */
  function searchTarget(result) {
    return result.route === 'regex' ? 'regex' : 'plugin';
  }

  /**
   * Runs a `/…/` query and resolves { hits, capped }. search.query strips regex
   * characters, so this uses the undocumented search.fullText path (see
   * js/regex-search.js); a rejection means "use reader.openSearchTab instead".
   */
  function runRegex(compiled) {
    const p = compiled.params;
    const scoped = !!((p.categories && p.categories.length) || (p.books && p.books.length));
    return root.BIRegexSearch.runRegexSearch(p.query, {
      host: Host,
      scopeParams: p,
      scope: scoped ? { all: false, categories: p.categories || [], books: p.books || [] } : { all: true },
      categoryOf: root.BILibrary.categoryOf,
      ensureCategories: function () { return root.BILibrary.loadTree().catch(function () {}); },
    });
  }

  function historyEntry() {
    const sheet = Ch.pruneSheet(M.cloneQuery(app.state.table));
    return { view: 'table', syntax: Ch.describe(sheet), text: '', query: sheet, options: pickOptions() };
  }

  /** The simple forms become a sheet, so every form goes through the same search. */
  function formEntry() {
    const form = app.state.form;
    if (form === 'table') return { entry: historyEntry() };
    const text = app.state[form].text.trim();
    if (!text) return { error: 'יש להקליד לפחות מילה אחת.' };
    let query = null;
    if (form === 'easy') query = F.easyToQuery(text, app.state.easy);
    else if (form === 'free') query = F.freeToQuery(text);
    else {
      const parsed = S.parse(text);
      if (parsed.errors.length) return { error: parsed.errors[0] };
      query = parsed.query;
    }
    if (!query) return { error: 'לא נמצאו מילים לחיפוש.' };
    const entry = { view: form, syntax: text, text, query: Ch.fromTableQuery(query), options: pickOptions() };
    if (form === 'easy') entry.easy = Object.assign({}, app.state.easy);
    return { entry };
  }

  app.historyFor = function (view) {
    return Store.data.history.filter(function (entry) { return entry.view === view; });
  };

  app.setLineFocus = function (input) { app.lastInput = input; };

  function openTab(tab, autoSearch) {
    return Host.call('reader.openSearchTab', Object.assign({ autoSearch: autoSearch !== false }, tab))
      .catch(function (error) { Host.notifyError(Host.describeError(error)); });
  }

  /** The root fields (marked ש, 3 letters) of the query behind the results: [{ text, flags }]. */
  app.resultRoots = function () {
    const res = app.results;
    const query = res && res.request && res.request.built && res.request.built.query;
    const out = [];
    const seen = {};
    (function walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (typeof node.text === 'string' && Array.isArray(node.flags)) {
        if (node.flags.indexOf('ש') !== -1 && node.flags.indexOf('ל') === -1 && root.BIRoots.isRoot(node.text)) {
          const key = root.BIRoots.parseRoot(node.text).join('') + (node.flags.indexOf('ח') !== -1 ? 'ח' : '');
          if (!seen[key]) { seen[key] = true; out.push({ text: node.text, flags: node.flags.slice() }); }
        }
        return;
      }
      Object.keys(node).forEach(function (k) { walk(node[k]); });
    })(query);
    return out;
  };

  /** The hits found so far: the whole fetched list when cached, else this page. */
  app.foundHits = function () {
    const res = app.results;
    if (res && res.cache && res.cache.hits) return { hits: res.cache.hits, all: true };
    return { hits: views.results.shownHits(), all: false };
  };

  /** Runs the same results again (after the root choices changed). */
  app.refreshResults = function () {
    if (!app.results) return;
    app.results.cache = null;
    startResults(0);
  };

  // ── שורש חכם: the results of one meaning group ────────────────────────────

  function smartSignature() {
    return JSON.stringify([M.cloneQuery(app.state.table), pickOptions(), app.state.scope, app.state.at || null, app.state.order, app.state.merge, app.state.pageSize]);
  }
  function smartPool() {
    const res = app.results;
    if (!res) return [];
    return res.cache && res.shownList && res.shownList.length ? res.shownList : views.results.shownHits();
  }
  /** The results sent to the meaning check: also the pages that are not shown yet. */
  const CHECK_MAX = 1200;
  async function checkPool(res) {
    if (res.smart) return res.smart.pool;
    const shownNow = smartPool();
    const params = res.compiled && res.compiled.params;
    if ((res.cache && res.shownList) || !params || res.compiled.route === 'regex' || !(res.total > shownNow.length)) return shownNow;
    let n = 0;
    try {
      const found = await openList(params, function () { return app.results === res; }, null)
        .all(function (page) { n += page.length; return n >= CHECK_MAX; });
      let hits = found.hits.slice(0, CHECK_MAX);
      hits = res.filter ? root.BIRegexSearch.filterHits(hits, Object.assign({ all: false }, res.filter.scope)) : keepInScope(hits);
      return hits.length > shownNow.length ? hits : shownNow;
    } catch (e) {
      return shownNow;
    }
  }
  function whenResultsDone(res, then) {
    const timer = setInterval(function () {
      if (app.results !== res || app.state.view !== 'results') { clearInterval(timer); return; }
      if (res.running !== false) return;
      clearInterval(timer);
      if (!res.error) then();
    }, 250);
  }
  function showSmart(offset) {
    const res = app.results;
    const hits = res.smart.hits;
    session.cancel();
    Object.assign(res, {
      total: hits.length, offset, limit: app.state.pageSize, running: false, error: null,
      truncated: false, why: [], checkedNote: null, bookCounts: root.BIRegexSearch.countByBook(hits),
    });
    views.results.reset();
    views.results.appendHits(hits.slice(offset, offset + res.limit));
    views.results.done();
  }
  function applySmartGroup(group) {
    const res = app.results;
    if (!res || !group.hits.length) return;
    res.smart = { label: group.label, hits: group.hits, pool: res.smart ? res.smart.pool : smartPool() };
    showSmart(0);
  }
  /** "שורש חכם" above the results. */
  app.openSmartGroups = function () {
    const res = app.results;
    if (!res) return;
    if (res.running) { Host.notify('החיפוש עדיין רץ. נסו שוב כשיסתיים.'); return; }
    checkPool(res).then(function (pool) {
      if (app.results !== res) return;
      root.BISmart.openRoot(app, pool, function (group) {
        if (app.results === res) applySmartGroup(group);
      });
    });
  };
  app.clearSmartGroup = function () {
    if (!app.results || !app.results.smart) return;
    startResults(0);
  };
  app.toggleSmartRoot = function () {
    app.state.smartRoot = !app.state.smartRoot;
    app.state.smartChoice = null;
    const field = app.focusedField();
    if (app.state.smartRoot && field && field.flags.indexOf('ש') === -1) app.toggleFlag('ש');
    app.changed('flags');
    views.props.refresh();
  };
  app.clearSmartChoice = function () {
    app.state.smartChoice = null;
    views.props.refresh();
  };
  app.checkSmartGroups = function () {
    app.state.smartChoice = null;
    const scope = app.state.smartScope;
    if (!app.runSearch(scope ? { scope: JSON.parse(JSON.stringify(scope)), label: 'מאגרים לבדיקה: ' + Corpus.describeScope(scope) } : null)) return;
    const res = app.results;
    const signature = smartSignature();
    whenResultsDone(res, function () {
      checkPool(res).then(function (pool) {
        if (app.results !== res || app.state.view !== 'results') return;
        root.BISmart.openRoot(app, pool, function (group) {
          app.state.smartChoice = { label: group.label, keys: group.keys, hits: group.hits, signature };
          session.cancel();
          switchView('table');
          views.props.refresh();
        });
      });
    });
  };
  /** "מאגרים לבדיקה": from which books and categories the results of the meaning check come. */
  app.pickSmartScope = function (done) {
    Corpus.openCorpus(app, {
      title: 'מאגרים לבדיקת משמעות',
      scope: app.state.smartScope || activeScope(),
      accept: function (scope) {
        app.state.smartScope = scope.all && !scope.eras.length ? null : Corpus.normalizeScope(JSON.parse(JSON.stringify(scope)));
        done();
      },
      reset: function () { app.state.smartScope = null; done(); },
    });
  };
  function applySmartChoice() {
    const choice = app.state.smartRoot && app.state.smartChoice;
    if (!choice) return;
    if (choice.signature !== smartSignature()) {
      Host.notify('החיפוש השתנה מאז בחירת הקבוצה, ולכן מוצגות כל התוצאות. אפשר ללחוץ שוב "בדוק קבוצות" בחלון "צורות השורש".');
      return;
    }
    const res = app.results;
    whenResultsDone(res, function () {
      if (res.smart) return;
      // the chosen lines themselves: they may come from pages that are not loaded, or from "מאגרים לבדיקה"
      const keys = new Set(choice.keys);
      const hits = choice.hits || smartPool().filter(function (hit) { return keys.has(root.BISmart.hitKey(hit)); });
      if (hits.length) applySmartGroup({ label: choice.label, hits });
      else Host.notify('לא נמצאו תוצאות של הקבוצה שנבחרה, ולכן מוצגות כל התוצאות.');
    });
  }

  app.runSearch = function (filter) {
    // called as a click handler too: only a filter object is taken
    filter = filter && filter.scope && filter.label ? filter : null;
    const checking = !app.state.smartChoice;
    // a free-form question becomes an ordinary, editable search in the table
    if (app.state.form === 'free' && app.state.free.text.trim()) {
      const text = app.state.free.text.trim();
      const derived = F.freeToQuery(text);
      if (derived) {
        const sheet = Ch.fromTableQuery(derived);
        Store.addHistory({ view: 'free', syntax: text, text, query: sheet, options: pickOptions() });
        app.state.table = sheet;
        app.state.form = 'table';
        app.state.focus = { alt: null, i: 0 };
      }
    }
    const made = formEntry();
    if (made.error) {
      Host.notifyError(made.error);
      return false;
    }
    const entry = made.entry;
    // the same validation for every form, on the sheet that will be searched
    const current = app.state.table;
    app.state.table = Ch.upgradeSheet(entry.query);
    let built;
    try { built = buildCurrent(); } finally { app.state.table = current; }
    views.preview.refresh();
    if (!built.ok) {
      Host.notifyError(built.errors[0] || 'השאילתה אינה תקינה.');
      return false;
    }
    Store.addHistory(entry);
    app.results = { request: { built: entry, syntax: entry.syntax, view: entry.view }, filter };
    startResults(0);
    if (!checking) applySmartChoice();
    if (entry.options.showForms) {
      const res = app.results;
      whenResultsDone(res, function () {
        checkPool(res).then(function (pool) {
          if (app.results !== res || app.state.view !== 'results' || !pool.length) return;
          root.BIFormsWindow.open(app, pool, function (hits) { applySmartGroup({ label: 'הצורות שנבחרו', hits }); });
        });
      });
    }
    return true;
  };

  /** (Re)builds the plan behind the results with paging and filter. */
  function compileResults(offset, part) {
    const res = app.results;
    const entry = res.request.built;
    const options = entry.options || pickOptions();
    const ctx = {
      includeBookCounts: true, offset, limit: app.state.pageSize, order: app.state.order,
      noRegex: !!res.noRegex, searchAll: !!options.searchAll, includeAcronyms: !!options.includeAcronyms,
    };
    if (atScope()) { ctx.scope = atScope(); ctx.searchAll = false; }
    if (res.filter) { ctx.scope = res.filter.scope; ctx.searchAll = false; }
    if (res.era === TANAKH_ERA && res.eraBooks && res.eraBooks.length) {
      // "כתבי הקודש": only the books of the Tanakh itself (inside the search scope).
      ctx.scope = { all: false, categories: [], books: res.eraBooks.slice(), eras: (app.state.scope.eras || []).slice() };
      ctx.searchAll = false;
    } else if (res.era && res.era !== TANAKH_ERA) {
      // Filter by generation: the scope of the search with this one era.
      const base = res.filter ? res.filter.scope
        : atScope() ? atScope()
        : options.searchAll ? { all: true, categories: [], books: [] }
        : app.state.scope;
      ctx.scope = Object.assign({}, base, { eras: [res.era] });
      ctx.searchAll = false;
    }
    if (part && !part.chunkOnly) {
      // One part of a split search (see partsFor).
      ctx.scope = res.era && ctx.scope ? Object.assign({}, part, { eras: ctx.scope.eras }) : part;
      ctx.searchAll = false;
    }
    const saved = app.state.table;
    app.state.table = Ch.upgradeSheet(entry.query);
    root.BIRoots.setSplitSide(part && part.side ? part.side : res.era === TANAKH_ERA ? 'tanakh' : null);
    if (part && part.chunk) root.BIRoots.setChunk(part.chunk.root, part.chunk.i);
    let built;
    try { built = buildCurrent(ctx); } finally { root.BIRoots.setSplitSide(null); root.BIRoots.setChunk(null); }
    app.state.table = saved;
    if (part && part.dropBooks) built.dropBooks = part.dropBooks;
    if (part && part.chunk) built.chunked = true;
    return built;
  }

  /**
   * The first root whose patterns of levels 2-4 do not fit in one search of the
   * engine: { root, n }, else null. Its searches run one per chunk.
   */
  function longRoot(res) {
    const Roots = root.BIRoots;
    const sheet = Ch.upgradeSheet(res.request.built.query);
    const fields = (sheet.words || []).concat.apply(sheet.words || [], (sheet.alts || []).map(function (a) { return a.words; }));
    for (const f of fields) {
      if (!f || f.flags.indexOf('ש') === -1 || f.flags.indexOf('ל') !== -1 || !Roots.isRoot(f.text)) continue;
      const n = Roots.chunkCount(f.text, Roots.optsOf(f.flags));
      if (n > 1) return { root: Roots.parseRoot(f.text).join(''), n };
    }
    return null;
  }

  /** Every part once per chunk of the long root (the Tanakh half needs no chunks). */
  function chunkParts(res, parts) {
    const long = longRoot(res);
    if (!long) return parts;
    const out = [];
    (parts || [{ chunkOnly: true }]).forEach(function (p) {
      if (p.side === 'tanakh' || res.era === TANAKH_ERA) { out.push(p); return; }
      for (let i = 0; i < long.n; i++) out.push(Object.assign({}, p, { chunk: { root: long.root, i } }));
    });
    return out;
  }

  /** A line found by two chunks of a root is shown once. */
  function onceEach(hits) {
    const seen = {};
    return hits.filter(function (h) {
      const key = [h.type || 'text', h.bookId != null ? h.bookId : h.id != null ? h.id : h.book, h.index, h.bookUid || ''].join('|');
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
  }

  /** Whether a root of the query is searched split (the Tanakh / the rest). */
  function hasSplitRoot(res) {
    const Roots = root.BIRoots;
    const sheet = Ch.upgradeSheet(res.request.built.query);
    const fields = (sheet.words || []).concat.apply(sheet.words || [], (sheet.alts || []).map(function (a) { return a.words; }));
    return fields.some(function (f) { return f && f.flags.indexOf('ש') !== -1 && Roots.isSplit(f.text); });
  }

  /**
   * A split root search is sent as two kinds of parts: one over the Tanakh books
   * only (forms of the database), and the normal parts by the patterns, from
   * whose lines those of the Tanakh books are removed.
   */
  function splitParts(res, parts) {
    const books = res.splitBooks;
    if (!books || !books.length) return parts;
    const options = res.request.built.options || pickOptions();
    const scope = res.filter ? res.filter.scope : activeScope();
    const everything = !res.filter && !atScope() && (options.searchAll || !scope);
    const eras = res.era ? [res.era] : everything || !scope ? [] : (scope.eras || []);
    const tanakh = { all: false, categories: [], books: books.slice(), eras: eras.slice(), side: 'tanakh' };
    // only books of the Tanakh were chosen: there is no "rest"
    if (!res.filter && !atScope() && !options.searchAll && app.tanakhOnly()) return [tanakh];
    const rest = (parts || [everything ? { all: true, categories: [], books: [], eras: [] } : scope]).map(function (p) {
      return Object.assign({}, p, { side: 'patterns', dropBooks: books });
    });
    return [tanakh].concat(rest);
  }

  /** The lines that are not of these books. */
  function withoutBooks(hits, books) {
    const L = root.BILibrary;
    const keys = {};
    const ids = {};
    const titles = {};
    books.forEach(function (b) {
      keys[L.bookKey(b)] = true;
      if (b.bookId != null) ids[b.bookId + '|' + (b.type || 'text')] = true;
      // the lines of a pattern search name their book by its title only
      if (b.title) titles[b.title + '|' + (b.type || 'text')] = true;
    });
    return hits.filter(function (hit) {
      const type = hit.type || 'text';
      const path = String(hit.categoryPath || L.categoryOf({ id: hit.id, bookId: hit.bookId, type }) || '').replace(/^\/+/, '');
      // a personal book may share the number of a book of the library
      if (/אישי/.test(path.split('/')[0] || '')) return true;
      if (hit.id != null && keys[L.bookKey({ id: hit.id, type, categoryPath: hit.categoryPath })]) return false;
      if (hit.bookId != null && ids[hit.bookId + '|' + type]) return false;
      return !(hit.book && titles[hit.book + '|' + type]);
    });
  }

  /**
   * The parts a search is sent in, or null when it is sent as one. With the setting
   * "each category separately": one part per chosen category (the whole library: per
   * top category), and the single chosen books together. Otherwise a search over the
   * whole library is sent as two: the library proper, then "ספרים אישיים".
   * Every part is a scope; the lines are joined in the order of the parts.
   */
  function partsFor(res) {
    if (res.filter || res.era === TANAKH_ERA) return null;
    const options = res.request.built.options || pickOptions();
    const scope = activeScope();
    const whole = !atScope() && (options.searchAll || !scope || scope.all ||
      (!(scope.categories || []).length && !(scope.books || []).length));
    const eras = options.searchAll || atScope() || !scope ? [] : (scope.eras || []);
    const part = function (categories, books) { return { all: false, categories, books: books || [], eras: eras.slice() }; };
    const mode = Store.perCategory();
    if (mode.on && mode.custom) {
      const list = customParts(mode.chosen, whole ? root.BILibrary.topCategories() : (scope.categories || []),
        whole ? [] : (scope.books || []), part);
      if (list.length > 1) return list;
    } else if (mode.on) {
      const categories = whole ? root.BILibrary.topCategories() : (scope.categories || []);
      const books = whole ? [] : (scope.books || []);
      const list = categories.map(function (c) { return part([c]); });
      if (books.length) list.push(part([], books.slice()));
      if (list.length > 1) return list;
    }
    if (SPLIT_MODE === 'none' || !whole) return null;
    const split = root.BILibrary.personalSplit();
    return split ? [part(split.main), part(split.personal)] : null;
  }

  /** "מותאם אישית": a part for every chosen top category that takes part in the
   *  search, and one part for all the rest together. */
  function customParts(chosen, categories, books, part) {
    const L = root.BILibrary;
    const wanted = chosen.map(function (c) { return L.topCategory(c); });
    const own = {};
    const rest = [];
    categories.forEach(function (c) {
      const top = L.topCategory(c);
      if (wanted.indexOf(top) === -1) rest.push(c);
      else (own[top] || (own[top] = [])).push(c);
    });
    const list = Object.keys(own).map(function (top) { return part(own[top]); });
    if (rest.length || books.length) list.push(part(rest, books.slice()));
    return list;
  }

  function startResults(offset) {
    const pending = app.results;
    if (pending) delete pending.smart;
    if (pending && !pending.treeTried && !root.BILibrary.isLoaded()) {
      // The library tree tells which categories are "ספרים אישיים".
      pending.treeTried = true;
      const go = function () { if (app.results === pending) startResults(offset); };
      root.BILibrary.loadTree().then(go, go);
      return;
    }
    const split = !!pending && pending.era !== TANAKH_ERA && hasSplitRoot(pending);
    if (split && !pending.splitReady) {
      // first: which books of the Tanakh are inside the scope of this search
      const go = function (books) {
        if (app.results !== pending) return;
        pending.splitBooks = books || [];
        pending.splitReady = true;
        startResults(offset);
        pending.splitReady = false;
      };
      tanakhBooksInScope().then(go, function () {
        Host.notifyError('טעינת עץ הספרייה נכשלה – החיפוש לא פוצל.');
        go([]);
      });
      return;
    }
    const parts = chunkParts(pending, split ? splitParts(pending, partsFor(pending)) : partsFor(pending));
    const built = compileResults(offset, parts && parts[0]);
    const extras = parts && built.ok ? parts.slice(1).map(function (p) { return compileResults(offset, p); })
      .filter(function (b) { return b.ok; }) : [];
    const isSplit = split && !!(parts && parts[0] && parts[0].side);
    const whole = parts && built.ok && !isSplit ? compileResults(offset) : null;
    const res = app.results;
    const shown = whole && whole.ok ? whole : built;
    const compiled = shown.simple || (shown.ok ? shown.paths[0].full : { route: 'plugin', params: null, tab: null });
    Object.assign(res, {
      total: null, truncated: false, why: [], bookCounts: res.keepCounts ? res.bookCounts : null,
      offset, limit: app.state.pageSize, running: true, error: null, checkedNote: null,
      warnings: built.warnings, compiled, keepCounts: false,
    });
    if (!built.ok) {
      res.running = false;
      res.error = built.errors[0];
    }
    if (app.state.view !== 'results') switchView('results', { noFocus: true });
    // Merging needs the whole list, so the lines are fetched once and merged in the plugin.
    if (built.ok && (isSplit || !built.simple || extras.length || (app.state.merge !== 'none' && built.paths && built.paths.length))) {
      startCachedResults(built, offset, extras, isSplit);
      return;
    }
    session.cancel();
    views.results.reset();
    if (!built.ok) return;
    const log = startLog(res);
    const single = { type: 'search', role: 'single', path: 0, paths: 1, syntax: compiled.syntax, params: compiled.params };
    log.events.push(single);
    session.start(compiled.params, {
      onMeta: function (meta) {
        single.engine = meta.total;
        single.capped = meta.truncated;
        res.total = meta.total;
        res.truncated = meta.truncated;
        res.why = meta.truncated ? ['engine'] : [];
        if (meta.bookCounts) res.bookCounts = meta.bookCounts;
        views.results.refreshMeta();
      },
      onResults: function (items) { views.results.appendHits(items); },
      onDone: function () {
        res.running = false;
        if (res.total == null) res.total = 0;
        views.results.done();
        if (res.bookCounts && !root.BILibrary.isLoaded()) {
          root.BILibrary.loadTree().then(function () { views.results.renderBooks(); }, function () {});
        }
        scheduleRestore();
      },
      onError: function (error) {
        res.running = false;
        res.error = Host.describeError(error);
        views.results.done();
      },
    });
    scheduleRestore();
  }

  /** A new execution log of the results; the requests sent from now on go into it. */
  function startLog(res) {
    const log = { events: [], requests: [] };
    res.log = log;
    Host.setTracer(function (method, payload) {
      log.requests.push({ method, payload: JSON.parse(JSON.stringify(payload)) });
    });
    return log;
  }

  /** Lines fetched per search for the plugin's own combining and checks. */
  // How a search of the whole library treats "ספרים אישיים": 'parallel' = two searches at once,
  // the personal books joined last; 'none' = one search, Otzaria's own catalogue order.
  const SPLIT_MODE = 'none';
  const FETCH_LIMIT = 10000;
  const FETCH_PAGE = 500;

  /** Generation rank per book: while the plugin is open, and (by the setting)
   *  also between openings. */
  let eraCache = {};

  function loadEraMemory() {
    if (Store.speed().eraMemory) eraCache = Object.assign({}, Store.data.eras, eraCache);
  }

  app.clearEraMemory = function () {
    eraCache = {};
    Store.clearEras();
  };

  app.applySettings = function (speed, multiWindow, enterAnywhere, showPdf) {
    Store.setPrefs({ speed, multiWindow: !!multiWindow, enterAnywhere: !!enterAnywhere, showPdf: !!showPdf });
    if (app.state.view !== 'results') renderActions();
    if (speed.eraMemory) { loadEraMemory(); Store.rememberEras(eraCache); }
  };

  /** A sorter for combined results, or null when the engine order is kept. */
  function sorterFor(plan, current) {
    const params = plan.paths[0].steps[0].params;
    const order = params && params.order;
    if (order !== 'generation' && order !== 'catalogue') return null;
    return function (hits) {
      const loaded = root.BILibrary.loadTree().catch(function () {});
      return loaded.then(function () {
        return root.BIOrder.sortHits(hits, {
          order,
          cache: eraCache,
          alive: current,
          position: root.BILibrary.placeOf,
          details: function (identity) { return Host.call('library.getBookDetails', identity); },
        }).then(function (sorted) {
          if (order === 'generation' && Store.speed().eraMemory) Store.rememberEras(eraCache);
          return sorted;
        });
      });
    };
  }

  /** The lines found so far, ordered without asking Otzaria about more books. */
  function previewOrder(plan, hits) {
    const params = plan.paths[0].steps[0].params;
    const order = params && params.order;
    if (order !== 'generation' && order !== 'catalogue') return Promise.resolve(hits);
    return root.BILibrary.loadTree().catch(function () {}).then(function () {
      return root.BIOrder.sortHits(hits, {
        order, cache: eraCache, cachedOnly: true,
        alive: function () { return true; },
        position: root.BILibrary.placeOf,
      });
    }).then(function (sorted) { return sorted.hits; });
  }

  /**
   * Results that are fetched once and then paged and filtered in the plugin:
   * pair chains, several word combinations, regex queries and exact checks.
   */
  function startCachedResults(plan, offset, extras, isSplit) {
    extras = extras || [];
    const byCategory = Store.perCategory().on && extras.length > 0;
    session.cancel();
    const res = app.results;
    const RS = root.BIRegexSearch;
    const regex = plan.paths.some(function (p) { return p.full.route === 'regex'; });
    function keyOf(p) {
      return p.paths.map(function (path) {
        return path.steps.map(function (s) {
          return Object.assign({}, s.params, { offset: 0, limit: 0 });
        });
      });
    }
    const key = JSON.stringify([keyOf(plan), extras.map(keyOf), !!isSplit]);

    function show(cache) {
      if (regex && !isSplit) {
        const order = app.state.order;
        if (cache.sortedBy !== order && cache.hits.length > 1 && (order === 'generation' || order === 'catalogue')) {
          const run = cache.sortRun = (cache.sortRun || 0) + 1;
          res.running = true;
          const alive = function () { return app.results === res && res.cache === cache && cache.sortRun === run; };
          const finish = function (sorted) {
            if (!alive()) return;
            if (sorted) cache.hits = sorted.hits;
            cache.sortedBy = order;
            show(cache);
          };
          root.BILibrary.loadTree().catch(function () {}).then(function () {
            return root.BIOrder.sortHits(cache.hits, {
              order, cache: eraCache, alive, position: root.BILibrary.placeOf,
              details: function (identity) { return Host.call('library.getBookDetails', identity); },
            });
          }).then(finish, function () { finish(null); });
          return;
        }
      }
      let hits = cache.hits;
      if (res.filter) hits = RS.filterHits(hits, Object.assign({ all: false }, res.filter.scope));
      else { scopeMismatch = false; hits = keepInScope(hits); }
      hits = root.BIMerge.mergeHits(hits, app.state.merge);
      res.shownList = hits; // the list as paged, for "jump to the page of a book"
      res.total = hits.length;
      res.truncated = cache.capped;
      res.why = cache.why || [];
      res.checkedNote = cache.note;
      if (scopeMismatch && !res.filter) {
        res.checkedNote = (cache.note ? cache.note + ' ' : '') + 'הסינון לפי המאגרים שנבחרו לא התאים לאף שורה – מוצגות כל השורות שהחיפוש החזיר.';
      }
      res.bookCounts = RS.countByBook(hits);
      res.running = false;
      views.results.reset();
      views.results.appendHits(hits.slice(offset, offset + res.limit));
      views.results.done();
      scheduleRestore();
    }

    if (res.cache && res.cache.key === key) {
      res.log = res.cache.log;
      show(res.cache);
      return;
    }
    const token = (res.cacheToken || 0) + 1;
    res.cacheToken = token;
    const current = function () { return app.results === res && res.cacheToken === token && res.running; };
    views.results.reset();

    const log = startLog(res);
    const speed = Store.speed();
    // Measured time of this kind of search, and what is happening now (shown while waiting).
    const startedAt = Date.now();
    const shapeInfo = { regex: regex, searches: plan.searches || 1, parts: 1 + extras.length, scope: (atScope() || res.filter || res.era) ? 'part' : (activeScope() && !activeScope().all ? 'scope' : 'all') };
    const expected = root.BITiming.estimate(Store.data.timing, shapeInfo);
    let finishedSearches = 0;
    const totalSearches = (plan.searches || 1) * (1 + extras.length);
    function setActivity(text) {
      if (!current()) return;
      res.activity = text + ' · ' + (expected ? root.BITiming.describe(expected) : 'אין עדיין מדידה של חיפוש כזה');
      views.results.refreshMeta();
    }
    setActivity('שולח את החיפוש הראשון לאוצריא' + (totalSearches > 1 ? ' (' + totalSearches + ' חיפושים מתוכננים)' : ''));
    const memo = speed.dedupe ? {} : null;
    let latest = 0;

    /** Shows the first lines while the other searches are still running. */
    function showPartial(found) {
      const version = ++latest;
      previewOrder(plan, found).then(function (ordered) {
        if (!current() || version !== latest) return;
        const hits = res.filter ? RS.filterHits(ordered, Object.assign({ all: false }, res.filter.scope)) : keepInScope(ordered);
        if (!hits.length) return;
        res.total = hits.length;
        res.truncated = false;
        res.why = [];
        res.checkedNote = 'תוצאות ראשונות – החיפוש נמשך, והרשימה עוד תשתנה.';
        res.bookCounts = RS.countByBook(hits);
        views.results.reset();
        views.results.appendHits(hits.slice(0, res.limit));
        views.results.done();
      }).catch(function () {});
    }

    function partName(i) {
      if (plans.length < 2) return null;
      const why = isSplit ? 'חיפוש מפוצל (תנ"ך / שאר הספרים)' : chunked ? 'תבניות השורש פוצלו' : byCategory ? 'לפי קטגוריות' : 'ספרים אישיים בנפרד';
      return 'חלק ' + (i + 1) + ' מתוך ' + plans.length + ' – ' + why;
    }

    function runPlan(p, partial, index) {
      const running = Ch.run(p, {
        alive: current,
        sort: regex ? null : sorterFor(p, current),
        total: function (step) { return countOf(step.params, memo); },
        open: function (step) { return step.route === 'regex' ? null : openList(step.params, current, memo); },
        fetch: function (step) { return runRegex(step); },
        firstPageTotals: speed.noCount,
        earlyStop: speed.earlyStop,
        partial: partial,
        note: function (event) {
          log.events.push(Object.assign({ part: partName(index) }, event));
          if (event.type === 'search') {
            finishedSearches++;
            setActivity('הושלמו ' + finishedSearches + ' מתוך ' + totalSearches + ' חיפושים' + (event.role === 'pair' ? ' (זוג ' + (event.pair + 1) + ')' : '') + ' · נמצאו ' + event.engine + ' שורות' + (event.kept !== event.engine ? ', ' + event.kept + ' אחרי בדיקה' : ''));
          } else if (event.type === 'order') setActivity('סדר הזוגות נקבע לפי הנדירים; מצטלבים את התוצאות');
          else if (event.type === 'join') setActivity('מצלבים את תוצאות הזוגות: נשארו ' + event.left + ' שורות');
          else if (event.type === 'check') setActivity('בדיקה סופית של הצורות: ' + event.before + ' ← ' + event.kept + ' שורות');
        },
      });
      if (!p.dropBooks) return running;
      return running.then(function (r) { return Object.assign({}, r, { hits: withoutBooks(r.hits, p.dropBooks) }); });
    }

    // The first part may show its lines while it runs; the others show when they are done.
    const showEarly = speed.progressive && !regex && !isSplit && offset === 0;
    const plans = [plan].concat(extras);
    const done = [];
    // the two halves of a split root search run side by side
    const chunked = plans.some(function (p) { return p.chunked; });
    const atOnce = chunked ? Math.min(4, plans.length) : byCategory ? Math.max(isSplit ? 2 : 1, Store.perCategory().max || plans.length) : isSplit || SPLIT_MODE === 'parallel' ? plans.length : 1;
    let nextPart = 0;
    async function worker() {
      while (nextPart < plans.length && current()) {
        const i = nextPart++;
        done[i] = await runPlan(plans[i], i === 0 && showEarly ? showPartial : null, i);
        if (plans.length > 1 && showEarly && current()) {
          let soFar = done.reduce(function (all, r) { return r ? all.concat(r.hits) : all; }, []);
          if (chunked) soFar = onceEach(soFar);
          if (done.filter(Boolean).length < plans.length) showPartial(soFar);
        }
      }
    }
    const workers = [];
    for (let i = 0; i < Math.min(atOnce, plans.length); i++) workers.push(worker());
    Promise.all(workers).then(function () {
      if (!current()) return null;
      if (!extras.length) return done[0];
      const sum = function (f) { return done.reduce(function (n, r) { return n + f(r); }, 0); };
      return {
        hits: (chunked ? onceEach : function (x) { return x; })(done.reduce(function (all, r) { return all.concat(r.hits); }, [])),
        capped: done.some(function (r) { return r.capped; }),
        why: done.reduce(function (all, r) {
          return all.concat((r.why || []).filter(function (c) { return all.indexOf(c) === -1; }));
        }, []),
        sorted: done.some(function (r) { return r.sorted; }) ? { unknown: sum(function (r) { return r.sorted ? r.sorted.unknown || 0 : 0; }) } : null,
        unverified: done.some(function (r) { return r.unverified; }),
        personalCount: byCategory || chunked ? 0 : done[done.length - 1].hits.length,
        parts: byCategory ? done.length : 0,
      };
    }).then(function (found) {
      // Every part is ordered on its own: joined, the lines are sorted once more,
      // so a search by categories comes in the chosen order. A split root search
      // keeps the Tanakh first.
      if (!found || !extras.length || isSplit || !current()) return found;
      const sorter = sorterFor(plan, current);
      if (!sorter) return found;
      return sorter(found.hits).then(function (sorted) {
        return Object.assign({}, found, { hits: sorted.hits, personalCount: 0, sorted: { unknown: sorted.unknown } });
      });
    }).then(function (found) {
      if (!current()) return;
      let note = plan.searches > 1 ? 'שולבו ' + plan.searches + ' חיפושים.' : null;
      if (found.parts) note = (note ? note + ' ' : '') + (Store.perCategory().custom
        ? 'הקטגוריות שסומנו ב"מותאם אישית" חופשו בנפרד (' + found.parts + ' חלקים).'
        : 'כל קטגוריה חופשה בנפרד (' + found.parts + ' חיפושים).');
      if (isSplit && extras.length) {
        note = (note ? note + ' ' : '') + 'חיפוש מפוצל: תחילה התוצאות מהתנ"ך (לפי מאגר התנ"ך), ואחריהן משאר הספרים (לפי תבניות).';
        found.personalCount = 0;
        found.parts = 0;
      }
      if (found.personalCount) note = (note ? note + ' ' : '') + 'תוצאות מ"ספרים אישיים" מוצגות אחרי שאר התוצאות.';
      if (note && found.sorted && found.sorted.unknown) {
        note += ' הדור של ' + found.sorted.unknown + ' ספרים לא נקרא, והם בסוף הרשימה.';
      }
      if (found.unverified) {
        note = (note ? note + ' ' : '') + 'בדיקת הצורות של השורש בתנ"ך לא התאימה לאף שורה, ולכן מוצגות השורות שאוצריא מצאה בלי הבדיקה (ייתכנו בהן מילים שאינן מהשורש).';
      }
      res.cache = { key, hits: found.hits, capped: found.capped, why: found.why, note, log };
      res.activity = null;
      Store.addTiming(root.BITiming.record(Store.data.timing, shapeInfo, Date.now() - startedAt, found.hits.length));
      show(res.cache);
    }, function (error) {
      if (!current()) return;
      res.running = false;
      res.activity = null;
      if (regex && error && error.reason) {
        res.error = error.reason === 'pattern-too-long'
          ? 'הביטוי הרגולרי ארוך מדי (יותר מ-' + root.BIRegexSearch.MAX_PATTERN + ' תווים), ולכן החיפוש לא בוצע. אי אפשר להעביר אותו לחיפוש של אוצריא. כדי לקצר: להסיר מילים חילופיות או צורות ניקוד, או לחלק לכמה חיפושים.'
          : 'החיפוש עם תווים כלליים אינו זמין כרגע (' + error.reason + '). אי אפשר להעביר אותו לחיפוש של אוצריא.';
      } else {
        res.error = Host.describeError(error);
      }
      views.results.done();
    });
  }

  /**
   * A second guard on the corpus selection: lines of books outside the chosen
   * books/categories are dropped here even if the host returned them. When the
   * selection cannot be matched to the lines at all (names in another form),
   * the lines are kept as they came, so a working search never goes empty.
   */
  let scopeMismatch = false;
  function keepInScope(hits) {
    const scope = activeScope();
    if (!hits.length || (!atScope() && app.state.options.searchAll) || !scope || scope.all) return hits;
    const L = root.BILibrary;
    const strip = function (p) { return String(p || '').replace(/^\/+/, ''); };
    const cats = (scope.categories || []).map(strip);
    const keys = {};
    (scope.books || []).forEach(function (b) {
      keys[L.bookKey(b)] = true;
      if (b.bookId != null) keys['b:' + b.bookId + '|' + (b.type || 'text')] = true;
      if (b.title) keys['t:' + b.title + '|' + (b.type || 'text')] = true;
    });
    function inside(hit) {
      const type = hit.type || 'text';
      if (hit.id != null && keys[L.bookKey({ id: hit.id, type, categoryPath: hit.categoryPath })]) return true;
      const path = strip(hit.categoryPath || L.categoryOf({ id: hit.id, bookId: hit.bookId, type }));
      // A book of "ספרים אישיים" may share its number or title with a library book: it is
      // inside only through its own place, never through the other book's number or title.
      const personal = /אישי/.test(path.split('/')[0] || '');
      if (!personal && hit.bookId != null && keys['b:' + hit.bookId + '|' + type]) return true;
      if (!personal && hit.book && keys['t:' + hit.book + '|' + type]) return true;
      return !!path && cats.some(function (c) { return path === c || path.indexOf(c + '/') === 0; });
    }
    const kept = hits.filter(inside);
    if (!kept.length) scopeMismatch = true;
    return kept.length ? kept : hits;
  }

  /** One answer per identical request within a search (when `memo` is given). */
  async function once(memo, request, read) {
    if (!memo) return read();
    const key = JSON.stringify(request);
    if (key in memo) return memo[key];
    const value = await read();
    if (!(value && (value.aborted || value.broken))) memo[key] = value;
    return value;
  }

  /** The number of result lines of one search, or null when not reported. */
  function countOf(params, memo) {
    if (!params || /^\/.*\/$/.test(params.query)) return Promise.resolve(null);
    const request = Object.assign({}, params, { limit: 1, offset: 0, includeBookCounts: false });
    return once(memo, request, async function () {
      const stream = Host.stream('search.query', request);
      const iterator = stream[Symbol.asyncIterator] ? stream[Symbol.asyncIterator]() : stream;
      let total = null;
      for (;;) {
        const step = await iterator.next();
        if (step.done) break;
        if (step.value && step.value.total != null) total = step.value.total;
      }
      return total;
    });
  }

  /** One page of search.query. A failure of the stream marks the page broken. */
  async function readPage(request, current) {
    const page = { hits: [], total: null, truncated: false, broken: false, aborted: false, error: null };
    try {
      const stream = Host.stream('search.query', request);
      const iterator = stream[Symbol.asyncIterator] ? stream[Symbol.asyncIterator]() : stream;
      for (;;) {
        const step = await iterator.next();
        if (!current()) {
          if (iterator.return) iterator.return().catch(function () {});
          page.aborted = true;
          break;
        }
        if (step.done) break;
        const chunk = step.value || {};
        if (chunk.total != null) page.total = chunk.total;
        if (chunk.truncated) page.truncated = true;
        if (chunk.results) Array.prototype.push.apply(page.hits, chunk.results);
      }
    } catch (error) {
      page.broken = true;
      page.error = error;
    }
    return page;
  }

  /** Up to FETCH_LIMIT lines of one search.query, read page by page on demand. */
  function openList(params, current, memo) {
    const pages = [];
    const hits = [];
    let offset = 0;
    let total = null;
    let broken = false;
    let truncated = false;
    let ended = false;
    let aborted = false;

    async function more() {
      const request = Object.assign({}, params, { limit: FETCH_PAGE, offset, includeBookCounts: false });
      const page = await once(memo, request, function () { return readPage(request, current); });
      if (page.aborted) { aborted = true; ended = true; return; }
      if (page.total != null) total = page.total;
      if (page.truncated) truncated = true;
      Array.prototype.push.apply(hits, page.hits);
      pages.push(page.hits);
      if (page.broken) {
        if (!hits.length) throw page.error;
        broken = true;
        ended = true;
      }
      offset += FETCH_PAGE;
      if (!page.hits.length || offset >= FETCH_LIMIT || (total != null && offset >= total)) ended = true;
    }

    return {
      first: async function () {
        if (!pages.length && !ended) await more();
        return total;
      },
      all: async function (enough) {
        let seen = 0;
        let satisfied = false;
        for (;;) {
          while (enough && !satisfied && seen < pages.length) satisfied = enough(pages[seen++]);
          if (satisfied || ended) break;
          await more();
        }
        if (aborted) return { hits: [], capped: false };
        // Stopped because nothing is missing: the unread pages cannot add a line.
        if (satisfied) return { hits: hits.slice(), capped: false };
        const why = [];
        if (broken) why.push('broken');
        if (total != null && total > FETCH_LIMIT) why.push('fetch-limit');
        if (truncated && !why.length) why.push('engine');
        return { hits: hits.slice(), capped: why.length > 0, why };
      },
    };
  }

  app.stopSearch = function () {
    session.cancel();
    if (app.results) {
      app.results.running = false;
      views.results.done();
    }
  };

  app.goToPage = function (offset) {
    if (!app.results) return;
    if (app.results.smart) { showSmart(offset); els.scroller.scrollTop = 0; return; }
    app.results.keepCounts = true;
    startResults(offset);
    els.scroller.scrollTop = 0;
  };

  /**
   * The position (0-based, in the whole result list) of the first line from one of
   * the books, or null when it cannot be known: the cached results hold the list;
   * otherwise, in the library order, it is the sum of the counts of the books
   * that stand before the first of these books in the library.
   */
  app.locateBook = function (bookList, same) {
    const res = app.results;
    if (!res) return null;
    if (res.cache && res.shownList) {
      const at = res.shownList.findIndex(function (hit) { return bookList.some(function (b) { return same(hit, b); }); });
      return at < 0 ? null : at;
    }
    if ((app.state.order !== 'catalogue' && app.state.order !== 'generation') || !res.bookCounts ||
      (res.compiled && res.compiled.route === 'regex')) return null;
    const L = root.BILibrary;
    const O = root.BIOrder;
    const rows = res.bookCounts.map(function (b, i) { return { b, i, place: L.placeOf(b), era: 0 }; });
    const matches = function (x, book) {
      return (x.bookId != null && String(x.bookId) === String(book.bookId) && (x.type || 'text') === (book.type || 'text')) ||
        (x.id != null && book.id != null && String(x.id) === String(book.id));
    };
    // The position: the lines of all the books that stand before the first of these books.
    const countBefore = function () {
      rows.sort(function (x, y) {
        const gen = app.state.order === 'generation';
        return x.era - y.era || x.place - y.place ||
          (gen ? String(x.b.bookId).localeCompare(String(y.b.bookId), 'he') : 0) || x.i - y.i;
      });
      let before = 0;
      for (let i = 0; i < rows.length; i++) {
        if (bookList.some(function (x) { return matches(x, rows[i].b); })) return before;
        before += rows[i].b.count;
      }
      return null;
    };
    if (app.state.order === 'catalogue') return countBefore();
    // Generation order: the generation of each book (library.getBookDetails, kept in the era memory),
    // then the library place, as the plugin itself orders combined results. The engine's own
    // tie-break inside a generation is not given to plugins, so the page is an estimate that
    // the caller checks against what the page really holds.
    const io = {
      cache: eraCache, alive: function () { return app.results === res; }, order: 'generation',
      details: function (identity) { return Host.call('library.getBookDetails', identity); },
    };
    return O.ensureEras(rows.map(function (row) { return row.b; }), io).then(function (done) {
      if (done.aborted) return null;
      if (Store.speed().eraMemory) Store.rememberEras(eraCache);
      rows.forEach(function (row) {
        const key = JSON.stringify(O.bookIdentity(row.b));
        row.era = key in eraCache ? eraCache[key] : O.OTHER;
      });
      return countBefore();
    }, function () { return null; });
  };

  /** "עדכן חיפוש" in the corpus dialog opened from the results: the new corpora, same query, new results. */
  app.updateSearchScope = function (scope) {
    app.setScope(scope);
    const res = app.results;
    if (!res) return;
    res.filter = null;
    res.era = null;
    res.eraBooks = null;
    const built = res.request.built;
    built.options = Object.assign({}, built.options || {}, pickOptions());
    app.refreshResults();
  };

  app.setResultsPrefs = function (patch) {
    if (patch.order) app.state.order = patch.order;
    if (patch.pageSize) app.state.pageSize = patch.pageSize;
    if (patch.merge) app.state.merge = patch.merge;
    Store.setPrefs({ order: app.state.order, pageSize: app.state.pageSize, merge: app.state.merge });
    if (app.results) startResults(0);
  };

  app.setResultsFilter = function (filter) {
    if (!app.results) return;
    if (filter && filter.scope.categories) {
      filter.scope = narrowCategory(filter.scope.categories[0]);
    }
    if (filter) filter.scope.eras = app.state.scope.eras.slice();
    app.results.filter = filter;
    // "כתבי הקודש" is the Tanakh books inside the filter: computed again for the new filter.
    if (app.results.era === TANAKH_ERA) { app.setResultsEra(TANAKH_ERA); return; }
    startResults(0);
  };

  /** The Tanakh books inside the scope of the current results (filter, or the corpus selection). */
  function tanakhBooksInScope() {
    return root.BILibrary.loadTree().then(function (tree) {
      const books = root.BISourceBooks.tanakhBooks(tree);
      const res = app.results;
      const options = (res && res.request.built.options) || app.state.options;
      const base = res && res.filter ? res.filter.scope
        : atScope() ? atScope()
        : options.searchAll ? { all: true, categories: [], books: [] }
        : app.state.scope;
      const L = root.BILibrary;
      const under = function (path, anc) { return anc === '/' || path === anc || path.indexOf(anc + '/') === 0; };
      return books.filter(function (b) {
        if (base.all) return true;
        const cat = L.categoryOf(b);
        if (cat && (base.categories || []).some(function (p) { return under(cat, p); })) return true;
        const key = L.bookKey(b);
        return (base.books || []).some(function (x) { return L.bookKey(x) === key; });
      }).map(function (b) {
        return { id: b.id != null ? b.id : undefined, bookId: b.bookId, type: b.type || 'text', title: b.title || b.bookId, cat: b.cat };
      });
    });
  }

  /** Results of one generation only (null = all generations). */
  app.TANAKH_ERA = TANAKH_ERA;
  app.setResultsEra = function (era) {
    if (!app.results) return Promise.resolve(true);
    if (era !== TANAKH_ERA) {
      app.results.era = era || null;
      app.results.eraBooks = null;
      startResults(0);
      return Promise.resolve(true);
    }
    return tanakhBooksInScope().then(function (books) {
      if (!books.length) {
        Host.notifyError('לא נמצאו ספרי תנ"ך בתחום החיפוש הנוכחי.');
        return false;
      }
      app.results.era = TANAKH_ERA;
      app.results.eraBooks = books;
      startResults(0);
      return true;
    }, function (error) {
      Host.notifyError('טעינת עץ הספרייה נכשלה. ' + Host.describeError(error));
      return false;
    });
  };

  /** The generations offered for the results filter. */
  app.eraNames = function () {
    return app.searchOptions().then(function (opts) {
      const list = (opts && opts.eras) || [];
      return list.length ? list : root.BIOrder.ERAS.slice();
    });
  };

  /** true when only books of the Tanakh are chosen for the search (roots then use the Tanakh database). */
  app.tanakhOnly = function () {
    const scope = app.state.scope;
    if (app.state.options.searchAll || !scope || scope.all) return false;
    const cats = scope.categories || [];
    const books = scope.books || [];
    if (!cats.length && !books.length) return false;
    // the library may write the name with quote marks (תנ"ך / תנ״ך)
    const inTanakh = function (path) { return root.BISourceBooks.bare(String(path || '').split('/').filter(Boolean)[0]) === 'תנך'; };
    return cats.every(inTanakh) && books.every(function (b) { return inTanakh(root.BILibrary.categoryOf(b) || b.path); });
  };
  root.BIRoots.setTanakhScope(function () { return app.tanakhOnly(); });

  /** Category filter intersected with the user's corpus selection. */
  function narrowCategory(cat) {
    const scope = activeScope();
    if ((!atScope() && app.state.options.searchAll) || scope.all) return { all: false, categories: [cat], books: [] };
    const inside = function (p) { return p === cat || p.indexOf(cat + '/') === 0; };
    const covering = scope.categories.some(function (p) { return cat === p || cat.indexOf(p + '/') === 0; });
    if (covering) return { all: false, categories: [cat], books: [] };
    return {
      all: false,
      categories: scope.categories.filter(inside),
      books: scope.books.filter(function (b) {
        const c = root.BILibrary.categoryOf(b);
        return c && inside(c);
      }),
    };
  }

  app.editSearch = function () {
    session.cancel();
    if (app.results) app.results.running = false;
    switchView('table');
  };

  app.newSearch = function () {
    session.cancel();
    app.state.table = Ch.createSheet();
    app.state.easy.text = '';
    app.state.advanced.text = '';
    app.state.free.text = '';
    app.state.markAll = false;
    app.state.at = null;
    app.state.focus = { alt: null, i: 0 };
    if (app.results) app.results.running = false;
    switchView('table');
  };

  app.openHit = function (hit, side) {
    const compiled = app.results && app.results.compiled;
    const payload = {
      bookId: hit.bookId,
      index: hit.index,
      navigateToPositionIfReused: true,
      openInSidePane: !!side,
    };
    if (hit.id != null) payload.id = hit.id;
    if (hit.type) payload.type = hit.type;
    if (compiled && compiled.params && compiled.route !== 'regex') payload.searchQuery = compiled.params.query;
    Host.call('reader.openBook', payload).then(function (ok) {
      if (ok === false) Host.notifyError('הספר לא נמצא.');
    }, function (error) { Host.notifyError(Host.describeError(error)); });
  };

  app.openCurrentInOtzaria = function () {
    const compiled = app.results && app.results.compiled;
    if (compiled && compiled.tab) openTab(compiled.tab, true);
  };

  app.saveCurrentSearch = function () {
    const fromResults = app.state.view === 'results' && app.results;
    let made = null;
    if (!fromResults) {
      made = formEntry();
      if (made.error || Ch.isEmptySheet(made.entry.query)) {
        Host.notifyError(made.error || 'אין שאילתה לשמירה.');
        return Promise.resolve();
      }
    }
    const base = fromResults ? Object.assign({}, app.results.request.built) : made.entry;
    return Dlg.prompt('שמירת חיפוש', 'שם החיפוש', base.syntax.slice(0, 40)).then(function (name) {
      if (!name) return;
      Store.saveSearch(Object.assign({}, base, {
        name,
        scope: JSON.parse(JSON.stringify(app.state.scope)),
        total: fromResults && app.results.total != null ? app.results.total : null,
      }));
      Host.notify('החיפוש נשמר.');
    });
  };

  // ── loading entries (history / saved) into the sheet ───────────────────────

  app.loadEntry = function (entry, opts) {
    if (!entry) return;
    const form = ['easy', 'advanced', 'free'].indexOf(entry.view) !== -1 ? entry.view : 'table';
    if (form === 'table') {
      let query = entry.query;
      if (!query) query = S.parse(entry.syntax || entry.text || '').query;
      if (!query) { Host.notifyError('לא ניתן לטעון את השאילתה הישנה.'); return; }
      app.state.table = Ch.upgradeSheet(query);
    } else {
      app.state[form] = Object.assign({}, app.state[form], entry.easy || {}, { text: entry.text || entry.syntax || '' });
    }
    app.state.form = form;
    app.state.at = null; // a loaded search starts with an empty "בחירה מהירה"
    app.state.focus = { alt: null, i: 0 };
    if (entry.options) app.state.options = Object.assign({}, app.state.options, entry.options);
    if (entry.scope) app.setScope(entry.scope, true);
    switchView('table', { noFocus: !!(opts && opts.run) });
    if (opts && opts.run) app.runSearch();
  };

  // ── dialogs and inserts ────────────────────────────────────────────────────

  app.openDialog = function (name) {
    if (name === 'history') Dialogs.openHistory(app);
    else if (name === 'saved') Dialogs.openSaved(app);
    else if (name === 'families') Dialogs.openFamilies(app);
    else if (name === 'examples') Dialogs.openExamples(app);
    else if (name === 'help') Dialogs.openHelp(app);
    else if (name === 'settings') Dialogs.openSettings(app);
    else if (name === 'niqqud') Dialogs.openNiqqud(app);
    else if (name === 'corpus') Corpus.openCorpus(app);
    else if (name === 'rootForms') Dialogs.openRootForms(app, app.focusedField());
    else if (name === 'foundForms') Dialogs.openFoundForms(app);
    else if (name === 'queryDetails') Dialogs.openQueryDetails(app);
  };

  app.openKeyboard = function (anchor, input) {
    const target = input || app.lastInput;
    Dialogs.openKeyboard(anchor, function () { return input || app.lastInput || target; });
  };

  app.searchOptions = function () {
    if (!optionsPromise) {
      optionsPromise = Host.call('search.getOptions', {}).catch(function () {
        optionsPromise = null;
        return { eras: [] };
      });
    }
    return optionsPromise;
  };

  app.setScope = function (scope, quiet) {
    app.state.scope = Corpus.normalizeScope(JSON.parse(JSON.stringify(scope)));
    app.state.at = null; // corpora chosen here replace the "@" choice
    Store.setPrefs({ scope: app.state.scope });
    // A choice made in the corpus window (corpora or eras) replaces "all the corpora".
    // Without this the eras were ignored: "all corpora" skips the scope in the query.
    if (!quiet && app.state.options.searchAll || (!app.state.scope.all || app.state.scope.eras.length) && app.state.options.searchAll) {
      app.state.options.searchAll = false;
      Store.setPrefs({ options: pickOptions() });
    }
    renderScopeChip();
    if (!quiet) refreshForm();
    schedulePreview();
  };

  function setFocusedText(text, extraFlags) {
    if (app.state.view !== 'table' || app.state.form !== 'table') app.setForm('table');
    const field = app.focusedField();
    field.text = text;
    (extraFlags || []).forEach(function (f) { if (field.flags.indexOf(f) === -1) field.flags.push(f); });
    app.changed('flags');
    currentPage().focusRef(app.state.focus);
  }

  app.insertFamily = function (name) {
    if (app.state.view === 'table' && app.state.form === 'advanced') {
      D.insertAtCaret(views.advanced.input, '<' + name + '> ');
      return;
    }
    setFocusedText(name, ['ה']);
  };

  app.insertExample = function (text) { setFocusedText(text); };

  app.applyNiqqud = function (text, niqqud, taamim, groups) {
    const field = app.focusedField();
    const focus = app.state.focus;
    const extra = groups && groups.length && focus.alt == null ? root.BINiqqudGroups.variants(text, groups) : [];
    field.text = text;
    if (extra.length) {
      // the other vowel choices become alternative words of the same cell
      extra.forEach(function (variant) {
        app.state.table.alts.push({ start: focus.i, span: 1, words: [M.createField(variant, field.flags.slice())] });
      });
      Host.notify('נוספו ' + extra.length + ' מילים חילופיות לפי קבוצות התנועות.');
    } else if (groups && groups.length) {
      Host.notify('קבוצות התנועות פועלות רק במילה הראשית שיש בה תנועה מהקבוצה.');
    }
    [['ניקוד', niqqud], ['טעמים', taamim]].forEach(function (pair) {
      const has = field.flags.indexOf(pair[0]) !== -1;
      if (has !== pair[1]) M.toggleFlag(field, pair[0]);
    });
    app.changed('flags');
  };

  // ── tab restore ────────────────────────────────────────────────────────────

  const scheduleRestore = D.debounce(function () {
    const st = app.state;
    const state = {
      schemaVersion: RESTORE_SCHEMA,
      view: st.view,
      form: st.form,
      layout: st.layout,
      easy: st.easy,
      advanced: st.advanced,
      free: st.free,
      table: st.table,
      focus: st.focus,
      options: st.options,
      results: app.results ? { request: app.results.request, offset: app.results.offset, filter: app.results.filter, era: app.results.era || null, eraBooks: app.results.eraBooks || null } : null,
    };
    Host.call('plugin.setRestoreState', { state }).catch(function () {});
  }, 500);

  function applyRestore(saved) {
    if (!saved || saved.schemaVersion !== RESTORE_SCHEMA) return null;
    const st = app.state;
    st.table = Ch.upgradeSheet(saved.table);
    if (saved.form) st.form = saved.form;
    if (saved.layout) st.layout = saved.layout;
    ['easy', 'advanced', 'free'].forEach(function (form) { if (saved[form]) st[form] = Object.assign(st[form], saved[form]); });
    if (saved.focus && typeof saved.focus.i === 'number') st.focus = saved.focus;
    if (saved.options) st.options = Object.assign(st.options, saved.options);
    if (saved.view === 'results' && saved.results && saved.results.request) return saved.results;
    return null;
  }

  // ── boot ───────────────────────────────────────────────────────────────────

  function applyPrefs() {
    const prefs = Store.data.prefs || {};
    if (prefs.scope) app.state.scope = Corpus.normalizeScope(prefs.scope);
    if (prefs.options) app.state.options = Object.assign(app.state.options, prefs.options);
    if (prefs.order) app.state.order = prefs.order;
    if (FORMS.some(function (f) { return f[0] === prefs.form; })) app.state.form = prefs.form;
    if (prefs.layout === 'grid' || prefs.layout === 'flow') app.state.layout = prefs.layout;
    if (['none', 'range', 'text', 'both'].indexOf(prefs.merge) !== -1) app.state.merge = prefs.merge;
    if ([50, 100, 200, 500, 10000].indexOf(prefs.pageSize) !== -1) app.state.pageSize = prefs.pageSize;
    if (prefs.rootForms && typeof prefs.rootForms === 'object') root.BIRoots.setPrefs(prefs.rootForms);
    root.BIRoots.setCollisions(prefs.collisions);
    root.BIRoots.setLevel(prefs.rootLevel);
    root.BIRoots.setDefaultSource(prefs.rootDefaultSrc);
  }

  // Setting "Enter searches from everywhere": on the search page Enter runs the
  // search also when the focus is on a button and not in a search box.
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || !Store.enterAnywhere() || app.state.view !== 'table') return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
    if (Dlg.isOpen() || document.querySelector('.popover')) return;
    const t = event.target;
    // text boxes and the quick box have an Enter of their own
    if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'checkbox' && t.type !== 'radio'))) return;
    if (t && t.closest && t.closest('.at-box')) return;
    event.preventDefault(); // the focused button is not pressed
    event.stopPropagation();
    if (!event.repeat) app.runSearch();
  }, true);

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || Dlg.isOpen()) return;
    // first the preview of a result and the side panel, only then the running search
    if (app.state.view === 'results' && !document.querySelector('.popover') && views.results.closeViews()) {
      event.preventDefault();
      return;
    }
    if (app.results && app.results.running) {
      app.stopSearch();
    }
  });

  // In the results the up and down keys scroll the results also when the focus
  // is not on a result (there the keys move between the results).
  document.addEventListener('keydown', function (event) {
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || app.state.view !== 'results') return;
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (Dlg.isOpen() || document.querySelector('.popover')) return;
    const t = event.target;
    if (t && t.closest && t.closest('input, select, textarea, .at-box, .context-lines, .results-aside')) return;
    event.preventDefault();
    els.scroller.scrollTop += event.key === 'ArrowDown' ? 80 : -80;
  });

  // ── back to the word after Enter ───────────────────────────────────────────

  let caret = null; // where the cursor was in the last word cell
  document.addEventListener('focusout', function (event) {
    if (event.target && event.target === app.lastInput) {
      caret = { input: event.target, start: event.target.selectionStart, end: event.target.selectionEnd };
    }
  });

  /** The focus returns to the last word cell, at the place the cursor was. */
  app.backToWord = function () {
    if (app.state.view !== 'table' || Dlg.isOpen() || document.querySelector('.popover')) return;
    const last = app.lastInput;
    if (last && last.isConnected) last.focus();
    else currentPage().focusFirst();
    const now = document.activeElement;
    if (caret && now === app.lastInput && caret.start != null) now.setSelectionRange(caret.start, caret.end);
  };

  // Enter that applied a setting (a button, a list, a dialog) leaves the focus
  // elsewhere: it goes back to the words. Text boxes keep their own.
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (app.state.view !== 'table') return;
    setTimeout(function () {
      const now = document.activeElement;
      if (now && (now.tagName === 'TEXTAREA' || (now.tagName === 'INPUT' && now.type !== 'checkbox' && now.type !== 'radio'))) return;
      app.backToWord();
    }, 0);
  }, true);

  let booted = false;
  async function boot(payload) {
    if (booted) return;
    booted = true;
    root.BITheme.applyTheme(payload && payload.theme);
    root.BITheme.guardTabSwipe();
    await Store.load();
    applyPrefs();
    loadEraMemory();
    buildFrame();
    buildViews();
    const restoredResults = applyRestore(payload && payload.restore && payload.restore.state);
    switchView('table');
    // the search is not run when the plugin opens: the sheet is restored, the results are not
    void restoredResults;
  }

  Host.on('plugin.boot', boot);
  Host.on('theme.changed', function (theme) { root.BITheme.applyTheme(theme); });
  Host.on('plugin.suspended', function () { scheduleRestore(); });
  // Another tab of the plugin may have saved searches, groups etc. meanwhile.
  Host.on('plugin.resumed', function () {
    if (!booted) return;
    Store.reload().then(function () { if (views.props) views.props.refresh(); }).catch(function () {});
  });

  root.BIApp = app;
})(window);
