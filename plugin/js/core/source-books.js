/*
 * Source books vs. commentators in the library tree.
 *  - sourceBooks(node): the books of a category without its commentators
 *    (used by "ספר המקור בלבד" in the corpus dialog);
 *  - tanakhBooks(tree): the books of the Tanakh itself, without commentators
 *    and translations (used by "כתבי הקודש" in the results generation filter).
 * The library tree does not mark which book is a commentary, so this is by name:
 * a category whose name says commentators / generations / translations is
 * skipped, and so is a book named "X על Y" or "תרגום ...".
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BISourceBooks = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function bare(title) {
    return String(title || '').replace(/[״“”"׳’'`]/g, '').replace(/[֑-ׇ]/g, '').replace(/\s+/g, ' ').trim();
  }

  /** Words in a category name that mean it holds commentators, not the source. */
  const COMMENTARY_CATEGORY = [
    'מפרשים', 'מפרש', 'פירושים', 'פירוש', 'פרשנים', 'פרשנות', 'ביאורים', 'ביאור',
    'ראשונים', 'אחרונים', 'גאונים', 'מחברי זמננו', 'מודרניים', 'זמננו',
    'תרגומים', 'תרגום', 'נושאי כלים', 'חידושים', 'הגהות', 'שונות', 'ספרי עזר', 'מסורה',
  ];
  /** A book whose name starts with one of these is a commentary/translation. */
  const COMMENTARY_BOOK_START = ['תרגום', 'פירוש', 'ביאור', 'מפרשי', 'הגהות', 'חידושי'];

  /** The bare title with hyphens, brackets and commas as spaces ("פירוש-על" → "פירוש על"). */
  function words(title) {
    return bare(String(title || '').replace(/[-־–—(),.:;\[\]]/g, ' '));
  }

  function hasWord(name, word) {
    return (' ' + name + ' ').indexOf(' ' + word + ' ') !== -1;
  }

  function isCommentaryCategory(title) {
    const t = words(title);
    // a folder named "על ..." ("על התנך") holds works on the corpus (as KleiKodesh judges it)
    if (t.indexOf('על ') === 0) return true;
    return COMMENTARY_CATEGORY.some(function (w) { return hasWord(t, w); });
  }

  function isCommentaryBook(title) {
    const t = words(title);
    if (hasWord(t, 'על')) return true;
    return COMMENTARY_BOOK_START.some(function (w) { return t === w || t.indexOf(w + ' ') === 0; });
  }

  /** Books of the node and its sub-categories, without commentators. */
  function sourceBooks(node) {
    const out = [];
    (function walk(n) {
      (n.books || []).forEach(function (b) { if (!isCommentaryBook(b.title)) out.push(b); });
      (n.categories || []).forEach(function (c) { if (!isCommentaryCategory(c.title)) walk(c); });
    })(node || {});
    // Inside the Tanakh the source is exactly the 24 books: a sub-folder whose name
    // does not say "commentary" (e.g. "דרשות ודרושים") must not slip in.
    if (node && inTanakhPath(node)) {
      const named = out.filter(function (b) { return isTanakhTitle(b.title); });
      if (named.length) return named;
    }
    return out;
  }

  function inTanakhPath(node) {
    const first = String(node.path || '').split('/').filter(Boolean)[0];
    return bare(first != null ? first : node.title) === 'תנך';
  }

  /** The 24 books of the Tanakh, by the names their parts have in the library. */
  const TANAKH = [
    'בראשית', 'שמות', 'ויקרא', 'במדבר', 'דברים',
    'יהושע', 'שופטים', 'שמואל', 'שמואל א', 'שמואל ב', 'מלכים', 'מלכים א', 'מלכים ב',
    'ישעיה', 'ישעיהו', 'ירמיה', 'ירמיהו', 'יחזקאל', 'תרי עשר',
    'הושע', 'יואל', 'עמוס', 'עובדיה', 'יונה', 'מיכה', 'נחום', 'חבקוק', 'צפניה', 'חגי', 'זכריה', 'מלאכי',
    'תהלים', 'תהילים', 'משלי', 'איוב', 'שיר השירים', 'רות', 'איכה', 'קהלת', 'אסתר',
    'דניאל', 'עזרא', 'נחמיה', 'עזרא ונחמיה', 'עזרא נחמיה',
    'דברי הימים', 'דברי הימים א', 'דברי הימים ב',
  ];
  const TANAKH_SET = {};
  TANAKH.forEach(function (name) { TANAKH_SET[name] = true; });

  function isTanakhTitle(title) {
    return !!TANAKH_SET[bare(title)];
  }

  /** The Tanakh category at the top of the tree (by name, with or without quote marks). */
  function tanakhNode(tree) {
    const cats = (tree && tree.categories) || [];
    for (let i = 0; i < cats.length; i++) if (bare(cats[i].title) === 'תנך') return cats[i];
    return null;
  }

  /** The books of the Tanakh itself; by the known names, else the source books of the Tanakh category. */
  function tanakhBooks(tree) {
    const node = tanakhNode(tree);
    if (!node) return [];
    const sources = sourceBooks(node);
    const named = sources.filter(function (b) { return isTanakhTitle(b.title); });
    return named.length ? named : sources;
  }

  return { bare, isCommentaryCategory, isCommentaryBook, sourceBooks, isTanakhTitle, tanakhNode, tanakhBooks };
});
