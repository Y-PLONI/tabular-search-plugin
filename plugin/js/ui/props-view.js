/*
 * "מאפייני המרכיב לחיפוש": the properties in groups (buttons with the full name),
 * acting on the focused field or on the chosen cells.
 */
(function (root) {
  'use strict';

  const M = root.BIModel;
  const D = root.BIDom;
  const Dlg = root.BIDialog;
  const Store = root.BIStore;
  const h = D.h;

  function flagTitle(letter) {
    const def = M.FLAGS[letter];
    let title = def.name;
    if (def.note) title += '\n' + def.note;
    return title + '\nקיצור: Alt+' + letter;
  }

  /*
   * The properties in four groups, every one a button with its full name (no
   * letters). 'markAll', 'none' and 'acronyms' are not word properties:
   * 'acronyms' is the search option "כולל ראשי תיבות" (for the whole search).
   */
  const GROUPS = [
    { title: 'דקדוקיים', items: [
      { flag: 'ק', label: 'קידומות' },
      { flag: 'ס', label: 'סיומות' },
      { flag: 'ח', label: 'כתיב מלא/חסר' },
      { flag: 'ש', label: 'שורש' },
      { special: 'rootForms', label: 'צורות השורש' },
      { flag: 'ה', label: 'משפחה' },
      { flag: 'שגיאות כתיב', label: 'שגיאות כתיב' },
    ] },
    { title: 'השלמות', items: [
      { flag: 'ד', label: 'קידומות' },
      { flag: 'מ', label: 'סיומות' },
      { flag: 'ג', label: 'עם/בלי גרשיים' },
      { special: 'acronyms', label: 'כולל ראשי תיבות' },
    ] },
    { title: 'שפה', items: [
      { flag: 'קידומות ארמיות', label: 'קידומות ארמיות' },
      { flag: 'סיומות ארמיות', label: 'תבנית ארמית' },
      { flag: 'א', label: 'תרגום לארמית' },
      { flag: 'ניקוד', label: 'ניקוד' },
      { flag: 'טעמים', label: 'טעמים' },
    ] },
    { title: 'כללי', items: [
      { flag: 'ל', label: 'שלילת המרכיב' },
      { special: 'markAll', label: 'סימון כל הרכיבים' },
      { special: 'none', label: 'ללא אפיון' },
    ] },
  ];

  function itemTitle(item) {
    if (item.special === 'rootForms') return 'חלון צורות השורש: הגזרות ושורשי המשנה של שורש בן 3 אותיות, עם אפשרות לכבות כל אחד';
    if (item.special === 'smartRoot') return 'חיפוש שורש עם סינון לפי משמעות: מסמן "שורש" (כל אפשרויות השורש הרגילות). הלחצן "בדוק קבוצות" נמצא בחלון "צורות השורש". דורש את תוכנת הגשר';
    if (item.special === 'markAll') return 'בוחר את כל המאפיינים (חוץ משורש, משפחה ושלילת המרכיב); לחיצה נוספת מבטלת אותם';
    if (item.special === 'none') return 'ללא אפיון – הסרת כל המאפיינים מהשדה';
    if (item.special === 'acronyms') {
      return 'אוצריא מרחיבה כשהמילה היא ראשי תיבות או הצירוף המלא שלהם (אפשרות "ראשי תיבות"). חל על כל החיפוש.';
    }
    const def = M.FLAGS[item.flag];
    if (def) return flagTitle(item.flag);
    return M.flagLabel(item.flag) + ' (אפשרות של אוצריא)';
  }

  /** The properties "סימון כל הרכיבים" presses. Not: root, family, negation.
   *  Niqqud and te'amim only for a word that is written with them. */
  // Not the grammatical prefixes and suffixes: the general ones already cover them.
  const NOT_IN_ALL = ['ש', 'ה', 'ל', 'ק', 'ס'];
  const NEEDS_SIGNS = { 'ניקוד': /[\u05B0-\u05BC\u05C1\u05C2\u05C7]/, 'טעמים': /[\u0591-\u05AE]/ };
  function allFlags() {
    return GROUPS.reduce(function (list, g) { return list.concat(g.items); }, [])
      .filter(function (item) { return item.flag && NOT_IN_ALL.indexOf(item.flag) === -1; })
      .map(function (item) { return item.flag; });
  }
  function flagsFor(field, flags) {
    const isRoot = M.isRootField(field);
    return flags.filter(function (f) {
      if (isRoot && M.ROOT_NO_EFFECT.indexOf(f) !== -1) return false;
      return !NEEDS_SIGNS[f] || NEEDS_SIGNS[f].test(field.text);
    });
  }
  function hasAll(field, flags) {
    return flagsFor(field, flags).every(function (f) { return field.flags.indexOf(f) !== -1; });
  }

  function createPropsView(app) {
    app.toggleAllFlags = function (flags) {
      const targets = app.flagTargets();
      const on = !(targets.every(function (f) { return hasAll(f, flags); }) && app.state.options.includeAcronyms);
      targets.forEach(function (field) {
        const kept = field.flags.filter(function (f) { return flags.indexOf(f) === -1; });
        field.flags = on ? kept.concat(flagsFor(field, flags)) : kept;
      });
      app.state.options.includeAcronyms = on;
      app.changed('options');
      app.changed('flags');
      if (app.lastInput && document.body.contains(app.lastInput)) app.lastInput.focus();
    };

    const buttons = []; // { item, button }
    const target = h('span', { class: 'card-hint' });

    function press(item) {
      if (item.special === 'markAll') {
        app.toggleAllFlags(allFlags());
      } else if (item.special === 'acronyms') {
        app.state.options.includeAcronyms = !app.state.options.includeAcronyms;
        app.changed('options');
      } else if (item.special === 'rootForms') {
        app.openDialog('rootForms');
      } else if (item.special === 'smartRoot') {
        app.toggleSmartRoot();
      } else if (item.special === 'none') {
        app.toggleFlag('');
      } else {
        app.toggleFlag(item.flag);
      }
    }

    const groupsEl = h('div', { class: 'flag-groups' }, GROUPS.map(function (group) {
      return h('div', { class: 'flag-group', role: 'group', 'aria-label': group.title },
        h('div', { class: 'flag-group-title' }, group.title),
        h('div', { class: 'flag-group-items' }, group.items.map(function (item) {
          const def = item.flag && M.FLAGS[item.flag];
          const approx = (def && def.status === 'approx') || item.special === 'acronyms';
          const button = h('button', {
            type: 'button',
            class: 'flag-btn prop-btn' + (approx ? ' approx' : ''),
            title: itemTitle(item),
            'aria-pressed': item.special === 'none' || item.special === 'rootForms' ? null : 'false',
            onmousedown: function (event) { event.preventDefault(); },
            onclick: function () { press(item); },
          },
          h('span', { class: 'flag-name' }, item.label));
          buttons.push({ item, button });
          return button;
        })));
    }));

    // ── קבוצות מאפיינים: save the properties of the current word, apply a saved set ──
    let presetValue = 'default';
    const presetLabel = h('span', { class: 'preset-label' }, Store.DEFAULT_GROUP);
    const presetSelect = h('button', {
      type: 'button',
      class: 'input preset-select',
      'aria-label': 'קבוצת מאפיינים',
      'aria-haspopup': 'menu',
      title: 'בחירת קבוצת מאפיינים שמורה: מחליפה את המאפיינים של המילה (או של התאים הנבחרים). מחיקת קבוצה: סמל הפח ברשימה',
      onclick: function () { openPresetList(); },
    }, presetLabel, D.icon('chevron'));
    /** The list of the groups: a click on a name applies it, the trash can beside it deletes it. */
    function openPresetList() {
      const list = h('div', { class: 'at-list preset-list', role: 'listbox' });
      let close = function () {};
      function row(label, value, deletable, title) {
        list.appendChild(h('div', { class: 'preset-item' },
          h('button', { type: 'button', class: 'at-item', role: 'option', title: title,
            onclick: function () { close(); applyPreset(value); } }, h('span', null, label)),
          deletable ? h('button', { type: 'button', class: 'icon-btn', title: 'מחיקת הקבוצה "' + label + '"', 'aria-label': 'מחיקת הקבוצה ' + label,
            onclick: function () {
              close();
              if (app.state.presetName === label) app.state.presetName = Store.DEFAULT_GROUP;
              Store.removePropGroup(Number(value));
              fillPresets();
              refresh();
            } }, D.icon('trash')) : null));
      }
      row(Store.DEFAULT_GROUP, 'default', false, '');
      namedGroups().forEach(function (x) { row(x.g.name, String(x.i), true, x.g.flags.map(M.flagLabel).join(', ')); });
      close = Dlg.openPopover(presetSelect, list);
    }
    function applyPreset(value) {
      {
        if (value === 'default') {
          app.state.presetName = Store.DEFAULT_GROUP;
          app.applyFlagSet(Store.defaultFlags());
        } else {
          const preset = Store.data.propGroups[Number(value)];
          if (preset) {
            app.state.presetName = preset.name;
            app.applyFlagSet(preset.flags);
            if (preset.distances) {
              const sheet = app.state.table;
              sheet.gaps = preset.distances.gaps.slice(0, Math.max(0, sheet.words.length - 1));
              while (sheet.gaps.length < sheet.words.length - 1) sheet.gaps.push(0);
              sheet.dirs = preset.distances.dirs.slice(0, Math.max(0, sheet.words.length - 1));
              while (sheet.dirs.length < sheet.words.length - 1) sheet.dirs.push('forward');
              if (preset.distances.proximity) sheet.proximity = JSON.parse(JSON.stringify(preset.distances.proximity));
              app.changed('table');
            }
            if (preset.scope) app.setScope(JSON.parse(JSON.stringify(preset.scope)), true);
          }
        }
        showChosen();
      }
    }
    /** Shows the chosen group; a new search returns to the default group. */
    function showChosen() {
      const chosen = namedGroups().filter(function (x) { return x.g.name === app.state.presetName; })[0];
      presetValue = chosen ? String(chosen.i) : 'default';
      presetLabel.textContent = chosen ? chosen.g.name : Store.DEFAULT_GROUP;
    }
    /** The saved groups, without one that has the name of the built-in group. */
    function namedGroups() {
      return Store.data.propGroups
        .map(function (g, i) { return { g, i }; })
        .filter(function (x) { return x.g.name !== Store.DEFAULT_GROUP; });
    }
    let shownPresets = '';
    function presetSignature() { return JSON.stringify([Store.defaultFlags(), Store.data.propGroups]); }
    function fillPresets() {
      shownPresets = presetSignature();
      showChosen();
    }
    function currentFlags() {
      const field = app.focusedField();
      return field ? field.flags.filter(function (f) { return f !== 'ל'; }) : [];
    }
    const savePreset = D.button('', {
      icon: 'save',
      class: 'secondary tiny-btn',
      title: 'שמירת המאפיינים של המילה הנוכחית כקבוצה בשם',
      onclick: function () {
        const flags = currentFlags();
        const about = flags.length ? flags.map(M.flagLabel).join(', ') : 'ללא מאפיינים';
        const nameInput = h('input', { class: 'input', type: 'text', 'aria-label': 'שם הקבוצה', maxlength: '40' });
        const cbFlags = h('input', { type: 'checkbox', checked: true });
        const cbDist = h('input', { type: 'checkbox' });
        const cbScope = h('input', { type: 'checkbox' });
        Dlg.openDialog({
          title: 'שמירת קבוצת מאפיינים',
          size: 'md',
          initialFocus: nameInput,
          body: h('div', { class: 'dialog-stack' },
            h('label', { class: 'field-label' }, h('span', null, 'שם הקבוצה (בשם "' + Store.DEFAULT_GROUP + '" – שינוי ברירת המחדל)'), nameInput),
            h('span', { class: 'field-caption' }, 'מה לשמור בקבוצה:'),
            h('div', { class: 'check-col' },
              h('label', { class: 'checkbox' }, cbFlags, h('span', null, 'מאפייני המילים (' + about + ')')),
              h('label', { class: 'checkbox' }, cbDist, h('span', null, 'מרחקים וסדר בין המילים')),
              h('label', { class: 'checkbox' }, cbScope, h('span', null, 'מאגרים (הספרים והקטגוריות של החיפוש)')))),
          actions: ['spacer', { label: 'ביטול' }, { label: 'שמירה', variant: 'filled', onclick: function (close) {
            const name = (nameInput.value || '').trim();
            if (!name) return;
            const group = { name, flags: cbFlags.checked ? flags : [] };
            if (cbDist.checked) {
              const sheet = app.state.table;
              group.distances = { gaps: sheet.gaps.slice(), dirs: sheet.dirs.slice(), proximity: sheet.proximity };
            }
            if (cbScope.checked) group.scope = app.state.scope;
            if (name === Store.DEFAULT_GROUP) Store.setDefaultFlags(group.flags);
            else if (!group.flags.length && !group.distances && !group.scope) { root.BIHost.notifyError('לא נבחר מה לשמור (או שלמילה אין מאפיינים).'); return; }
            else Store.savePropGroup(group);
            app.state.presetName = name;
            fillPresets();
            close();
          } }],
        });
      },
    });
    savePreset.setAttribute('aria-label', 'שמור קבוצה');
    const presetRow = h('div', { class: 'preset-row' }, presetSelect, savePreset);
    fillPresets();

    // the "!" explanation of the query (what searches are sent) and the open-in-Otzaria button sit beside the title
    const tipHost = h('span', { class: 'query-tip-host' });
    const flagsCard = h('section', { class: 'card props-card', 'aria-label': 'מאפייני המרכיב לחיפוש' },
      h('div', { class: 'card-title-row' },
        h('h3', { class: 'card-title' }, 'מאפייני המרכיב לחיפוש'), tipHost, target),
      h('div', { class: 'props-grid' }, groupsEl));
    function refresh() {
      if (shownPresets !== presetSignature()) fillPresets();
      else if (document.activeElement !== presetSelect) showChosen();
      const focus = app.state.focus;
      const field = app.focusedField();
      const word = field && M.normalizeWord(field.text);
      const chosen = app.selectedFields();
      const all = function (flag) {
        const list = chosen.length ? chosen : field ? [field] : [];
        return list.length > 0 && list.every(function (f) { return f.flags.indexOf(flag) !== -1; });
      };
      target.textContent = chosen.length
        ? 'חל על: ' + (chosen.length === 1 ? 'תא נבחר אחד' : chosen.length + ' תאים נבחרים')
        : 'חל על: ' + (word || (focus.alt != null ? 'מילה חילופית' : 'מילה ' + (focus.i + 1)));
      buttons.forEach(function (b) {
        const item = b.item;
        if (item.special === 'none') return;
        if (item.special === 'smartRoot') {
          b.button.setAttribute('aria-pressed', String(!!app.state.smartRoot));
          return;
        }
        if (item.special === 'rootForms') {
          b.button.disabled = !(field && M.isRootText(field.text));
          return;
        }
        let on;
        if (item.special === 'markAll') on = !!field && hasAll(field, allFlags()) && !!app.state.options.includeAcronyms;
        else if (item.special === 'acronyms') on = !!app.state.options.includeAcronyms;
        else on = all(item.flag);
        // on a root these change nothing: greyed out
        if (M.ROOT_NO_EFFECT.indexOf(item.flag) !== -1) {
          const list = chosen.length ? chosen : field ? [field] : [];
          b.button.disabled = list.length > 0 && list.every(M.isRootField);
        }
        b.button.setAttribute('aria-pressed', String(on));
      });
    }

    return { el: flagsCard, presets: presetRow, tipHost, refresh };
  }

  /** A checkbox bound to app.state.options[key]. */
  function optionCheck(app, key, label, opts) {
    const o = opts || {};
    const input = h('input', {
      type: 'checkbox',
      disabled: o.disabled,
      onchange: function () {
        app.state.options[key] = input.checked;
        app.changed('options');
      },
    });
    const el = h('label', { class: 'checkbox' + (o.disabled ? ' disabled' : ''), title: o.title },
      input, h('span', null, label));
    return {
      el,
      refresh: function () { input.checked = !o.disabled && !!app.state.options[key]; },
    };
  }

  function searchAllCheck(app) {
    return optionCheck(app, 'searchAll', 'חיפוש בכל המאגרים', {
      title: 'מתעלם מבחירת "המאגרים המשתתפים" ומחפש בכל הספרייה',
    });
  }

  /** "מאפייני החיפוש", the three check boxes of Bar-Ilan. */
  function createSearchPropsCard(app) {
    const checks = [
      searchAllCheck(app),
      optionCheck(app, 'showForms', 'הצג חלון ניהול הצורות', {
        title: 'בסיום החיפוש נפתח חלון עם הצורות שנמצאו, ואפשר להסיר צורות לא רצויות או לשמור אותן כמשפחה',
      }),
      optionCheck(app, 'includeAcronyms', 'כולל ראשי תיבות', {
        title: 'אוצריא מרחיבה כשהמילה היא ראשי תיבות או הצירוף המלא שלהם. חל על כל החיפוש.',
      }),
    ];
    const el = h('section', { class: 'card search-props', 'aria-label': 'מאפייני החיפוש' },
      h('h3', { class: 'card-title' }, 'מאפייני החיפוש'),
      h('div', { class: 'check-row' }, checks.map(function (c) { return c.el; })));
    return { el, refresh: function () { checks.forEach(function (c) { c.refresh(); }); } };
  }

  root.BIPropsView = { createPropsView, createSearchPropsCard, searchAllCheck };
})(window);
