/*
 * Bar-Ilan helper dialogs: שאילתות קודמות, חיפושים שמורים, משפחות,
 * דוגמאות להרחבת מרכיב החיפוש, עזרה, ניקוד, and the Hebrew keyboard.
 */
(function (root) {
  'use strict';

  const M = root.BIModel;
  const D = root.BIDom;
  const Dlg = root.BIDialog;
  const Store = root.BIStore;
  const h = D.h;

  const VIEW_NAMES = { table: '', easy: 'קל', advanced: 'מתקדם', free: 'ניסוח חופשי' };

  function formatDate(at) {
    try {
      return new Date(at).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  /**
   * Keyboard-navigable single-selection list.
   * render(item) -> Node; onActivate(index) on Enter / double-click.
   */
  function createListbox(label, render, onActivate, onSelect) {
    const el = h('div', { class: 'list', role: 'listbox', 'aria-label': label, tabindex: '0' });
    let items = [];
    let indexes = [];
    let selected = -1;

    function set(newItems, newIndexes) {
      items = newItems;
      indexes = newIndexes || newItems.map(function (_, i) { return i; });
      D.clear(el);
      items.forEach(function (item, i) {
        el.appendChild(h('div', {
          class: 'list-row',
          role: 'option',
          'aria-selected': 'false',
          onclick: function () { select(i); },
          ondblclick: function () { select(i); onActivate(indexes[i]); },
        }, render(item)));
      });
      select(items.length ? 0 : -1);
    }

    function select(i) {
      selected = i;
      Array.prototype.forEach.call(el.children, function (row, j) {
        row.setAttribute('aria-selected', String(j === i));
        if (j === i) row.scrollIntoView({ block: 'nearest' });
      });
      if (onSelect) onSelect(selectedIndex());
    }

    function selectedIndex() {
      return selected >= 0 ? indexes[selected] : -1;
    }

    el.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown' && selected < items.length - 1) { event.preventDefault(); select(selected + 1); }
      else if (event.key === 'ArrowUp' && selected > 0) { event.preventDefault(); select(selected - 1); }
      else if (event.key === 'Enter' && selected >= 0) { event.preventDefault(); onActivate(selectedIndex()); }
    });

    return { el, set, selectedIndex };
  }

  // ── שאילתות קודמות ───────────────────────────────────────────────────────

  function openHistory(app) {
    const filter = h('input', { class: 'input', type: 'text', 'aria-label': 'אתר', placeholder: 'סינון' });
    const count = h('span', { class: 'muted' });
    let dlg;
    const list = createListbox('שאילתות קודמות', function (entry) {
      return h('div', { class: 'list-entry' },
        D.syntaxNode(entry.text || entry.syntax),
        h('span', { class: 'muted small' }, [VIEW_NAMES[entry.view], formatDate(entry.at)].filter(Boolean).join(' · ')));
    }, function (index) { choose(index); });

    function fill() {
      const needle = filter.value.trim();
      const all = Store.data.history;
      const indexes = [];
      const items = all.filter(function (entry, i) {
        const ok = !needle || (entry.text || entry.syntax || '').indexOf(needle) !== -1;
        if (ok) indexes.push(i);
        return ok;
      });
      list.set(items, indexes);
      count.textContent = all.length + ' שאילתות ברשימה';
      if (!all.length) list.el.appendChild(h('p', { class: 'muted empty' }, 'אין עדיין שאילתות קודמות.'));
    }

    function choose(index) {
      if (index < 0) return;
      app.loadEntry(Store.data.history[index]);
      dlg.close();
    }

    filter.addEventListener('input', fill);
    filter.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') { event.preventDefault(); list.el.focus(); }
      if (event.key === 'Enter') { event.preventDefault(); choose(list.selectedIndex()); }
    });

    dlg = Dlg.openDialog({
      title: 'בחירת שאילתה קודמת',
      size: 'md',
      initialFocus: filter,
      body: h('div', { class: 'dialog-stack' },
        h('label', { class: 'field-label inline' }, h('span', null, 'אתר:'), filter),
        list.el,
        count),
      actions: [
        { label: 'מחק', icon: 'trash', onclick: function () {
          const i = list.selectedIndex();
          if (i >= 0) { Store.removeHistory(i); fill(); }
        } },
        { label: 'מחק הכל', onclick: function () {
          confirmAction('למחוק את כל השאילתות הקודמות?').then(function (ok) { if (ok) { Store.clearHistory(); fill(); } });
        } },
        'spacer',
        { label: 'ביטול' },
        { label: 'אישור', variant: 'filled', onclick: function () { choose(list.selectedIndex()); } },
      ],
    });
    fill();
  }

  function confirmAction(text) {
    return root.BIHost.call('ui.showConfirm', { title: 'אישור', content: text })
      .then(function (data) { return !!(data && data.confirmed); })
      .catch(function () { return window.confirm(text); });
  }

  // ── חיפושים שמורים ───────────────────────────────────────────────────────

  function openSaved(app) {
    let dlg;
    const list = createListbox('חיפושים שמורים', function (entry) {
      return h('div', { class: 'list-entry grid' },
        h('strong', null, entry.name),
        D.syntaxNode(entry.text || entry.syntax),
        h('span', { class: 'muted small' },
          (entry.total != null ? entry.total.toLocaleString('he-IL') + ' תוצאות · ' : '') + formatDate(entry.at)));
    }, function (index) { load(index); });

    function fill() {
      list.set(Store.data.saved.slice());
      if (!Store.data.saved.length) {
        list.el.appendChild(h('p', { class: 'muted empty' }, 'לא קיימים חיפושים שמורים.'));
      }
    }
    function load(index) {
      if (index < 0) return;
      app.loadEntry(Store.data.saved[index]);
      dlg.close();
    }
    function run(index) {
      if (index < 0) return;
      app.loadEntry(Store.data.saved[index], { run: true });
      dlg.close();
    }

    dlg = Dlg.openDialog({
      title: 'חיפושים שמורים',
      size: 'md',
      body: h('div', { class: 'dialog-stack' },
        list.el,
        h('p', { class: 'muted small' },
          'נשמרות הגדרות החיפוש (המילים, המאפיינים, המרחקים והמאגרים) – לא רשימת התוצאות עצמה. ' +
          '"הצג תוצאות" מריץ את החיפוש מחדש.')),
      actions: [
        { label: 'שמור חיפוש נוכחי', icon: 'save', onclick: function () {
          app.saveCurrentSearch().then(fill);
        } },
        { label: 'מחק', icon: 'trash', onclick: function () {
          const i = list.selectedIndex();
          if (i >= 0) { Store.removeSaved(i); fill(); }
        } },
        { label: 'מחק הכל', onclick: function () {
          confirmAction('למחוק את כל החיפושים השמורים?').then(function (ok) { if (ok) { Store.clearSaved(); fill(); } });
        } },
        'spacer',
        { label: 'ביטול' },
        { label: 'הצג תוצאות', onclick: function () { run(list.selectedIndex()); } },
        { label: 'אישור', variant: 'filled', onclick: function () { load(list.selectedIndex()); } },
      ],
    });
    fill();
  }

  // ── משפחות ──────────────────────────────────────────────────────────────

  function openFamilies(app) {
    const families = JSON.parse(JSON.stringify(Store.data.families || {}));
    let current = Object.keys(families)[0] || null;
    const select = h('select', { class: 'input select', 'aria-label': 'רשימת המשפחות' });
    const wordInput = h('input', { class: 'input', type: 'text', dir: 'rtl', 'aria-label': 'מילה חדשה', placeholder: 'מילה חדשה' });
    const words = createListbox('רשימת המילים במשפחה', function (word) { return h('span', null, word); }, function () {});

    function fill() {
      D.clear(select);
      const names = Object.keys(families).sort();
      names.forEach(function (name) { select.appendChild(h('option', { value: name }, name)); });
      if (current && names.indexOf(current) === -1) current = names[0] || null;
      select.value = current || '';
      select.disabled = !names.length;
      words.set(current ? families[current] : []);
      if (!current) words.el.appendChild(h('p', { class: 'muted empty' }, 'אין משפחות. לחצו "משפחה חדשה".'));
    }

    function addWord() {
      const word = M.normalizeWord(wordInput.value);
      if (!current || !word) return;
      if (M.classifyText(word) !== 'word') {
        root.BIHost.notifyError('מילה אחת בלבד, בלי רווח, מקף או תווים כלליים.');
        return;
      }
      if (families[current].indexOf(word) === -1) families[current].push(word);
      wordInput.value = '';
      fill();
      wordInput.focus();
    }

    select.addEventListener('change', function () { current = select.value; fill(); });
    wordInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); addWord(); }
    });

    function save() {
      Store.setFamilies(families);
      app.changed('families');
    }

    const dlg = Dlg.openDialog({
      title: 'ניהול משפחות מלים',
      size: 'md',
      body: h('div', { class: 'dialog-stack' },
        h('label', { class: 'field-label' }, h('span', null, 'רשימת המשפחות'), select),
        h('div', { class: 'row-tools' },
          D.button('משפחה חדשה', { icon: 'add', onclick: function () {
            Dlg.prompt('משפחה חדשה', 'שם המשפחה', '').then(function (name) {
              const key = name && M.normalizeWord(name);
              if (!key) return;
              if (!families[key]) families[key] = [];
              current = key;
              fill();
              wordInput.focus();
            });
          } }),
          D.button('מחק משפחה', { icon: 'trash', onclick: function () {
            if (current) { delete families[current]; current = null; fill(); }
          } }),
          D.button('מחק הכל', { onclick: function () {
            confirmAction('למחוק את כל המשפחות?').then(function (ok) {
              if (ok) { Object.keys(families).forEach(function (k) { delete families[k]; }); current = null; fill(); }
            });
          } })),
        h('span', { class: 'field-caption' }, 'רשימת המילים במשפחה'),
        words.el,
        h('div', { class: 'row-tools' },
          wordInput,
          D.button('הוסף מילה', { icon: 'add', onclick: addWord }),
          D.button('מחק מילה', { icon: 'trash', onclick: function () {
            const i = words.selectedIndex();
            if (current && i >= 0) { families[current].splice(i, 1); fill(); }
          } })),
        h('p', { class: 'muted small' },
          'בטבלה: הקלידו את שם המשפחה בתא וסמנו "ה" (משפחה, ב"מאפיינים נוספים"). ' +
          'המילים נכנסות כחלופות של אותו תא.')),
      actions: [
        { label: 'שבץ במרכיב', title: 'שומר, וכותב את שם המשפחה בשדה שנבחר בטבלה עם המאפיין ה', onclick: function (close) {
          if (!current) return;
          save();
          close();
          app.insertFamily(current);
        } },
        'spacer',
        { label: 'ביטול' },
        { label: 'אישור', variant: 'filled', onclick: function (close) { save(); close(); } },
      ],
    });
    fill();
    return dlg;
  }

  // ── דוגמאות להרחבת מרכיב החיפוש ──────────────────────────────────────────

  const WILDCARD_EXAMPLES = [
    ['?', 'אות אחת בדיוק', 'מ?ה', 'משה, מטה, מקה…'],
    ['~', 'אות אחת לכל היותר', 'שמ~ר', 'שמר, שמור, שמיר'],
    ['*', 'מספר כלשהו של אותיות', 'תפל*', 'תפלה, תפלין, תפלות…'],
    ['@', 'בתוך (…) – בלי אות', 'אהר(ו/@)ן', 'אהרן, אהרון'],
    ['(א/ב)', 'אחת מהאותיות במקום זה', '(ס/ש)כר', 'סכר, שכר'],
  ];

  function openExamples(app) {
    const rows = WILDCARD_EXAMPLES.map(function (ex) {
      return h('tr', null,
        h('td', null, h('code', null, ex[0])),
        h('td', null, ex[1]),
        h('td', null, h('button', {
          type: 'button',
          class: 'link-btn',
          title: 'הכנסה לשדה שנבחר',
          onclick: function () { app.insertExample(ex[2]); dlg.close(); },
        }, h('code', { dir: 'rtl' }, ex[2]))),
        h('td', { class: 'muted' }, ex[3]));
    });
    const dlg = Dlg.openDialog({
      title: 'דוגמאות להרחבת מרכיב החיפוש',
      size: 'md',
      body: h('div', { class: 'dialog-stack prose' },
        h('table', { class: 'table' },
          h('thead', null, h('tr', null, h('th', null, 'תו'), h('th', null, 'משמעות'), h('th', null, 'דוגמה'), h('th', null, 'מוצא'))),
          h('tbody', null, rows)),
        h('p', null, 'דוגמה מורכבת: ', h('code', { dir: 'rtl' }, '*(ט/ת)(א/ע/י/@)ל(ע/י/@)פ(א/ו)ן*'), ' – כל צורות הכתיב של "טלפון".'),
        h('p', { class: 'notice-text' },
          'שאילתה עם תווים כלליים רצה כביטוי רגולרי ומוצגת כאן, עד ' + root.BIRegexSearch.HIT_LIMIT +
          ' תוצאות, והמאגרים מסוננים בתוסף אחרי החיפוש. אי אפשר לפתוח חיפוש כזה בחיפוש של אוצריא. ' +
          'מאפייני מילה פרט לקידומות ולסיומות אינם חלים.')),
      actions: ['spacer', { label: 'סגירה', variant: 'filled' }],
    });
  }

  // ── הגדרות ───────────────────────────────────────────────────────────────

  const SPEED_OPTIONS = [
    ['progressive', 'הצגת תוצאות ראשונות מיד',
      'תוצאות שכבר נמצאו (קודם כל של הרצף המלא) מוצגות לפני שכל החיפושים הסתיימו, והרשימה מתעדכנת בהמשך.'],
    ['noCount', 'בלי שאלת "כמה תוצאות" נפרדת',
      'מספר התוצאות של כל זוג מתקבל עם 500 השורות הראשונות שלו.'],
    ['earlyStop', 'עצירת ההבאה כשכל השורות נמצאו',
      'לא מובאים עמודים נוספים של זוג אחרי שכל השורות המועמדות כבר נמצאו בו.'],
    ['dedupe', 'בלי לשלוח פעמיים חיפוש זהה',
      'כשכמה צירופים כוללים אותו זוג מילים, הוא נשלח פעם אחת.'],
    ['eraMemory', 'זכירת הדור של כל ספר',
      'במיון לפי סדר הדורות, ספר שנקרא פעם אחת לא נשאל שוב גם אחרי סגירה ופתיחה של התוסף.'],
  ];

  function openSettings(app) {
    const speed = Store.speed();
    const boxes = {};
    const rows = SPEED_OPTIONS.map(function (o) {
      boxes[o[0]] = h('input', { type: 'checkbox', checked: speed[o[0]] });
      return h('div', null,
        h('label', { class: 'checkbox' }, boxes[o[0]], h('span', null, o[1])),
        h('p', { class: 'muted small' }, o[2]));
    });
    const multiBox = h('input', { type: 'checkbox', checked: root.BIStore.multiWindow() });
    const perCategory = D.perCategoryControls();
    const enterBox = h('input', { type: 'checkbox', checked: root.BIStore.enterAnywhere() });
    const pdfBox = h('input', { type: 'checkbox', checked: root.BIStore.showPdf() });
    function setAll(on) { SPEED_OPTIONS.forEach(function (o) { boxes[o[0]].checked = on; }); }
    Dlg.openDialog({
      title: 'הגדרות מתקדמות',
      size: 'md',
      body: h('div', { class: 'dialog-stack' },
        h('span', { class: 'field-caption' }, 'זירוז החיפוש'),
        rows,
        h('div', { class: 'row-tools' },
          D.button('הפעל הכל', { onclick: function () { setAll(true); } }),
          D.button('כבה הכל', { onclick: function () { setAll(false); } }),
          D.button('מחק את זיכרון הדורות', { icon: 'trash', title: 'למשל אחרי עדכון של הספרייה', onclick: function () {
            app.clearEraMemory();
            root.BIHost.notify('זיכרון הדורות נמחק.');
          } })),
        h('span', { class: 'field-caption' }, 'אופן החיפוש'),
        perCategory.el,
        h('span', { class: 'field-caption' }, 'בחירת ספרים'),
        h('div', null,
          h('label', { class: 'checkbox' }, pdfBox, h('span', null, 'הצג ספרי PDF בבחירת הספרים')),
          h('p', { class: 'muted small' }, 'ספר PDF מסומן בסמל נפרד. ל-PDF אין טקסט לחיפוש. ההגדרה חלה גם על "בחירה מהירה" ועל חלון המאגרים.')),
        h('span', { class: 'field-caption' }, 'מקלדת'),
        h('div', null,
          h('label', { class: 'checkbox' }, enterBox, h('span', null, 'Enter מבצע חיפוש גם כשהפוקוס על לחצן')),
          h('p', { class: 'muted small' }, 'בעמוד החיפוש: Enter מבצע חיפוש גם כשהפוקוס לא על תיבות החיפוש, ואינו לוחץ על הלחצן שבפוקוס (לחיצה עליו: מקש הרווח).')),
        h('span', { class: 'field-caption' }, 'חלונות'),
        h('div', null,
          h('label', { class: 'checkbox' }, multiBox, h('span', null, 'אפשר חלונות מרובים של התוסף')),
          h('p', { class: 'muted small' }, 'מוסיף את הפעולה "חלון נוסף" בשורת הפעולות, לפתיחת עוד כרטיסייה של התוסף. דורש אוצריא 0.9.99 ומעלה.')),
        h('p', { class: 'muted small' }, 'השינוי בזירוז חל מהחיפוש הבא.')),
      actions: ['spacer', { label: 'ביטול' }, { label: 'אישור', variant: 'filled', onclick: function (close) {
        const chosen = {};
        SPEED_OPTIONS.forEach(function (o) { chosen[o[0]] = boxes[o[0]].checked; });
        Store.setPerCategory(perCategory.read());
        app.applySettings(chosen, multiBox.checked, enterBox.checked, pdfBox.checked);
        close();
      } }],
    });
  }

  // ── עזרה ─────────────────────────────────────────────────────────────────

  /** The attribution the license of the Tanakh data asks for (CC BY 4.0). */
  function dataCredit() {
    return h('div', { class: 'data-credit muted small' },
      h('p', null, 'נתוני השורשים בתנ"ך: מבוסס על ',
        h('bdi', { dir: 'ltr' }, 'Open Scriptures Hebrew Bible Project'), ' – ',
        h('bdi', { dir: 'ltr' }, 'https://github.com/openscriptures/morphhb'), ' ו-',
        h('bdi', { dir: 'ltr' }, 'https://github.com/openscriptures/HebrewLexicon'), '.'),
      h('p', null, 'רישיון: ', h('bdi', { dir: 'ltr' }, 'CC BY 4.0 – https://creativecommons.org/licenses/by/4.0/'),
        '. נוסח התנ"ך (WLC) הוא נחלת הכלל. שינויים: הוסרו ניקוד וטעמים, והצורות קובצו לפי ערכים, בניין וזמן.'));
  }

  function openHelp() {
    const symbolRows = root.BITableView.SYMBOLS.map(function (s) {
      // Not every property is in M.FLAGS (the Aramaic ones, ניקוד...).
      const def = M.FLAGS[s.flag];
      return h('tr', null,
        h('td', null, root.BITableView.symbolMark(s)),
        h('td', null, M.flagLabel(s.flag)),
        h('td', { class: 'muted' }, (def && def.note) || (s.flag === 'סיומות ארמיות' ? 'מחליפה את האות האחרונה: ה/א, ם/ן. אפשר לבחור יחד עם סיומות.' : '')));
    });
    symbolRows.push(h('tr', null,
      h('td', null, root.BIFlagIcons.icon('acronyms')),
      h('td', null, 'כולל ראשי תיבות'),
      h('td', { class: 'muted' }, 'חל על כל החיפוש.')));
    const regexMax = root.BIRegexSearch.HIT_LIMIT.toLocaleString('en-US');
    function table(headers, rows) {
      return h('table', { class: 'table' },
        h('thead', null, h('tr', null, headers.map(function (t) { return h('th', null, t); }))),
        h('tbody', null, rows.map(function (row) {
          return h('tr', null, row.map(function (cell, i) { return h('td', null, i ? cell : h('strong', null, cell)); }));
        })));
    }
    const searchTypes = table(['סוג החיפוש', 'מתי התוסף משתמש בו', 'מה קורה'], [
      ['חיפוש רגיל',
        'מילה אחת או שתי מילים; וגם שלוש מילים ומעלה כשכולן צמודות ולפי הסדר, כשיש מילה שלולה, או כשבחרו "באותה כותרת".',
        'נשלח חיפוש אחד למנוע של אוצריא.'],
      ['חיפוש זוגות',
        'שלוש מילים ומעלה שאינן כולן צמודות ולפי הסדר (יש מרחק ביניהן, או סדר כלשהו), בלי מילה שלולה. כשיש שורש או תו כללי: הצירוף מפוצל לזוגות (שורש+מילה, מילה+מילה), והחיפוש של הצירוף המלא נשלח רק אם רשימה של זוג נקטעה.',
        'מחפשים זוג אחר זוג (1+2, 2+3 וכן הלאה) ומשאירים רק שורות שנמצאו בכל הזוגות, ואז התוסף בודק את הצירוף המלא. בלי שורש: נשלח בנוסף חיפוש של הצירוף המלא.'],
      ['חיפוש צירופים',
        'כשיש מילים חילופיות שמחליפות כמה מילים.',
        'כל צירוף נבדק בנפרד (כחיפוש רגיל או זוגות), והתוצאות מאוחדות.'],
      ['ביטוי רגולרי (רג\'קס)',
        'כשבמילה יש תווים כלליים (? * ~ @ או סוגריים עם /); כשמחפשים שורש לפי תבנית; ולעיתים כשלמילים חילופיות באותו מקום יש מאפיינים שונים.',
        'נשלחת תבנית אחת. חלק מהמאפיינים אינם חלים בו, וכשזה קורה מופיעה על כך הערה.'],
      ['שורש בתנ"ך לפי צורות',
        'שורש של 3 אותיות הקיים במאגר התנ"ך, כשנבחרו רק ספרי תנ"ך (או שבחרו כך בחלון "צורות השורש").',
        'צורות השורש נשלחות כמילים בחיפוש רגיל, והתוסף מסנן מילים הכתובות אותו דבר אך שייכות לערך אחר. מעל ' + 400 + ' צורות עוברים לתבנית (רג\'קס).'],
      ['בדיקה נוספת בתוסף',
        'שורש; צורות שהוסרו ב"צורות שנמצאו"; מרחקים שונים בסדר כלשהו; מאפיינים שונים לחלופות כשאין אפשרות לרג\'קס.',
        'אוצריא מחזירה שורות, והתוסף בודק כל שורה ומוריד את מה שאינו מתאים.'],
    ]);
    const limits = table(['ההגבלה', 'כמה', 'מה קורה כשעוברים אותה'], [
      ['חיפוש רגיל, וכל חיפוש בתוך זוגות או צירופים', 'עד 10,000 שורות', 'התוצאות מסומנות כחלקיות. כדאי לצמצם את החיפוש או את המאגרים.'],
      ['ביטוי רגולרי', 'עד ' + regexMax + ' שורות', 'שאר השורות לא מוצגות. כדאי לבחור פחות מאגרים או מילה מדויקת יותר.'],
      ['ביטוי רגולרי באוצריא ישנה', 'רק ' + regexMax + ' השורות הראשונות של כל הספרייה', 'סינון המאגרים נעשה אחר כך, ולכן ייתכנו מעט תוצאות או אפס תוצאות בקטגוריה מסוימת.'],
      ['אורך התבנית של רג\'קס', 'עד ' + root.BIRegexSearch.MAX_PATTERN + ' תווים', 'ביטוי ארוך יותר לא יתבצע; יש לקצר אותו.'],
      ['צירופים של מילים חילופיות', 'עד ' + root.BIChain.MAX_PATHS, 'מוצגת הודעה לצמצם את החלופות.'],
    ]);
    Dlg.openDialog({
      title: 'עזרה',
      size: 'lg',
      body: h('div', { class: 'dialog-stack prose' },
        h('p', { class: 'credits' }, 'מבוסס על התוסף המקורי מאת יהל, סנאי ויפל.'),
        h('h4', null, 'מקורות ורישיון'),
        dataCredit(),
        h('h4', null, 'סוגי החיפוש (הסרגל הימני)'),
        h('p', null, 'כמו בבר-אילן: "חיפוש בניסוח חופשי" (מילות התוכן שבשאלה, באותה פסקה; זו אינה הבנת משמעות), "חיפוש קל", "חיפוש טבלאי" ו"חיפוש מתקדם" (שורת תחביר). "המאגרים המשתתפים" פותח את בחירת המקורות.'),
        h('h4', null, 'תצוגת הטבלה'),
        h('p', null, 'ארבעה מרכיבים (ואפשר להוסיף), ובכל מרכיב מילה ושלוש חלופות "או". רווח עובר לשדה הבא (מרכיב אחר מרכיב, שורה אחר שורה), החצים נעים בין השדות, ו-Enter מחפש. ' +
          'Alt+אות מוסיף או מסיר מאפיין, והאות מופיעה ליד השדה. לחיצה על כותרת מרכיב בוחרת את כל הטור, ו-Ctrl+לחיצה בוחרת כמה שדות. ' +
          '"{{ביטוי}}" מוסיף כמה מילים כחלופה אחת, במקום מרכיב אחד או כמה. בכרטיס "מרחקים" קובעים מרחק וכיוון בין כל שני טורים, או טווח, משפט, פסקה ומסמך. ' +
          'כשמסומן "הצג חלון ניהול הצורות", אחרי החיפוש נפתחת רשימת הצורות שנמצאו, ואפשר להסתיר שורות לפי צורה. ' +
          '"תצוגת רצף" (בראש הטבלה) מציגה את אותו חיפוש כשורה של מילים עם מרחק בין כל שתיים. הסעיפים הבאים על תיבת החיפוש, מילים חילופיות ומרחקים מתייחסים אליה.'),
        h('h4', null, 'תיבת החיפוש'),
        h('p', null, 'כל תא מכיל מילה אחת. רווח אחרי מילה עובר לתא הבא (ובסוף השורה פותח תא חדש), ' +
          'רווח באמצע מילה מפצל אותה, Backspace בתא ריק מוחק אותו, ו-Enter מחפש.'),
        h('h4', null, 'מילים חילופיות'),
        h('p', null, 'הלחצן + שמתחת למילה מוסיף מילה חילופית, והלחצן + שמתחת למילה החילופית מוסיף עוד אחת. ' +
          'רווח בתוך התיבה מוסיף בה תא נוסף, והחצים שבצדי התיבה מגדילים אותה כך שתחליף גם מילים סמוכות.'),
        h('h4', null, 'מרחקים'),
        h('p', null, 'מתחת לתיבת החיפוש, על הקו שבין כל שתי מילים, יש תיבת מרחק ומשני צידיה שני משולשים. ' +
          'המשולש השמאלי לחוץ תמיד: המילים לפי הסדר. לחיצה על המשולש הימני מוסיפה גם את הסדר ההפוך, כלומר המילים בכל סדר. ' +
          'במילים החילופיות התיבה מופיעה רק בין מילים שבאותה קבוצה (אותה תיבה חילופית). בין שתי תיבות חילופיות נפרדות המרחק כמו בשורה הראשונה.'),
        h('h4', null, 'סוגי החיפושים'),
        searchTypes,
        h('h4', null, 'הגבלות על מספר התוצאות'),
        limits,
        h('p', null, 'כשב"אופן החיפוש" (ב"הגדרות מתקדמות") קטגוריות נשלחות בנפרד, ההגבלה חלה על כל חלק בנפרד.'),
        h('h4', null, 'סימני המאפיינים'),
        h('p', null, 'בוחרים תא ולוחצים על מאפיין בחלון "מאפייני המרכיב לחיפוש" (המאפיינים מחולקים לקבוצות: דקדוקיים, השלמות, שפה וכללי). ' +
          'הסימנים מופיעים מתחת למילה כסמל אחד (לתצוגה בלבד; להסרת מאפיין לוחצים שוב על הלחצן שלו). "סימון כל הרכיבים" בוחר את כל המאפיינים חוץ משורש, משפחה, שלילת המרכיב וקידומות/סיומות דקדוקיות (הקידומות והסיומות הכלליות כוללות אותן). במילה שסומנה "שורש" אין קידומות וסיומות: הן כלולות בתבנית השורש.'),
        h('h4', null, 'מסך החיפוש'),
        h('p', null, 'לצד הכותרת "מאפייני המרכיב לחיפוש" מופיע סמל "!" כשהחיפוש נשלח בכמה בקשות או כביטוי רגולרי: מעבר עליו מציג אילו חיפושים יישלחו. סמל החץ לצד הסמל פותח את החיפוש באוצריא. הודעות שגיאה על החיפוש מופיעות מתחת לטבלה. "הגדרות מתקדמות" פותח את הגדרות התוסף.'),
        h('h4', null, 'בחירת כמה תאים (כמו באקסל)'),
        h('p', null, 'מעל כל עמודה יש פס צר: כשהעכבר עומד עליו הוא הופך לחץ למטה, ולחיצה בוחרת את כל העמודה (המילה והמילים החילופיות שמתחתיה). ' +
          'בצד ימין של השורה הראשית יש פס צר דומה: העכבר הופך לחץ לכיוון השורה, ולחיצה בוחרת את כל השורה. ' +
          'Ctrl+לחיצה על תא מוסיפה או מסירה אותו מהבחירה; לחיצה על אזור המאפיינים שמתחת למילה בוחרת אותה; "בחר הכל" ו"ביטול הבחירה" (Esc) בשורת הלחצנים. ' +
          'המאפיין שנבחר חל על כל התאים הנבחרים.'),
        h('h4', null, 'שורשים'),
        h('p', null, 'מילה שסומנה "שורש" מחפשת את כל צורותיה, כולל קידומות וסיומות. ' +
          'בחלון "צורות השורש": מקור הצורות (אוטומטי, לפי התנ"ך, לפי תבניות, או מפוצל), רמת הדיוק, כתיב חסר, והאפשרות "בלי שמות עצם" (רק צורות פועל). ' +
          'בחירת בניינים וזמנים (נטיות): בחיפוש לפי התנ"ך מצטמצמות הצורות לאלה שבמאגר מסומנות בבניין ובזמן שנבחרו; בחיפוש לפי תבניות כיבוי גזרה או בניין מוריד את התבניות שלהם. ' +
          'תבנית של בניין אחר שנראית אותו דבר (למשל הפיל) עשויה להישאר כל עוד תבנית אחרת מתאימה לה. ' +
          '"צורות שנמצאו" מראה את המילים שנמצאו ומאפשר להסיר צורה שאינה מתאימה. הקידומות והסיומות האפשריות נקבעות לפי הזמן של התבנית (עבר, בינוני, עתיד, ציווי, שם פועל).'),
        h('h4', null, 'מאפיינים וקבוצות מאפיינים'),
        h('p', null, 'בחלון "מאפייני המרכיב לחיפוש" אפשר לשמור קבוצת מאפיינים בשם, לבחור אותה מהרשימה שבראש החלון (הרשימה בנויה כמו "בחירה מהירה") ולמחוק אותה בסמל הפח. הקבוצה "ברירת מחדל" חלה על מילה חדשה שנכתבה בתא ריק.'),
        h('h4', null, 'ניקוד'),
        h('p', null, 'הלחצן "ניקוד…" מאפשר להקליד מילה מנוקדת, להתאים ניקוד וטעמים, ולבחור קבוצות תנועות שנחשבות שוות.'),
        h('h4', null, 'חיפושים שמורים, שאילתות קודמות ומשפחות'),
        h('p', null, '"שאילתות קודמות" מחזיר חיפוש שבוצע; "חיפושים שמורים" שומר חיפושים בשם; "משפחות" שומר רשימות מילים (למשל כינויים) שאפשר לשבץ במרכיב; "דוגמאות להרחבת מרכיב החיפוש" מציג דוגמאות מוכנות; "חלון נוסף" (אם הופעל בהגדרות) פותח את התוסף בכרטיסייה חדשה.'),
        h('h4', null, 'בחירה מהירה'),
        h('p', null, 'התיבה "בחירה מהירה" בשורה העליונה: מקלידים שם קטגוריה או ספר ובוחרים מהרשימה, וגם @ בתוך תא מעביר אליה. הבחירה מצמצמת את החיפוש לאותה קטגוריה או ספר. Enter מחפש.'),
        h('h4', null, 'תוצאות'),
        h('p', null, 'התוצאות מוצגות לפי ספרים וקטגוריות; "פירוט השאילתה" מציג מה נשלח בפועל למנוע; ספר שאין בו תוצאות מופיע באפור.'),
        h('h4', null, 'מאגרים'),
        h('p', null, 'הלחצן "מאגרים" בשורה העליונה: לחיצה אחת עוברת לכל המאגרים (ולחיצה נוספת חוזרת למאגרים שנבחרו), ' +
          'ושתי לחיצות פותחות את בחירת המאגרים.'),
        h('h4', null, 'טבלת הסימנים'),
        h('table', { class: 'table' }, h('tbody', null, symbolRows))),
      actions: ['spacer', { label: 'סגירה', variant: 'filled' }],
    });
  }

  // ── ניקוד ────────────────────────────────────────────────────────────────

  const NIQQUD = [
    ['ָ', 'קמץ'], ['ַ', 'פתח'], ['ֵ', 'צירה'], ['ֶ', 'סגול'], ['ִ', 'חיריק'],
    ['ֹ', 'חולם'], ['ֻ', 'קובוץ'], ['ְ', 'שווא'], ['ֲ', 'חטף פתח'], ['ֱ', 'חטף סגול'],
    ['ֳ', 'חטף קמץ'], ['ּ', 'דגש / שורוק'], ['ׁ', 'שין ימנית'], ['ׂ', 'שין שמאלית'],
  ];

  function openNiqqud(app) {
    const field = app.focusedField();
    const input = h('input', {
      class: 'input niqqud-input',
      type: 'text',
      dir: 'rtl',
      'aria-label': 'המילה המנוקדת',
      value: field ? field.text : '',
    });
    const optNiqqud = h('input', { type: 'checkbox', checked: !!field && field.flags.indexOf('ניקוד') !== -1 });
    const optTaamim = h('input', { type: 'checkbox', checked: !!field && field.flags.indexOf('טעמים') !== -1 });
    const keys = h('div', { class: 'key-grid' }, NIQQUD.map(function (n) {
      return h('button', {
        type: 'button',
        class: 'key',
        title: n[1],
        'aria-label': n[1],
        onmousedown: function (event) { event.preventDefault(); },
        onclick: function () { D.insertAtCaret(input, n[0]); input.focus(); },
      }, h('span', { class: 'key-glyph' }, '◌' + n[0]), h('span', { class: 'key-name' }, n[1]));
    }));
    // Groups of vowels: a chosen group makes every vowel of the typed word that belongs to it
    // match all the vowels of the group. Done with automatic alternative words (the
    // search of Otzaria has no vowel classes).
    const chosenGroups = new Set();
    const groups = h('div', { class: 'row-tools' }, root.BINiqqudGroups.GROUP_NAMES.map(function (g) {
      const button = D.button(g, {
        title: root.BINiqqudGroups.describe(g),
        onclick: function () {
          if (chosenGroups.has(g)) chosenGroups.delete(g); else chosenGroups.add(g);
          button.setAttribute('aria-pressed', String(chosenGroups.has(g)));
          button.classList.toggle('active', chosenGroups.has(g));
        },
      });
      button.setAttribute('aria-pressed', 'false');
      return button;
    }), D.button('דגש ✓/✗', { disabled: true, title: 'תנאי דגש/מפיק אינם נתמכים באוצריא.' }));

    Dlg.openDialog({
      title: 'ניקוד',
      size: 'md',
      initialFocus: input,
      body: h('div', { class: 'dialog-stack' },
        h('p', null, 'הקלידו את המילה עם הניקוד הרצוי. אוצריא תחפש את הניקוד כפי שהוקלד (במקומות שבהם הספר מנוקד).'),
        h('label', { class: 'field-label' }, h('span', null, 'המלה'), input),
        keys,
        h('div', { class: 'check-col' },
          h('label', { class: 'checkbox' }, optNiqqud, h('span', null, 'התאמת ניקוד')),
          h('label', { class: 'checkbox' }, optTaamim, h('span', null, 'התאמת טעמים'))),
        h('span', { class: 'field-caption' }, 'קבוצות תנועות (נעשה במילים חילופיות אוטומטיות; רק במילה הראשית):'),
        groups),
      actions: ['spacer', { label: 'ביטול' }, { label: 'אישור', variant: 'filled', onclick: function (close) {
        app.applyNiqqud(input.value, optNiqqud.checked, optTaamim.checked, Array.from(chosenGroups));
        close();
      } }],
    });
  }

  // ── מקלדת ────────────────────────────────────────────────────────────────

  const KEY_ROWS = ['קראטוןםפ', 'שדגכעיחלךף', 'זסבהנמצתץ'];

  function openKeyboard(anchor, getTarget) {
    const pad = h('div', { class: 'keyboard', role: 'group', 'aria-label': 'מקלדת עברית' });
    function press(text) {
      const input = getTarget();
      if (!input) return;
      if (text === '\b') {
        const start = input.selectionStart;
        const end = input.selectionEnd;
        if (start === end && start > 0) input.setSelectionRange(start - 1, end);
        D.insertAtCaret(input, '');
      } else D.insertAtCaret(input, text);
    }
    KEY_ROWS.forEach(function (row) {
      pad.appendChild(h('div', { class: 'key-row' }, row.split('').map(function (ch) {
        return h('button', {
          type: 'button',
          class: 'key',
          onmousedown: function (event) { event.preventDefault(); },
          onclick: function () { press(ch); },
        }, ch);
      })));
    });
    pad.appendChild(h('div', { class: 'key-row' },
      ['"', "'", '?', '*'].map(function (ch) {
        return h('button', { type: 'button', class: 'key', onmousedown: function (e) { e.preventDefault(); }, onclick: function () { press(ch); } }, ch);
      }),
      h('button', { type: 'button', class: 'key wide', onmousedown: function (e) { e.preventDefault(); }, onclick: function () { press(' '); } }, 'רווח'),
      h('button', { type: 'button', class: 'key', title: 'מחיקה', 'aria-label': 'מחיקה', onmousedown: function (e) { e.preventDefault(); }, onclick: function () { press('\b'); } }, '⌫')));
    Dlg.openPopover(anchor, pad);
  }


  // ── צורות השורש ──────────────────────────────────────────────────────────

  /**
   * The window of a root (a 3-letter word marked ש): the detected גזרות and
   * their sub-roots (שורשי משנה) with sample forms, each with a checkbox, and
   * כתיב חסר. The choice is kept per root (Store prefs.rootForms).
   */
  function openRootForms(app, field) {
    const Roots = root.BIRoots;
    const letters = Roots.parseRoot(field && field.text);
    if (!letters) {
      root.BIHost.notifyError('צורות השורש: יש להקליד שורש של 3 אותיות.');
      return;
    }
    const key = letters.join('');
    const saved = Roots.prefsOf(letters) || {};
    const offG = (saved.off || []).slice();
    const offS = (saved.offSubs || []).slice();
    const extra = (saved.extra || []).slice(); // gizrot added although the letters do not say so
    let allShown = false;
    const showBox = h('input', { type: 'checkbox', checked: !!saved.show });
    let level = Roots.level();
    const levelSelect = h('select', { class: 'input', onchange: function () { level = Number(levelSelect.value); render(); } },
      [[1, '1 - רחבה (כמו בגרסאות הקודמות): הכי הרבה תוצאות, גם מילים לא שייכות'],
        [2, '2 - לפי בניין וזמן (ברירת המחדל)'],
        [3, '3 - כמו 2, ובנוסף סינון מילים מתחזות (למשל בשבת, מטה)'],
        [4, '4 - כמו 3, ורק בניינים שיש לשורש בתנ"ך']].map(function (o) { return h('option', { value: String(o[0]) }, o[1]); }));
    levelSelect.value = String(level);
    const defBox = h('input', { type: 'checkbox', checked: field.flags.indexOf('ח') !== -1, onchange: render });
    const nounBox = h('input', { type: 'checkbox', checked: field.flags.indexOf('ללא שמות עצם') !== -1, onchange: render });
    const list = h('div', { class: 'root-forms' });
    const summary = h('p', { class: 'muted small' });

    // שורש בתנ"ך: the source of the forms, and the entries of the database.
    const cands = Roots.tanakhCandidates(letters);
    // '' = not chosen for this root: the default of the drop-down
    let src = saved.src || '';
    let fallback = Roots.defaultSource();
    function chosenSrc() { return src || fallback; }
    const SOURCES = [
      ['auto', 'אוטומטי', 'אוטומטי: מאגר התנ"ך כשנבחר לחיפוש רק תנ"ך'],
      ['tanakh', 'לפי תנ"ך', 'שורש בתנ"ך: תמיד לפי מאגר התנ"ך'],
      ['patterns', 'לפי תבניות', 'תבניות: לפי האותיות (מתאים לכל הספרים)'],
      ['split', 'מפוצל: בתנ"ך לפי תנ"ך ובשאר לפי תבניות', 'מפוצל: שני חיפושים במקביל – בתנ"ך לפי מאגר התנ"ך, ובשאר הספרים לפי תבניות'],
    ];
    const defaultSelect = h('select', { class: 'input', onchange: function () { fallback = defaultSelect.value; render(); } },
      SOURCES.map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    defaultSelect.value = fallback;
    // 0.6.2: on opening no entry is chosen (none chosen = the default entries)
    let chosen = [];
    const defaults = cands.filter(function (c) { return c.on; }).map(function (c) { return c.num; });
    let infl = Roots.tanakhInflection(letters); // נטיות: {b: binyanim, t: tenses}
    const inflBox = h('div', { class: 'root-infl' });
    const tanakhOnly = app.tanakhOnly ? app.tanakhOnly() : false;
    const srcBox = h('div', { class: 'root-src' });
    const tanakhList = h('div', { class: 'root-forms' });
    const patternsPart = h('div', { class: 'dialog-stack' });
    const POS = { v: 'פועל', 'n-m': 'שם זכר', 'n-f': 'שם נקבה', n: 'שם', a: 'תואר', 'n-pr-m': 'שם פרטי', 'n-pr-f': 'שם פרטי', 'n-pr-loc': 'שם מקום', 'n-pr': 'שם פרטי', adv: 'תואר הפועל' };
    function usesTanakhNow() {
      const c = chosenSrc();
      return !!(cands.length && (c === 'tanakh' || c === 'split' || (c === 'auto' && tanakhOnly)));
    }
    function usesPatternsNow() { return !usesTanakhNow() || chosenSrc() === 'split'; }
    let dialog = null;
    const FINAL = { 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' };
    function written(r) { return r.slice(0, -1) + (FINAL[r.slice(-1)] || r.slice(-1)); }
    const rootSelect = (function () {
      const Data = self.BITanakhData;
      if (!Data || !Data.heads) return null;
      const keys = Object.keys(Data.heads).filter(function (k) { return k.length === 3; }).sort();
      // the headword(s) of a root with niqqud, as they are written in the database
      function pointed(k) {
        const out = [];
        Data.heads[k].forEach(function (n) {
          const head = Data.info[n] && Data.info[n][0];
          if (head && out.indexOf(head) === -1) out.push(head);
        });
        return out.join(' · ') || written(k);
      }
      const select = h('select', { class: 'input root-select', 'aria-label': 'בחירת שורש מהמאגר', onchange: function () {
        const next = select.value;
        if (!next || next === key) return;
        field.text = written(next);
        app.changed('flags');
        app.changed('table');
        if (dialog) dialog.close();
        openRootForms(app, field);
      } }, keys.map(function (k) { return h('option', { value: k }, pointed(k)); }));
      if (keys.indexOf(key) === -1) select.insertBefore(h('option', { value: key }, written(key) + ' (לא במאגר)'), select.firstChild);
      select.value = key;
      return h('label', { class: 'root-default' }, h('span', null, 'בחירת שורש מתוך מאגר התנ"ך:'), select);
    })();
    function renderSource() {
      D.clear(srcBox);
      if (!cands.length) {
        srcBox.appendChild(h('p', { class: 'muted small' }, Roots.hasTanakh()
          ? 'השורש ' + key + ' לא נמצא במאגר התנ"ך – החיפוש לפי התבניות.'
          : 'מאגר התנ"ך לא נטען – החיפוש לפי התבניות.'));
        if (rootSelect) srcBox.appendChild(rootSelect);
        return;
      }
      srcBox.appendChild(h('strong', null, 'הגדרות החיפוש הנוכחי (לשורש הזה):'));
      SOURCES.forEach(function (o) {
        const radio = h('input', { type: 'radio', name: 'root-src', checked: chosenSrc() === o[0], onchange: function () { src = o[0]; render(); } });
        srcBox.appendChild(h('label', { class: 'radio root-src-row' }, radio,
          h('span', null, o[2] + (o[0] === 'auto' && tanakhOnly ? ' (עכשיו: רק תנ"ך)' : ''))));
      });
      if (rootSelect && usesTanakhNow()) srcBox.appendChild(rootSelect);
    }
    function renderTanakh() {
      D.clear(tanakhList);
      const Data = self.BITanakhData;
      // each entry is a button: a click chooses it or cancels the choice; several can be chosen
      cands.forEach(function (c) {
        const on = chosen.indexOf(c.num) !== -1;
        const sample = (Data.forms[c.num] || '').split(' ').slice(0, 6).join(', ');
        tanakhList.appendChild(h('button', {
          type: 'button',
          class: 'root-entry',
          'aria-pressed': on ? 'true' : 'false',
          onclick: function () {
            const i = chosen.indexOf(c.num);
            if (i === -1) chosen.push(c.num); else chosen.splice(i, 1);
            render();
          },
        },
        h('span', { class: 'root-sub-label' }, c.head),
        h('span', { class: 'muted small' }, (POS[c.pos] || c.pos) + (c.direct ? '' : ' · קשור') + ' · ' + c.count + ' צורות – למשל: ' + sample)));
      });
    }
    // נטיות: binyan and tense buttons, only those that occur in the entries searched
    function renderInfl(lemmas) {
      D.clear(inflBox);
      const there = Roots.tanakhInflections(lemmas);
      if (!there.b.length && !there.t.length) {
        inflBox.appendChild(h('p', { class: 'muted small' }, 'נטיות: אין פעלים בערכים שנבחרו.'));
        return;
      }
      [['b', 'בניין', there.b], ['t', 'זמן / צורה', there.t]].forEach(function (g) {
        const row = h('div', { class: 'root-infl-row' }, h('span', { class: 'root-infl-title' }, g[1] + ':'));
        g[2].forEach(function (x) {
          const on = infl[g[0]].indexOf(x.name) !== -1;
          row.appendChild(h('button', {
            type: 'button',
            class: 'chip root-infl-btn',
            'aria-pressed': on ? 'true' : 'false',
            title: x.count + ' צורות',
            onclick: function () {
              const list = infl[g[0]];
              const i = list.indexOf(x.name);
              if (i === -1) list.push(x.name); else list.splice(i, 1);
              render();
            },
          }, x.name));
        });
        inflBox.appendChild(row);
      });
    }

    function toggle(arr, value, on) {
      const i = arr.indexOf(value);
      if (on && i !== -1) arr.splice(i, 1);
      if (!on && i === -1) arr.push(value);
    }

    function render() {
      // rebuilding the lists must not move the view (a checkbox jumped to the top)
      const body = list.closest('.dialog-body');
      const places = [list, body].map(function (n) { return n ? n.scrollTop : 0; });
      renderAll();
      [list, body].forEach(function (n, i) { if (n) n.scrollTop = places[i]; });
    }

    function renderAll() {
      renderSource();
      const tan = usesTanakhNow();
      const pat = usesPatternsNow();
      tanakhList.hidden = !tan;
      inflBox.hidden = !tan;
      patternsPart.hidden = !pat;
      let tanakhText = '';
      if (tan) {
        renderTanakh();
        const lemmas = chosen.length ? chosen : defaults;
        renderInfl(lemmas);
        const n = Roots.tanakhForms(field.text, lemmas, infl).length;
        const inflOn = infl.b.length || infl.t.length;
        tanakhText = 'ייחפשו ' + n + ' צורות של ' + lemmas.length + ' ערכים מהמאגר' +
          (chosen.length ? '.' : ' (לא נבחר ערך – ברירת המחדל).') +
          (inflOn ? ' נטיות: ' + infl.b.concat(infl.t).join(', ') + ' – רק צורות פועל.' : '') +
          (n ? '' : ' אין צורות בבחירה הזו.') +
          ' כתיב חסר לא נדרש: הצורות הן כפי שהן כתובות בתנ"ך.';
        if (!pat) { summary.textContent = tanakhText; return; }
      }
      D.clear(list);
      const own = Roots.gizrot(letters);
      const others = Object.keys(Roots.GIZRA_NAMES).filter(function (g) { return g !== 'sp' && own.indexOf(g) === -1; });
      const shownKinds = own.concat(others.filter(function (g) { return allShown || extra.indexOf(g) !== -1; }));
      const subs = Roots.subRoots(letters, { defective: defBox.checked, extra: level === 1 ? others : extra, level });
      if (level > 1) { renderCells(subs, tanakhText); return; }
      list.appendChild(h('div', null, D.button(allShown ? 'רק הגזרות של השורש' : 'הצג את כל הגזרות', {
        class: 'secondary tiny-btn',
        title: 'כל הגזרות, כפי שהצורות שלהן נראות באותיות של השורש הזה. אפשר לסמן גזרה כדי לחפש גם לפיה.',
        onclick: function () { allShown = !allShown; render(); },
      })));
      // each גזרה and each pattern is a button, like the entries of the Tanakh database
      shownKinds.forEach(function (g) {
        const added = own.indexOf(g) === -1;
        const gOn = added ? extra.indexOf(g) !== -1 : offG.indexOf(g) === -1;
        const rows = subs.filter(function (sr) { return sr.gizra === g; }).map(function (sr) {
          const on = offS.indexOf(sr.label) === -1;
          return h('button', {
            type: 'button',
            class: 'root-entry root-sub',
            'aria-pressed': gOn && on ? 'true' : 'false',
            disabled: !gOn,
            onclick: function () { toggle(offS, sr.label, !on); render(); },
          },
          h('span', { class: 'root-sub-label' }, sr.label),
          h('span', { class: 'root-sub-form small' }, sr.form),
          h('span', { class: 'muted small' }, sr.examples.length ? 'למשל: ' + sr.examples.join(', ') : ''));
        });
        if (!rows.length) return;
        list.appendChild(h('div', { class: 'root-gizra' },
          h('label', { class: 'checkbox root-gizra-check' },
            h('input', {
              type: 'checkbox',
              checked: gOn,
              onchange: function () {
                if (added) toggle(extra, g, gOn); else toggle(offG, g, !gOn);
                render();
              },
            }),
            h('strong', null, 'גזרת ' + Roots.GIZRA_NAMES[g]),
            added ? h('span', { class: 'muted small' }, 'לא לפי אותיות השורש') : null),
          h('div', { class: 'root-subs' }, rows)));
      });
      // What would be searched with the current choice (same rule as BIRoots.activeSubRoots).
      let active = subs.filter(function (sr) {
        return (own.indexOf(sr.gizra) !== -1 || extra.indexOf(sr.gizra) !== -1) &&
          offG.indexOf(sr.gizra) === -1 && offS.indexOf(sr.label) === -1;
      });
      if (!active.length) active = subs.slice(0, 1);
      const patternsText = 'ייחפשו ' + active.length + ' תבניות: ' + active.map(function (a) { return a.label; }).join(', ') + '.';
      summary.textContent = tanakhText ? 'בתנ"ך: ' + tanakhText + ' בשאר הספרים: ' + patternsText : patternsText;
    }

    // levels 2-4: by בניין, one button for every "בניין - זמן"
    function renderCells(subs, tanakhText) {
      const own = Roots.gizrot(letters);
      const names = own.concat(extra).filter(function (g) { return g !== 'whole'; }).map(function (g) { return Roots.GIZRA_NAMES[g]; });
      list.appendChild(h('p', { class: 'muted small' }, 'גזרות: ' + (names.join(', ') || Roots.GIZRA_NAMES.whole)));
      list.appendChild(h('div', { class: 'root-infl-row' }, h('span', { class: 'root-infl-title' }, 'לחפש גם לפי גזרה:'),
        ['pn', 'py', 'pa', 'ev', 'ey', 'ee'].filter(function (g) { return own.indexOf(g) === -1; }).map(function (g) {
          const on = extra.indexOf(g) !== -1;
          return h('button', { type: 'button', class: 'chip root-infl-btn', 'aria-pressed': on ? 'true' : 'false',
            onclick: function () { toggle(extra, g, on); render(); } }, Roots.GIZRA_NAMES[g]);
        })));
      const labels = [];
      Object.keys(Roots.BINYANIM).forEach(function (bin) {
        const mine = subs.filter(function (sr) { return sr.gizra === bin; });
        if (!mine.length) return;
        const gOn = offG.indexOf(bin) === -1;
        const seen = {};
        const rows = [];
        mine.forEach(function (sr) {
          if (seen[sr.label]) { sr.examples.forEach(function (e) { if (seen[sr.label].indexOf(e) === -1) seen[sr.label].push(e); }); return; }
          seen[sr.label] = sr.examples.slice();
          rows.push(sr);
        });
        list.appendChild(h('div', { class: 'root-gizra' },
          h('label', { class: 'checkbox root-gizra-check' },
            h('input', { type: 'checkbox', checked: gOn, onchange: function () { toggle(offG, bin, !gOn); render(); } }),
            h('strong', null, Roots.BINYANIM[bin])),
          h('div', { class: 'root-subs' }, rows.map(function (sr) {
            const on = offS.indexOf(sr.label) === -1;
            if (gOn && on) labels.push(sr.label);
            return h('button', { type: 'button', class: 'root-entry root-sub', 'aria-pressed': gOn && on ? 'true' : 'false', disabled: !gOn,
              onclick: function () { toggle(offS, sr.label, !on); render(); } },
            h('span', { class: 'root-sub-label' }, sr.label),
            h('span', { class: 'muted small' }, seen[sr.label].length ? 'למשל: ' + seen[sr.label].slice(-2).join(', ') : ''));
          }))));
      });
      const patternsText = 'ייחפשו ' + labels.length + ' תבניות של בניין וזמן.';
      summary.textContent = tanakhText ? 'בתנ"ך: ' + tanakhText + ' בשאר הספרים: ' + patternsText : patternsText;
    }

    // ── words that are not counted as forms of the root ──
    const userAll = JSON.parse(JSON.stringify(Store.data.prefs.collisions || {}));
    const mine = Roots.userWords(key);
    const wordsBox = h('div', { class: 'dialog-stack' });
    const wordInput = h('input', { class: 'input', type: 'text', 'aria-label': 'מילה להוספה', placeholder: 'מילה להוספה',
      onkeydown: function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        addWord();
      } });
    function addWord() {
      const word = String(wordInput.value || '').replace(/[֑-ׇ]/g, '').trim();
      if (!/^[א-ת]+$/.test(word)) {
        root.BIHost.notifyError('יש להקליד מילה אחת, באותיות בלבד.');
        return;
      }
      const at = mine.remove.indexOf(word);
      if (at !== -1) mine.remove.splice(at, 1);
      else if (mine.add.indexOf(word) === -1 && !Roots.builtinWords(key).some(function (b) { return b.word === word; })) mine.add.push(word);
      wordInput.value = '';
      renderWords();
      wordInput.focus();
    }
    function chip(word, note, remove) {
      return h('button', { type: 'button', class: 'root-entry', title: 'מחיקת "' + word + '" מהרשימה', onclick: function () { remove(); renderWords(); } },
        h('span', null, word + ' ✕'), note ? h('span', { class: 'muted small' }, note) : null);
    }
    function renderWords() {
      D.clear(wordsBox);
      const builtin = Roots.builtinWords(key);
      const chips = builtin.filter(function (b) { return mine.remove.indexOf(b.word) === -1; }).map(function (b) {
        return chip(b.word, (b.prefixed ? 'גם עם קידומות' : '') + (b.level > 2 ? ' מרמה ' + b.level : ''), function () { mine.remove.push(b.word); });
      }).concat(mine.add.map(function (word) {
        return chip(word, 'נוספה', function () { mine.add.splice(mine.add.indexOf(word), 1); });
      }));
      wordsBox.appendChild(chips.length ? h('div', { class: 'root-chips' }, chips) : h('p', { class: 'muted small' }, 'אין מילים ברשימה של השורש הזה.'));
      if (mine.remove.length) {
        wordsBox.appendChild(h('p', { class: 'muted small' }, 'נמחקו מרשימת התוסף: ' + mine.remove.join(', ') + ' ',
          h('button', { type: 'button', class: 'link-btn', onclick: function () { mine.remove.length = 0; renderWords(); } }, 'החזרה')));
      }
    }
    const allRoots = Roots.collisionRoots().map(function (k) {
      const u = Roots.userWords(k);
      const words = Roots.builtinWords(k).map(function (b) { return b.word; })
        .filter(function (w) { return u.remove.indexOf(w) === -1; }).concat(u.add);
      return words.length ? h('li', null, h('strong', null, k), ': ' + words.join(', ')) : null;
    });
    const wordsPart = h('details', { class: 'root-words' },
      h('summary', null, 'מילים שלא ייחשבו כצורות של השורש (צפייה, הוספה ומחיקה)'),
      h('p', { class: 'muted small' }, 'מילים שנראות כמו צורה של השורש ובדרך כלל הן מילה אחרת. שורה שבה יש רק אחת מהן לא תוצג. לחיצה על מילה מוחקת אותה מהרשימה. לא חל על חיפוש לפי מאגר התנ"ך.'),
      wordsBox,
      h('div', { class: 'root-default' }, wordInput, D.button('הוספה', { class: 'secondary tiny-btn', onclick: addWord })),
      h('details', null, h('summary', null, 'הרשימות של כל השורשים'), h('ul', { class: 'small' }, allRoots)));
    renderWords();

    function save(off, offSubs) {
      if (mine.add.length || mine.remove.length) userAll[key] = { add: mine.add.slice(), remove: mine.remove.slice() };
      else delete userAll[key];
      Roots.setCollisions(userAll);
      const map = Object.assign({}, Store.data.prefs.rootForms || {});
      const keep = map[key] && map[key].exclude && map[key].exclude.length ? { exclude: map[key].exclude.slice() } : {};
      if (src && src !== fallback) keep.src = src;
      const same = chosen.length === defaults.length && chosen.every(function (n) { return defaults.indexOf(n) !== -1; });
      if (cands.length && chosen.length && !same) keep.lemmas = chosen.slice();
      if (cands.length && (infl.b.length || infl.t.length)) keep.infl = { b: infl.b.slice(), t: infl.t.slice() };
      if (extra.length) keep.extra = extra.slice();
      if (showBox.checked) keep.show = true;
      if (off.length || offSubs.length || keep.exclude || keep.src || keep.lemmas || keep.infl || keep.extra || keep.show) map[key] = Object.assign(keep, { off: off.slice(), offSubs: offSubs.slice() });
      else delete map[key];
      Store.setPrefs({ rootForms: map, rootDefaultSrc: fallback, rootLevel: level, collisions: userAll });
      Roots.setLevel(level);
      Roots.setPrefs(map);
      Roots.setDefaultSource(fallback);
      if (field.flags.indexOf('ש') === -1) M.applyFlag([field], 'ש');
      const hasDef = field.flags.indexOf('ח') !== -1;
      if (defBox.checked !== hasDef) M.applyFlag([field], 'ח');
      if (nounBox.checked !== (field.flags.indexOf('ללא שמות עצם') !== -1)) M.applyFlag([field], 'ללא שמות עצם');
      app.changed('flags');
    }

    patternsPart.appendChild(h('label', { class: 'checkbox' }, nounBox, h('span', null, 'בלי שמות עצם – רק צורות פועל (עבר, עתיד, ציווי); בלי בינוני, פעול, שם פועל ושמות עצם. מצמצם את החיפוש')));
    patternsPart.appendChild(h('label', { class: 'checkbox' }, defBox, h('span', null, 'כולל כתיב חסר (כמו לסמן ח) – מוסיף צורות כמו ויפל, אבל גם מילים זרות')));
    patternsPart.appendChild(list);
    render();
    dialog = Dlg.openDialog({
      title: 'צורות השורש ' + key,
      size: 'md',
      className: 'root-dialog',
      body: h('div', { class: 'dialog-stack' },
        h('p', { class: 'muted small' },
          'הגזרות זוהו לפי האותיות. כל שורה היא תבנית – קבוצת צורות שנחפשת יחד, לפי בניין וזמן (ברמה 1: לפי האותיות שחייבות להיות במילה). ' +
          'אפשר לכבות בניין או תבנית שמביאים מילים לא שייכות. הבחירה נשמרת לשורש הזה. ' +
          'בתנ"ך אפשר לחפש לפי מאגר הצורות של Open Scriptures (מילון סטרונג): לוחצים על הערכים שרוצים (אפשר כמה), ' +
          'ואפשר לבחור נטיות – בניין וזמן – כדי לחפש רק צורות פועל מסוימות.'),
        h('label', { class: 'root-default' },
          h('span', null, 'איזה חיפוש יבוצע כשרק מסמנים "שורש" (לכל השורשים):'), defaultSelect),
        h('label', { class: 'root-default' }, h('span', null, 'רמת דיוק (לכל השורשים):'), levelSelect),
        srcBox,
        tanakhList,
        inflBox,
        h('div', { class: 'root-patterns' }, patternsPart),
        wordsPart,
        h('label', { class: 'checkbox' }, showBox, h('span', null, 'הצג בכל תוצאה לאיזו גזרה ולאיזו תבנית שייכת המילה שנמצאה')),
        summary,
        cands.length ? dataCredit() : null),
      actions: [
        { label: 'ברירת מחדל', onclick: function () {
          offG.length = 0; offS.length = 0; extra.length = 0; showBox.checked = false; src = '';
          level = 2; levelSelect.value = '2';
          nounBox.checked = false;
          chosen = []; infl = { b: [], t: [] };
          render();
        } },
        'spacer',
        { label: 'ביטול' },
        { label: 'אישור', variant: 'filled', onclick: function (close) {
          if (usesTanakhNow() && !Roots.tanakhForms(field.text, chosen.length ? chosen : defaults, infl).length) {
            root.BIHost.notifyError('צורות השורש: אין צורות בבחירה הזו. יש לבטל חלק מהנטיות או לבחור ערכים אחרים.');
            return;
          }
          save(offG, offS); close();
        } },
      ],
    });
  }

  // ── צורות שנמצאו ─────────────────────────────────────────────────────────

  /**
   * All the forms of the root(s) that came out of the search, grouped by
   * sub-root (שורש משנה), with a count of lines; checking a form removes it
   * (Store prefs.rootForms[root].exclude). Without niqqud the binyan of a
   * word cannot be told for sure, so the grouping is by sub-root.
   */
  function openFoundForms(app) {
    const Roots = root.BIRoots;
    const V = root.BIVerify;
    const fields = app.resultRoots ? app.resultRoots() : [];
    if (!fields.length) {
      root.BIHost.notifyError('צורות שנמצאו: אין בחיפוש הזה שורש (מילה של 3 אותיות עם סימון שורש).');
      return;
    }
    const source = app.foundHits();
    const excludes = {}; // root key -> [forms]
    const offPatterns = {}; // root key -> [pattern labels turned off]
    const offEntries = {}; // root key -> [Tanakh entries chosen]
    const restorers = [];
    const body = h('div', { class: 'dialog-stack' });
    body.appendChild(h('p', { class: 'muted small' },
      'כל המילים בתוצאות שמתאימות לשורש, לפי תבניות (בלי ניקוד אי אפשר לקבוע בוודאות את הבניין). ' +
      'לוחצים על צורה אחת או כמה (הכתב נהיה אדום) ולוחצים "אישור": שורות שבהן המילה היא רק צורה שהוסרה לא יוצגו. לחיצה נוספת מבטלת. ' +
      (source.all ? 'נספרו כל ' + source.hits.length + ' השורות שנמצאו.' : 'נספרו רק ' + source.hits.length + ' השורות שבעמוד הזה.')));

    fields.forEach(function (field) {
      const letters = Roots.parseRoot(field.text);
      const key = letters.join('');
      const opts = Roots.optsOf(field.flags);
      const removed = Roots.excludedForms(field.text);
      excludes[key] = removed.slice();
      // all sub-roots, so that removed forms are still recognised
      const whole = new RegExp('^(?:' + Roots.exactPattern(field.text, opts) + ')$');
      const counts = {};
      source.hits.forEach(function (hit) {
        const inLine = {};
        V.tokenize(hit.text).forEach(function (t) {
          const w = V.stripQuotes(t.word);
          if (w !== t.word) return; // inside an acronym
          if (!whole.test(w) || inLine[w]) return;
          inLine[w] = true;
          counts[w] = (counts[w] || 0) + 1;
        });
      });
      removed.forEach(function (w) { if (!(w in counts)) counts[w] = 0; });
      const groups = {};
      const order = [];
      Object.keys(counts).forEach(function (w) {
        const label = Roots.classify(w, field.text, opts) || 'אחר';
        if (!groups[label]) { groups[label] = []; order.push(label); }
        groups[label].push(w);
      });
      const rank = Roots.activeSubRoots(letters, opts).map(function (sr) { return sr.label; });
      order.sort(function (x, y) {
        const rx = rank.indexOf(x) === -1 ? 99 : rank.indexOf(x);
        const ry = rank.indexOf(y) === -1 ? 99 : rank.indexOf(y);
        return rx - ry;
      });
      const section = h('div', { class: 'found-root' }, h('h3', { class: 'card-title' }, 'שורש ' + key + ' – ' + Object.keys(counts).length + ' צורות'));
      if (!order.length) section.appendChild(h('p', { class: 'muted small' }, 'לא נמצאו צורות בשורות האלה.'));
      order.forEach(function (label) {
        const words = groups[label].sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, 'he'); });
        const total = words.reduce(function (n, w) { return n + counts[w]; }, 0);
        const chips = words.map(function (w) {
          const isOff = removed.indexOf(w) !== -1;
          const chip = h('button', {
            type: 'button',
            class: 'found-form' + (isOff ? ' removed' : ''),
            'aria-pressed': isOff ? 'true' : 'false',
            title: counts[w] + ' שורות. לחיצה מסמנת להסרה (אדום) או מבטלת את הסימון.',
            onclick: function () {
              const list = excludes[key];
              const i = list.indexOf(w);
              if (i === -1) list.push(w); else list.splice(i, 1);
              const off = i === -1;
              chip.classList.toggle('removed', off);
              chip.setAttribute('aria-pressed', off ? 'true' : 'false');
            },
          }, h('span', { class: 'found-word' }, w), h('span', { class: 'muted small' }, String(counts[w])));
          return chip;
        });
        section.appendChild(h('div', { class: 'found-group' },
          h('div', { class: 'found-group-title' }, h('strong', null, label === 'אחר' ? 'אחר' : (Roots.usesTanakh(field.text) ? 'ערך ' : 'תבנית ') + label),
            h('span', { class: 'muted small' }, ' · ' + words.length + ' צורות, ' + total + ' שורות')),
          h('div', { class: 'found-forms' }, chips)));
      });
      section.appendChild(patternsSection(field, letters, key, opts, Object.keys(counts)));
      body.appendChild(section);
    });

    /** The chosen patterns (or Tanakh entries) of the root, each can be turned off. */
    function patternsSection(field, letters, key, opts, words) {
      const box = h('details', { class: 'found-patterns' });
      const rowsBox = h('div', { class: 'root-subs' });
      const removedBox = h('div', { class: 'found-removed', 'aria-live': 'polite' });
      const usesEntries = Roots.usesTanakh(field.text);
      let rows;
      let off;
      let removedOf;
      if (usesEntries) {
        const Data = self.BITanakhData;
        const chosen = Roots.tanakhLemmas(letters);
        rows = Roots.tanakhCandidates(letters).filter(function (c) { return c.on || chosen.indexOf(c.num) !== -1; }).map(function (c) {
          const forms = ' ' + Data.forms[c.num] + ' ';
          return { id: c.num, label: c.head, examples: [], words: words.filter(function (w) { return forms.indexOf(' ' + w + ' ') !== -1; }) };
        });
        off = rows.filter(function (r) { return chosen.indexOf(r.id) === -1; }).map(function (r) { return r.id; });
        removedOf = function () {
          return words.filter(function (w) {
            const at = rows.filter(function (r) { return r.words.indexOf(w) !== -1; });
            return at.length && at.every(function (r) { return off.indexOf(r.id) !== -1; });
          });
        };
        offEntries[key] = { rows: rows, off: off };
      } else {
        rows = Roots.patternReport(field.text, opts, words);
        rows.forEach(function (r) { r.id = r.label; });
        off = rows.filter(function (r) { return !r.on; }).map(function (r) { return r.id; });
        removedOf = function () { return Roots.removedByPatterns(rows, off); };
        offPatterns[key] = { rows: rows, off: off };
      }
      const name = usesEntries ? 'ערכים' : 'תבניות';
      const title = h('summary', null);
      box.appendChild(title);
      box.appendChild(h('p', { class: 'muted small' },
        'לחיצה על ' + (usesEntries ? 'ערך' : 'תבנית') + ' מכבה או מדליקה. למטה מוצגות המילים מהתוצאות שיוסרו (מילה שמתאימה גם לתבנית דלוקה נשארת). נשמר ב"אישור".'));
      box.appendChild(removedBox);
      box.appendChild(rowsBox);
      function render() {
        D.clear(rowsBox);
        rows.forEach(function (r) {
          const on = off.indexOf(r.id) === -1;
          const about = r.words.length ? (r.words.length === 1 ? 'מילה אחת' : r.words.length + ' מילים') + ' בתוצאות: ' + r.words.slice(0, 12).join(', ') + (r.words.length > 12 ? ', …' : '')
            : (r.examples.length ? 'אין בתוצאות. למשל: ' + r.examples.slice(-2).join(', ') : 'אין בתוצאות');
          rowsBox.appendChild(h('button', { type: 'button', class: 'root-entry', 'aria-pressed': on ? 'true' : 'false',
            onclick: function () {
              const i = off.indexOf(r.id);
              if (i !== -1) off.splice(i, 1);
              else if (off.length + 1 >= rows.length) { root.BIHost.notifyError('חייבת להישאר לפחות אפשרות אחת דלוקה.'); return; }
              else off.push(r.id);
              render();
            } },
          h('span', { class: 'root-sub-label' }, r.label),
          h('span', { class: 'muted small' }, about)));
        });
        const gone = removedOf().sort(function (a, b) { return a.localeCompare(b, 'he'); });
        title.textContent = name + ' של השורש (' + rows.length + ', דלוקות ' + (rows.length - off.length) + ')';
        D.clear(removedBox);
        if (off.length) {
          removedBox.appendChild(h('p', { class: 'found-removed-list' },
            gone.length ? 'מילים שיוסרו (' + gone.length + '): ' + gone.join(', ') : 'אף מילה מהתוצאות האלה לא תוסר.'));
        }
      }
      restorers.push(function () { off.length = 0; });
      render();
      return box;
    }

    function save() {
      const map = Object.assign({}, Store.data.prefs.rootForms || {});
      Object.keys(excludes).forEach(function (key) {
        const entry = Object.assign({}, map[key] || {});
        if (excludes[key].length) entry.exclude = excludes[key].slice();
        else delete entry.exclude;
        const patterns = offPatterns[key];
        if (patterns) {
          // patterns of other sources or levels that are not listed here stay as they were
          const listed = patterns.rows.map(function (r) { return r.id; });
          entry.off = entry.off || [];
          entry.offSubs = (entry.offSubs || []).filter(function (x) { return listed.indexOf(x) === -1; }).concat(patterns.off);
        }
        const entries = offEntries[key];
        if (entries) {
          const on = entries.rows.map(function (r) { return r.id; }).filter(function (id) { return entries.off.indexOf(id) === -1; });
          const usual = Roots.tanakhCandidates(Roots.parseRoot(key)).filter(function (c) { return c.on; }).map(function (c) { return c.num; });
          if (on.length === usual.length && on.every(function (id) { return usual.indexOf(id) !== -1; })) delete entry.lemmas;
          else entry.lemmas = on;
        }
        const empty = !(entry.off && entry.off.length) && !(entry.offSubs && entry.offSubs.length) && !entry.exclude &&
          !entry.src && !entry.lemmas && !entry.infl && !entry.extra && !entry.show;
        if (empty) delete map[key];
        else map[key] = entry;
      });
      Store.setPrefs({ rootForms: map });
      Roots.setPrefs(map);
      app.refreshResults();
    }

    Dlg.openDialog({
      title: 'צורות שנמצאו',
      size: 'md',
      body,
      actions: [
        { label: 'החזר הכל', onclick: function (close) {
          Object.keys(excludes).forEach(function (k) { excludes[k].length = 0; });
          restorers.forEach(function (fn) { fn(); });
          save(); close();
        } },
        'spacer',
        { label: 'ביטול' },
        { label: 'אישור (הסרת המסומנות)', variant: 'filled', onclick: function (close) { save(); close(); } },
      ],
    });
  }

  // ── פירוט השאילתה ────────────────────────────────────────────────────

  /** The explanations of the search and its execution: the steps and what was sent. */
  function openQueryDetails(app) {
    const res = app.results;
    if (!res) return;
    const Steps = root.BISteps;
    const warnings = res.warnings || [];
    const sections = Steps.describe(res.log);
    const body = h('div', { class: 'dialog-stack query-details' });
    body.appendChild(h('p', null, h('strong', null, 'השאילתה: '), h('bdi', null, (res.request && res.request.syntax) || '')));
    if (warnings.length) body.appendChild(h('ul', { class: 'small' }, warnings.map(function (w) { return h('li', null, w.text); })));
    if (res.running) body.appendChild(h('p', { class: 'warn-text' }, 'החיפוש עדיין רץ: הפירוט נכון לרגע הפתיחה.'));
    if (!sections.length) body.appendChild(h('p', { class: 'muted' }, 'אין עדיין פירוט ביצוע לחיפוש הזה.'));
    sections.forEach(function (s) {
      body.appendChild(h('h3', { class: 'card-title' }, s.title));
      s.blocks.forEach(function (b) {
        body.appendChild(h('div', { class: 'step-block' },
          h('div', { class: 'step-head' }, b.head),
          b.lines.map(function (l) { return h('div', { class: 'step-line small', dir: 'auto' }, l); })));
      });
    });
    const text = 'השאילתה: ' + ((res.request && res.request.syntax) || '') + '\n' +
      warnings.map(function (w) { return '- ' + w.text; }).join('\n') + '\n\n' + Steps.toText(sections);
    Dlg.openDialog({
      title: 'פירוט השאילתה',
      size: 'lg',
      body,
      actions: [
        { label: 'העתקה', onclick: function () {
          const area = document.createElement('textarea');
          area.value = text;
          document.body.appendChild(area);
          area.select();
          let ok = false;
          try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
          area.remove();
          if (ok) root.BIHost.notify('הפירוט הועתק.');
          else root.BIHost.notifyError('ההעתקה נכשלה.');
        } },
        'spacer',
        { label: 'סגירה', variant: 'filled' },
      ],
    });
  }

  root.BIDialogs = { openQueryDetails, openFoundForms, openRootForms, openHistory, openSaved, openFamilies, openExamples, openHelp, openSettings, openNiqqud, openKeyboard, createListbox, confirmAction, VIEW_NAMES };
})(window);
