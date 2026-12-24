/*
 * Results: header with count and actions, "results by book" side list
 * (from includeBookCounts, i.e. the whole result set), hit list with
 * highlighted context, paging.
 */
(function (root) {
  'use strict';

  const HIT_CLICKS = [
    ['open', 'פתיחה באוצריא'],
    ['panel', 'פתיחה בחלונית צד'],
    ['preview', 'תצוגה מקדימה'],
    ['none', 'אל תעשה דבר'],
  ];

  /** A small circle (not a button) whose explanation shows while the mouse is on it. */
  function hoverTip(glyph, label, cls) {
    const h = window.BIDom.h;
    const body = h('span', { class: 'hover-tip-body', role: 'tooltip' });
    const el = h('span', { class: 'hover-tip ' + cls, tabindex: '0', 'aria-label': label }, glyph, body);
    function place() {
      const at = el.getBoundingClientRect();
      body.style.left = '0px';
      body.style.top = '0px';
      const w = body.offsetWidth;
      const tall = body.offsetHeight;
      body.style.left = Math.max(8, Math.min(at.left + at.width / 2 - w / 2, window.innerWidth - w - 8)) + 'px';
      const below = at.bottom;
      body.style.top = (below + tall > window.innerHeight && at.top - tall > 0 ? at.top - tall : below) + 'px';
    }
    el.addEventListener('mouseenter', place);
    el.addEventListener('focus', place);
    return { el, body };
  }


  const D = root.BIDom;
  const L = root.BILibrary;
  const Host = root.BIHost;
  const NT = root.BINiqqudText;
  const h = D.h;

  const MAX_LINE_WORDS = 60; // a long line is shown around the first highlighted word
  const CONTEXT_STEP = 4;    // lines added before / after in the context view
  const READ_PARALLEL = 3;

  /**
   * Lines read from the books (with their niqqud) by reader.getSectionTextMap,
   * a few at a time, kept for the session. null = the line could not be read
   * (out of the book, a PDF, no permission).
   */
  function createLineReader() {
    const cache = new Map();
    let queue = [];
    let active = 0;
    function key(hit, index) {
      return (hit.bookUid || '') + '|' + hit.bookId + '|' + (hit.type || 'text') + '|' + index;
    }
    function pump() {
      while (active < READ_PARALLEL && queue.length) {
        const job = queue.shift();
        active++;
        const payload = { bookId: String(job.hit.bookId), sectionIndex: job.index, layer: 'rendered', limit: 1 };
        if (job.hit.bookUid) payload.bookUid = job.hit.bookUid;
        Host.call('reader.getSectionTextMap', payload).then(function (data) {
          const text = data && (typeof data.renderedText === 'string' ? data.renderedText : data.sourceText);
          job.resolve(typeof text === 'string' ? text : null);
        }, function () {
          cache.delete(job.key);
          job.resolve(null);
        }).then(function () { active--; pump(); });
      }
    }
    function read(hit, index) {
      if (index < 0 || hit.bookId == null) return Promise.resolve(null);
      const k = key(hit, index);
      if (cache.has(k)) return cache.get(k);
      const promise = new Promise(function (resolve) { queue.push({ hit, index, key: k, resolve }); });
      cache.set(k, promise);
      pump();
      return promise;
    }
    /** Drops the reads that did not start (a new page or search). */
    function cancelPending() {
      queue.forEach(function (job) { cache.delete(job.key); job.resolve(null); });
      queue = [];
    }
    return { read, cancelPending };
  }

  function readable(hit) {
    return hit && !hit.error && hit.bookId != null && hit.index != null &&
      (hit.type || 'text') === 'text' && (hit.textStatus || 'ok') === 'ok';
  }

  /** Puts the line into `el`, with the words of `marks` highlighted. */
  function renderLine(el, line, marks, maxWords) {
    const seg = NT.segments(line, marks, maxWords);
    D.clear(el);
    if (seg.cutStart) el.appendChild(h('span', { class: 'muted' }, '… '));
    seg.parts.forEach(function (part) {
      el.appendChild(part.mark ? h('mark', null, part.text) : document.createTextNode(part.text));
    });
    if (seg.cutEnd) el.appendChild(h('span', { class: 'muted' }, ' …'));
  }

  const ORDERS = [
    { value: 'catalogue', label: 'סדר הספרייה' },
    { value: 'relevance', label: 'רלוונטיות' },
    { value: 'generation', label: 'סדר הדורות' },
  ];
  const MERGES = [
    { value: 'none', label: 'ללא איחוד' },
    { value: 'range', label: 'איחוד לפי טווח' },
    { value: 'text', label: 'איחוד טקסט זהה' },
    { value: 'both', label: 'טווח וטקסט זהה' },
  ];
  const PAGE_SIZES = [50, 100, 200, 500, 10000]; // 10000 = "all" (the most the engine lets one search reach)
  const MAX_WINDOW = 10000;

  function createResultsView(app) {
    const status = h('div', { class: 'results-status', role: 'status', 'aria-live': 'polite' });
    const queryLine = h('div', { class: 'results-query' });
    const filterChip = h('div', { class: 'results-filter' });
    const list = h('div', { class: 'hit-list', role: 'list' });
    const balloon = h('div', { class: 'results-balloon', role: 'status', 'aria-live': 'polite', hidden: true });
    const books = h('div', { class: 'book-list' });
    const pager = h('nav', { class: 'pager', 'aria-label': 'דפדוף בתוצאות' });

    const orderSelect = h('select', {
      class: 'input select',
      'aria-label': 'מיון',
      title: 'מיון התוצאות',
      onchange: function () { app.setResultsPrefs({ order: orderSelect.value }); },
    }, ORDERS.map(function (o) { return h('option', { value: o.value }, o.label); }));
    const sizeSelect = h('select', {
      class: 'input select',
      'aria-label': 'תוצאות בעמוד',
      title: 'תוצאות בעמוד',
      onchange: function () { app.setResultsPrefs({ pageSize: parseInt(sizeSelect.value, 10) }); },
    }, PAGE_SIZES.map(function (n) { return h('option', { value: String(n) }, n >= 10000 ? 'כל התוצאות' : n + ' בעמוד'); }));

    const mergeSelect = h('select', {
      class: 'input select',
      'aria-label': 'איחוד תוצאות',
      title: 'איחוד תוצאות: לפי טווח (שורות סמוכות באותו ספר), לפי טקסט זהה, או שניהם. איחוד דורש טעינת כל התוצאות לתוסף.',
      onchange: function () { app.setResultsPrefs({ merge: mergeSelect.value }); },
    }, MERGES.map(function (o) { return h('option', { value: o.value }, o.label); }));

    const eraSelect = h('select', {
      class: 'input select',
      'aria-label': 'סינון לפי דור',
      title: 'הצגת תוצאות מדור אחד בלבד',
      onchange: function () {
        app.setResultsEra(eraSelect.value || null).then(function (ok) {
          if (!ok) eraSelect.value = (r() && r().era) || '';
        });
      },
    }, h('option', { value: '' }, 'כל הדורות'),
      h('option', { value: app.TANAKH_ERA, title: 'רק כ"ד ספרי התנ"ך, בלי מפרשים ותרגומים' }, 'כתבי הקודש'));
    let erasLoaded = false;
    function loadEras() {
      if (erasLoaded) return;
      erasLoaded = true;
      app.eraNames().then(function (names) {
        names.forEach(function (name) { eraSelect.appendChild(h('option', { value: name }, name)); });
        eraSelect.value = (r() && r().era) || '';
      }, function () { erasLoaded = false; });
    }

    const partialNote = h('div', { class: 'partial-note', role: 'note', hidden: true });
    // "תוצאות חלקיות" in the line of the query, with the reason on hover
    const partialTip = hoverTip('!', 'למה התוצאות חלקיות', 'partial-tip');
    const partialMark = h('span', { class: 'partial-mark', hidden: true }, h('span', null, 'תוצאות חלקיות'), partialTip.el);

    const formsButton = D.button('צורות שנמצאו', {
      onclick: function () { app.openDialog('foundForms'); },
      title: 'כל הצורות של השורש שיצאו בחיפוש, לפי תבניות, עם אפשרות להסיר צורה אחת או כמה',
    });
    formsButton.hidden = true;
    // "הגדרות חיפוש": order, generation, page size and merging, in one pop-up.
    function settingRow(label, control) {
      return h('label', { class: 'search-settings-row' }, h('span', null, label), control);
    }
    const clickSelect = h('select', {
      class: 'input',
      onchange: function () { root.BIStore.setPrefs({ hitClick: clickSelect.value }); },
    }, HIT_CLICKS.map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    const settingsPanel = h('div', { class: 'search-settings', role: 'group', 'aria-label': 'הגדרות חיפוש' },
      settingRow('סדר התוצאות', orderSelect),
      settingRow('דורות', eraSelect),
      settingRow('תוצאות בעמוד', sizeSelect),
      settingRow('איחוד תוצאות', mergeSelect),
      settingRow('לחיצה על תוצאה', clickSelect));
    let closeSettings = null;
    const settingsButton = D.iconButton('settings', 'הגדרות חיפוש: סדר התוצאות, דורות, תוצאות בעמוד, איחוד ולחיצה על תוצאה', function () {
      if (closeSettings) { closeSettings(); return; }
      clickSelect.value = hitClick();
      closeSettings = root.BIDialog.openPopover(settingsButton, settingsPanel, function () { closeSettings = null; });
    });
    const openButton = D.iconButton('external', 'פתח בחיפוש של אוצריא', function () { app.openCurrentInOtzaria(); });
    const stopButton = D.button('עצור', { icon: 'stop', onclick: function () { app.stopSearch(); }, title: 'עצירת החיפוש (Esc)' });
    const head = h('div', { class: 'results-head' },
      h('div', { class: 'results-actions' },
        D.button('ערוך חיפוש', { class: 'results-main-btn', onclick: function () { app.editSearch(); } }),
        D.button('חיפוש חדש', { class: 'results-main-btn', onclick: function () { app.newSearch(); } })),
      status,
      formsButton,
      h('div', { class: 'results-actions end' },
        settingsButton,
        stopButton,
        D.iconButton('save', 'שמירת החיפוש ("חיפושים שמורים")', function () { app.saveCurrentSearch(); }),
        openButton));

    /** The "?" beside the title: how filtering works (shown on hover). */
    const booksHelp = hoverTip('?', 'איך עובד הסינון', 'books-help-tip');
    booksHelp.body.appendChild(h('span', { class: 'books-help' },
      h('strong', null, 'סינון'),
      h('span', null, 'לחיצה על שם של ספר או קטגוריה מציגה רק את התוצאות שלו. לביטול הסינון לוחצים על ה-X שליד הכיתוב "מסונן".')));
    const aside = h('aside', { class: 'results-aside', 'aria-label': 'תוצאות לפי ספרים' },
      h('div', { class: 'books-title-row' },
        h('h3', { class: 'card-title' }, 'תוצאות לפי ספרים'),
        booksHelp.el),
      books);

    // The head (actions, count, sorting) is shown in the top row of the plugin.
    // The filter notice is on the right (above the books list); the query is
    // centred above the results.
    const sub = h('div', { class: 'results-sub', hidden: true }, filterChip);
    // Side panel of the plugin: the book text around a result, opened by the panel button of a result.
    const readerPanel = h('aside', { class: 'results-reader', hidden: true, 'aria-label': 'הספר בחלונית צד' });
    let reader = null;
    const resultsBody = h('div', { class: 'results-body' },
      aside,
      h('div', { class: 'results-main' }, queryLine, balloon, list, pager),
      readerPanel);
    // The side panel fills the visible height of the plugin below its own top edge (no gap at the bottom).
    function fitReader() {
      if (readerPanel.hidden) return;
      const scroller = readerPanel.closest('.frame-scroll');
      if (!scroller) return;
      const sr = scroller.getBoundingClientRect();
      const top = Math.max(readerPanel.getBoundingClientRect().top, sr.top);
      const room = Math.floor(sr.bottom - top - 8);
      readerPanel.style.height = Math.max(room, 240) + 'px';
      readerPanel.style.maxHeight = 'none';
    }
    let fitBound = null;
    function closeReader() {
      if (reader) { reader.close(); reader = null; }
      D.clear(readerPanel);
      readerPanel.hidden = true;
      readerPanel.style.height = '';
      if (fitBound) {
        window.removeEventListener('resize', fitReader);
        fitBound.removeEventListener('scroll', fitReader);
        fitBound = null;
      }
      resultsBody.classList.remove('has-reader');
    }
    function openReader(hit) {
      closeReader();
      reader = contextView(hit, NT.marksOf(hit.text));
      readerPanel.appendChild(h('div', { class: 'reader-head' },
        h('strong', { class: 'reader-title' }, hit.reference || hit.book || ''),
        h('span', { class: 'spacer' }),
        D.iconButton('close', 'סגירת החלונית', closeReader, 'tiny')));
      readerPanel.appendChild(reader.el);
      readerPanel.hidden = false;
      resultsBody.classList.add('has-reader');
      const sc = readerPanel.closest('.frame-scroll');
      if (sc) {
        fitBound = sc;
        sc.addEventListener('scroll', fitReader);
        window.addEventListener('resize', fitReader);
      }
      fitReader();
    }
    const el = h('div', { class: 'results' },
      partialNote,
      sub,
      resultsBody);

    const lines = createLineReader();
    // The snippets of the engine have no niqqud: a hit that comes into view
    // gets its line from the book, when the line there has niqqud.
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          observer.unobserve(entry.target);
          if (entry.target.__niqqud) entry.target.__niqqud();
        });
      }, { root: null, rootMargin: '300px 0px' })
      : null;

    let renderedCount = 0;
    let shown = []; // the hits on this page (for "צורות שנמצאו" when the results are not cached)
    let forbidden = 0; // hits on this page whose text the publisher does not allow

    function r() { return app.results; }

    /** A short pop-up message (filter notes), instead of a line above the results. */
    let toastEl = null;
    let toastTimer = null;
    function showToast(text) {
      if (!toastEl) {
        toastEl = h('div', { class: 'toast', role: 'status', hidden: true });
        document.body.appendChild(toastEl);
      }
      toastEl.textContent = text;
      toastEl.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.hidden = true; }, 7000);
    }

    function renderStatus() {
      const res = r();
      D.clear(status);
      D.clear(balloon);
      balloon.classList.toggle('error', !!res.error && !(res.running && res.total == null));
      if (res.running && res.total == null) {
        balloon.appendChild(h('span', { class: 'spinner', 'aria-hidden': 'true' }));
        balloon.appendChild(h('span', null, 'מחפש…'));
        if (res.activity) balloon.appendChild(h('span', { class: 'muted small activity' }, ' ' + res.activity));
      } else if (res.error) {
        balloon.appendChild(h('span', { class: 'error-text' }, res.error));
      } else if (res.total === 0) {
        status.appendChild(h('span', null, 'לא נמצאו תוצאות'));
      } else if (res.total != null) {
        status.appendChild(h('strong', null, res.total.toLocaleString('he-IL')));
        status.appendChild(h('span', null, ' תוצאות' + (res.truncated ? ' (חלקי)' : '')));
        if (res.checkedNote && !res.running && res.toastedNote !== res.checkedNote) {
          res.toastedNote = res.checkedNote;
          showToast(res.checkedNote);
        }
        if (res.running) status.appendChild(h('span', { class: 'spinner small', 'aria-hidden': 'true' }));
        if (res.running && res.activity) balloon.appendChild(h('span', { class: 'muted small activity' }, res.activity));
      }
      balloon.hidden = !balloon.firstChild;
      stopButton.hidden = !res.running;
      openButton.hidden = !!(res.compiled && res.compiled.route === 'regex'); // a regex search cannot be opened in Otzaria
      formsButton.hidden = !(app.resultRoots && app.resultRoots().length);
      orderSelect.value = app.state.order;
      const regex = !!(res.compiled && res.compiled.route === 'regex');
      orderSelect.disabled = false;
      orderSelect.title = regex ? 'בחיפוש רגולרי ממוינות השורות שהתקבלו (אם החיפוש נקטע ב-3,000 שורות, השורות שנחתכו חסרות)' : 'מיון התוצאות';
      sizeSelect.value = String(app.state.pageSize);
      mergeSelect.value = app.state.merge || 'none';
      loadEras();
      eraSelect.value = res.era || '';
      eraSelect.disabled = regex;
      eraSelect.title = regex ? 'בחיפוש עם תווים כלליים אי אפשר לסנן לפי דור' : 'הצגת תוצאות מדור אחד בלבד';
      renderPartial();
    }

    /** Why lines are missing, by the codes of res.why. */
    const PARTIAL_REASONS = {
      'regex-limit': 'בחיפוש בביטוי רגולרי (שורש לפי תבניות, או תווים כלליים) התוסף מקבל מאוצריא לכל היותר 3,000 שורות, והחיפוש הגיע למגבלה הזו. ' +
        'כדי לקבל הכל: לבחור פחות מאגרים, להוסיף מילה, או לכבות תבניות ב"צורות השורש".',
      'fetch-limit': 'אחד החיפושים מצא יותר מ-10,000 שורות, והתוסף קורא רק את 10,000 הראשונות. כדי לקבל הכל: לבחור פחות מאגרים.',
      'engine': 'אוצריא דיווחה שהיא קיצרה את רשימת התוצאות. היא לא מוסרת את הסיבה. אפשר לנסות לבחור פחות מאגרים.',
      'regex-short': 'אוצריא דיווחה על יותר שורות ממה שמסרה לתוסף בפועל.',
      'broken': 'החיפוש נקטע בשגיאה באמצע, ורק חלק מהשורות התקבלו. אפשר להריץ אותו שוב.',
      'failed': 'אחד מהחיפושים המשולבים נכשל, והתוצאות שלו חסרות. אפשר להריץ שוב.',
    };

    /** "תוצאות חלקיות" when not all the results are shown, and a note about hidden texts. */
    function renderPartial() {
      const res = r();
      const reasons = [];
      if (!res.running && !res.error) {
        if (res.truncated) {
          const codes = res.why && res.why.length ? res.why : ['engine'];
          codes.forEach(function (c) { reasons.push(PARTIAL_REASONS[c] || PARTIAL_REASONS.engine); });
        }
        if (res.total > MAX_WINDOW) {
          reasons.push('נמצאו יותר מ-10,000 תוצאות, ואפשר לדפדף רק ב-10,000 הראשונות.');
        }
      }
      if (res.running && res.checkedNote && res.total) {
        reasons.push('החיפוש עדיין רץ: אלה תוצאות ראשונות, והרשימה עוד תשתנה.');
      }
      D.clear(partialTip.body);
      reasons.forEach(function (text) { partialTip.body.appendChild(h('span', null, text)); });
      partialMark.hidden = !reasons.length;
      D.clear(partialNote);
      partialNote.hidden = !forbidden;
      if (forbidden > 0) {
        partialNote.appendChild(h('div', null, 'בעמוד זה ' + forbidden.toLocaleString('he-IL') + ' תוצאות מספרים שהמו"ל אינו מאפשר להציג את הטקסט שלהם. ' +
          'אפשר לפתוח אותן בספר בלחיצה.'));
      }
    }

    /** The small round "!" beside the query: the explanations show on hover. */
    function notesTip(warnings) {
      const tip = hoverTip('!', 'פירוט על השאילתה', 'query-tip');
      warnings.forEach(function (w) { tip.body.appendChild(h('span', null, w.text)); });
      tip.body.appendChild(h('span', null, h('strong', null, 'לחיצה: שלבי ביצוע החיפוש והביטויים שנשלחו.')));
      tip.el.style.cursor = 'pointer';
      tip.el.addEventListener('click', function () { app.openDialog('queryDetails'); });
      tip.el.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        app.openDialog('queryDetails');
      });
      return tip.el;
    }

    function renderQuery() {
      const res = r();
      D.clear(queryLine);
      queryLine.appendChild(D.syntaxNode(res.request ? res.request.syntax : ''));
      if (res.request) queryLine.appendChild(notesTip(res.warnings || []));
      queryLine.appendChild(partialMark);
      D.clear(filterChip);
      sub.hidden = !res.filter && !res.smart;
      if (res.smart) {
        filterChip.appendChild(h('span', { class: 'chip active' },
          h('span', null, 'מסונן: ' + res.smart.label),
          D.iconButton('close', 'ביטול הסינון', function () { app.clearSmartGroup(); }, 'tiny')));
      }
      if (res.filter) {
        filterChip.appendChild(h('span', { class: 'chip active' },
          h('span', null, 'מסונן: ' + res.filter.label),
          D.iconButton('close', 'ביטול הסינון', function () { app.setResultsFilter(null); }, 'tiny')));
      }
    }

    /** The line "גזרה ותבנית" of a result, for roots that asked for it in "צורות השורש"; else null. */
    function rootInfo(hit) {
      const Roots = root.BIRoots;
      const wanted = (app.resultRoots ? app.resultRoots() : []).filter(function (f) {
        const p = Roots.prefsOf(Roots.parseRoot(f.text));
        return p && p.show;
      });
      if (!wanted.length) return null;
      const tokens = root.BIVerify.tokenize(hit.text);
      const seen = {};
      const parts = [];
      wanted.forEach(function (f) {
        const opts = root.BIRoots.optsOf(f.flags);
        tokens.forEach(function (t) {
          if (!t.highlighted || seen[t.word]) return;
          const x = Roots.explain(t.word, f.text, opts);
          if (!x) return;
          seen[t.word] = true;
          parts.push(h('span', { class: 'root-info-item' }, h('strong', null, t.word), ' – גזרת ' + x.gizra + ', תבנית ' + x.form));
        });
      });
      return parts.length ? h('div', { class: 'root-info muted small' }, parts) : null;
    }

    /** What a click on a result does ("הגדרות חיפוש"). */
    function hitClick() {
      const chosen = root.BIStore.data.prefs && root.BIStore.data.prefs.hitClick;
      return HIT_CLICKS.some(function (o) { return o[0] === chosen; }) ? chosen : 'open';
    }
    function hitClickTitle() {
      const action = hitClick();
      if (action === 'none') return '';
      return 'לחיצה: ' + HIT_CLICKS.filter(function (o) { return o[0] === action; })[0][1];
    }

    function hitElement(hit, number) {
      const open = function (side) { app.openHit(hit, side); };
      const textEl = h('div', { class: 'hit-text' });
      if (hit.error === 'forbidden') forbidden++;
      if (hit.error === 'forbidden') textEl.appendChild(h('span', { class: 'muted' }, 'המו"ל אינו מאפשר להציג קטע מספר זה.'));
      else if (hit.textStatus === 'unavailable') textEl.appendChild(h('span', { class: 'muted' }, 'הטקסט אינו זמין כעת.'));
      else {
        textEl.appendChild(D.safeSnippet(hit.text));
        if (hit.textStatus === 'stale') {
          textEl.appendChild(h('span', { class: 'muted small' }, ' (הספר עודכן מאז האינדקס)'));
        }
      }
      const marks = NT.marksOf(hit.text);
      if (readable(hit) && !hit.continuesToNextLine && hit.text && !NT.hasNiqqud(hit.text)) {
        textEl.__niqqud = function () {
          lines.read(hit, hit.index).then(function (line) {
            // Only a line with niqqud that is the line of the snippet replaces it.
            if (!line || !NT.hasNiqqud(line) || !NT.sameLine(hit.text, line)) return;
            renderLine(textEl, line, marks, MAX_LINE_WORDS);
            textEl.classList.add('with-niqqud');
            textEl.title = 'הטקסט כפי שהוא בספר, עם הניקוד';
          });
        };
        if (observer) observer.observe(textEl);
        else textEl.__niqqud();
      }
      // The eye opens a scrollable window of the text before and after the result
      // IN PLACE of the result (as in KleiKodesh): the snippet is hidden while it is open.
      let context = null;
      const recenterButton = readable(hit) ? D.iconButton('recenter', 'חזרה לשורה של התוצאה', function () {
        if (context) context.recenter();
      }, 'tiny') : null;
      if (recenterButton) recenterButton.hidden = true;
      function setEye(open) {
        D.clear(eyeButton);
        eyeButton.appendChild(D.icon(open ? 'close' : 'eye'));
        const label = open ? 'סגירת התצוגה והחזרת התוצאה' : 'הצגת מה שלפני ואחרי התוצאה, במקום התוצאה';
        eyeButton.title = label;
        eyeButton.setAttribute('aria-label', label);
        eyeButton.setAttribute('aria-pressed', open ? 'true' : 'false');
        recenterButton.hidden = !open;
        textEl.hidden = open;
      }
      const eyeButton = readable(hit) ? D.iconButton('eye', 'הצגת מה שלפני ואחרי התוצאה, במקום התוצאה', function () {
        if (context) {
          context.close();
          context = null;
          setEye(false);
          return;
        }
        context = contextView(hit, marks);
        item.insertBefore(context.el, textEl.nextSibling);
        setEye(true);
      }, 'tiny') : null;
      const item = h('article', {
        class: 'hit',
        role: 'listitem',
        tabindex: '0',
        title: hitClickTitle(),
        onclick: function (event) {
          // The eye button swaps its own icon during the click, so by the time the
          // click reaches here its target may be detached from the page: then
          // closest('button') finds nothing. The event path still holds the button.
          if (!item.contains(event.target)) return;
          const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
          if (path.some(function (n) { return n && n.tagName === 'BUTTON'; })) return;
          if (event.target.closest('button') || event.target.closest('.hit-context')) return;
          const action = hitClick();
          if (action === 'none') return;
          if (action === 'panel' && readable(hit)) openReader(hit);
          else if (action === 'preview' && eyeButton) eyeButton.click();
          else open(false);
        },
        onkeydown: function (event) {
          if (event.target.closest('.hit-context')) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            if (event.shiftKey && eyeButton) eyeButton.click(); else open(false);
          }
          else if (event.key === 'ArrowDown' && item.nextElementSibling) { event.preventDefault(); item.nextElementSibling.focus(); }
          else if (event.key === 'ArrowUp' && item.previousElementSibling) { event.preventDefault(); item.previousElementSibling.focus(); }
        },
      },
      h('div', { class: 'hit-head' },
        h('span', { class: 'hit-num' }, number + '.'),
        h('span', { class: 'hit-ref' }, hit.reference || hit.book),
        hit.categoryPath ? h('span', { class: 'hit-cat' }, L.pathLabel(hit.categoryPath)) : null,
        hit.mergedCount > 1 ? h('span', { class: 'hit-cat' }, '+' + (hit.mergedCount - 1) + ' ' + (hit.mergedLabel || 'זהים')) : null,
        h('span', { class: 'spacer' }),
        recenterButton,
        eyeButton,
        readable(hit) ? D.iconButton('panel', 'הצגת הספר בחלונית צד של התוסף', function () { openReader(hit); }, 'tiny') : null,
        D.iconButton('open', 'פתיחה במקום (Enter)', function () { open(false); }, 'tiny')),
      textEl,
      rootInfo(hit));
      return item;
    }

    /**
     * The lines before and after a result, read from the book with their
     * niqqud, shown in place of the result (as KleiKodesh shows it): no frame
     * and no buttons; more lines are read when the window is scrolled to its
     * top or bottom. The result line is marked by a line at its reading edge.
     * A click on a line opens the book there.
     */
    function contextView(hit, marks) {
      const box = h('div', { class: 'context-lines', tabindex: '0' });
      const status = h('div', { class: 'muted small context-status', role: 'status' });
      let first = hit.index;
      let last = hit.index;
      let atStart = hit.index <= 0;
      let atEnd = false;
      let busy = false;
      let closed = false;
      let currentRow = null;
      const el = h('div', { class: 'hit-context', role: 'region', 'aria-label': 'מה שלפני ואחרי ' + (hit.reference || hit.book || '') },
        box, status);

      function lineEl(index, text) {
        const current = index === hit.index;
        const row = h('div', {
          class: 'context-line' + (current ? ' current' : ''),
          title: 'לחיצה: פתיחת הספר במקום הזה',
          onclick: function () { app.openHit(Object.assign({}, hit, { index }), false); },
        });
        if (current) renderLine(row, text, marks, 0);
        else row.textContent = NT.cleanLine(text);
        return row;
      }

      /** Reads up to CONTEXT_STEP lines in one direction (-1 before, 1 after). */
      async function more(dir) {
        if (busy || closed || (dir < 0 ? atStart : atEnd)) return;
        busy = true;
        status.classList.add('loading');
        status.textContent = 'טוען…';
        for (let n = 0; n < CONTEXT_STEP; n++) {
          const index = dir < 0 ? first - 1 : last + 1;
          if (index < 0) { atStart = true; break; }
          const text = await lines.read(hit, index);
          if (closed) return;
          if (text == null) { if (dir < 0) atStart = true; else atEnd = true; break; }
          const row = lineEl(index, text);
          if (dir < 0) {
            const height = box.scrollHeight;
            box.insertBefore(row, box.firstChild);
            box.scrollTop += box.scrollHeight - height;
            first = index;
          } else {
            box.appendChild(row);
            last = index;
          }
        }
        status.textContent = '';
        status.classList.remove('loading');
        busy = false;
      }

      function recenter() {
        if (!currentRow) return;
        box.scrollTop = Math.max(0, currentRow.offsetTop - box.clientHeight / 3);
      }

      box.addEventListener('scroll', function () {
        if (box.scrollTop < 8) more(-1);
        else if (box.scrollTop + box.clientHeight > box.scrollHeight - 8) more(1);
      });

      (async function start() {
        busy = true;
        status.textContent = 'טוען…';
        const text = await lines.read(hit, hit.index);
        if (closed) return;
        busy = false;
        status.textContent = '';
        if (text == null) {
          status.textContent = 'אוצריא לא מסרה את הטקסט של הספר הזה.';
          atStart = atEnd = true;
          return;
        }
        currentRow = lineEl(hit.index, text);
        box.appendChild(currentRow);
        await more(-1);
        await more(1);
        // Without buttons the window must be able to scroll: read more until it can (or the book ends).
        for (let guard = 0; guard < 6 && !closed && box.scrollHeight <= box.clientHeight + 8 && !(atStart && atEnd); guard++) {
          if (!atStart) await more(-1);
          if (!atEnd) await more(1);
        }
        if (closed) return;
        recenter();
      })();

      return {
        el,
        recenter,
        close: function () { closed = true; if (el.parentNode) el.parentNode.removeChild(el); },
      };
    }

    function appendHits(hits) {
      const res = r();
      const frag = document.createDocumentFragment();
      hits.forEach(function (hit) {
        shown.push(hit);
        renderedCount++;
        frag.appendChild(hitElement(hit, res.offset + renderedCount));
      });
      list.appendChild(frag);
      renderStatus();
    }

    function sameBook(hit, book) {
      if (book.bookId != null && hit.bookId != null && String(hit.bookId) === String(book.bookId) &&
        (hit.type || 'text') === (book.type || 'text')) return true;
      if (book.id != null && hit.id != null && String(hit.id) === String(book.id) &&
        (hit.type || 'text') === (book.type || 'text')) return true;
      if (book.bookId != null && hit.bookId != null) return false;
      return !!book.title && hit.book === book.title;
    }

    const groupOpen = {}; // category -> open state chosen by the user (kept across redraws)

    function renderBooks() {
      const res = r();
      D.clear(books);
      const counts = res.bookCounts;
      if (!counts) {
        books.appendChild(h('p', { class: 'muted small' }, res.running ? 'טוען…' : 'אין נתונים.'));
        return;
      }
      if (!counts.length) {
        books.appendChild(h('p', { class: 'muted small' }, 'אין תוצאות.'));
        return;
      }
      // Library order: the books by their place in the library tree, the categories by their first book.
      const rows = counts.map(function (book, i) {
        const place = L.placeOf(book);
        return { book, i, place };
      });
      rows.sort(function (a, b) { return a.place - b.place || a.i - b.i; });
      const groups = {};
      const order = [];
      rows.forEach(function (row) {
        const cat = L.topCategory(L.categoryOf(row.book)) || '';
        if (!groups[cat]) { groups[cat] = { total: 0, rows: [] }; order.push(cat); }
        groups[cat].total += row.book.count;
        groups[cat].rows.push(row);
      });
      order.forEach(function (cat) {
        const group = groups[cat];
        const catLabel = cat ? L.pathLabel(cat) : 'ספרים';
        const categoryFilter = function () { return { label: catLabel, scope: { categories: [cat] } }; };
        const isOpen = cat in groupOpen ? groupOpen[cat] : order.length <= 3;
        let details = null;
        details = h('details', { class: 'book-group', open: isOpen ? true : null },
          h('summary', {
            // Only the arrow opens / closes a category; a click on the name filters to its results.
            onclick: function (event) { event.preventDefault(); },
          },
          D.iconButton('chevron', 'כיווץ / פתיחה של "' + catLabel + '"', function (event) {
            event.preventDefault();
            event.stopPropagation();
            details.open = !details.open;
            groupOpen[cat] = details.open;
          }, 'tiny group-toggle'),
          h('span', {
            class: 'book-title jump',
            title: cat ? 'לחיצה: סינון לתוצאות מ"' + catLabel + '"' : null,
            onclick: function (event) {
              event.preventDefault();
              if (cat) app.setResultsFilter(categoryFilter());
            },
          }, catLabel),
          h('span', { class: 'count' }, group.total.toLocaleString('he-IL'))));
        group.rows.forEach(function (row) {
          const book = row.book;
          const bookFilter = function () {
            return {
              label: book.title,
              scope: { books: [{ id: book.id, bookId: book.bookId, type: book.type, title: book.title }] },
            };
          };
          const filterIt = function () { app.setResultsFilter(bookFilter()); };
          details.appendChild(h('div', {
            class: 'book-row',
            role: 'button',
            tabindex: '0',
            title: 'לחיצה: סינון לתוצאות מ"' + book.title + '"',
            onclick: function (event) {
              if (event.target.closest('button')) return;
              filterIt();
            },
            onkeydown: function (event) {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); filterIt(); }
            },
          },
          h('span', { class: 'book-title' }, book.title),
          h('span', { class: 'count' }, book.count.toLocaleString('he-IL'))));
        });
        books.appendChild(details);
      });
    }

    function renderPager() {
      const res = r();
      D.clear(pager);
      if (!res.total) return;
      const from = res.offset + 1;
      const to = res.offset + renderedCount;
      const reachable = Math.min(res.total, MAX_WINDOW);
      const prev = D.button('הקודם', {
        icon: 'prev',
        disabled: res.offset === 0 || res.running,
        onclick: function () { app.goToPage(Math.max(0, res.offset - res.limit)); },
      });
      const next = D.button('הבא', {
        icon: 'next',
        class: 'icon-end',
        disabled: res.offset + res.limit >= reachable || res.running,
        onclick: function () { app.goToPage(res.offset + res.limit); },
      });
      pager.appendChild(prev);
      pager.appendChild(h('span', { class: 'muted' },
        from.toLocaleString('he-IL') + '–' + to.toLocaleString('he-IL') + ' מתוך ' + res.total.toLocaleString('he-IL')));
      pager.appendChild(next);
      if (res.total > MAX_WINDOW) {
        pager.appendChild(h('span', { class: 'muted small' }, 'אפשר לדפדף עד 10,000 התוצאות הראשונות. צמצמו את החיפוש כדי לראות את השאר.'));
      }
    }

    function reset() {
      lines.cancelPending();
      if (observer) observer.disconnect();
      shown = [];
      renderedCount = 0;
      forbidden = 0;
      closeReader();
      D.clear(list);
      list.scrollTop = 0;
      renderStatus();
      renderQuery();
      renderBooks();
      renderPager();
    }

    function refreshMeta() {
      renderStatus();
      renderBooks();
    }

    function done() {
      renderStatus();
      renderPager();
      renderBooks();
      if (r().total === 0 && !r().error) {
        list.appendChild(h('div', { class: 'empty-state' },
          h('p', null, 'לא נמצאו תוצאות.'),
          h('p', { class: 'muted' }, 'נסו להוסיף מאפיינים (ק, ס, ח), להגדיל מרחקים או להרחיב את המאגרים.')));
      }
    }

    function focusFirst() {
      const first = list.querySelector('.hit');
      if (first) first.focus();
    }

    /** Esc: closes the previews of results and the side panel; false = none was open. */
    function closeViews() {
      const eyes = Array.from(list.querySelectorAll('button[aria-pressed="true"]'));
      const panel = !readerPanel.hidden;
      eyes.forEach(function (button) {
        const item = button.closest('.hit');
        button.click();
        if (item) item.focus();
      });
      if (panel) closeReader();
      return eyes.length > 0 || panel;
    }

    return { closeViews, el, head, queryEl: queryLine, reset, appendHits, refreshMeta, done, renderBooks, focusFirst, shownHits: function () { return shown.slice(); } };
  }

  root.BIResultsView = { hoverTip, createResultsView, PAGE_SIZES, MAX_WINDOW };
})(window);
