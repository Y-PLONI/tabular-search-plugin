/*
 * Root patterns by בניין and זמן (levels 2-4 of "רמת דיוק"). A cell such as
 * "קל - עתיד" has its own prefixes and endings; a weak letter changes the stem
 * of the cell, never the prefixes of another cell.
 *
 * build(letters, opts) -> [{ gizra: binyan id, group, label, form, lead, core,
 * trail, pattern, stem, examples }], several entries may share one label.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BIConjugate = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FINAL_OF = { 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' };
  function endish(l) { return FINAL_OF[l] ? '[' + l + FINAL_OF[l] + ']' : l; }
  function finalForm(l) { return FINAL_OF[l] || l; }

  const BINYANIM = { bq: 'קל', bn: 'נפעל', bp: 'פיעל', bu: 'פועל', bh: 'הפעיל', bo: 'הופעל', bt: 'התפעל', bs: 'שמות עצם' };
  const TENSES = { past: 'עבר', part: 'בינוני', pass: 'פעול', fut: 'עתיד', imp: 'ציווי', inf: 'מקור', noun: 'שם דבר' };
  /** The three time groups of level 2. */
  const GROUP = { past: 'past', fut: 'future', imp: 'future', part: 'nouns', pass: 'nouns', inf: 'nouns', noun: 'nouns' };

  // ── prefixes ───────────────────────────────────────────────────────────
  const LEADS = {
    past: 'ו?(?:(?:לכ|כ|מ)?ש|ה|כ)?',
    part: 'ו?(?:(?:לכ|כ|מ)?ש)?[בכלמ]{0,2}ה?',
    fut: 'ו?(?:(?:לכ|כ|מ)?ש|ה)?',
    imp: '[וש]?',
    inf: '[וש]{0,2}[בכלמ]{0,2}',
    noun: '[ושהבכלמד]{0,4}',
  };
  /** Levels 3-4: a two-letter remainder takes no ב / ל / מ before it. */
  const NARROW = 'ו?(?:כ?ש)?ה?';
  LEADS.pass = LEADS.part;
  const PERSON = '[אתינ]';

  // ── endings after the third letter ─────────────────────────────────────
  const OBJ = 'ני|ך|הו|ו|ה|נו|ם|ן|כם|כן';
  const S = {
    past: '(?:תם|תן|תון|(?:תי|ת|נו|ו|תו|תני|ית)?(?:' + OBJ + '|יו|יה|יהו)?)',
    passive: '(?:ה|ו|תי|ת|תם|תן|נו)?',
    part: '(?:[וי]?(?:ת(?:י|ו|ה|ם|ן|ך)?|י(?:ם|ת|ו|ה|ך|הם|הן|נו|כם)?|' + OBJ + '|נה|הם|הן)|ין|ות(?:י|יו|יה|יך|ם|יהם|ינו|יכם)?)?',
    fut: '(?:[יונ]?(?:' + OBJ + '|נה|נהו)|ון|ין|י|ו)?',
    inf: '(?:ו|י|ם|ן|ך|ה|ת|נו|ני|הו|כם|כן|יך|ינו|ות)?',
    noun: '(?:ה|[וי]?(?:ת(?:י|ו|ה|ם|ך)?|י(?:ם|ו|ה|ך|הם|הן|נו|כם|כן)?|ו|ך|ם|ן|נו|ה|כם|כן|הם|הן)|ין|ות(?:י|יו|יה|יך|ו|ה|ך|ם|יהם|ינו|יכם|יהן)?|ו?תיהם)?',
  };
  const AR = '|א|תא|והי|ייהו|הון|יא';
  /*
   * The exact check (opts.strict): the endings of the future depend on the letter
   * of the person. א / נ take no ending of the subject (אפלו and אפלי are other
   * words), only ת takes י (and no ין: תפלין), י takes ו / ון / נה.
   */
  const OBJECT = 'ני|ך|הו|ה|נו|ם|ן|כם|כן';
  const FUT = {
    an: '(?:[ונ]?(?:' + OBJECT + ')|נה|נהו)?',
    t: '(?:י(?:ני|הו|נו|ה)?|ו(?:ני|ך|הו|ה|נו|ם|ן)?|ון|נ?(?:' + OBJECT + ')|נה|נהו)?',
    y: '(?:ו(?:ני|ך|הו|ה|נו|ם|ן)?|ון|נ?(?:' + OBJECT + ')|נה|נהו)?',
  };
  const LH_FUT = {
    an: '(?:ה|הו|ני|ך|נו|ם|ן|נה|ונ(?:י|ו|ך|הו|ה))',
    t: '(?:ה|ו(?:הו|ה|ם|ן|נו)?|י|ון|ינה|הו|ני|ך|נו|ם|ן|נה|ונ(?:י|ו|ך|הו|ה))',
    y: '(?:ה|ו(?:הו|ה|ם|ן|נו)?|ון|הו|ני|ך|נו|ם|ן|נה|ונ(?:י|ו|ך|הו|ה))',
  };
  const PERSONS = [['an', 'אנ'], ['t', 'ת'], ['y', 'י']];

  /** ל"ה: the ה changes or drops. */
  const LH = {
    past: '(?:ה|ו(?:ה|ם|ני|נו|ך|הו|ן)?|ת(?:ה|ו|ם|ך|ני|נו|הו)|ית(?:י|ם|ן|ה|יה|יו|ים|ני|ך|הו|נו)?|ינו|ני|ך|הו|נו|ם|ן)',
    passive: '(?:ה|ו|ית|ית[םןי]|ינו|תה)',
    part: '(?:ה|ים|ות|ת|ין|י|ו|יה|יו|יך|יהם|ינו|ך|הו|ם|ן|נה|ני|נו|תו|תה|תם|תי|ותיו|ותיה|ותם|ותיך|ותי)',
    pass: '(?:וי|ויה|ויים|ויות|ויי|ו)',
    fut: '(?:ה|ו(?:הו|ה|ם|ן|נו)?|י|ון|ין|ינה|הו|ני|ך|נו|ם|ן|נה|ונ(?:י|ו|ך|הו|ה)|ך)',
    imp: '(?:ה|ו|י|ינה|ני|נו|הו|ם)',
    inf: '(?:ות|ה|ו|ת)(?:י|ו|ה|ם|ך|נו|כם)?',
    noun: '(?:ה|ון|ונ(?:ו|ם|ות)|יה|ייה|יין|ינה|(?:ית|ות|י)(?:ו|ה|ם|ך|י|נו)?|ת|תו|תם|תי|וי|ים|ייתו)',
  };

  function hitStem(a) {
    if (a === 'ס' || a === 'ש') return a + 'ת';
    if (a === 'צ') return 'צט';
    if (a === 'ז') return 'זד';
    if (a === 'ד' || a === 'ט' || a === 'ת') return 'ת?' + a;
    return 'ת' + a;
  }

  /**
   * opts: { kinds: [gizra ids], defective, level, aramaicSuffix, special:
   * [{ bin, tense, lead, core, trail, examples }], binyanim: {id: true} or null }
   */
  function build(letters, opts) {
    const a = letters[0];
    const b = letters[1];
    const c = letters[2];
    const def = !!opts.defective;
    const level = opts.level || 2;
    const has = function (g) { return opts.kinds.indexOf(g) !== -1; };
    const lh = has('lh') && c === 'ה';
    const C = finalForm(c);
    const B = finalForm(b);
    const req = def ? '?' : '';
    const list = [];
    const seen = {};

    function push(bin, tense, lead, core, trail, examples) {
      if (opts.binyanim && bin !== 'bs' && !opts.binyanim[bin]) return;
      const label = bin === 'bs' ? BINYANIM.bs : BINYANIM[bin] + ' - ' + TENSES[tense];
      const pattern = lead + core + trail;
      const key = label + '|' + pattern;
      if (seen[key]) return;
      seen[key] = true;
      list.push({ gizra: bin, group: GROUP[tense], label, form: TENSES[tense], lead, core, trail, pattern: opts.strict && tense === 'fut' ? byPerson(lead, core, trail) : pattern, stem: core,
        examples: (examples || []).filter(Boolean) });
    }

    /** A future cell, one branch for each letter of the person, with its own endings. */
    function byPerson(lead, core, trail) {
      const whole = tail('fut');
      // the doubled letter (ע"ע) and the short future have endings of their own
      if (trail !== whole) return lead + core + trail;
      // the letter of the person: a class at the end of the lead, or inside the core (אוכל)
      const found = /(\[[אתינ]+\])$/.exec(lead);
      const branches = [];
      PERSONS.forEach(function (p) {
        const end = lh ? LH_FUT[p[0]] : '(?:' + C + '|' + c + FUT[p[0]] + (opts.aramaicSuffix ? AR : '') + ')';
        if (!found) return;
        const letters = Array.from(found[1].slice(1, -1)).filter(function (l) { return p[1].indexOf(l) !== -1; });
        if (!letters.length) return;
        const person = letters.length > 1 ? '[' + letters.join('') + ']' : letters[0];
        branches.push(lead.slice(0, -found[1].length) + person + core + end);
      });
      // פ"א: אוכל is the first person without a letter of its own
      if (!found && core.indexOf('או') === 0) return lead + core + (lh ? LH_FUT.an : '(?:' + C + '|' + c + FUT.an + ')');
      if (!branches.length) return lead + core + trail;
      return '(?:' + branches.join('|') + ')';
    }

    /** The third letter with the endings of this tense. */
    function tail(tense, passive) {
      if (lh) return tense === 'pass' ? LH.pass : LH[passive && tense === 'past' ? 'passive' : tense];
      let s = tense === 'past' ? (passive ? S.passive : S.past) : S[tense === 'pass' ? 'part' : tense === 'imp' ? 'fut' : tense];
      if (opts.aramaicSuffix) s = '(?:' + s + AR + ')';
      return '(?:' + C + '|' + c + s + ')';
    }
    function leadOf(tense, prefix, narrow) {
      const base = narrow && level >= 3 && (tense === 'past' || tense === 'part') ? NARROW : LEADS[tense];
      return base + (prefix || (tense === 'fut' ? PERSON : ''));
    }
    const passiveOf = { bn: true, bu: true, bo: true, bt: true };
    /** A regular cell: prefix of the conjugation + the first two letters. */
    function cell(bin, tense, prefix, stem, examples, narrow) {
      push(bin, tense, leadOf(tense, tense === 'fut' ? PERSON : '', narrow), prefix + stem, tail(tense, passiveOf[bin]), examples);
    }
    function ex(s) { return lh ? null : s + C; }

    const st = a + b;
    // ── the whole root ──
    cell('bq', 'past', '', st, [ex(a + b), lh ? a + b + 'ה' : a + b + c + 'תי']);
    cell('bq', 'part', '', a + 'ו?' + b, [ex(a + 'ו' + b), lh ? a + 'ו' + b + 'ים' : null]);
    cell('bq', 'pass', '', a + b + (lh ? '' : 'ו'), [ex(a + b + 'ו'), lh ? a + b + 'וי' : null]);
    cell('bq', 'fut', '', a + b + (lh ? '' : 'ו?'), [ex('י' + a + b + 'ו'), ex('ת' + a + b + 'ו')]);
    cell('bq', 'imp', '', a + b + (lh ? '' : 'ו?'), [ex(a + b + 'ו')]);
    cell('bq', 'inf', '', a + b + (lh ? '' : 'ו?'), [ex('ל' + a + b + 'ו'), lh ? 'ל' + a + b + 'ות' : null]);

    cell('bn', 'past', 'נ', st, [ex('נ' + st)]);
    cell('bn', 'part', 'נ', st, [ex('הנ' + st)]);
    cell('bn', 'fut', 'י?', st, [ex('ת' + st), ex('יי' + st)]);
    cell('bn', 'imp', 'הי?', st, [ex('ה' + st)]);
    cell('bn', 'inf', 'הי?', st, [ex('לה' + st)]);

    const pielPast = a + 'י?' + b;
    cell('bp', 'past', '', pielPast, [ex(a + 'י' + b)]);
    cell('bp', 'part', 'מ', st, [ex('מ' + st)]);
    cell('bp', 'fut', '', st, [ex('י' + st)]);
    cell('bp', 'imp', '', st, [ex(st)]);
    cell('bp', 'inf', '', st, [ex('ל' + st)]);

    const u = a + 'ו?' + b;
    cell('bu', 'past', '', u, [ex(a + 'ו' + b)]);
    cell('bu', 'part', 'מ', u, [ex('מ' + a + 'ו' + b)]);
    cell('bu', 'fut', '', u, [ex('י' + a + 'ו' + b)]);

    const hf = a + b + 'י?';
    cell('bh', 'past', 'ה', hf, [ex('ה' + a + b + 'י')]);
    cell('bh', 'part', 'מ', hf, [ex('מ' + a + b + 'י')]);
    cell('bh', 'fut', '', hf, [ex('י' + a + b + 'י')]);
    cell('bh', 'imp', 'ה', hf, [ex('ה' + a + b)]);
    cell('bh', 'inf', 'ה', hf, [ex('לה' + a + b + 'י')]);

    cell('bo', 'past', 'הו?', st, [ex('הו' + st)]);
    cell('bo', 'part', 'מו?', st, [ex('מו' + st)]);
    cell('bo', 'fut', 'ו', st, [ex('יו' + st)]);

    const t = hitStem(a) + b;
    cell('bt', 'past', 'ה', t, [ex('ה' + t.replace('?', ''))]);
    cell('bt', 'part', 'מ', t, [ex('מ' + t.replace('?', ''))]);
    cell('bt', 'fut', '', t, [ex('י' + t.replace('?', ''))]);
    cell('bt', 'imp', 'ה', t, [ex('ה' + t.replace('?', ''))]);
    cell('bt', 'inf', 'ה', t, [ex('לה' + t.replace('?', ''))]);

    // שמות: קטילה, קטול, קיטול, קוטל, מקטל, תקטיל, הקטלה.
    const noun = a + '[וי]?' + b + '[וי]?';
    push('bs', 'noun', LEADS.noun, noun, tail('noun'), [ex(a + b + 'י'), ex(a + b + 'ו')]);
    push('bs', 'noun', LEADS.noun, '[מת]' + a + b + '[וי]?', tail('noun'), [ex('מ' + st), ex('ת' + a + b + 'י')]);

    // ── פ"נ (and פ"יצ: יצק, הציג): the first letter drops ──
    const pn = (has('pn') && a === 'נ' && 'אהחע'.indexOf(b) === -1) || (a === 'י' && b === 'צ' && has('py'));
    if (pn) {
      const vav = lh ? '' : def || 'אעח'.indexOf(c) !== -1 || (a === 'נ' && 'גס'.indexOf(b) !== -1) || st === 'נש' || st === 'נט' ? 'ו?' : 'ו';
      push('bq', 'fut', leadOf('fut'), b + vav, tail('fut'), [ex('י' + b + 'ו'), ex('ת' + b + 'ו')]);
      push('bq', 'imp', LEADS.imp, b, lh ? LH.imp : '(?:' + C + '|' + c + '(?:ו|י|ה|נה))', [ex(b)]);
      infinitive();
      // תפלו, תפלי without the ו: kept by the check as before
      if (opts.strict && !lh) push('bq', 'fut', LEADS.fut + 'ת', b, c + '[וי]', []);
      shortHif('bh', b, b);
      cell('bo', 'past', 'הו', b, [ex('הו' + b)]);
      cell('bo', 'part', 'מו', b, [ex('מו' + b)]);
      cell('bo', 'fut', 'ו', b, [ex('יו' + b)]);
      cell('bn', 'past', 'ני', b, [ex('ני' + b)]);
      cell('bn', 'part', 'ני', b, [ex('ני' + b)]);
      push('bs', 'noun', LEADS.noun, opts.strict ? 'מ' + b : '[מת]' + b, tail('noun'), [ex('מ' + b)]);
      // גישה, הגשה, הגשות: the נ drops from the noun of the root
      push('bs', 'noun', LEADS.noun, b + 'י', '(?:' + C + '|' + c + '(?:ה|ות|תו|תה|ת|תם|תך|תי)?)', [ex(b + 'י')]);
      push('bs', 'noun', LEADS.noun, 'ה' + b, '(?:' + C + '|' + c + '(?:ה|ות|תו|תה|תם|תך|תי)?)', []);
    }

    // ── פ"י ──
    if (has('py') && a === 'י') {
      push('bq', 'fut', LEADS.fut + '[תאנ]', b, tail('fut'), [ex('ת' + b), ex('א' + b)]);
      push('bq', 'imp', LEADS.imp, b, lh ? LH.imp : '(?:' + C + '|' + c + '(?:ו|י|ה|נה))', [ex(b)]);
      infinitive();
      cell('bh', 'past', 'הו', b + 'י?', [ex('הו' + b + 'י')]);
      cell('bh', 'part', 'מו', b + 'י?', [ex('מו' + b + 'י')]);
      cell('bh', 'fut', 'ו', b + 'י?', [ex('יו' + b + 'י')]);
      cell('bh', 'imp', 'הו', b + 'י?', [ex('הו' + b)]);
      cell('bh', 'inf', 'הו', b + 'י?', [ex('להו' + b + 'י')]);
      cell('bo', 'past', 'הו', b, [ex('הו' + b)]);
      cell('bn', 'past', 'נו', b, [ex('נו' + b)]);
      cell('bn', 'part', 'נו', b, [ex('נו' + b)]);
      cell('bn', 'fut', 'י?ו{1,2}', b, [ex('יוו' + b)]);
      // היוושבי: the imperative, so that the check keeps it
      if (opts.strict) cell('bn', 'imp', 'הי?ו{1,2}', b, []);
      cell('bn', 'inf', 'הי?ו{1,2}', b, [ex('להוו' + b)]);
      push('bs', 'noun', LEADS.noun, 'הי?ו{1,2}' + b, tail('noun'), []);
      // התיישב: התפעל of the פ"י root
      cell('bt', 'past', 'ה', 'תיי' + b, []);
      cell('bt', 'part', 'מ', 'תיי' + b, []);
      cell('bt', 'fut', '', 'תיי' + b, []);
      cell('bt', 'imp', 'ה', 'תיי' + b, []);
      cell('bt', 'inf', 'ה', 'תיי' + b, []);
      push('bs', 'noun', LEADS.noun, 'התיי' + b, tail('noun'), []);
      // יישב, מיישב: פיעל of the פ"י root
      cell('bp', 'past', '', 'יי' + b, []);
      cell('bp', 'part', 'מ', 'יי' + b, []);
      cell('bp', 'fut', '', 'יי' + b, []);
      cell('bp', 'imp', '', 'יי' + b, []);
      cell('bp', 'inf', '', 'יי' + b, []);
      push('bs', 'noun', LEADS.noun, '(?:מו?|תו)' + b, tail('noun'), [ex('מו' + b), ex('תו' + b)]);
    }

    // ── פ"א: אומר, לומר ──
    if (has('pa') && a === 'א') {
      push('bq', 'fut', LEADS.fut, 'או' + b, tail('fut'), [ex('או' + b)]);
      push('bq', 'inf', '[וש]?', 'לו' + b, tail('inf'), [ex('לו' + b)]);
    }

    // ── ע"ו / ע"י: the middle letter drops or stays ──
    if ((has('ev') && b === 'ו') || (has('ey') && b === 'י')) {
      const shortTail = lh ? LH.past : '(?:' + C + '|' + c + '(?:ו(?:ה|הו|ם|ן)?|ה|י|תי|ת|תם|תן|נו|ים|ות|ני|ך|ם|ן|הו|ין|נה|ננו))';
      push('bq', 'past', leadOf('past', '', true), a, shortTail, [ex(a), a + c + 'תי']);
      push('bq', 'part', leadOf('part', '', true), a, shortTail, [ex(a), a + c + 'ים']);
      push('bq', 'fut', 'ו?(?:ו[יתאנ]|[תאנ])', a, tail('fut'), [ex('וי' + a)]);
      cell('bn', 'past', 'נ', a + 'ו' + req, [ex('נ' + a + 'ו')]);
      cell('bn', 'part', 'נ', a + 'ו' + req, [ex('נ' + a + 'ו')]);
      cell('bn', 'fut', 'י?', a + 'ו', [ex('י' + a + 'ו')]);
      cell('bn', 'inf', 'הי?', a + 'ו', [ex('לה' + a + 'ו')]);
      shortHif('bh', a, a);
      cell('bo', 'past', 'הו', a, [ex('הו' + a)]);
      cell('bo', 'part', 'מו', a, [ex('מו' + a)]);
      cell('bo', 'fut', 'ו', a, [ex('יו' + a)]);
      const polel = a + 'ו' + c;
      cell('bp', 'past', '', polel, [ex(a + 'ו' + c)]);
      cell('bp', 'part', 'מ', polel, [ex('מ' + a + 'ו' + c)]);
      cell('bp', 'fut', '', polel, [ex('י' + a + 'ו' + c)]);
      cell('bt', 'past', 'ה', hitStem(a) + 'ו' + c, []);
      cell('bt', 'fut', '', hitStem(a) + 'ו' + c, []);
      cell('bt', 'part', 'מ', hitStem(a) + 'ו' + c, []);
      cell('bt', 'imp', 'ה', hitStem(a) + 'ו' + c, []);
      cell('bt', 'inf', 'ה', hitStem(a) + 'ו' + c, []);
      cell('bp', 'imp', '', polel, []);
      // קיים, אקיים, מקיים (פיעל of the ע"ו root)
      const piel = a + 'יי';
      cell('bp', 'fut', '', piel, []);
      cell('bp', 'part', 'מ', piel, []);
      cell('bp', 'imp', '', piel, []);
      cell('bp', 'inf', '', piel, []);
      push('bs', 'noun', LEADS.noun, 'ה' + hitStem(a) + 'ו' + c, tail('noun'), []);
      cell('bp', 'past', '', a + 'יי', [ex(a + 'יי')]);
      push('bs', 'noun', LEADS.noun, '(?:[מת]' + a + 'ו?|' + a + '[וי])', tail('noun'), [ex('מ' + a), ex('ת' + a + 'ו')]);
    }

    // ── ע"ע: the doubled letter is written once ──
    if (has('ee') && b === c) {
      const dbl = '(?:' + B + '|' + b + '(?:ו|ה|י|תי|ת|תם|תן|נו|ותי|ות|ים|ני|ך|ו(?:ני|ך|הו|ת|נו|תם|תן|ה|ם|ן)|ינה|בנה|נה|ם|ן|ין|ת(?:ו|ה|ך)))';
      const nar = function (tense) { return leadOf(tense, '', true); };
      push('bq', 'past', nar('past'), a, dbl, [a + B, a + b + 'ו']);
      push('bq', 'fut', LEADS.fut + PERSON, a + 'ו' + req, dbl, ['י' + a + 'ו' + B]);
      push('bq', 'imp', LEADS.imp, a + 'ו?', dbl, [a + 'ו' + b + 'ו']);
      push('bq', 'inf', LEADS.inf, a + 'ו' + req, dbl, ['ל' + a + 'ו' + B]);
      push('bn', 'past', nar('past') + 'נ', a, dbl, ['נ' + a + B]);
      push('bh', 'past', nar('past') + 'ה', a, dbl, ['ה' + a + B]);
      push('bh', 'part', nar('part') + 'מ', a, dbl, ['מ' + a + B]);
      push('bh', 'fut', LEADS.fut + PERSON, a, dbl, ['י' + a + B]);
      push('bh', 'inf', LEADS.inf + 'ה', a, dbl, ['לה' + a + B]);
      push('bo', 'past', LEADS.past + 'הו', a, dbl, ['הו' + a + B]);
      push('bo', 'part', LEADS.part + 'מו', a, dbl, []);
      push('bo', 'fut', LEADS.fut + PERSON, 'ו' + a, dbl, []);
      push('bn', 'fut', LEADS.fut + PERSON, 'י' + a, dbl, []);
      push('bn', 'imp', LEADS.imp + 'ה', 'י?' + a, dbl, []);
      push('bh', 'imp', LEADS.imp + 'ה', a, dbl, []);
      // הסתובב: התפעל of the doubled root
      push('bt', 'past', LEADS.past, 'ה' + hitStem(a) + 'ו' + b, dbl, []);
      push('bt', 'part', LEADS.part + 'מ', hitStem(a) + 'ו' + b, dbl, []);
      push('bt', 'fut', LEADS.fut + PERSON, hitStem(a) + 'ו' + b, dbl, []);
      push('bt', 'imp', LEADS.imp + 'ה', hitStem(a) + 'ו' + b, dbl, []);
      push('bt', 'inf', LEADS.inf + 'ה', hitStem(a) + 'ו' + b, dbl, []);
      push('bs', 'noun', LEADS.noun, 'ה' + hitStem(a) + 'ו' + b, tail('noun'), []);
      push('bn', 'inf', LEADS.inf + 'ה', 'י?' + a, dbl, []);
      cell('bp', 'past', '', a + 'ו' + b, [ex(a + 'ו' + b)]);
      cell('bp', 'fut', '', a + 'ו' + b, [ex('י' + a + 'ו' + b)]);
      push('bs', 'noun', LEADS.noun, 'מ' + a, dbl, ['מ' + a + B]);
    }

    // ── ל"ה: the short future (ויבן, ויעש) ──
    if (lh) {
      const stems = [st];
      if (pn) stems.push(b);
      stems.forEach(function (s) {
        push('bq', 'fut', '(?:[וש]?י|ו[תאנ])', s === st ? a + B : finalForm(s), '', s === st ? ['וי' + a + B] : ['וי' + finalForm(s)]);
      });
    }

    // ── ל"א (written without the א), ל"ת and ל"נ (one letter for two) ──
    if (has('la') && c === 'א') {
      push('bq', 'pass', LEADS.part, a + 'ו?' + b, '(?:וי|ויה|ויים)', [a + b + 'וי']);
      push('bq', 'past', LEADS.past, st, '(?:ינו|תי|נו)', [a + b + 'ינו']);
    }
    if (c === 'ת' || c === 'נ') {
      const one = c === 'ת' ? '(?:תי|תם|תן)' : 'נו';
      push('bq', 'past', LEADS.past, st, one, [st + (c === 'ת' ? 'תי' : 'נו')]);
      push('bh', 'past', LEADS.past + 'ה', hf, one, []);
    }

    // היקראות, היאכלות, הינגשות, היבונות: the action noun of נפעל
    push('bs', 'noun', LEADS.noun, 'הי?' + a + (b === 'ו' || b === 'י' ? '[וי]?' : b), tail('noun'), []);

    (opts.special || []).forEach(function (s) {
      push(s.bin, s.tense, s.lead, s.core, s.trail, s.examples);
    });
    return list;

    /** מקור of a dropped first letter: גשת, לשבת. It needs a prefix or a suffix. */
    function infinitive() {
      const x = b + c + 'ת';
      const end = '(?:ו|י|ם|ן|ך|כם|כן|ה|נו|יך|ינו)';
      if (lh) return;
      push('bq', 'inf', '', '(?:[וש]{0,2}[בכלמ]{1,2}' + x + end + '?|[וש]{0,2}' + x + end + ')', '', ['ל' + x, x + 'ו']);
    }

    /** הפעיל with a two-letter remainder: without כתיב חסר the י is required,
     *  except before the endings of the first and second person (הקמתי, הפלת). */
    function shortHif(bin, k, exLetter) {
      const q = { past: 'ה', part: 'מ', fut: '', imp: 'ה', inf: 'ה' };
      Object.keys(q).forEach(function (tense) {
        cell(bin, tense, q[tense], k + 'י' + req, [ex((tense === 'fut' ? 'י' : q[tense]) + exLetter + 'י')]);
      });
      if (!lh) {
        push(bin, 'past', leadOf('past') + 'ה', k + 'י?', c + 'ו?(?:תי|ת|תם|תן|נו|תיו|תיך)', ['ה' + k + c + 'תי']);
        if (def) push(bin, 'fut', 'ו?ו[יתאנ]', k, '(?:' + C + '|' + c + '(?:ו|ם|הו|ני|נו))', [ex('וי' + k)]);
      }
    }
  }

  return { build, BINYANIM };
});
