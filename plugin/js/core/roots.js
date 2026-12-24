/*
 * Root search (חיפוש שורש) without a dictionary: a 3-letter root becomes one
 * regex made of "sub-roots" (שורשי משנה), one small pattern per family of
 * forms. Whole roots (שלמים) use one pattern with letters allowed between the
 * root letters; weak roots (פ"נ, ל"ה, ע"ו, ע"י, פ"י, ע"ע) add sub-roots
 * without the letter that drops, each with its OWN allowed letters, so that a
 * two-letter sub-root does not catch common unrelated words.
 *
 * defective (כתיב חסר): when false, sub-roots whose vowel letter is what tells
 * them apart from unrelated words require that letter (יפול, not יפל/תפלה).
 *
 * The fragment has no word boundaries: the engine adds them at both edges of
 * a line pattern, and regex.js joins columns with spaces.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./conjugate.js') : root.BIConjugate);
  if (isNode) module.exports = api;
  else root.BIRoots = api;
})(typeof self !== 'undefined' ? self : this, function (Conj) {
  'use strict';

  const FINAL_OF = { 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' };
  const REGULAR_OF = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

  /** Letters allowed before / after the root. */
  const LEAD_WIDE = '[והבכלמשניתא]{0,4}';
  const LEAD = '[והבכלמש]{0,3}';
  // up to 4 letters, or the long noun endings (מושבותיכם, מושבותיהם, מושבותינו)
  const TRAIL = '(?:[ויהתמםןנכך]{0,4}|ו?תי(?:כם|כן|הם|הן|נו|המה))';
  /** The wide envelope of every lead and trail, for a shortened engine pattern. */
  const ANY_LEAD = '[והבכלמשניתא]{0,4}';
  const ANY_TRAIL = '[ויהתמםןנכך]{0,6}';
  // קידומות ארמיות: ד / דא (also after ו, כ, מ, א); the other letters are in the leads already.
  const AR_LEAD = '(?:[ואכמ]?ד[אלב]?)?';
  // תבנית ארמית: also the Aramaic endings (אמרא, אמרין, אמרתא, אמריה, אמרוהי).
  const AR_TRAIL = '(?:[ויהתמםןנכךא]{0,4}|ו?תי(?:כם|כן|הם|הן|נו|המה)|[ויתנ]{0,3}(?:והי|ייהו|הון|הו))';
  /** Room for the patterns of a root inside the 300-character pattern of the engine. */
  const PATTERN_BUDGET = 285;

  /** Root text -> 3 regular letters, or null when it is not a 3-letter root. */
  function parseRoot(text) {
    const clean = String(text == null ? '' : text)
      .replace(/[֑-ׇ]/g, '')
      .replace(/[״׳"']/g, '')
      .trim();
    if (!/^[א-ת]{3}$/.test(clean)) return null;
    return Array.from(clean).map(function (c) { return REGULAR_OF[c] || c; });
  }

  function isRoot(text) { return parseRoot(text) !== null; }

  /** A letter that may stand at the end of the word (regular or final form). */
  function endish(letter) {
    return FINAL_OF[letter] ? '[' + letter + FINAL_OF[letter] + ']' : letter;
  }
  /** A letter that must end the word. */
  function finalForm(letter) { return FINAL_OF[letter] || letter; }

  /** Letters allowed between the first and second root letter (ת of התפעל after ש/ס, ט after צ, ד after ז). */
  function firstGap(a) {
    if (a === 'ש' || a === 'ס') return '[וית]?';
    if (a === 'צ') return '[ויט]?';
    if (a === 'ז') return '[ויד]?';
    return '[וי]?';
  }

  const GIZRA_NAMES = {
    whole: 'שלמים',
    pn: 'פ"נ',
    py: 'פ"י',
    pa: 'פ"א',
    ev: 'ע"ו',
    ey: 'ע"י',
    ee: 'ע"ע (כפולים)',
    lh: 'ל"ה',
    la: 'ל"א',
    lt: 'ל"ת',
    sp: 'חריגים',
  };

  /** Irregular roots with forms of their own. */
  const SPECIAL = { 'לקח': true, 'הלכ': true, 'נתנ': true };
  /** פ"נ verbs whose future has no ו (ישא, יגש). */
  const PN_NO_VAV = { 'נגש': true, 'נשא': true, 'נסע': true, 'נשכ': true, 'נשק': true, 'נגע': true, 'נטע': true };

  /** Weak-root classes guessed from the letters (more than one may apply). */
  function gizrot(letters) {
    const a = letters[0];
    const b = letters[1];
    const c = letters[2];
    const out = ['whole'];
    if (a === 'נ') out.push('pn');
    if (a === 'י') out.push('py');
    if (a === 'א') out.push('pa');
    if (b === 'ו') out.push('ev');
    if (b === 'י') out.push('ey');
    if (b === c) out.push('ee');
    if (c === 'ה') out.push('lh');
    if (c === 'א') out.push('la');
    if (c === 'ת') out.push('lt');
    if (SPECIAL[a + b + c]) out.push('sp');
    return out;
  }

  /** The gizrot searched: those of the letters, and the ones added by the user. */
  function kindsOf(letters, opts) {
    const p = prefsOf(letters);
    const extra = (opts && opts.extra) || (p && p.extra) || [];
    const own = gizrot(letters);
    return own.concat(extra.filter(function (g) { return GIZRA_NAMES[g] && g !== 'sp' && own.indexOf(g) === -1; }));
  }

  /**
   * Sub-roots of a root: [{ gizra, label, form, pattern, lead, core, trail, examples }].
   * label = the letters that must be in the word; form = which נטייה / בניין it is.
   * opts: { defective, extra: [gizra ids to build although the letters do not say so] }.
   *
   * Rule (checked by tests/roots.test.js): the patterns of one gizra may drop or
   * change only the letter of that gizra. A pattern that drops two letters (פ"נ
   * with ל"ה, פ"י with ל"ה, ע"ו with ל"א) is built only when the second letter
   * of the root really is that letter, never just because that gizra was added.
   */
  function subRoots(letters, opts) {
    const level = levelOf(opts);
    if (level === 1) return wideSubRoots(letters, opts);
    // levels 2-4: one pattern per בניין and זמן (js/core/conjugate.js)
    const kinds = kindsOf(letters, opts);
    const special = !SPECIAL[letters.join('')] ? [] : wideSubRoots(letters, opts)
      .filter(function (s) { return s.gizra === 'sp'; })
      .map(function (s) {
        const at = s.form.indexOf('הפעיל') === 0 ? ['bh', 'past'] : s.form.indexOf('עתיד') === 0 ? ['bq', 'fut']
          : s.form.indexOf('ציווי') === 0 ? ['bq', 'imp'] : s.form.indexOf('מקור') === 0 ? ['bq', 'inf'] : ['bq', 'past'];
        return { bin: at[0], tense: at[1], lead: s.lead, core: s.core, trail: s.trail, examples: s.examples.slice(0, 2) };
      });
    return Conj.build(letters, {
      kinds, level, special,
      defective: !!(opts && opts.defective), aramaicSuffix: !!(opts && opts.aramaicSuffix),
      binyanim: level >= 4 ? binyanimInTanakh(letters) : null,
      strict: !!(opts && opts.strict),
    });
  }

  /** Level 1: the wide patterns by families of forms (one search). */
  function wideSubRoots(letters, opts) {
    const def = !!(opts && opts.defective);
    const a = letters[0];
    const b = letters[1];
    const c = letters[2];
    const list = [];
    // stem: a shorter core whose matches, with any ending, include those of core
    function add(gizra, label, form, lead, core, trail, examples, stem) {
      if (opts && opts.aramaicSuffix && trail === TRAIL) trail = AR_TRAIL;
      const pattern = lead + core + trail;
      if (!list.some(function (s) { return s.gizra === gizra && s.pattern === pattern; })) {
        list.push({ gizra, label, form, pattern, lead, core, trail, stem: stem || core, examples: examples || [] });
      }
    }
    const C = finalForm(c);
    const B = finalForm(b);
    const kinds = kindsOf(letters, opts);
    const has = function (g) { return kinds.indexOf(g) !== -1; };
    /** מקור of פ"נ / פ"י: לשבת, משבת, בשבתו, גשתו. It needs a prefix or a
     *  suffix: the bare two letters and ת are another word (שבת). */
    function infinitive(gizra) {
      const x = b + c + 'ת';
      const end = '(?:ו|י|ם|ן|ך|כם|כן|ה|נו|יך|ינו)';
      add(gizra, x, 'מקור (עם קידומת או סיומת)', '', '(?:[וש]{0,2}[בכלמ]{1,2}' + x + end + '?|[וש]{0,2}' + x + end + ')', '',
        ['ל' + x, 'מ' + x, 'ב' + x + 'ו', x + 'ו'], x);
    }
    /** ציווי: שב, שבו, דע, גש, סעו. */
    function imperative(gizra) {
      add(gizra, b + C, 'ציווי', '[וש]?', b + '(?:' + C + '|' + c + '(?:ו|י|ה|נה))', '', [b + C, b + c + 'ו', b + c + 'י'], b + endish(c));
    }

    // שלמים: all three letters, vowel letters between them.
    add('whole', a + b + C, 'כל אותיות השורש', LEAD_WIDE, a + firstGap(a) + b + '[וי]?' + endish(c), TRAIL,
      [a + b + C, a + 'ו' + b + C, 'י' + a + b + C, 'נ' + a + b + C, a + b + 'י' + c + 'ה']);

    // תבנית ארמית of a ל"ה root: בנא, בנאה (א in place of the ה).
    if (opts && opts.aramaicSuffix && has('lh')) {
      add('lh', a + b + 'א', 'סיומת ארמית (א במקום ה)', LEAD_WIDE, a + '[וי]?' + b + '[אי]', TRAIL, [a + b + 'א'], a + '[וי]?' + b);
    }

    if (has('pn')) {
      // יפול, תפול; ישא, יגש (a future without ו). כתיב חסר: יפל, ויפל.
      const vav = def || 'אעח'.indexOf(c) !== -1 || PN_NO_VAV[a + b + c] ? 'ו?' : 'ו';
      add('pn', 'י' + b + C, 'עתיד (ה־נ נופלת)', LEAD, '[יתאנ]' + b + vav + endish(c), TRAIL,
        ['י' + b + 'ו' + C, 'ת' + b + 'ו' + C].concat(vav === 'ו?' ? ['וי' + b + C] : []));
      // הפיל, יפיל, מפיל; הופל, מופל. כתיב חסר: הפל, והפלתי.
      add('pn', 'ה' + b + C, 'הפעיל והופעל', LEAD, '(?:[הימנ]' + b + (def ? 'י?' : 'י') + '|[המ]ו' + b + ')' + endish(c), TRAIL,
        ['ה' + b + 'י' + C, 'מ' + b + 'י' + C, 'ה' + 'ו' + b + C].concat(def ? ['וה' + b + c + 'תי'] : []));
      imperative('pn');
      infinitive('pn');
      // שם דבר: מפל, מתן, מסע.
      add('pn', 'מ' + b + C, 'שם דבר', LEAD, 'מ' + b + endish(c), TRAIL, ['מ' + b + C, 'מ' + b + c + 'ים']);
    }
    if (has('py')) {
      // תשב, אשב, נשב, תדע (עתיד קל; the י drops).
      add('py', 'ת' + b + C, 'עתיד (ה־י נופלת)', LEAD, '[תאנ]' + b + endish(c), TRAIL, ['ת' + b + C, 'א' + b + C, 'נ' + b + C]);
      imperative('py');
      infinitive('py');
      // שם דבר: משב, מושב, מושבה, מושבותיכם.
      add('py', 'מ' + b + C, 'שם דבר', LEAD, 'מו?' + b + endish(c), TRAIL, ['מו' + b + C, 'מו' + b + c + 'ה', 'מו' + b + c + 'ותיכם']);
      // הושיב, יושיב, נושב, תושב: the י turns into ו, always after a prefix.
      add('py', 'ו' + b + C, 'ה־י הופכת לו (חייבת קידומת)', LEAD, '[המתניא]ו' + b + 'י?' + endish(c), TRAIL,
        ['הו' + b + 'י' + C, 'נו' + b + C, 'תו' + b + C]);
    }
    if (has('pa')) {
      // לומר, לאכול in the short form.
      add('pa', 'לו' + b + C, 'מקור (ה־א נופלת)', '[וש]?', 'לו' + b + endish(c), TRAIL, ['לו' + b + C]);
      // אמר in the future without a second א: אכל, תאכל are found by the whole pattern.
      add('pa', 'וא' + b + C, 'עתיד, גוף ראשון', 'ו', 'א' + b + endish(c), TRAIL, ['וא' + b + C]);
    }
    if (has('lh')) {
      // בניתי, בנינו, בנו, בנייה, בניין (the ה drops).
      add('lh', a + b + 'י', 'עבר ושם דבר (ה־ה נופלת)', LEAD_WIDE,
        a + '[וי]?' + b + '(?:ית(?:י|ם|ן|ה|יה|יו|ים|ינו|ני|ך|הו)?|ינו|ייה|יין|ינה|יך|ו(?:ה|ם|ן|ני|נו|ך|הו|כם|ת(?:י|יו|ם|ו|ה|כם))?|ת(?:ה|ו|ם|ך|כם)|ני|ך)', '',
        [a + b + 'יתי', a + b + 'ו', a + b + 'ייה'], a + '[וי]?' + b);
      // בונים, בונות, בנוי.
      add('lh', a + 'ו' + b, 'בינוני ופעול', LEAD_WIDE, '(?:' + a + 'ו' + b + '(?:ים|ות|י|ת|ך|יך|יהם)|' + a + b + 'ו(?:י|יה|יים|יות))', '',
        [a + 'ו' + b + 'ים', a + 'ו' + b + 'ות', a + b + 'וי'], a + 'ו?' + b + '[ויתך]');
      // לבנות, ולבנות.
      add('lh', a + b + 'ות', 'מקור (חייבת קידומת ל)', '[וה]?', 'ל' + a + b + 'ות', TRAIL, ['ל' + a + b + 'ות']);
      // ויבן, ויעש, ותעש, וירא (short future): the word ends after the second letter.
      add('lh', 'י' + a + B, 'עתיד מקוצר', '(?:[וש]?י|ו[תאנ])', a + B, '', ['וי' + a + B, 'ות' + a + B]);
    }
    if (has('pn') && has('lh') && c === 'ה') {
      // הכה, מכה, יטה, הטיתי; ויך, ויט.
      add('pn', 'ה' + b, 'הפעיל (נופלות ה־נ וה־ה)', LEAD, '[הימתאנ]' + b + '(?:ה|ו|ית|יתי|ית[םן]|ינו|ים|ות|ני|הו|ך)', '', ['ה' + b + 'ה', 'מ' + b + 'ה'], '[הימתאנ]' + b);
      add('pn', 'י' + B, 'עתיד מקוצר (נופלות ה־נ וה־ה)', 'ו?', '[יתאנ]' + B, '', ['וי' + B]);
    }
    if (has('py') && has('lh') && c === 'ה') {
      // הורה, מורה, תורה, הודו, מודים.
      add('py', 'הו' + b, 'ה־י הופכת לו, ה־ה נופלת', LEAD, '[המתי]ו' + b + '(?:ה|ו|ים|ות|ית|יתי|ינו|אה|ך)', '', ['הו' + b + 'ה', 'מו' + b + 'ים'], '[המתי]ו' + b);
    }
    if (has('ev') || has('ey')) {
      const g = has('ev') ? 'ev' : 'ey';
      // עבר ובינוני: קם, בא, קמו, באה, קמתי, באים.
      add(g, a + C, 'עבר ובינוני', LEAD, a + '(?:' + C + '|' + c + '(?:ו|ה|י|תי|ת|תם|תן|נו|ים|ות|ני|ך))', '', [a + C, a + c + 'ו', a + c + 'תי'], a + endish(c));
      // הקים, יקים, מקים, הבין; כתיב חסר: ויקם, הקם.
      add(g, 'ה' + a + C, 'הפעיל', LEAD, '[המית]' + a + (def ? 'י?' : 'י') + endish(c), TRAIL,
        ['ה' + a + 'י' + C, 'י' + a + 'י' + C, 'מ' + a + 'י' + C].concat(def ? ['וי' + a + C] : []));
      // הקמתי, הבאת, הביאותי.
      add(g, 'ה' + a + c + 'ת', 'הפעיל, עבר בגוף ראשון ושני', LEAD, 'ה' + a + 'י?' + c + 'ו?(?:תי|ת|תם|תן|נו|תיו|תיך)', '', ['ה' + a + c + 'תי'], 'ה' + a + 'י?' + c);
      // הוקם, מוקם, הובא.
      add(g, 'ו' + a + C, 'הופעל (חייבת קידומת)', LEAD, '[המ]ו' + a + endish(c), TRAIL, ['הו' + a + C, 'מו' + a + C]);
      // שם דבר: מצב, מקמה.
      add(g, 'מ' + a + C, 'שם דבר', LEAD, 'מ' + a + endish(c), TRAIL, ['מ' + a + C]);
    }
    if (has('ev') && has('la') && b === 'ו' && c === 'א') {
      // ויבא, תבא, אבא: written without the ו.
      add('ev', 'י' + a + c, 'עתיד בלי ו', LEAD, '[יתאנ]' + a + c, TRAIL, ['וי' + a + c, 'ת' + a + c + 'ו']);
    }
    if (has('ev')) {
      // קומם, רומם (פולל).
      add('ev', a + 'ו' + c + C, 'פולל', LEAD_WIDE, a + (def ? 'ו?' : 'ו') + c + endish(c), TRAIL, [a + 'ו' + c + C]);
    }
    if (has('ee')) {
      // תם, קל, סבו, סבותי.
      add('ee', a + B, 'עבר ובינוני', LEAD, a + '(?:' + B + '|' + b + '(?:ו|ה|י|תי|ת|תם|נו|ותי|ים|ות|ני|ך))', '', [a + B, a + b + 'ו', a + b + 'ותי'], a + endish(b));
      // יסוב, תסוב; כתיב חסר: ויסב.
      add('ee', 'י' + a + B, 'עתיד', LEAD, '[יתאנ]' + a + (def ? 'ו?' : 'ו') + endish(b), TRAIL, ['י' + a + 'ו' + B, 'ת' + a + 'ו' + B]);
      // הסב, נסב, הוסב, מוסב.
      add('ee', 'ה' + a + B, 'הפעיל, הופעל ונפעל', LEAD, '[המנ]ו?' + a + endish(b), TRAIL, ['ה' + a + B, 'נ' + a + B, 'הו' + a + B]);
      // שם דבר: מגן, מסבה.
      add('ee', 'מ' + a + B, 'שם דבר', LEAD, 'מ' + a + endish(b), TRAIL, ['מ' + a + B, 'מ' + a + b + 'ה']);
    }
    if (has('la')) {
      // מצוי, קרוי, מצינו (the א turns into a vowel letter).
      add('la', a + b + 'וי', 'פעול (ה־א נופלת)', LEAD_WIDE, a + '[ו]?' + b + '(?:וי|ויה|ויים|ינו|ינן)', '', [a + b + 'וי', a + b + 'ינו']);
    }
    if (has('lt')) {
      // כרתי, כרתנו: the ת of the root and of the ending are written once.
      add('lt', a + b + 'ת', 'עבר (ת אחת)', LEAD_WIDE, a + '[וי]?' + b + '(?:תי|תם|תן|נו)', '', [a + b + 'תי']);
    }
    const key = a + b + c;
    if (key === 'לקח') {
      add('sp', 'יקח', 'עתיד', LEAD, '[יתאנ]ו?קח', TRAIL, ['יקח', 'אקח', 'תקחו']);
      add('sp', 'קח', 'ציווי', '[וש]?', 'קח(?:ו|י|ה|נה|נו|ם|ני)?', '', ['קח', 'קחו']);
      add('sp', 'קחת', 'מקור', LEAD, 'קחת', TRAIL, ['לקחת', 'קחתו']);
    }
    if (key === 'הלכ') {
      add('sp', 'ילך', 'עתיד', LEAD, '[יתאנ]ל[כך]', TRAIL, ['ילך', 'אלך', 'תלכו']);
      add('sp', 'לך', 'ציווי', '[וש]?', 'ל(?:ך|כו|כי|כה|כנה)', '', ['לך', 'לכו']);
      add('sp', 'לכת', 'מקור', LEAD, 'לכת', TRAIL, ['ללכת', 'לכתו']);
      add('sp', 'ולך', 'הפעיל (חייבת קידומת)', LEAD, '[המיתנא]ולי?[כך]', TRAIL, ['הוליך', 'מוליך']);
    }
    if (key === 'נתנ') {
      add('sp', 'יתן', 'עתיד', LEAD, '[יתאנ]ת[ןנ]', TRAIL, ['יתן', 'אתן', 'תתנו']);
      add('sp', 'תן', 'ציווי', '[וש]?', 'ת(?:ן|נו|ני|נה)', '', ['תן', 'תנו']);
      add('sp', 'תת', 'מקור (חייבת קידומת)', '[ובכלמש]{0,3}', 'תת', TRAIL, ['לתת', 'בתתו']);
      add('sp', 'נתת', 'עבר', LEAD, 'נת(?:תי|ת|תם|תן|נו|תיו|תיך|תיה)', TRAIL, ['נתתי', 'ונתתם']);
    }
    return list;
  }

  // ── רמת דיוק ──────────────────────────────────────────────────────────
  const LEVELS = [1, 2, 3, 4];
  let LEVEL = 2;
  function setLevel(n) { LEVEL = LEVELS.indexOf(Number(n)) !== -1 ? Number(n) : 2; }
  function level() { return LEVEL; }
  function levelOf(opts) { return (opts && opts.level) || LEVEL; }

  /** Level 4: only the בניינים that the verbs of this root have in the Tanakh; null = all. */
  function binyanimInTanakh(letters) {
    const lemmas = tanakhCandidates(letters).filter(function (c) { return c.on; }).map(function (c) { return c.num; });
    const ids = { 'קל': 'bq', 'נפעל': 'bn', 'פיעל': 'bp', 'פועל': 'bu', 'הפעיל': 'bh', 'הופעל': 'bo', 'התפעל': 'bt' };
    const out = {};
    tanakhInflections(lemmas).b.forEach(function (x) { if (ids[x.name]) out[ids[x.name]] = true; });
    return Object.keys(out).length ? out : null;
  }

  /*
   * Words written like a form of a root that are almost always another word
   * (checked in the plugin). Keys are roots in regular letters; an entry is
   * [the level from which it applies, prefixes of the word, the words].
   */
  const ANY_PREFIX = '[ושהבכלמד]{0,3}';
  const COLLISIONS = {
    'נפל': [[2, ANY_PREFIX, 'אפילו|תפילה|תפילות|תפילת|תפילין|תפלה|תפלות|תפלת|תפלתי|תפלתו|תפל']],
    'בנה': [[2, 'ו?', 'בני|בנים|בנות'], [2, '[ושבל]{0,3}', 'בניו|בניה|בניהם|בניך|בנותיו|בנים|בני'], [2, 'ה', 'בנים|בנות'], [2, ANY_PREFIX, 'אבן|אבנים|אבני|לבנה|לבונה|לבונתה|מלבן|מלבנין|בינוני|שושבינות|הבנת|התבונן|הבינהו|הבינם']],
    'בינ': [[2, ANY_PREFIX, 'בונין|אבן|אבנים|אבני|תבן|תבנית|תבניות|שאובין|נבנה|יבנה|כותבין|שכתבנו|מלבן|מלבנים|מלבנות|לבן|לבובין|לבונה|לבונתה|הבנוי|שושבינות|בינתים|ביניהם|ביניהן|ביניהו|ביניכם|בינינו']],
    'סבב': [[2, '[ושבכ]{0,2}', 'סבת|סבתו|סבתה|סבתם|סבתי|סבין|סובין'], [2, ANY_PREFIX, 'מסובך|הוסבך|סובך|בסבנה']],
    'קומ': [[2, ANY_PREFIX, 'משקים|דקים|שוקים|דבוקים|דבקים|בודקים|שולקים|דולקים|דלקים|תקם|נקם|נקמה|נקמת|נקמו|נקמני|נקמתי']],
    'נגש': [[2, ANY_PREFIX, 'גשם|גשמים|גשמי|גשמה|אגושה|אגוש|מגשים|מגשת']],
    'קרא': [[2, '[וה]?', 'קראים'], [2, ANY_PREFIX, 'קרנו']],
    'ישב': [[2, '', 'שבת'], [2, 'ו?', 'ישובו|נשבה'], [3, '[ובהמ]{0,3}', 'שבת|שבתות']],
    'נטה': [[3, ANY_PREFIX, 'מטה|מטות']],
    'ידע': [[3, ANY_PREFIX, 'דעת']],
    'שוב': [[3, ANY_PREFIX, 'שבת']],
    'שבב': [[3, ANY_PREFIX, 'שבת']],
    'אמם': [[3, 'ו?', 'אם']],
    'עלל': [[3, 'ו?', 'על|עליו']],
    'מנן': [[3, 'ו?', 'מן']],
    'שמם': [[3, 'ו?', 'שם|שמו|שמה|שמים']],
    'אתת': [[3, 'ו?', 'את']],
  };
  /* The user's changes to the list: root -> { add: [words], remove: [words] }. */
  let USER_WORDS = {};
  function setCollisions(map) { USER_WORDS = map && typeof map === 'object' ? map : {}; }
  function userWords(key) {
    const u = USER_WORDS[key] || {};
    const clean = function (list) { return (Array.isArray(list) ? list : []).filter(function (w) { return /^[א-ת]+$/.test(w); }); };
    return { add: clean(u.add), remove: clean(u.remove) };
  }
  /** The built-in words of a root: [{ word, level, prefixed }]. */
  function builtinWords(key) {
    const out = [];
    (COLLISIONS[key] || []).forEach(function (x) {
      x[2].split('|').forEach(function (word) {
        if (!out.some(function (o) { return o.word === word; })) out.push({ word, level: x[0], prefixed: !!x[1] });
      });
    });
    return out;
  }
  function collisionRoots() {
    return uniq(Object.keys(COLLISIONS).concat(Object.keys(USER_WORDS))).sort();
  }
  function collisionGuard(letters, opts) {
    const lv = levelOf(opts);
    const key = letters.join('');
    const user = userWords(key);
    const parts = (COLLISIONS[key] || []).filter(function (x) { return lv >= x[0]; }).map(function (x) {
      return [x[1], x[2].split('|').filter(function (w) { return user.remove.indexOf(w) === -1; })];
    });
    // a word added by the user: the word itself, also with ו, at every level
    parts.push(['ו?', user.add]);
    return parts.filter(function (x) { return x[1].length; })
      .map(function (x) { return '(?!' + x[0] + '(?:' + x[1].join('|') + ')(?![א-ת]))'; }).join('');
  }

  /*
   * Choices made in the window "צורות השורש", per root (3 regular letters):
   * { off: [gizra ids turned off], offSubs: [sub-root labels turned off] }.
   * Kept here so that every caller (compile, verify, preview) sees the same.
   */
  let PREFS = {};
  function setPrefs(map) { PREFS = map && typeof map === 'object' ? map : {}; }
  function prefsOf(letters) { return PREFS[letters.join('')] || null; }

  /** The sub-roots actually searched: subRoots minus what was turned off (never empty). */
  function activeSubRoots(letters, opts) {
    let all = subRoots(letters, opts);
    if (opts && opts.noNouns) { const verbs = all.filter(function (s) { return s.group !== 'nouns'; }); if (verbs.length) all = verbs; }
    const p = prefsOf(letters);
    if (!p) return all;
    const offG = p.off || [];
    const offS = p.offSubs || [];
    const on = all.filter(function (s) { return offG.indexOf(s.gizra) === -1 && offS.indexOf(s.label) === -1; });
    return on.length ? on : all.slice(0, 1);
  }

  function group(list) { return list.length === 1 ? list[0] : '(?:' + list.join('|') + ')'; }
  function uniq(list) { return list.filter(function (x, i) { return list.indexOf(x) === i; }); }
  function by(list, key) {
    const keys = uniq(list.map(function (s) { return s[key]; }));
    return keys.map(function (k) { return { key: k, items: list.filter(function (s) { return s[key] === k; }) }; });
  }

  /** The same words as the sub-roots one beside the other; a shared ending and lead are written once. */
  function factored(subs) {
    return group(by(subs, 'trail').map(function (t) {
      return group(by(t.items, 'lead').map(function (l) {
        return l.key + group(l.items.map(function (s) { return s.core; }));
      })) + t.key;
    }));
  }

  /** The exact regex fragment of the active sub-roots of a root. */
  function fullOf(letters, opts) {
    // strict: the check of the found words; the engine keeps the shorter patterns
    const subs = activeSubRoots(letters, Object.assign({}, opts, { strict: true }));
    const body = levelOf(opts) === 1 ? factored(subs) : group(uniq(subs.map(function (s) { return s.pattern; })));
    return collisionGuard(letters, opts) + (opts && opts.aramaicPrefix ? AR_LEAD + '(?:' + body + ')' : body);
  }

  /*
   * Levels 2-4: the patterns of a root may not fit in one search of the engine
   * (300 characters). They are then sent as several searches ("chunks"), by time
   * group first; every found line is still checked against the exact fragment.
   */
  const MAX_CHUNKS = 8;
  function engineForm(subs, budget, ar, c) {
    function lead(p) { return ar ? AR_LEAD + '(?:' + p + ')' : p; }
    if (!subs.length) return '';
    const full = factored(subs);
    if (full.length <= budget) return lead(full);
    // One wide envelope of prefixes and endings around the stems; the third
    // letter stays wherever the stem is followed by it.
    const third = '(?:' + finalForm(c) + '|' + c;
    const withC = [];
    const without = [];
    subs.forEach(function (s) {
      const has = s.trail.indexOf(third) === 0 || s.trail.indexOf(c + 'ו?') === 0;
      (has ? withC : without).push(s.core);
    });
    const parts = [];
    if (withC.length) parts.push(group(uniq(withC)) + endish(c));
    if (without.length) parts.push(group(uniq(without)));
    const wide = '[והבכלמשניתאד]{0,5}' + group(parts) + '[ויהתמםןנכךא]{0,6}';
    return wide.length <= budget ? lead(wide) : null;
  }
  const chunkCache = {};
  function engineChunks(letters, opts) {
    const subs = activeSubRoots(letters, opts);
    const ar = !!(opts && opts.aramaicPrefix);
    const budget = PATTERN_BUDGET - (ar ? AR_LEAD.length + 4 : 0);
    const key = budget + '|' + factored(subs);
    if (chunkCache[key]) return chunkCache[key];
    const order = ['past', 'future', 'nouns'];
    const sorted = subs.slice().sort(function (x, y) { return order.indexOf(x.group) - order.indexOf(y.group); });
    const out = [];
    let acc = [];
    sorted.forEach(function (s) {
      if (engineForm(acc.concat(s), budget, ar, letters[2]) !== null) { acc.push(s); return; }
      if (acc.length) out.push(engineForm(acc, budget, ar, letters[2]));
      acc = [s];
    });
    if (acc.length) out.push(engineForm(acc, budget, ar, letters[2]));
    const ok = out.filter(Boolean);
    return (chunkCache[key] = ok.length ? ok.slice(0, MAX_CHUNKS) : [ANY_LEAD + letters.join('?') + '?[א-ת]{0,6}']);
  }
  /** While one of the searches of a root is compiled: { root, i }; else null. */
  let chunkAt = null;
  function setChunk(rootKey, i) { chunkAt = rootKey ? { root: rootKey, i } : null; }
  /** In how many searches this root is sent (1 = one). */
  function chunkCount(text, opts) {
    const letters = parseRoot(text);
    if (!letters || usesTanakh(text) || levelOf(opts) === 1) return 1;
    return engineChunks(letters, opts).length;
  }

  /**
   * What is sent to the engine: the exact fragment when it fits, else a shorter
   * and wider one; the plugin then checks every found line against the exact
   * fragment.
   */
  function patternsOf(letters, opts) {
    if (levelOf(opts) > 1) {
      const chunks = engineChunks(letters, opts);
      if (chunks.length === 1) return chunks[0];
      if (chunkAt && chunkAt.root === letters.join('')) return chunks[Math.min(chunkAt.i, chunks.length - 1)];
      // not one of the searches of this root (a tab of Otzaria, a second long root): the wide patterns
      opts = Object.assign({}, opts, { level: 1 });
    }
    const subs = activeSubRoots(letters, opts);
    const ar = !!(opts && opts.aramaicPrefix);
    const budget = PATTERN_BUDGET - (ar ? AR_LEAD.length + 4 : 0);
    function lead(p) { return ar ? AR_LEAD + '(?:' + p + ')' : p; }
    const anyTrail = opts && opts.aramaicSuffix ? '[ויהתמםןנכךא]{0,6}' : ANY_TRAIL;
    const full = factored(subs);
    if (full.length <= budget) return lead(full);
    // One common lead.
    const wide = ANY_LEAD + group(by(subs, 'trail').map(function (t) {
      return group(uniq(t.items.map(function (s) { return s.core; }))) + t.key;
    }));
    if (wide.length <= budget) return lead(wide);
    // The stems only, with one common ending.
    const stems = uniq(subs.map(function (s) { return s.stem; }));
    const some = [];
    for (let i = 0; i < stems.length; i++) {
      if ((ANY_LEAD + group(some.concat(stems[i])) + anyTrail).length > budget) break;
      some.push(stems[i]);
    }
    return lead(ANY_LEAD + group(some) + anyTrail);
  }

  /** The exact fragment of a root, by the patterns. */
  function fullPattern(text, opts) {
    const letters = parseRoot(text);
    return letters ? fullOf(letters, opts) : null;
  }

  // ── שורש בתנ"ך: the forms of the Open Scriptures Hebrew Bible ────────────
  //
  // BITanakhData (js/data/tanakh-roots.js): heads = root letters (no final
  // letters) -> Strong numbers of the entries written with them; info = number
  // -> [pointed headword, part of speech, numbers it refers to]; forms =
  // number -> every form in the Tanakh (no niqqud, with prefixes/suffixes).
  // Used when the root is set to "תנ"ך" in its window, or automatically when
  // only the Tanakh is chosen for the search.

  let TANAKH = null;
  let tanakhScope = function () { return false; };
  let childrenOf = null;
  function setTanakhData(data) { TANAKH = data && data.heads ? data : null; childrenOf = null; }
  function tanakhData() {
    if (!TANAKH && typeof self !== 'undefined' && self.BITanakhData) setTanakhData(self.BITanakhData);
    return TANAKH;
  }
  /** fn() -> true when the search is on the Tanakh only. */
  function setTanakhScope(fn) { tanakhScope = typeof fn === 'function' ? fn : function () { return !!fn; }; }

  /** Entries of this root: the same letters, and the entries they are related to (both ways). */
  function tanakhCandidates(letters) {
    const D = tanakhData();
    if (!D) return [];
    const direct = D.heads[letters.join('')] || [];
    if (!direct.length) return [];
    if (!childrenOf) {
      childrenOf = {};
      Object.keys(D.info).forEach(function (n) {
        D.info[n][2].forEach(function (r) { (childrenOf[r] = childrenOf[r] || []).push(Number(n)); });
      });
    }
    const out = [];
    function add(n, isDirect) {
      if (out.some(function (c) { return c.num === n; })) return;
      const i = D.info[n];
      if (!i || !D.forms[n]) return;
      const forms = D.forms[n].split(' ');
      out.push({
        num: n, head: i[0], pos: i[1], direct: isDirect, count: forms.length,
        // on by default: the same letters, and related verbs (הלך + ילך)
        on: isDirect || i[1] === 'v',
      });
    }
    direct.forEach(function (n) { add(n, true); });
    direct.forEach(function (n) {
      (D.info[n] ? D.info[n][2] : []).forEach(function (r) { add(r, false); });
      (childrenOf[n] || []).forEach(function (c) { add(c, false); });
    });
    return out;
  }

  const SOURCE_IDS = ['auto', 'tanakh', 'patterns', 'split'];
  let defaultSrc = 'auto';
  let splitSide = null;
  /** The source used for a root that has no choice of its own (the drop-down of "צורות השורש"). */
  function setDefaultSource(v) { defaultSrc = SOURCE_IDS.indexOf(v) !== -1 ? v : 'auto'; }
  function defaultSource() { return defaultSrc; }
  /** While one half of a split search is compiled: "tanakh" | "patterns"; else null. */
  function setSplitSide(side) { splitSide = side === 'tanakh' || side === 'patterns' ? side : null; }

  /** "auto" | "tanakh" | "patterns" | "split": chosen for the root, or the default. */
  function sourceChoice(letters) {
    const p = prefsOf(letters);
    return (p && p.src) || defaultSrc;
  }

  /** Whether this root is searched in two halves (the Tanakh, and the rest). */
  function isSplit(text) {
    const letters = parseRoot(text);
    return !!letters && sourceChoice(letters) === 'split' && tanakhCandidates(letters).length > 0;
  }

  /** Whether this root is searched by the forms of the Tanakh database. */
  function usesTanakh(text) {
    const letters = parseRoot(text);
    if (!letters || !tanakhCandidates(letters).length) return false;
    const choice = sourceChoice(letters);
    if (choice === 'tanakh') return true;
    if (choice === 'patterns') return false;
    if (choice === 'split' && splitSide) return splitSide === 'tanakh';
    try { return !!tanakhScope(); } catch (e) { return false; }
  }

  /** Strong numbers searched for this root (the user's choice, or the defaults). */
  function tanakhLemmas(letters) {
    const cands = tanakhCandidates(letters);
    const p = prefsOf(letters);
    if (p && Array.isArray(p.lemmas)) {
      const chosen = cands.filter(function (c) { return p.lemmas.indexOf(c.num) !== -1; });
      if (chosen.length) return chosen.map(function (c) { return c.num; });
    }
    return cands.filter(function (c) { return c.on; }).map(function (c) { return c.num; });
  }

  // ── נטיות: binyan and tense of the verb forms (BITanakhData.verbs) ─────
  // verbs = number -> per form (same order as forms) its tags joined with '.':
  // stem letter + tense letter of OSHB ("qp"), "A" before Aramaic, "-" = not a verb.
  const BINYAN_ORDER = ['קל', 'נפעל', 'פיעל', 'פועל', 'הפעיל', 'הופעל', 'התפעל', 'אחר'];
  const BINYAN_H = { q: 'קל', Q: 'קל', N: 'נפעל', p: 'פיעל', o: 'פיעל', l: 'פיעל', k: 'פיעל', i: 'פיעל', j: 'פיעל', m: 'פיעל',
    P: 'פועל', O: 'פועל', L: 'פועל', K: 'פועל', M: 'פועל', h: 'הפעיל', c: 'הפעיל', H: 'הופעל',
    t: 'התפעל', r: 'התפעל', f: 'התפעל', D: 'התפעל', w: 'התפעל', y: 'התפעל', z: 'התפעל', v: 'התפעל', u: 'התפעל' };
  const BINYAN_A = { q: 'קל', Q: 'קל', p: 'פיעל', o: 'פיעל', l: 'פיעל', m: 'פיעל',
    h: 'הפעיל', a: 'הפעיל', e: 'הפעיל', s: 'הפעיל', c: 'הפעיל', b: 'הפעיל', H: 'הופעל', G: 'הופעל',
    P: 'התפעל', M: 'התפעל', u: 'התפעל', i: 'התפעל', t: 'התפעל', v: 'התפעל', w: 'התפעל', z: 'התפעל', r: 'התפעל', O: 'התפעל', L: 'התפעל', f: 'התפעל' };
  const TENSE_ORDER = ['עבר', 'עתיד', 'ציווי', 'בינוני', 'פעול', 'מקור', 'אחר'];
  const TENSE = { p: 'עבר', q: 'עבר', i: 'עתיד', w: 'עתיד', h: 'עתיד', j: 'עתיד', v: 'ציווי', r: 'בינוני', s: 'פעול', a: 'מקור', c: 'מקור' };
  function tagParts(tag) {
    const ar = tag.charAt(0) === 'A';
    const st = tag.charAt(ar ? 1 : 0);
    const ty = tag.charAt(ar ? 2 : 1);
    return { b: (ar ? BINYAN_A : BINYAN_H)[st] || 'אחר', t: TENSE[ty] || 'אחר' };
  }
  function noInfl() { return { b: [], t: [] }; }
  function cleanInfl(infl) {
    return { b: (infl && Array.isArray(infl.b) ? infl.b : []).slice(), t: (infl && Array.isArray(infl.t) ? infl.t : []).slice() };
  }
  /** The chosen נטיות of this root ({b: binyanim, t: tenses}; empty = all forms). */
  function tanakhInflection(letters) {
    const p = prefsOf(letters);
    return cleanInfl(p && p.infl);
  }
  function inflActive(infl) { return !!infl && ((infl.b && infl.b.length) || (infl.t && infl.t.length)) > 0; }
  /** Does a form with these tags ("qp.hw") pass the chosen נטיות? */
  function tagsPass(tags, infl) {
    if (!tags || tags === '-') return false;
    return tags.split('.').some(function (tag) {
      const x = tagParts(tag);
      return (!infl.b.length || infl.b.indexOf(x.b) !== -1) && (!infl.t.length || infl.t.indexOf(x.t) !== -1);
    });
  }
  /** The נטיות that occur in these entries, in order, with the number of forms of each. */
  function tanakhInflections(lemmas) {
    const D = tanakhData();
    const b = {}, t = {};
    if (D && D.verbs) {
      (lemmas || []).forEach(function (n) {
        (D.verbs[n] || '').split(' ').forEach(function (tags) {
          if (!tags || tags === '-') return;
          const seenB = {}, seenT = {};
          tags.split('.').forEach(function (tag) {
            const x = tagParts(tag);
            if (!seenB[x.b]) { seenB[x.b] = true; b[x.b] = (b[x.b] || 0) + 1; }
            if (!seenT[x.t]) { seenT[x.t] = true; t[x.t] = (t[x.t] || 0) + 1; }
          });
        });
      });
    }
    return {
      b: BINYAN_ORDER.filter(function (k) { return b[k]; }).map(function (k) { return { name: k, count: b[k] }; }),
      t: TENSE_ORDER.filter(function (k) { return t[k]; }).map(function (k) { return { name: k, count: t[k] }; }),
    };
  }

  /**
   * All the forms (no niqqud) of the chosen entries. With נטיות chosen, only
   * the verb forms analysed with one of them (entries that are not verbs drop out).
   */
  function tanakhForms(text, lemmas, infl) {
    const letters = parseRoot(text);
    const D = tanakhData();
    if (!letters || !D) return [];
    const filter = infl ? cleanInfl(infl) : tanakhInflection(letters);
    const active = inflActive(filter);
    const seen = {};
    const out = [];
    (lemmas || tanakhLemmas(letters)).forEach(function (n) {
      const tags = active ? ((D.verbs && D.verbs[n]) || '').split(' ') : null;
      if (active && !tags[0]) return;
      (D.forms[n] || '').split(' ').forEach(function (f, i) {
        if (active && !tagsPass(tags[i], filter)) return;
        if (f && !seen[f]) { seen[f] = true; out.push(f); }
      });
    });
    return out.sort();
  }

  // ── homographs: the same letters for different entries (ענה = answer / afflict) ──
  // BITanakhData.ctx = form -> { d: entry it usually is, entry: "prev next|..." }:
  // the neighbours of each place in the Tanakh where the form is not the default.
  function letterOnly(w) { return String(w || '').replace(/[^א-ת]/g, ''); }

  /** The entry (Strong number) of a word in the Tanakh by its neighbours, or 0 = not a homograph. */
  function tanakhEntryAt(word, prev, next) {
    const D = tanakhData();
    const c = D && D.ctx && D.ctx[letterOnly(word)];
    if (!c) return 0;
    const p = letterOnly(prev), q = letterOnly(next);
    const keys = Object.keys(c).filter(function (k) { return k !== 'd'; });
    for (const k of keys) if (('|' + c[k] + '|').indexOf('|' + p + ' ' + q + '|') !== -1) return Number(k);
    // a verse edge or a marker (פ / ס) next to the word: one matching side is enough
    for (const k of keys) {
      const hit = c[k].split('|').some(function (pq) {
        const s = pq.split(' ');
        return (s[0] === p && (s[1] === '' || q === '')) || (s[1] === q && (s[0] === '' || p === ''));
      });
      if (hit) return Number(k);
    }
    return c.d;
  }

  /**
   * false when the word in this place is a homograph of the root that belongs
   * to an entry not chosen (by the text of the Tanakh, word by word); else true.
   */
  function tanakhWordOk(text, word, prev, next) {
    const letters = parseRoot(text);
    if (!letters) return true;
    const n = tanakhEntryAt(word, prev, next);
    if (!n) return true;
    return tanakhLemmas(letters).indexOf(n) !== -1;
  }

  /** A compact regex of a list of words: a tree of shared beginnings. */
  function wordsRegex(words) {
    const tree = {};
    words.forEach(function (w) {
      let node = tree;
      for (const ch of w) node = node[ch] = node[ch] || {};
      node.$ = true;
    });
    function walk(node) {
      const keys = Object.keys(node).filter(function (k) { return k !== '$'; });
      if (!keys.length) return '';
      const alts = keys.map(function (k) { return k + walk(node[k]); });
      let s = alts.length === 1 ? alts[0] : '(?:' + alts.join('|') + ')';
      if (node.$) s = alts.length === 1 && alts[0].length > 1 ? '(?:' + s + ')?' : s + '?';
      return s;
    }
    const body = walk(tree);
    return body ? '(?:' + body + ')' : null;
  }

  /** Room for a root inside the 300-character pattern of the engine. */
  const TANAKH_BUDGET = 220;

  /**
   * What the engine searches for a Tanakh root: the exact forms when they fit,
   * else the patterns of the root (כתיב חסר included) plus the forms they miss,
   * else the patterns only. The exact check is then done here (exactPattern).
   */
  function tanakhEngine(text) {
    const letters = parseRoot(text);
    const forms = tanakhForms(text);
    const exact = wordsRegex(forms);
    if (exact && exact.length <= TANAKH_BUDGET) return { pattern: exact, missed: 0 };
    const broad = patternsOf(letters, { defective: true, level: 1 });
    const test = new RegExp('^(?:' + broad + ')$');
    const missed = forms.filter(function (f) { return !test.test(f); });
    const plus = missed.length ? '(?:' + broad + '|' + wordsRegex(missed).slice(3, -1) + ')' : broad;
    if (plus.length <= TANAKH_BUDGET) return { pattern: plus, missed: 0 };
    return { pattern: broad, missed: missed.length, missedForms: missed };
  }

  /** The regex fragment of a root (no slashes, no word boundaries), or null: what the engine searches. */
  function rootPattern(text, opts) {
    const letters = parseRoot(text);
    if (!letters) return null;
    if (usesTanakh(text)) return tanakhEngine(text).pattern;
    return patternsOf(letters, opts);
  }

  /** The exact check of a found word: the forms of the Tanakh, or the patterns. */
  function exactPattern(text, opts) {
    if (usesTanakh(text)) {
      const forms = tanakhForms(text);
      if (forms.length) return '(?:' + forms.join('|') + ')';
      return rootPattern(text, opts);
    }
    return fullPattern(text, opts);
  }

  /** Words (exact forms) removed from the results of this root in "צורות שנמצאו". */
  function excludedForms(text) {
    const letters = parseRoot(text);
    if (!letters) return [];
    const p = prefsOf(letters);
    return p && Array.isArray(p.exclude) ? p.exclude.slice() : [];
  }

  /**
   * The patterns of a root for "צורות שנמצאו": every chosen pattern (those turned
   * off too, so they can be restored) with the words of `words` it matches.
   * -> [{ label, on, examples, words }]
   */
  function patternReport(text, opts, words) {
    const letters = parseRoot(text);
    if (!letters) return [];
    const p = prefsOf(letters) || {};
    const offG = p.off || [];
    const offS = p.offSubs || [];
    const lead = opts && opts.aramaicPrefix ? AR_LEAD : '';
    const byLabel = {};
    const out = [];
    subRoots(letters, Object.assign({}, opts, { strict: true })).forEach(function (s) {
      if (offG.indexOf(s.gizra) !== -1) return;
      let row = byLabel[s.label];
      if (!row) {
        row = byLabel[s.label] = { label: s.label, on: offS.indexOf(s.label) === -1, examples: [], words: [] };
        out.push(row);
      }
      (s.examples || []).forEach(function (e) { if (row.examples.indexOf(e) === -1) row.examples.push(e); });
      const re = new RegExp('^' + lead + '(?:' + s.pattern + ')$');
      (words || []).forEach(function (w) { if (row.words.indexOf(w) === -1 && re.test(w)) row.words.push(w); });
    });
    return out;
  }

  /** The words that no pattern left on would find: those turning off removes. */
  function removedByPatterns(report, offLabels) {
    const kept = {};
    const gone = {};
    report.forEach(function (row) {
      const off = offLabels.indexOf(row.label) !== -1;
      row.words.forEach(function (w) { if (off) gone[w] = true; else kept[w] = true; });
    });
    return Object.keys(gone).filter(function (w) { return !kept[w]; });
  }

  /**
   * Which active sub-root a found word belongs to: its label, or null when
   * none of them matches the whole word (gershayim are ignored).
   */
  function classify(word, text, opts) {
    const letters = parseRoot(text);
    if (!letters) return null;
    const w = String(word || '').replace(/["'״׳]/g, '');
    if (usesTanakh(text)) {
      // by the entry of the database the form belongs to
      const D = tanakhData();
      const n = tanakhLemmas(letters).filter(function (k) { return (' ' + D.forms[k] + ' ').indexOf(' ' + w + ' ') !== -1; })[0];
      return n ? D.info[n][0] : null;
    }
    const subs = activeSubRoots(letters, opts);
    for (let i = 0; i < subs.length; i++) {
      if (new RegExp('^' + (opts && opts.aramaicPrefix ? AR_LEAD : '') + '(?:' + subs[i].pattern + ')$').test(w)) return subs[i].label;
    }
    return null;
  }

  /**
   * For the line under a result: which gizra and which form (sub-root, or in the
   * Tanakh database the entry and binyan) a found word belongs to; null = none.
   */
  function explain(word, text, opts) {
    const letters = parseRoot(text);
    if (!letters) return null;
    const w = String(word || '').replace(/["'״׳]/g, '');
    if (usesTanakh(text)) {
      const D = tanakhData();
      const names = gizrot(letters).filter(function (g) { return g !== 'whole'; }).map(function (g) { return GIZRA_NAMES[g]; });
      for (const n of tanakhLemmas(letters)) {
        const at = D.forms[n].split(' ').indexOf(w);
        if (at === -1) continue;
        const tags = ((D.verbs && D.verbs[n]) || '').split(' ')[at];
        const x = tags && tags !== '-' ? tagParts(tags.split('.')[0]) : null;
        return { gizra: names.join(', ') || GIZRA_NAMES.whole, form: x ? x.b + ' ' + x.t : 'ערך ' + D.info[n][0] };
      }
      return null;
    }
    const subs = activeSubRoots(letters, opts);
    for (let i = 0; i < subs.length; i++) {
      if (new RegExp('^' + (opts && opts.aramaicPrefix ? AR_LEAD : '') + '(?:' + subs[i].pattern + ')$').test(w)) return { gizra: GIZRA_NAMES[subs[i].gizra] || gizrot(letters).filter(function (g) { return g !== 'whole'; }).map(function (g) { return GIZRA_NAMES[g]; }).join(', ') || GIZRA_NAMES.whole, form: subs[i].label };
    }
    return null;
  }

  /** Short Hebrew description for the notes under the query. */
  function describe(text, opts) {
    const letters = parseRoot(text);
    if (!letters) return '';
    const p = prefsOf(letters);
    if (usesTanakh(text)) {
      const D = tanakhData();
      const heads = tanakhLemmas(letters).map(function (n) { return D.info[n][0]; });
      const eng = tanakhEngine(text);
      const infl = tanakhInflection(letters);
      const inflText = inflActive(infl) ? ' נטיות: ' + infl.b.concat(infl.t).join(', ') + ' (רק צורות פועל).' : '';
      return 'שורש ' + letters.join('') + ' בתנ"ך – ' + tanakhForms(text).length + ' צורות מתוך המאגר של Open Scriptures, לפי הערכים: ' + heads.join(', ') + '.' + inflText +
        (eng.missed && !(opts && opts.exactForms) ? ' ' + eng.missed + ' צורות נדירות שלא נכנסות לתבנית של אוצריא לא יימצאו.' : '') +
        ' לבחירה: "צורות השורש".' +
        (excludedForms(text).length ? ' הוסרו ' + excludedForms(text).length + ' צורות (ב"צורות שנמצאו").' : '');
    }
    const offG = (p && p.off) || [];
    const names = kindsOf(letters, opts).filter(function (g) { return offG.indexOf(g) === -1; }).map(function (g) { return GIZRA_NAMES[g]; });
    const labels = uniq(activeSubRoots(letters, opts).map(function (s) { return s.label; }));
    const searches = chunkCount(text, opts);
    const shown = levelOf(opts) === 1 ? '. תבניות: ' + labels.join(', ')
      : '. רמת דיוק ' + levelOf(opts) + (searches > 1 ? ', ב-' + searches + ' חיפושים' : '') + ', לפי בניין וזמן';
    return 'שורש ' + letters.join('') + ' – גזרות: ' + (names.join(', ') || GIZRA_NAMES.whole) + shown +
      (opts && opts.defective ? '. כולל כתיב חסר.' : '. בלי כתיב חסר.') +
      ' לבחירת הצורות: "צורות השורש".' +
      (excludedForms(text).length ? ' הוסרו ' + excludedForms(text).length + ' צורות (ב"צורות שנמצאו").' : '');
  }

  /** The options of a root field, by its marks. */
  function optsOf(flags) {
    const has = function (f) { return (flags || []).indexOf(f) !== -1; };
    return { defective: has('ח'), aramaicPrefix: has('קידומות ארמיות'), aramaicSuffix: has('סיומות ארמיות'), noNouns: has('ללא שמות עצם') };
  }

  return {
    setCollisions, builtinWords, userWords, collisionRoots,
    setLevel, level, levelOf, setChunk, chunkCount, engineChunks, wideSubRoots, BINYANIM: Conj.BINYANIM,
    patternReport, removedByPatterns, optsOf, parseRoot, isRoot, gizrot, kindsOf, fullPattern, explain, subRoots, activeSubRoots, rootPattern, exactPattern, describe, setPrefs, prefsOf, excludedForms, classify, GIZRA_NAMES,
    setTanakhData, setTanakhScope, setDefaultSource, defaultSource, setSplitSide, isSplit, tanakhCandidates, tanakhLemmas, tanakhForms, tanakhInflection, tanakhInflections, BINYAN_ORDER, TENSE_ORDER, usesTanakh, sourceChoice, tanakhEngine, wordsRegex, tanakhEntryAt, tanakhWordOk,
    hasTanakh: function () { return !!tanakhData(); },
  };
});
