/*
 * TableQuery – the one internal model behind the three Bar-Ilan input forms
 * (טבלאי, קל, מתקדם). Pure functions only: no DOM, no Otzaria calls, so the
 * same file runs in the plugin WebView and under `node --test`.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BIModel = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const TABLE_COLUMNS = 4;
  const TABLE_ROWS = 4; // main word + 3 alternatives ("או")

  /** Words between components that Otzaria uses to approximate "בתוך משפט". */
  const SENTENCE_WINDOW = 12;

  /**
   * Bar-Ilan property letters. `status`:
   *  exact  – maps 1:1 to an Otzaria word option
   *  approx – runs, but with a documented approximation (UI shows "≈")
   *  special – handled by the compiler itself (negation, family)
   *  unsupported – visible but disabled in the UI
   */
  const FLAGS = {
    'ק': { name: 'קידומות דקדוקיות', options: ['קידומות דקדוקיות'], status: 'exact' },
    'ס': { name: 'סיומות דקדוקיות', options: ['סיומות דקדוקיות'], status: 'exact' },
    'ח': { name: 'כתיב מלא/חסר', options: ['כתיב מלא/חסר'], status: 'exact' },
    'ג': { name: 'עם/בלי גרשיים', options: ['התעלם מגרשיים'], status: 'exact' },
    'ד': {
      name: 'קידומות',
      options: ['קידומות'],
      status: 'approx',
      note: 'באוצריא: עד 3 אותיות לפני המילה (במילה קצרה עד 5). ללא הגבלה – בתו * (חיפוש באוצריא).',
    },
    'מ': {
      name: 'סיומות',
      options: ['סיומות'],
      status: 'approx',
      note: 'באוצריא: עד 5 אותיות אחרי המילה (במילה קצרה עד 7). ללא הגבלה – בתו * (חיפוש באוצריא).',
    },
    'ע': {
      name: 'ערך',
      options: ['קידומות דקדוקיות', 'סיומות דקדוקיות', 'כתיב מלא/חסר'],
      status: 'approx',
      note: 'לאוצריא אין מילון ערכים. במקומו: קידומות וסיומות דקדוקיות וכתיב מלא/חסר.',
    },
    'ש': {
      name: 'שורש',
      options: ['קידומות דקדוקיות', 'סיומות דקדוקיות', 'כתיב מלא/חסר'],
      status: 'approx',
      note: 'שורש של 3 אותיות: התוסף מחפש תבנית שורש (שורשי משנה לפי הגזרה), עם ח – גם בכתיב חסר. במילה שאינה 3 אותיות: קידומות וסיומות דקדוקיות וכתיב מלא/חסר.',
    },
    'ה': {
      name: 'משפחה',
      options: [],
      status: 'special',
      note: 'השדה מכיל שם משפחה; מילות המשפחה נכנסות כחלופות של המרכיב.',
    },
    'ל': {
      name: 'שלילת המרכיב',
      options: [],
      status: 'special',
      note: 'אוצריא מסננת תוצאות שבהן מופיע המרכיב השלול צמוד לשכניו (למשל "בני ישראל").',
    },
    'פ': {
      name: 'חיפוש שנשמר',
      options: [],
      status: 'unsupported',
      note: 'אוצריא אינה יכולה להשתמש בתוצאות של חיפוש קודם כמרכיב.',
    },
    'א': { name: 'תרגום לארמית', options: ['תרגום ארמי'], status: 'exact' },
    'ללא שמות עצם': {
      name: 'בלי שמות עצם',
      options: [],
      status: 'special',
      note: 'בשורש: מחפש רק צורות פועל (עבר, עתיד, ציווי), בלי בינוני, פעול, שם פועל ושמות עצם של השורש. מצמצם את החיפוש.',
    },
  };

  /** Bar-Ilan layout of "מאפייני המרכיב לחיפוש", rows read right-to-left. */
  const FLAG_GRID = [
    ['ק', 'ד', 'ע', 'פ'],
    ['ס', 'מ', 'ש', 'א'],
    ['ח', 'ג', 'ה', null],
    ['', 'ל', null, null], // '' = ללא אפיון
  ];

  /** Otzaria options without a Bar-Ilan letter ("עוד באוצריא"). */
  const EXTRA_OPTIONS = [
    'חלק ממילה',
    'שגיאות כתיב',
    'קידומות ארמיות',
    'סיומות ארמיות',
    'ניקוד',
    'טעמים',
  ];

  const ACRONYM_OPTION = 'ראשי תיבות';

  const PROXIMITY_KINDS = ['pairs', 'range', 'sentence', 'paragraph', 'document'];

  function createField(text, flags) {
    return { text: text || '', flags: flags ? flags.slice() : [] };
  }

  function createColumn(rows) {
    const fields = [];
    for (let r = 0; r < (rows || TABLE_ROWS); r++) fields.push(createField());
    return { fields };
  }

  function createGap(max, dir) {
    return { max: max == null ? null : max, min: null, dir: dir || 'both' };
  }

  /** An empty query shaped like the Bar-Ilan table (4 columns × 4 rows). */
  function createEmptyQuery(columns, rows) {
    const count = columns || TABLE_COLUMNS;
    const cols = [];
    for (let c = 0; c < count; c++) cols.push(createColumn(rows));
    const gaps = [];
    for (let g = 0; g < count - 1; g++) gaps.push(createGap());
    return {
      schema: SCHEMA_VERSION,
      columns: cols,
      gaps,
      proximity: { kind: 'pairs' },
      searchAll: true,
      includeAcronyms: false,
      showForms: false,
    };
  }

  function cloneQuery(query) {
    return JSON.parse(JSON.stringify(query));
  }

  const FINAL_LETTERS = { 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' };

  /** Same Hebrew normalisation the engine applies before splitting words. */
  function normalizeWord(text) {
    let word = String(text == null ? '' : text).trim();
    word = word.replace(/״/g, '"').replace(/׳/g, "'");
    word = word.replace(/''/g, '"');
    word = word.replace(/^"+|"+$/g, '');
    return word;
  }

  /**
   * The word as it is searched: כ מ נ פ צ typed at its end is the final letter
   * (קנקנ -> קנקן). Not for a part of a word, a pattern (the end is open) or a
   * word with gershayim (an acronym, a number).
   */
  function searchWord(text, flags) {
    const word = normalizeWord(text);
    if (word.length < 2 || (flags || []).indexOf('חלק ממילה') !== -1 || /[?*~@()\/"']/.test(word)) return word;
    return word.replace(/([א-ת][\u0591-\u05C7]*)([כמנפצ])([\u0591-\u05C7]*)$/, function (all, before, letter, marks) {
      return before + FINAL_LETTERS[letter] + marks;
    });
  }

  const PATTERN_CHARS = /[?*~@()/]/;
  // Hebrew letters and nikud/te'amim, Latin letters, digits; quotes only inside.
  const WORD_RE = /^[֑-ׇא-תa-zA-Z0-9]+(?:["'][֑-ׇא-תa-zA-Z0-9]+)*'?$/;

  /**
   * 'empty' | 'word' | 'pattern' (Bar-Ilan wildcards, needs the regex route)
   * | 'invalid' (more than one engine word, e.g. a space or a hyphen).
   */
  function classifyText(text) {
    const word = normalizeWord(text);
    if (!word) return 'empty';
    if (/[\s־-]/.test(word)) return 'invalid';
    if (PATTERN_CHARS.test(word)) return 'pattern';
    return WORD_RE.test(word) ? 'word' : 'invalid';
  }

  /** A 3-letter word marked ש is searched as a real root (js/core/roots.js). */
  function isRootText(text) {
    const word = normalizeWord(text).replace(/[֑-ׇ"']/g, '');
    return /^[א-ת]{3}$/.test(word);
  }

  /** classifyText, plus 'root' for a 3-letter word with the ש flag. */
  function wordKind(text, flags) {
    const kind = classifyText(text);
    if (kind === 'word' && flags && flags.indexOf('ש') !== -1 && isRootText(text)) return 'root';
    return kind;
  }

  function isFieldFilled(field) {
    return !!field && normalizeWord(field.text) !== '';
  }

  /** Columns that contain at least one filled field, in table order. */
  function filledColumnIndexes(query) {
    const result = [];
    query.columns.forEach(function (column, index) {
      if (column.fields.some(isFieldFilled)) result.push(index);
    });
    return result;
  }

  function isEmptyQuery(query) {
    return filledColumnIndexes(query).length === 0;
  }

  /**
   * Gap between two filled columns after empty columns in between are dropped
   * (Bar-Ilan ignores empty columns): the first gap with a number wins.
   */
  function gapBetween(query, fromIndex, toIndex) {
    for (let g = fromIndex; g < toIndex; g++) {
      const gap = query.gaps[g];
      if (gap && gap.max != null) return gap;
    }
    return query.gaps[fromIndex] || createGap();
  }

  /** Union of the flags of every filled field in a column. */
  function columnFlags(column) {
    const set = [];
    column.fields.forEach(function (field) {
      if (!isFieldFilled(field)) return;
      field.flags.forEach(function (flag) {
        if (set.indexOf(flag) === -1) set.push(flag);
      });
    });
    return set;
  }

  function toggleFlag(field, flag) {
    if (flag === '') {
      field.flags = [];
      return field;
    }
    const at = field.flags.indexOf(flag);
    if (at === -1) field.flags.push(flag);
    else field.flags.splice(at, 1);
    return field;
  }

  /**
   * Choosing one cancels the others: only one kind of prefixes; all suffixes /
   * grammatical ones. תבנית ארמית ('סיומות ארמיות') goes with either of them.
   */
  const EXCLUSIVE = {
    'ק': ['ד', 'קידומות ארמיות'],
    'ד': ['ק', 'קידומות ארמיות'],
    'קידומות ארמיות': ['ק', 'ד'],
    'מ': ['ס'],
    'ס': ['מ'],
  };

  /** Adds or removes `flag` on all the fields: removes only when all have it. */
  function applyFlag(fields, flag) {
    if (flag === '') {
      fields.forEach(function (f) { f.flags = []; });
      return;
    }
    const allHave = fields.every(function (f) { return f.flags.indexOf(flag) !== -1; });
    fields.forEach(function (f) {
      const has = f.flags.indexOf(flag) !== -1;
      if (allHave ? has : !has) toggleFlag(f, flag);
      if (allHave) return;
      (EXCLUSIVE[flag] || []).forEach(function (other) {
        if (f.flags.indexOf(other) !== -1) toggleFlag(f, other);
      });
    });
  }

  /** Prefixes and suffixes (grammatical and general): the pattern of a 3-letter
   *  root has its own, so on such a word they change nothing. */
  const ROOT_NO_EFFECT = ['ק', 'ס', 'ד', 'מ'];
  function isRootField(field) { return !!field && field.flags.indexOf('ש') !== -1 && isRootText(field.text); }
  function dropRootAffixes(field) {
    if (!isRootField(field)) return;
    field.flags = field.flags.filter(function (f) { return ROOT_NO_EFFECT.indexOf(f) === -1; });
  }

  function flagLabel(flag) {
    if (FLAGS[flag]) return FLAGS[flag].name;
    // Otzaria calls it "סיומות ארמיות"; it only swaps the last letter (ה/א, ם/ן).
    if (flag === 'סיומות ארמיות') return 'תבנית ארמית';
    return flag;
  }

  /** Accepts a stored query of any older shape and returns a valid one. */
  function upgradeQuery(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.columns)) {
      return createEmptyQuery();
    }
    const query = createEmptyQuery(Math.max(raw.columns.length, 1));
    raw.columns.forEach(function (column, c) {
      const fields = Array.isArray(column && column.fields) ? column.fields : [];
      const target = query.columns[c];
      while (target.fields.length < fields.length) target.fields.push(createField());
      fields.forEach(function (field, r) {
        target.fields[r] = createField(
          field && typeof field.text === 'string' ? field.text : '',
          Array.isArray(field && field.flags) ? field.flags.filter(isKnownFlag) : []
        );
      });
    });
    (Array.isArray(raw.gaps) ? raw.gaps : []).forEach(function (gap, g) {
      if (g >= query.gaps.length || !gap) return;
      const max = Number.isInteger(gap.max) && gap.max > 0 ? gap.max : null;
      query.gaps[g] = createGap(max, gap.dir === 'forward' ? 'forward' : 'both');
      if (Number.isInteger(gap.min) && gap.min > 1) query.gaps[g].min = gap.min;
    });
    const kind = raw.proximity && raw.proximity.kind;
    if (PROXIMITY_KINDS.indexOf(kind) !== -1) {
      query.proximity = { kind };
      if (kind === 'range') {
        const n = Number(raw.proximity.n);
        query.proximity.n = Number.isInteger(n) && n > 0 ? n : 5;
      }
    }
    query.searchAll = raw.searchAll !== false;
    query.includeAcronyms = raw.includeAcronyms === true;
    query.showForms = raw.showForms === true;
    return query;
  }

  function isKnownFlag(flag) {
    return Object.prototype.hasOwnProperty.call(FLAGS, flag) || EXTRA_OPTIONS.indexOf(flag) !== -1;
  }

  /** Pads a parsed query to the 4 × 4 table so the tabular view can show it. */
  function fitToTable(query) {
    const fitted = upgradeQuery(query);
    while (fitted.columns.length < TABLE_COLUMNS) {
      fitted.columns.push(createColumn());
      fitted.gaps.push(createGap());
    }
    fitted.columns.forEach(function (column) {
      while (column.fields.length < TABLE_ROWS) column.fields.push(createField());
    });
    return fitted;
  }

  /** True when the query can be shown in the 4 × 4 table without losing words. */
  function fitsTable(query) {
    if (query.columns.length > TABLE_COLUMNS) return false;
    return query.columns.every(function (column) {
      return column.fields.filter(isFieldFilled).length <= TABLE_ROWS;
    });
  }

  /**
   * Bar-Ilan cell order is row by row (1→2→3→4, then the next row).
   * Returns the cell `delta` steps away, or null past either end.
   */
  function nextCell(col, row, delta) {
    const flat = row * TABLE_COLUMNS + col + delta;
    if (flat < 0 || flat >= TABLE_COLUMNS * TABLE_ROWS) return null;
    return { col: flat % TABLE_COLUMNS, row: Math.floor(flat / TABLE_COLUMNS) };
  }

  /** Pasted or typed text -> one word per cell (spaces separate, hyphens stay). */
  function splitWords(text) {
    return String(text == null ? '' : text).split(/\s+/).filter(Boolean);
  }

  /**
   * Writes `words` into the table starting at (col, row), one per cell in
   * Bar-Ilan order, replacing what was there. Returns the last cell written
   * and how many words did not fit.
   */
  function distributeWords(query, col, row, words) {
    let cell = { col, row };
    let last = null;
    let i = 0;
    for (; i < words.length && cell; i++) {
      query.columns[cell.col].fields[cell.row].text = words[i];
      last = cell;
      cell = nextCell(cell.col, cell.row, 1);
    }
    return { last, dropped: words.length - i };
  }

  return {
    SCHEMA_VERSION,
    TABLE_COLUMNS,
    TABLE_ROWS,
    SENTENCE_WINDOW,
    FLAGS,
    FLAG_GRID,
    EXTRA_OPTIONS,
    ACRONYM_OPTION,
    PROXIMITY_KINDS,
    createField,
    createColumn,
    createGap,
    createEmptyQuery,
    cloneQuery,
    normalizeWord,
    searchWord,
    ROOT_NO_EFFECT,
    isRootField,
    dropRootAffixes,
    classifyText,
    wordKind,
    isRootText,
    isFieldFilled,
    filledColumnIndexes,
    isEmptyQuery,
    gapBetween,
    columnFlags,
    toggleFlag,
    applyFlag,
    flagLabel,
    upgradeQuery,
    fitToTable,
    fitsTable,
    isKnownFlag,
    nextCell,
    splitWords,
    distributeWords,
  };
});
