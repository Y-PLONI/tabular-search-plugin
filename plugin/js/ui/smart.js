/*
 * "חיפוש חכם" (search by meaning) and "שורש חכם" (the results grouped by meaning),
 * both through the local bridge program on 127.0.0.1 (network.fetchStream).
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BISmart = api;
})(typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  const PORTS = [39861, 39862, 39863, 39864, 39865];
  // results sent to the meaning check at first, with every "בדוק עוד", and at most
  const SAMPLE = 200;
  const SAMPLE_MAX = 1200;
  // words on each side of the searched word that the grouping is done by
  const FOCUS = 2;
  let base = null;

  async function request(url, method, body, timeoutMs) {
    const params = { url, method, timeoutMs };
    if (body !== undefined) {
      params.headers = { 'Content-Type': 'application/json' };
      params.body = JSON.stringify(body);
    }
    let status = null, text = '';
    for await (const chunk of root.BIHost.stream('network.fetchStream', params)) {
      if (chunk.type === 'response') status = chunk.status;
      else if (chunk.type === 'data') text += chunk.body;
    }
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    if (!json || status == null || status >= 400) throw new Error((json && json.error) || 'bad response ' + status);
    return json;
  }

  async function connect() {
    const order = base ? [base].concat(PORTS.map(url)) : PORTS.map(url);
    for (const candidate of order) {
      let health = null;
      try { health = await request(candidate + '/health', 'GET', undefined, 15000); } catch (e) { continue; }
      if (health.service !== 'precise-search-bridge') continue;
      if (!health.ready) throw new Error('תוכנת הגשר פועלת, אבל המודל לא נטען: ' + health.error);
      base = candidate;
      return base;
    }
    base = null;
    throw new Error('תוכנת הגשר לא נמצאה. ודאו שהיא מותקנת ופועלת (תיקיית "גשר חיפוש חכם"), ושלתוסף יש הרשאת חיבור מקומי.');
  }
  function url(port) { return 'http://127.0.0.1:' + port; }

  async function post(path, body) {
    return request((await connect()) + path, 'POST', body, 120000);
  }

  const ENTITIES = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', nbsp: ' ', thinsp: ' ', ensp: ' ', emsp: ' ', lrm: '', rlm: '', zwj: '', zwnj: '', ndash: '-', mdash: '-', hellip: '…' };
  function decode(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (all, name) {
      if (name[0] !== '#') { const v = ENTITIES[name.toLowerCase()]; return v == null ? ' ' : v; }
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : ' ';
    });
  }

  function plain(html) {
    return decode(String(html || '').replace(/<[^>]+>/g, ' '))
      .replace(/[֑-ׇ]/g, function (c) { return c === '־' ? ' ' : ''; })
      .replace(/\s+/g, ' ').trim();
  }

  /** The words around the first highlighted word, each with whether it is highlighted: [{ text, hit }]. */
  function wordsOf(html, span) {
    const marked = String(html || '')
      .replace(/<(mark|em|b|font)\b[^>]*>/gi, '\u0001').replace(/<\/(mark|em|b|font)\s*>/gi, '\u0002')
      .replace(/<[^>]+>/g, ' ');
    const out = [];
    let depth = 0;
    plain(marked).split(' ').forEach(function (raw) {
      let hit = depth > 0, text = '';
      for (const ch of raw) {
        if (ch === '\u0001') { depth++; hit = true; }
        else if (ch === '\u0002') depth = Math.max(0, depth - 1);
        else text += ch;
      }
      if (text) out.push({ text, hit });
    });
    if (!out.length) return out;
    let at = 0;
    for (let i = 0; i < out.length; i++) if (out[i].hit) { at = i; break; }
    return out.slice(Math.max(0, at - span), at + span + 1);
  }

  /** The words around the first highlighted word of a result (or its beginning). */
  function contextOf(html, span) {
    span = span || 8;
    const s = String(html || '');
    const m = /<(mark|em|b|font)\b[^>]*>/i.exec(s);
    const words = plain(s).split(' ').filter(Boolean);
    if (!words.length) return '';
    let at = m ? plain(s.slice(0, m.index)).split(' ').filter(Boolean).length : 0;
    at = Math.min(at, words.length - 1);
    return words.slice(Math.max(0, at - span), at + span + 1).join(' ');
  }

  /** book id of the vectors (the library's numeric id) -> book of the tree. */
  function booksById(tree, isPersonal) {
    const map = {};
    (function walk(node, personal) {
      (node.books || []).forEach(function (b) {
        if (b.id == null || /pdf/i.test(String(b.type || ''))) return;
        if (!(String(b.id) in map) || !personal) map[String(b.id)] = b;
      });
      (node.categories || []).forEach(function (c) { walk(c, personal || isPersonal(c.path)); });
    })(tree || {}, false);
    return map;
  }

  function dom() { return root.BIDom; }

  function hitRow(app, hit, label, text) {
    const h = dom().h;
    return h('div', { class: 'smart-hit' },
      h('div', { class: 'smart-hit-head' },
        h('strong', null, label),
        dom().button('פתיחה', { onclick: function () { app.openHit(hit, false); } }),
        dom().button('בחלונית צד', { onclick: function () { app.openHit(hit, true); } })),
      text ? h('div', { class: 'smart-hit-text' }, text) : null);
  }

  function openSearch(app) {
    const D = dom(), h = D.h;
    const input = h('input', { type: 'text', class: 'smart-input', placeholder: 'כתבו שאלה או נושא, למשל: מתי מתחיל זמן קריאת שמע של ערבית' });
    const status = h('div', { class: 'muted small' });
    const list = h('div', { class: 'smart-list' });
    let run = 0;
    async function go() {
      const q = input.value.trim();
      if (!q) return;
      const mine = ++run;
      D.clear(list);
      status.textContent = 'מחפש…';
      try {
        const data = await post('/search', { q, k: 50 });
        const tree = await root.BIHost.call('library.getTree', { includeBooks: true });
        if (mine !== run) return;
        const books = booksById(tree, function (p) { return /אישי/.test(String(p || '')); });
        const rows = data.results || [];
        status.textContent = rows.length + ' תוצאות, מהקרובה ביותר';
        rows.forEach(function (r) {
          const b = books[r.book];
          if (!b) {
            list.appendChild(h('div', { class: 'smart-hit muted small' }, 'ספר מספר ' + r.book + ', שורה ' + (r.line + 1) + ' – הספר לא נמצא בספרייה שלכם'));
            return;
          }
          const title = b.title || b.bookId;
          const hit = { bookId: b.bookId != null ? b.bookId : title, id: b.id, type: b.type || 'text', index: r.line };
          const row = hitRow(app, hit, title + ' · שורה ' + (r.line + 1), '');
          const text = h('div', { class: 'smart-hit-text' });
          row.appendChild(text);
          list.appendChild(row);
          root.BIHost.call('reader.getSectionTextMap', { bookId: String(hit.bookId), sectionIndex: r.line, layer: 'rendered', limit: 1 }).then(function (m) {
            const t = m && (m.renderedText || m.sourceText);
            if (typeof t === 'string') text.textContent = plain(t).slice(0, 400);
          }, function () {});
        });
      } catch (error) {
        if (mine === run) status.textContent = String((error && error.message) || error);
      }
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); }
    });
    root.BIDialog.openDialog({
      title: 'חיפוש חכם (לפי משמעות)', size: 'lg',
      body: h('div', { class: 'smart-body' }, input, status, list),
      initialFocus: input,
      actions: [{ label: 'חפש', variant: 'filled', onclick: function () { go(); } }, { label: 'סגירה' }],
    });
  }

  function hitKey(hit) {
    return [hit.bookUid || '', hit.bookId, hit.type || 'text', hit.index].join('|');
  }

  /** A window with the groups only. `choose(group)` gets { label, keys, count }. */
  function openRoot(app, hits, choose) {
    const D = dom(), h = D.h;
    const all = (hits || []).map(function (hit) {
      const html = hit.text || hit.snippet;
      const words = wordsOf(html, 8);
      const found = words.filter(function (w) { return w.hit; })[0];
      return { hit, words, word: found ? found.text : '',
        near: wordsOf(html, FOCUS).map(function (w) { return w.text; }).join(' '),
        context: words.map(function (w) { return w.text; }).join(' ') };
    }).filter(function (x) { return x.context; });
    let usable = all.slice(0, SAMPLE);
    let run = 0;
    const chosen = new Set();
    let groups = [];
    const status = h('div', { class: 'muted small' });
    const groupsEl = h('div', { class: 'smart-groups' });
    function actions() {
      const left = Math.min(all.length, SAMPLE_MAX) - usable.length;
      return [
        left > 0 ? { label: 'בדוק עוד ' + Math.min(SAMPLE, left) + ' תוצאות', title: 'כשהמשמעות שחיפשתם לא מופיעה בקבוצות: שולח לבדיקה גם את התוצאות הבאות ומחלק מחדש', onclick: function () { more(SAMPLE); return false; } } : null,
        left > SAMPLE ? { label: 'בדוק את כל ה-' + (usable.length + left), title: 'שולח לבדיקה את כל התוצאות (עד ' + SAMPLE_MAX + '). לוקח יותר זמן', onclick: function () { more(left); return false; } } : null,
        { label: chosen.size > 1 ? 'הצג ' + chosen.size + ' קבוצות' : 'הצג את הקבוצה', variant: 'filled', disabled: !chosen.size, onclick: apply },
        { label: 'סגירה' },
      ].filter(Boolean);
    }
    function more(n) {
      usable = all.slice(0, usable.length + n);
      chosen.clear();
      groups = [];
      dialog.setActions(actions());
      check();
    }
    const dialog = root.BIDialog.openDialog({
      title: 'שורש חכם – בחירת קבוצות', size: 'lg',
      body: h('div', { class: 'smart-body' }, status, groupsEl),
      actions: actions(),
    });
    function apply() {
      const numbers = Array.from(chosen).sort(function (a, b) { return a - b; });
      if (!numbers.length) return;
      let items = [];
      numbers.forEach(function (n) { items = items.concat(groups[n].items); });
      const picked = items.sort(function (a, b) { return a - b; }).map(function (i) { return usable[i].hit; });
      dialog.close();
      choose({
        label: numbers.length === 1
          ? 'קבוצה ' + (numbers[0] + 1) + ': ' + usable[groups[numbers[0]].representative].context.slice(0, 60)
          : 'קבוצות ' + numbers.map(function (n) { return n + 1; }).join(', '),
        keys: picked.map(hitKey), hits: picked,
      });
    }
    if (usable.length < 2) {
      status.textContent = 'צריך חיפוש שמצא לפחות שתי תוצאות עם טקסט.';
      return;
    }
    function check() {
    const mine = ++run;
    D.clear(groupsEl);
    status.textContent = 'בודק את המשמעות של ' + usable.length + ' תוצאות…';
    post('/cluster', { texts: usable.map(function (x) { return x.near; }), words: usable.map(function (x) { return x.word; }) }).then(function (data) {
      if (mine !== run) return;
      groups = data.groups;
      const hasNear = groups.length < 2 || groups.some(function (g) { return g.near; });
      status.textContent = usable.length + ' תוצאות נבדקו' + (hits.length > usable.length ? ' (מתוך ' + hits.length + ')' : '') +
        '. לחצו על קבוצה אחת או יותר, ואז על "הצג".' +
        (hasNear ? '' : ' להצגת רמת הקרבה בין הקבוצות צריך לעדכן את תוכנת הגשר ("התקנה.bat").');
      groups.forEach(function (g, n) {
        const examples = g.items.slice(0, 3).map(function (i) {
          return h('span', null, usable[i].words.map(function (w, k) {
            return [k ? ' ' : '', w.hit ? h('span', { class: 'smart-word' }, w.text) : w.text];
          }));
        });
        const near = (g.near || []).length ? h('span', { class: 'smart-near' },
          'רמת קרבה: ' + g.near.map(function (x) { return 'לקבוצה ' + (x.group + 1) + ' – ' + Math.round(Math.max(0, x.score) * 100) + '%'; }).join(' · ')) : null;
        const button = h('button', { class: 'smart-group', type: 'button', 'aria-pressed': 'false' },
          h('strong', null, 'קבוצה ' + (n + 1) + ' (' + g.items.length + ')'), examples, near);
        button.addEventListener('click', function () {
          if (chosen.has(n)) chosen.delete(n); else chosen.add(n);
          button.setAttribute('aria-pressed', String(chosen.has(n)));
          dialog.setActions(actions());
        });
        groupsEl.appendChild(button);
      });
    }, function (error) { if (mine === run) status.textContent = String((error && error.message) || error); });
    }
    check();
  }

  /** "הגדרות": where the files of the smart search are, and where lexical.db is (kept by the bridge program). */
  function locationControls() {
    return dom().h('div', { class: 'smart-body' }, placeControls(MODEL_PLACE),
      dom().h('strong', null, 'מילון החיפוש המקורב (lexical.db) – לחלוקה לפי מילת הבסיס ב"שורש חכם"'),
      placeControls(LEXICAL_PLACE));
  }
  const MODEL_PLACE = { path: '/location', placeholder: 'נתיב התיקייה "מודל"', browse: 'בחירת תיקייה…', picking: 'נפתח חלון לבחירת תיקייה (ייתכן שמאחורי אוצריא)…', none: 'לא נבחרה תיקייה.', checking: 'בודק את התיקייה…', finding: 'מחפש את הקבצים במחשב…',
    current: function (health) { return health.ready ? health.path : null; } };
  const LEXICAL_PLACE = { path: '/lexical', placeholder: 'נתיב הקובץ lexical.db', browse: 'בחירת קובץ…', picking: 'נפתח חלון לבחירת קובץ (ייתכן שמאחורי אוצריא)…', none: 'לא נבחר קובץ.', checking: 'בודק את הקובץ…', finding: 'מחפש את lexical.db במחשב…',
    current: function (health) { return health.lexical; } };
  function placeControls(P) {
    const D = dom(), h = D.h;
    const status = h('p', { class: 'muted small' }, 'בודק את תוכנת הגשר…');
    const input = h('input', { type: 'text', class: 'smart-input', dir: 'ltr', placeholder: P.placeholder });
    async function find() {
      for (const port of PORTS) {
        let health = null;
        try { health = await request(url(port) + '/health', 'GET', undefined, 15000); } catch (e) { continue; }
        if (health.service === 'precise-search-bridge') return { at: url(port), health };
      }
      throw new Error('תוכנת הגשר לא נמצאה. ודאו שהיא מותקנת ופועלת.');
    }
    function show(path) {
      status.textContent = 'המיקום הנוכחי: ' + path;
      input.value = path;
    }
    find().then(function (f) {
      const at = P.current(f.health);
      if (at) show(at);
      else if (P === LEXICAL_PLACE) status.textContent = f.health.lexical === undefined ? 'צריך להתקין את הגרסה החדשה של תוכנת הגשר ("התקנה.bat").' : 'הקובץ לא נמצא. אפשר לזהות אוטומטית או לבחור אותו. בלעדיו החלוקה נעשית לפי המודל בלבד.';
      else if (f.health.ready) status.textContent = 'הקבצים נמצאו. כדי לבחור מיקום כאן צריך להתקין את הגרסה החדשה של תוכנת הגשר.';
      else status.textContent = 'תוכנת הגשר פועלת, אבל הקבצים לא נטענו: ' + f.health.error;
    }, function (e) { status.textContent = e.message; });
    let busy = false;
    async function act(action, text) {
      if (busy) return;
      if (action === 'set' && !input.value.trim()) { status.textContent = 'כתבו או הדביקו נתיב.'; return; }
      busy = true;
      status.textContent = text;
      try {
        const f = await find();
        const r = await request(f.at + P.path, 'POST', { action, path: input.value }, 300000);
        if (r.cancelled) status.textContent = P.none;
        else show(r.path);
      } catch (e) {
        const m = String((e && e.message) || e);
        status.textContent = m === 'not found' ? 'צריך להתקין את הגרסה החדשה של תוכנת הגשר ("התקנה.bat").' : m;
      }
      busy = false;
    }
    return h('div', { class: 'smart-body' }, status, input,
      h('div', { class: 'row-tools' },
        D.button('זיהוי אוטומטי', { onclick: function () { act('auto', P.finding); } }),
        D.button(P.browse, { onclick: function () { act('browse', P.picking); } }),
        D.button('שמור את הנתיב שבתיבה', { onclick: function () { act('set', P.checking); } })));
  }

  return { openSearch, openRoot, locationControls, hitKey, plain, contextOf, wordsOf, booksById };
});
