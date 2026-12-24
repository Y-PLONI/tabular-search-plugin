/*
 * The order of the library tree as Otzaria's library screen shows it.
 * library.getTree returns the categories as they are stored (mostly by name),
 * without Otzaria's "order" field. So:
 *  - top categories: Otzaria's fixed list (copied from Otzaria's source,
 *    lib/search/utils/search_catalogue_order_helper.dart), the rest after it;
 *  - inner categories: Otzaria's own order is not given to plugins, so they
 *    are put in a known order (Tanakh, Shas sedarim) or by generation
 *    (חז"ל, גאונים, ראשונים, אחרונים...), and otherwise keep the host's order;
 *  - books keep the host's order.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BICatalogOrder = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TOP = [
    'תנ"ך', 'מדרש', 'משנה', 'תלמוד בבלי', 'תלמוד ירושלמי', 'תוספתא', 'הלכה', 'שו"ת',
    'קבלה', 'סדר התפילה', 'מחשבת ישראל', 'חסידות', 'ספרי מוסר', 'מילונים וספרי יעץ',
    'לימוד יומי', 'ספרות עזר', 'בית שני',
  ];

  /** Fixed orders of known sibling names (whole name after normalizing). */
  const KNOWN = [
    ['תורה', 'נביאים', 'כתובים'],
    ['סדר זרעים', 'סדר מועד', 'סדר נשים', 'סדר נזיקין', 'סדר קדשים', 'סדר טהרות'],
    ['זרעים', 'מועד', 'נשים', 'נזיקין', 'קדשים', 'טהרות'],
  ];

  /** Generations, earliest first; a name containing one of the words gets its rank. */
  const GENERATIONS = [
    ['תורה שבכתב'],
    ['תנאים', 'חזל'],
    ['אמוראים'],
    ['גאונים'],
    ['ראשונים'],
    ['אחרונים'],
    ['מחברי זמננו', 'מפרשים מודרניים', 'מודרניים', 'זמננו'],
  ];
  const NONE = 1000;

  function norm(title) {
    return String(title || '').replace(/[״“”]/g, '"').replace(/[׳’]/g, "'").trim();
  }
  function bare(title) { return norm(title).replace(/["']/g, ''); }

  function topRank(title) {
    // with or without the quote marks ("תנ"ך" / "תנך")
    const t = bare(title);
    for (let i = 0; i < TOP.length; i++) if (bare(TOP[i]) === t) return i;
    return NONE;
  }

  function generationRank(title) {
    const t = bare(title);
    for (let g = 0; g < GENERATIONS.length; g++) {
      for (let k = 0; k < GENERATIONS[g].length; k++) {
        const word = GENERATIONS[g][k];
        if (t === word || (' ' + t + ' ').indexOf(' ' + word + ' ') !== -1) return g;
      }
    }
    return NONE;
  }

  /** Sorts sibling categories (inner levels). Stable: unknown names keep their place among themselves. */
  function sortInner(categories) {
    const names = categories.map(function (c) { return bare(c.title); });
    for (let k = 0; k < KNOWN.length; k++) {
      const list = KNOWN[k];
      const hits = names.filter(function (n) { return list.indexOf(n) !== -1; }).length;
      if (hits >= 2) {
        return stable(categories, function (c) {
          const at = list.indexOf(bare(c.title));
          return at === -1 ? NONE : at;
        });
      }
    }
    const ranked = categories.filter(function (c) { return generationRank(c.title) !== NONE; }).length;
    if (ranked < 2) return categories.slice();
    return stable(categories, function (c) { return generationRank(c.title); });
  }

  function stable(list, rankOf) {
    return list
      .map(function (item, i) { return { item, i, r: rankOf(item) }; })
      .sort(function (a, b) { return a.r - b.r || a.i - b.i; })
      .map(function (x) { return x.item; });
  }

  /** Sorts the tree in place (and returns it). */
  function sortTree(tree) {
    if (!tree) return tree;
    if (Array.isArray(tree.categories)) {
      tree.categories = stable(tree.categories, function (c) { return topRank(c.title); });
      tree.categories.forEach(function walk(node) {
        if (!Array.isArray(node.categories) || !node.categories.length) return;
        node.categories = sortInner(node.categories);
        node.categories.forEach(walk);
      });
    }
    return tree;
  }

  return { TOP, sortTree, sortInner, topRank, generationRank };
});
