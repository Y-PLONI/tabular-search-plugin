/*
 * The execution log of one search, as readable Hebrew text: which searches and
 * pairs were run, the expressions sent to Otzaria and what came back.
 * log = { events: [], requests: [{ method, payload }] }
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BISteps = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PARAM_NAMES = {
    mode: 'סוג חיפוש', regex: 'ביטוי רגולרי', distance: 'מילים מותרות בין המרכיבים', anyOrder: 'בכל סדר',
    customSpacing: 'מרחק לכל זוג', alternativeWords: 'מילים חלופיות', options: 'אפשרויות', wordOptions: 'אפשרויות לכל מילה',
    proximityScope: 'תחום הקרבה', order: 'סדר התוצאות', categories: 'קטגוריות', books: 'ספרים', authors: 'מחברים',
    eras: 'תקופות', baseBooksOnly: 'ספרי יסוד בלבד', facets: 'סינון', includeAcronyms: 'כולל ראשי תיבות', query: 'הביטוי',
  };
  const PAGING = ['offset', 'limit', 'includeBookCounts'];
  const num = function (n) { return n == null ? 'לא ידוע' : Number(n).toLocaleString('he-IL'); };

  function value(key, v) {
    if (v === true) return 'כן';
    if (v === false) return 'לא';
    if (Array.isArray(v)) {
      const names = v.map(function (x) { return x && typeof x === 'object' ? x.title || x.bookId || JSON.stringify(x) : x; });
      return names.length > 12 ? names.length + ' (' + names.slice(0, 5).join(', ') + ', …)' : names.join(', ');
    }
    if (v && typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  /** The expression of a request and the rest of its parameters, a line each. */
  function paramLines(params) {
    const out = [];
    if (!params) return out;
    if (params.query != null) out.push('הביטוי שנשלח: ' + params.query);
    Object.keys(params).forEach(function (key) {
      const v = params[key];
      if (key === 'query' || PAGING.indexOf(key) !== -1 || v == null || v === false) return;
      if (Array.isArray(v) && !v.length) return;
      out.push((PARAM_NAMES[key] || key) + ': ' + value(key, v));
    });
    return out;
  }

  function pairName(e) { return 'זוג ' + (e.pair + 1) + ' (מילים ' + (e.pair + 1) + '–' + (e.pair + 2) + ' בצירוף)'; }

  function eventBlock(e) {
    const lines = [];
    let head = '';
    if (e.type === 'search') {
      head = e.role === 'pair' ? 'חיפוש ' + pairName(e) : e.role === 'whole' ? 'חיפוש הרצף כולו כחיפוש אחד' : 'חיפוש';
      if (e.syntax) head += ': ' + e.syntax;
      paramLines(e.params).forEach(function (l) { lines.push(l); });
      if (e.engine !== undefined) {
        lines.push('אוצריא מסרה ' + num(e.engine) + ' שורות' + (e.verified ? '; אחרי בדיקת התוסף נשארו ' + num(e.kept) : '') + (e.capped ? ' (הרשימה נקטעה)' : ''));
      }
    } else if (e.type === 'order') {
      head = 'סדר שליחת הזוגות (מהנדיר לשכיח): ' + e.items.map(function (x) { return pairName(x) + ' – ' + num(x.total) + ' תוצאות'; }).join(' ; ');
    } else if (e.type === 'join') {
      head = 'חיתוך עם ' + pairName(e) + ': נשארו ' + num(e.left) + ' שורות שמופיעות בכל הזוגות שנבדקו עד כאן';
    } else if (e.type === 'check') {
      head = 'בדיקת התוסף לרצף המלא: מתוך ' + num(e.before) + ' שורות נשארו ' + num(e.kept);
    } else if (e.type === 'total') {
      head = 'בסך הכל לחלק זה: ' + num(e.count) + ' שורות';
    }
    return { head: head, lines: lines };
  }

  /** Requests that differ only in the page are written once, with the number of pages. */
  function groupRequests(requests) {
    const order = [];
    const map = {};
    (requests || []).forEach(function (r) {
      const bare = Object.assign({}, r.payload);
      const count = bare.limit === 1;
      PAGING.forEach(function (k) { delete bare[k]; });
      const key = r.method + '|' + count + '|' + JSON.stringify(bare);
      if (!map[key]) { map[key] = { method: r.method, params: bare, count: count, pages: 0 }; order.push(key); }
      map[key].pages++;
    });
    return order.map(function (k) { return map[k]; });
  }

  /** -> [{ title, blocks: [{ head, lines }] }] */
  function describe(log) {
    const events = (log && log.events) || [];
    const sections = [];
    const byTitle = {};
    events.forEach(function (e) {
      const title = [e.part, e.paths > 1 ? 'צירוף מילים ' + (e.path + 1) + ' מתוך ' + e.paths : null]
        .filter(Boolean).join(' · ') || 'שלבי ביצוע החיפוש';
      if (!byTitle[title]) { byTitle[title] = { title: title, blocks: [] }; sections.push(byTitle[title]); }
      byTitle[title].blocks.push(eventBlock(e));
    });
    const requests = groupRequests(log && log.requests);
    if (requests.length) {
      sections.push({
        title: 'הבקשות שנשלחו בפועל לאוצריא (' + requests.length + ')',
        blocks: requests.map(function (r, i) {
          return {
            head: (i + 1) + '. ' + r.method + (r.count ? ' – ספירת תוצאות' : '') + (r.pages > 1 ? ' – נקרא ב-' + r.pages + ' דפים' : ''),
            lines: paramLines(r.params),
          };
        }),
      });
    }
    return sections;
  }

  function toText(sections) {
    return sections.map(function (s) {
      return '== ' + s.title + ' ==\n' + s.blocks.map(function (b) {
        return b.head + (b.lines.length ? '\n  ' + b.lines.join('\n  ') : '');
      }).join('\n');
    }).join('\n\n');
  }

  return { describe: describe, toText: toText, paramLines: paramLines, groupRequests: groupRequests };
});
