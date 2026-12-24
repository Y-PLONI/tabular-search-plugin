/*
 * The word sheet of "חיפוש טבלאי" and its pair-chain search.
 *   sheet = { schema: 2, words: [{text, flags}], alts: [{start, span, words}],
 *             gaps: [wordsBetween], dirs: ['forward'|'both'], proximity: {kind, n} }
 * An alternative with one word over one cell is a plain "or" word; any other
 * alternative replaces `span` cells with its own word sequence, so the sheet
 * expands into paths (word sequences). A path of three words or more is searched
 * pair by pair (1-2, 2-3, …) and the result lines are intersected.
 * Pure functions: no DOM, no Otzaria calls.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(
    isNode ? require('./model.js') : root.BIModel,
    isNode ? require('./compile.js') : root.BICompile,
    isNode ? require('./regex.js') : root.BIRegex,
    isNode ? require('./verify.js') : root.BIVerify,
    isNode ? require('./syntax.js') : root.BISyntax
  );
  if (isNode) module.exports = api;
  else root.BIChain = api;
})(typeof self !== 'undefined' ? self : this, function (M, C, R, V, S) {
  'use strict';

  const MAX_PATHS = 24;
  const MAX_GAP = 99;
  const MAX_RANGE = 999;
  const DEFAULT_RANGE = 5;

  /** A stored proximity -> a valid one ('pairs' when unknown). */
  function cleanProximity(raw) {
    const kind = raw && raw.kind;
    if (M.PROXIMITY_KINDS.indexOf(kind) === -1) return { kind: 'pairs' };
    if (kind !== 'range') return { kind };
    const n = Number(raw.n);
    return { kind, n: Number.isInteger(n) && n > 0 ? Math.min(n, MAX_RANGE) : DEFAULT_RANGE };
  }

  function word(text, flags) { return M.createField(text, flags); }

  function createSheet() {
    return { schema: 2, words: [word()], alts: [], gaps: [], dirs: [], proximity: { kind: 'pairs' } };
  }

  function cleanWordField(raw) {
    return word(
      raw && typeof raw.text === 'string' ? raw.text : '',
      raw && Array.isArray(raw.flags) ? raw.flags.filter(M.isKnownFlag) : []
    );
  }

  /** A TableQuery of the old 4 × 4 table (or of the Bar-Ilan syntax) -> sheet. */
  function fromTableQuery(query) {
    const sheet = createSheet();
    sheet.words = [];
    let previous = null;
    M.filledColumnIndexes(query).forEach(function (c) {
      const filled = query.columns[c].fields.filter(M.isFieldFilled);
      if (previous != null) {
        const gap = M.gapBetween(query, previous, c);
        sheet.gaps.push(gap && gap.max != null ? gap.max - 1 : 0);
        sheet.dirs.push(gap && gap.max != null && gap.dir === 'both' ? 'both' : 'forward');
      }
      previous = c;
      const at = sheet.words.length;
      sheet.words.push(cleanWordField(filled[0]));
      filled.slice(1).forEach(function (f) {
        sheet.alts.push({ start: at, span: 1, words: [cleanWordField(f)] });
      });
    });
    sheet.proximity = cleanProximity(query.proximity);
    return upgradeSheet(sheet);
  }

  /** Accepts a stored sheet or an old table query and returns a valid sheet. */
  function upgradeSheet(raw) {
    if (!raw || typeof raw !== 'object') return createSheet();
    if (Array.isArray(raw.columns)) return fromTableQuery(M.upgradeQuery(raw));
    if (!Array.isArray(raw.words)) return createSheet();
    const sheet = createSheet();
    sheet.words = raw.words.map(cleanWordField);
    if (!sheet.words.length) sheet.words = [word()];
    (Array.isArray(raw.alts) ? raw.alts : []).forEach(function (alt) {
      if (!alt || !Array.isArray(alt.words) || !alt.words.length) return;
      const start = Math.min(Math.max(0, alt.start | 0), sheet.words.length - 1);
      const span = Math.min(Math.max(1, alt.span | 0), sheet.words.length - start);
      const clean = { start, span, words: alt.words.map(cleanWordField) };
      if (alt.phrase) clean.phrase = true;
      for (let k = 0; k < clean.words.length - 1; k++) {
        const gap = cleanGap(alt.gaps && alt.gaps[k]);
        if (gap) setInner(clean, k, 'gap', gap);
        if (alt.dirs && alt.dirs[k] === 'both') setInner(clean, k, 'dir', 'both');
      }
      ['lead', 'tail'].forEach(function (side) {
        const own = alt[side];
        if (!own) return;
        if (own.gap != null) setEdge(clean, side, 'gap', cleanGap(own.gap));
        if (own.dir === 'both' || own.dir === 'forward') setEdge(clean, side, 'dir', own.dir);
      });
      sheet.alts.push(clean);
    });
    for (let i = 0; i < sheet.words.length - 1; i++) {
      const n = Number(raw.gaps && raw.gaps[i]);
      sheet.gaps[i] = Number.isInteger(n) && n > 0 ? Math.min(n, MAX_GAP) : 0;
      sheet.dirs[i] = raw.dirs && raw.dirs[i] === 'both' ? 'both' : 'forward';
    }
    sheet.proximity = cleanProximity(raw.proximity);
    return sheet;
  }

  function cleanGap(value) {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_GAP) : 0;
  }

  // ── distances of a row of alternatives ─────────────────────────────────
  // alt.gaps / alt.dirs: between its own words (empty = adjacent, in order).
  // alt.lead / alt.tail: {gap, dir} towards a neighbouring alternative, written
  // on both of them; otherwise the first row counts (sheet.gaps / sheet.dirs).

  function setInner(alt, k, key, value) {
    const name = key === 'gap' ? 'gaps' : 'dirs';
    const list = alt[name] || (alt[name] = []);
    for (let i = 0; i < alt.words.length - 1; i++) if (list[i] == null) list[i] = key === 'gap' ? 0 : 'forward';
    list[k] = value;
  }

  /** `value` null removes the row's own value. */
  function setEdge(alt, side, key, value) {
    const edge = Object.assign({}, alt[side]);
    if (value == null) delete edge[key];
    else edge[key] = value;
    if (Object.keys(edge).length) alt[side] = edge;
    else delete alt[side];
  }

  /** The value set between two alternatives (stored on both sides), or null. */
  function pairValue(before, after, key) {
    const tail = before && before.tail && before.tail[key];
    const lead = after && after.lead && after.lead[key];
    return tail != null && tail === lead ? tail : null;
  }

  /** The distance and order after main word `joint`, between two chosen rows. */
  function jointValue(sheet, joint, before, after) {
    function pick(key, main) {
      const own = pairValue(before, after, key);
      return own != null ? own : main;
    }
    return { gap: pick('gap', sheet.gaps[joint] || 0), dir: pick('dir', sheet.dirs[joint] || 'forward') };
  }

  // ── editing ────────────────────────────────────────────────────────────

  function insertAltWord(alt, at, text) {
    alt.words.splice(at, 0, word(text));
    if (alt.gaps) alt.gaps.splice(Math.max(0, at - 1), 0, 0);
    if (alt.dirs) alt.dirs.splice(Math.max(0, at - 1), 0, 'forward');
  }

  function removeAltWord(alt, at) {
    alt.words.splice(at, 1);
    if (alt.gaps) alt.gaps.splice(Math.min(at, alt.gaps.length - 1), 1);
    if (alt.dirs) alt.dirs.splice(Math.min(at, alt.dirs.length - 1), 1);
  }

  /** One more alternative for the same cells, listed right after `index`. */
  function addSibling(sheet, index) {
    const alt = sheet.alts[index];
    sheet.alts.splice(index + 1, 0, { start: alt.start, span: alt.span, words: [word()] });
    return index + 1;
  }

  /** Inserts a main cell at `at`; an alternative spanning across it grows. */
  function insertWord(sheet, at, text) {
    sheet.words.splice(at, 0, word(text));
    sheet.gaps.splice(Math.max(0, at - 1), 0, 0);
    sheet.gaps.length = sheet.words.length - 1;
    sheet.dirs.splice(Math.max(0, at - 1), 0, 'forward');
    sheet.dirs.length = sheet.words.length - 1;
    sheet.alts.forEach(function (alt) {
      if (alt.start >= at) alt.start++;
      else if (alt.start + alt.span > at) alt.span++;
    });
  }

  /** Removes a main cell; alternatives that covered only it are removed too. */
  function removeWord(sheet, at) {
    if (sheet.words.length === 1) {
      sheet.words[0] = word();
      sheet.alts = [];
      return;
    }
    sheet.words.splice(at, 1);
    const joint = Math.min(at, sheet.gaps.length - 1);
    sheet.gaps.splice(joint, 1);
    sheet.dirs.splice(joint, 1);
    sheet.alts = sheet.alts.filter(function (alt) {
      if (alt.start > at) alt.start--;
      else if (alt.start + alt.span > at) alt.span--;
      return alt.span > 0;
    });
  }

  /** Widens an alternative by one main cell (adds a cell at the end if needed). */
  function widenAlt(sheet, alt) {
    if (alt.start + alt.span >= sheet.words.length) {
      sheet.words.push(word());
      sheet.gaps.push(0);
      sheet.dirs.push('forward');
    }
    alt.span++;
  }

  /** Widens an alternative towards the previous word (adds a cell at the start if needed). */
  function widenAltBack(sheet, alt) {
    if (alt.start === 0) insertWord(sheet, 0, '');
    alt.start--;
    alt.span++;
  }

  /** Narrows an alternative by one main cell, from its first or its last side. */
  function narrowAlt(alt, fromStart) {
    if (alt.span <= 1) return;
    if (fromStart) alt.start++;
    alt.span--;
  }

  // ── the table view ─────────────────────────────────────────────────────

  /** An alternative shown as one field of the table: one word over one component. */
  function isSingleAlt(alt) {
    return !alt.phrase && alt.span === 1 && alt.words.length === 1 && !alt.lead && !alt.tail;
  }

  /** At least `columns` components, each with at least `rows` (empty) alternative fields. */
  function padSheet(sheet, columns, rows) {
    while (sheet.words.length < columns) insertWord(sheet, sheet.words.length, '');
    const have = sheet.words.map(function () { return 0; });
    sheet.alts.forEach(function (alt) { if (isSingleAlt(alt)) have[alt.start]++; });
    have.forEach(function (n, start) {
      for (let i = n; i < rows; i++) sheet.alts.push({ start, span: 1, words: [word()] });
    });
  }

  /** Removes the empty alternative fields and the empty components at the end. */
  function pruneSheet(sheet) {
    sheet.alts = sheet.alts.filter(function (alt) { return alt.words.some(M.isFieldFilled); });
    while (sheet.words.length > 1 && !M.isFieldFilled(sheet.words[sheet.words.length - 1])) {
      const last = sheet.words.length - 1;
      if (sheet.alts.some(function (alt) { return alt.start + alt.span > last; })) break;
      removeWord(sheet, last);
    }
    return sheet;
  }

  // ── describing ─────────────────────────────────────────────────────────

  function filledWords(alt) { return alt.words.filter(M.isFieldFilled); }

  function isEmptySheet(sheet) {
    return !sheet.words.some(M.isFieldFilled) && !sheet.alts.some(function (a) { return filledWords(a).length; });
  }

  /** One readable line, for the preview and the history list. */
  function describe(sheet) {
    const parts = sheet.words.map(function (w) { return M.normalizeWord(w.text); });
    const groups = [];
    sheet.alts.forEach(function (alt) {
      const words = filledWords(alt).map(function (w) { return M.normalizeWord(w.text); });
      if (!words.length) return;
      const replaced = parts.slice(alt.start, alt.start + alt.span).filter(Boolean).join(' ');
      groups.push((replaced || '…') + ' = ' + words.join(' '));
    });
    const main = parts.filter(Boolean).join(' ');
    return main + (groups.length ? ' (או: ' + groups.join(' ; ') + ')' : '');
  }

  // ── paths ──────────────────────────────────────────────────────────────

  function expandFamily(field, families, errors) {
    if (field.flags.indexOf('ה') === -1) return [field];
    const name = M.normalizeWord(field.text).replace(/^<|>$/g, '');
    const members = (families || {})[name];
    if (!members || !members.length) {
      errors.push('המשפחה "' + name + '" לא נמצאה או ריקה (כפתור "משפחות").');
      return [];
    }
    const flags = field.flags.filter(function (f) { return f !== 'ה'; });
    return members.map(function (m) { return word(m, flags); });
  }

  /** -> [[{ fields: [field], gapAfter, dirAfter }]] : every word sequence the sheet stands for. */
  function buildPaths(sheet, families, errors) {
    const n = sheet.words.length;
    const phrases = [];
    const singles = sheet.words.map(function () { return []; });
    sheet.alts.forEach(function (alt) {
      // The filled words, each with its place in the alternative.
      const kept = [];
      alt.words.forEach(function (w, k) { if (M.isFieldFilled(w)) kept.push({ w, k }); });
      if (!kept.length) return;
      if (alt.span === 1 && kept.length === 1 && !alt.lead && !alt.tail) singles[alt.start].push(kept[0].w);
      else phrases.push({ start: alt.start, span: alt.span, alt, kept });
    });
    function column(fields, gapAfter, dirAfter) {
      const expanded = [];
      fields.forEach(function (f) { expandFamily(f, families, errors).forEach(function (x) { expanded.push(x); }); });
      return { fields: expanded, gapAfter, dirAfter: dirAfter || 'forward' };
    }
    /** The columns of one path; a segment is a main cell or an alternative. */
    function columnsOf(segments) {
      const columns = [];
      segments.forEach(function (segment, at) {
        const next = segments[at + 1];
        const end = segment.start + segment.span - 1;
        const outer = jointValue(sheet, end, segment.alt, next && next.alt);
        if (!segment.alt) { columns.push(column(segment.fields, outer.gap, outer.dir)); return; }
        segment.kept.forEach(function (item, i) {
          if (i === segment.kept.length - 1) { columns.push(column([item.w], outer.gap, outer.dir)); return; }
          columns.push(column([item.w],
            (segment.alt.gaps && segment.alt.gaps[item.k]) || 0,
            (segment.alt.dirs && segment.alt.dirs[item.k]) || 'forward'));
        });
      });
      return columns;
    }
    const paths = [];
    let overflow = false;
    (function walk(i, segments) {
      if (overflow) return;
      if (i >= n) {
        if (segments.length) {
          if (paths.length >= MAX_PATHS) overflow = true;
          else paths.push(columnsOf(segments));
        }
        return;
      }
      const own = (M.isFieldFilled(sheet.words[i]) ? [sheet.words[i]] : []).concat(singles[i]);
      const here = phrases.filter(function (p) { return p.start === i; });
      if (own.length) walk(i + 1, segments.concat([{ start: i, span: 1, fields: own }]));
      else if (!here.length) walk(i + 1, segments);
      here.forEach(function (p) { walk(i + p.span, segments.concat([p])); });
    })(0, []);
    if (overflow) errors.push('יותר מדי צירופים של מילים חילופיות (יותר מ-' + MAX_PATHS + '). צמצמו חלופות.');
    return paths;
  }

  function pathQuery(columns, sheet, options) {
    return {
      schema: M.SCHEMA_VERSION,
      columns: columns.map(function (c) { return { fields: c.fields }; }),
      gaps: columns.slice(0, -1).map(function (c) {
        return c.gapAfter || c.dirAfter === 'both' ? M.createGap(c.gapAfter + 1, c.dirAfter) : M.createGap();
      }),
      proximity: cleanProximity(sheet.proximity),
      searchAll: !!options.searchAll,
      includeAcronyms: !!options.includeAcronyms,
    };
  }

  /** Whole-path order and distance check, when every word can be matched here. */
  function chainCheck(columns, sheet, options) {
    const kind = sheet.proximity.kind;
    if (kind === 'paragraph' || kind === 'document' || options.includeAcronyms) return null;
    const window = kind === 'range' ? cleanProximity(sheet.proximity).n : kind === 'sentence' ? M.SENTENCE_WINDOW : null;
    let ok = true;
    const spec = columns.map(function (c) {
      return {
        loose: null,
        alts: c.fields.map(function (f) {
          const w = { text: f.text, flags: f.flags, kind: M.wordKind(f.text, f.flags) };
          if (R.unsupportedFlags(w).length) { ok = false; return { pattern: null }; }
          return { pattern: R.wordFragment(w, true) };
        }),
      };
    });
    if (!ok) return null;
    return {
      columns: spec,
      gaps: columns.slice(0, -1).map(function (c) {
        return window ? { n: window, dir: 'both' } : { n: c.gapAfter + 1, dir: c.dirAfter };
      }),
    };
  }

  /**
   * ctx: compile context plus { searchAll, includeAcronyms, families }.
   * -> { ok, errors, warnings, paths: [{ full, steps, check }], simple, syntax }
   * `simple` is the one compiled request when the plugin can stream it as is.
   */
  function plan(sheet, ctx) {
    const errors = [];
    const warnings = [];
    const seen = {};
    function collect(list) {
      list.forEach(function (w) {
        if (w.code === 'regex-route' || seen[w.code]) return;
        seen[w.code] = true;
        warnings.push(w);
      });
    }
    const sequences = buildPaths(sheet, ctx.families, errors);
    if (!sequences.length && !errors.length) errors.push('יש להקליד לפחות מילה אחת.');
    const paths = [];
    sequences.forEach(function (columns) {
      if (errors.length) return;
      if (columns.some(function (c) { return !c.fields.length; })) return;
      const query = pathQuery(columns, sheet, ctx);
      const pattern = query.columns.some(function (c) {
        return c.fields.some(function (f) {
          const kind = M.wordKind(f.text, f.flags);
          return kind === 'pattern' || kind === 'root' || C.shortPrefix(f);
        });
      });
      const negated = query.columns.some(function (c) {
        return c.fields.some(function (f) { return f.flags.indexOf('ל') !== -1; });
      });
      const compileCtx = Object.assign({}, ctx, { families: {}, noRegex: ctx.noRegex || !pattern });
      const full = C.compile(query, compileCtx);
      if (!full.ok) { full.errors.forEach(function (e) { if (errors.indexOf(e) === -1) errors.push(e); }); return; }
      let steps = [full];
      let check = null;
      // "Same heading" is one search: its words may stand on different lines,
      // so intersecting the lines of separate pairs would lose results.
      // Words in order (whatever the distances) are sent as one search: the engine
      // checks the distance of every pair itself. Pairs only for "any order".
      const ordered = query.proximity.kind === 'pairs' &&
        columns.slice(0, -1).every(function (c) { return c.dirAfter !== 'both'; });
      // A root or wildcard in a chain of three words or more: the chain is split into pairs
      // (root + word, word + word), each searched on its own, and the common lines are checked
      // against the whole chain. Only when the plugin can check the whole chain itself, so no
      // line without the full match is shown; and `splitWhole` keeps the search of the whole
      // chain as the fallback when a pair list was cut off (see run).
      const patternCheck = pattern && !negated && columns.length > 2 && sheet.proximity.kind !== 'document' ? chainCheck(columns, sheet, ctx) : null;
      const split = (!pattern && !negated && !ordered && columns.length > 2 && sheet.proximity.kind !== 'document') || !!patternCheck;
      if (split) {
        steps = [];
        for (let i = 0; i < columns.length - 1; i++) {
          const pair = C.compile(pathQuery(columns.slice(i, i + 2), sheet, ctx), compileCtx);
          if (!pair.ok) { pair.errors.forEach(function (e) { errors.push(e); }); return; }
          collect(pair.warnings);
          steps.push(pair);
        }
        check = patternCheck || chainCheck(columns, sheet, ctx);
      } else collect(full.warnings);
      paths.push({ full, steps, check, words: columns.length, splitWhole: !!patternCheck });
    });
    const ok = !errors.length && paths.length > 0;
    const one = ok && paths.length === 1 && paths[0].steps.length === 1;
    const simple = one && !paths[0].full.verify && paths[0].full.route === 'plugin' ? paths[0].full : null;
    const pairs = paths.reduce(function (sum, p) { return sum + p.steps.length; }, 0);
    return { ok, errors, warnings, paths, simple, searches: pairs, syntax: describe(sheet) };
  }

  // ── running ────────────────────────────────────────────────────────────

  function hitKey(hit) {
    return [hit.type || 'text', hit.bookId != null ? hit.bookId : hit.id, hit.index].join('|');
  }

  /** Adds to `base` (snippet HTML) the highlights found in the other snippets. */
  function mergeMarks(base, others) {
    const wanted = {};
    others.forEach(function (html) {
      V.tokenize(html).forEach(function (t) { if (t.highlighted) wanted[t.word] = true; });
    });
    let depth = 0;
    return String(base || '').split(/(<[^>]*>)/).map(function (part) {
      if (part[0] === '<') {
        const tag = /^<\s*(\/?)\s*(b|strong|mark|font)\b/i.exec(part);
        if (tag) depth += tag[1] ? -1 : 1;
        return part;
      }
      if (depth > 0) return part;
      return part.split(/(\s+|־)/).map(function (piece) {
        const tokens = V.tokenize(piece);
        return tokens.length === 1 && wanted[tokens[0].word] ? '<mark>' + piece + '</mark>' : piece;
      }).join('');
    }).join('');
  }

  /**
   * io.total(compiled) -> Promise<number|null>; io.fetch(compiled) ->
   * Promise<{hits, capped}>; io.alive() -> boolean; optional io.sort(hits) ->
   * Promise<{hits, unknown}> re-orders lines combined from several searches.
   * Optional speed-ups:
   *   io.open(compiled) -> a page-by-page list or null: first() -> Promise<total>,
   *     all(enough) -> Promise<{hits, capped}>; paging stops when enough(page) is true.
   *   io.firstPageTotals: take each pair's total from its first page.
   *   io.earlyStop: stop paging a pair once every candidate line was found in it.
   *   io.partial(hits): lines found so far, while searches are still running.
   * Resolves { hits, capped, sorted }.
   */
  async function run(thePlan, io) {
    const all = [];
    const seen = {};
    let capped = false;
    const why = []; // why lines are missing (codes, for the explanation of partial results)
    function because(codes) { codes.forEach(function (c) { if (why.indexOf(c) === -1) why.push(c); }); }
    let failure = null;
    let unverified = false;
    let cutOffs = 0; // how many searches returned a cut-off list
    const stopped = { hits: [], capped: false };

    function add(hits) {
      hits.forEach(function (hit) {
        const key = hitKey(hit);
        if (!seen[key]) { seen[key] = true; all.push(hit); }
      });
    }

    function checked(step, hits) { return step.verify ? V.filterHits(hits, step.verify) : hits; }

    function note(event) {
      if (io.note) io.note(Object.assign({ paths: thePlan.paths.length }, event));
    }

    async function fetchStep(step, list, enough, meta) {
      const source = list || (io.open ? io.open(step) : null);
      const found = source ? await source.all(enough) : await io.fetch(step);
      let hits = checked(step, found.hits);
      // A Tanakh root whose exact check dropped every line the engine found: the check is the
      // suspect (spelling or marks of the text), so the engine's lines are shown, with a note.
      if (!hits.length && found.hits.length && step.verify && step.verify.columns.some(function (c) { return c.tanakh && c.tanakh.length; })) {
        hits = found.hits;
        unverified = true;
      }
      if (found.capped) { capped = true; cutOffs++; because(found.why && found.why.length ? found.why : ['engine']); }
      if (meta && io.alive()) {
        note(Object.assign({ type: 'search', syntax: step.syntax, params: step.params, engine: found.hits.length, kept: hits.length, verified: !!step.verify, capped: !!found.capped }, meta));
      }
      return hits;
    }

    /** True once every one of the candidate lines appeared in the pages given to it. */
    function allFound(step, candidates) {
      const missing = {};
      let left = 0;
      candidates.forEach(function (entry) {
        const key = hitKey(entry.hit);
        if (!missing[key]) { missing[key] = true; left++; }
      });
      return function (page) {
        checked(step, page).forEach(function (hit) {
          const key = hitKey(hit);
          if (missing[key]) { missing[key] = false; left--; }
        });
        return left === 0;
      };
    }

    /** The pair-by-pair intersection of one path. */
    async function runPairs(path, at) {
      let order = path.steps.map(function (step, i) { return { step, i, total: null }; });
      if (order.length > 1) {
        // Same intersection in any order: start from the rarest pair so that a
        // very common pair's cut-off list loses as little as possible.
        for (const item of order) {
          if (io.firstPageTotals && io.open) item.list = io.open(item.step);
          item.total = item.list ? await item.list.first() : await io.total(item.step);
          if (!io.alive()) return [];
          if (item.total === 0) {
            note({ type: 'search', role: 'pair', path: at, pair: item.i, syntax: item.step.syntax, params: item.step.params, engine: 0, kept: 0 });
            return [];
          }
        }
        order = order.slice().sort(function (a, b) {
          return (a.total == null ? Infinity : a.total) - (b.total == null ? Infinity : b.total) || a.i - b.i;
        });
        note({ type: 'order', path: at, items: order.map(function (x) { return { pair: x.i, total: x.total }; }) });
      }
      let current = null;
      for (const item of order) {
        const enough = io.earlyStop && current !== null ? allFound(item.step, current) : null;
        const meta = path.steps.length > 1 ? { role: 'pair', path: at, pair: item.i } : { role: 'single', path: at };
        const hits = await fetchStep(item.step, item.list, enough, meta);
        if (!io.alive()) return [];
        if (current === null) {
          current = hits.map(function (h) { return { hit: h, others: [] }; });
        } else {
          const map = {};
          hits.forEach(function (h) { map[hitKey(h)] = h; });
          current = current.filter(function (entry) {
            const match = map[hitKey(entry.hit)];
            if (match) entry.others.push(match.text);
            return !!match;
          });
          note({ type: 'join', path: at, pair: item.i, left: current.length });
        }
        if (!current.length) break;
      }
      const merged = (current || []).map(function (entry) {
        return entry.others.length ? Object.assign({}, entry.hit, { text: mergeMarks(entry.hit.text, entry.others) }) : entry.hit;
      });
      if (!path.check) return merged;
      const kept = V.filterHits(merged, path.check);
      note({ type: 'check', path: at, before: merged.length, kept: kept.length });
      return kept;
    }

    /** Runs one search; a failure is remembered and the others still run. */
    async function attempt(job) {
      try {
        const hits = await job();
        if (io.alive()) add(hits);
      } catch (error) {
        failure = error;
      }
    }

    let reported = 0;
    function report() {
      if (!io.partial || all.length <= reported) return;
      reported = all.length;
      io.partial(all.slice());
    }

    for (let at = 0; at < thePlan.paths.length; at++) {
      const path = thePlan.paths[at];
      // The whole word sequence as one search of its own: a line it finds must not
      // be lost because one of the (much more common) pair lists was cut off.
      if (path.steps.length > 1 && !path.splitWhole) {
        await attempt(function () { return fetchStep(path.full, null, null, { role: 'whole', path: at }); });
        if (!io.alive()) return stopped;
        report();
      }
      const cutBefore = cutOffs;
      const failedBefore = failure;
      await attempt(function () { return runPairs(path, at); });
      if (!io.alive()) return stopped;
      // A chain with a root or wildcard: the pairs ran first (they are the fast way). The whole
      // chain is searched too only when a pair list was cut off, or a pair search failed - then
      // the intersection may miss lines, and the whole search is the safety net.
      if (path.splitWhole && (cutOffs !== cutBefore || failure !== failedBefore)) {
        report();
        await attempt(function () { return fetchStep(path.full, null, null, { role: 'whole', path: at }); });
        if (!io.alive()) return stopped;
      }
      if (at < thePlan.paths.length - 1) report();
    }
    if (failure) {
      if (!all.length) throw failure;
      capped = true;
      because(['failed']);
    }
    note({ type: 'total', path: thePlan.paths.length - 1, paths: 1, count: all.length });
    const combined = thePlan.paths.length > 1 || thePlan.paths.some(function (p) { return p.steps.length > 1; });
    if (!combined || !io.sort || !all.length) return { hits: all, capped, why, sorted: null, unverified };
    const sorted = await io.sort(all);
    if (!io.alive()) return stopped;
    return { hits: sorted.hits, capped, why, sorted: { unknown: sorted.unknown }, unverified };
  }

  return {
    MAX_PATHS, MAX_GAP, MAX_RANGE, DEFAULT_RANGE, cleanProximity, createSheet, upgradeSheet, fromTableQuery, insertWord, removeWord, setInner, setEdge, jointValue, pairValue, insertAltWord, removeAltWord, addSibling, widenAlt, widenAltBack, narrowAlt,
    isEmptySheet, isSingleAlt, padSheet, pruneSheet, describe, buildPaths, plan, run, mergeMarks, hitKey,
  };
});
