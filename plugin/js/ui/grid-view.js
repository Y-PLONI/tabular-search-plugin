/*
 * "חיפוש טבלאי" in the arrangement of Bar-Ilan: a table of components (columns,
 * "וגם" between them) with their alternatives ("או") under them, the distances,
 * the property letters and the search options. It edits the same word sheet as
 * the continuous view (table-view.js), so every search feature is shared.
 */
(function (root) {
  'use strict';

  const M = root.BIModel;
  const Ch = root.BIChain;
  const D = root.BIDom;
  const Dlg = root.BIDialog;
  const h = D.h;

  const COLUMNS = 4;
  const OR_ROWS = 3;

  /** Bar-Ilan's property grid, read right to left. null = an empty place. */
  const LETTER_ROWS = [
    ['ק', 'ד', 'ע', 'פ'],
    ['ס', 'מ', 'ש', 'א'],
    ['ח', 'ג', 'ה', null],
    ['none', 'ל', null, 'markAll'],
  ];
  const LETTER_LABELS = {
    'ק': 'קידומות דקדוקיות', 'ס': 'סיומות דקדוקיות', 'ח': 'כתיב מלא/חסר', 'ד': 'קידומות', 'מ': 'סיומות',
    'ג': 'עם/בלי גרשיים', 'ע': 'ערך', 'ש': 'שורש', 'ה': 'משפחה', 'פ': 'חיפוש שנשמר', 'א': 'תרגום לארמית',
    'ל': 'שלילת המרכיב',
  };
  /** Word options that only Otzaria has. */
  const EXTRA_FLAGS = [
    ['קידומות ארמיות', 'קידומות ארמיות'],
    ['סיומות ארמיות', 'תבנית ארמית'],
    ['שגיאות כתיב', 'שגיאות כתיב'],
    ['ניקוד', 'ניקוד'],
    ['טעמים', 'טעמים'],
  ];

  function createGridView(app) {
    let cells = []; // { ref, input, marks, el, row, column, phrase }
    let renderedSheet = null;
    let renderedShape = '';
    let distanceInputs = [];
    const radios = {};
    const letterButtons = [];

    function sheet() { return app.state.table; }
    function altOf(ref) { return ref.alt == null ? null : sheet().alts[ref.alt]; }
    function fieldOf(ref) {
      if (ref.alt == null) return sheet().words[ref.i];
      const alt = altOf(ref);
      return alt ? alt.words[ref.i] : undefined;
    }
    function sameRef(a, b) { return !!a && !!b && a.alt === b.alt && a.i === b.i; }

    // ── the table ────────────────────────────────────────────────────

    const table = h('div', { class: 'grid-table', role: 'group', 'aria-label': 'מרכיבי החיפוש' });

    /** The alternative rows of a column, as indexes into sheet.alts. */
    function columnAlts(column) {
      const out = [];
      sheet().alts.forEach(function (alt, a) { if (Ch.isSingleAlt(alt) && alt.start === column) out.push(a); });
      return out;
    }

    function createCell(ref, row, column, label, phrase) {
      const input = h('input', {
        class: 'word-input grid-input' + (phrase ? ' phrase' : ''),
        type: 'text',
        dir: 'rtl',
        size: '1',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': label,
      });
      const marks = h('span', { class: 'grid-marks' });
      const el = h('div', { class: 'grid-cell' }, input, marks);
      const cell = { ref, input, marks, el, row, column, phrase };
      input.addEventListener('focus', function () { app.setFocus(ref, input); });
      input.addEventListener('mousedown', function (event) { onPick(event, ref); });
      input.addEventListener('keydown', function (event) { onKey(event, cell); });
      input.addEventListener('input', function () { onInput(cell); });
      if (!phrase) {
        input.addEventListener('paste', function (event) {
          const text = event.clipboardData && event.clipboardData.getData('text');
          if (!text || !/\s/.test(text.trim())) return;
          event.preventDefault();
          spread(cell, text.trim());
        });
      }
      cells.push(cell);
      return cell;
    }

    function useDefaultFlags(field) {
      if (M.isFieldFilled(field) && !field.flags.length) field.flags = root.BIStore.defaultFlags();
    }

    function onInput(cell) {
      if (cell.input.value.indexOf('@') !== -1 && !/[()]/.test(cell.input.value)) {
        cell.input.value = cell.input.value.replace(/@/g, '');
        app.focusQuickBox();
      }
      if (cell.phrase) { writePhrase(cell); return; }
      if (/\s/.test(cell.input.value.trim())) { spread(cell, cell.input.value.trim()); return; }
      const field = fieldOf(cell.ref);
      const wasEmpty = !M.isFieldFilled(field);
      field.text = cell.input.value.trim();
      if (wasEmpty) useDefaultFlags(field);
      app.changed(wasEmpty && field.flags.length ? 'flags' : 'table');
      paint(cell);
    }

    /** A phrase cell holds a whole expression: one field per word, in order. */
    function writePhrase(cell) {
      const alt = altOf(cell.ref);
      const words = M.splitWords(cell.input.value);
      const old = alt.words;
      alt.words = (words.length ? words : ['']).map(function (text, k) {
        const field = M.createField(text, old[k] ? old[k].flags.slice() : old[0].flags.slice());
        useDefaultFlags(field);
        return field;
      });
      if (alt.gaps) alt.gaps.length = Math.max(0, alt.words.length - 1);
      if (alt.dirs) alt.dirs.length = Math.max(0, alt.words.length - 1);
      renderedShape = shape();
      app.changed('flags');
    }

    /** Several words (paste, IME): one per column from `cell` on, in the same row. */
    function spread(cell, text) {
      const words = M.splitWords(text);
      if (!words.length) return;
      let column = cell.column;
      words.forEach(function (word) {
        const field = fieldAt(cell.row, column);
        field.text = word;
        useDefaultFlags(field);
        column++;
      });
      structureChanged(refAt(cell.row, column - 1));
    }

    /** The field at (row, column), creating the column / alternative when needed. */
    function fieldAt(row, column) {
      Ch.padSheet(sheet(), column + 1, OR_ROWS);
      return row === 0 ? sheet().words[column] : sheet().alts[columnAlts(column)[row - 1]].words[0];
    }
    function refAt(row, column) {
      return row === 0 ? { alt: null, i: column } : { alt: columnAlts(column)[row - 1], i: 0 };
    }

    function focusRef(ref, caret) {
      const cell = cells.filter(function (c) { return sameRef(c.ref, ref); })[0];
      if (!cell) return;
      cell.input.focus({ preventScroll: true });
      const at = caret === 'start' ? 0 : cell.input.value.length;
      cell.input.setSelectionRange(at, at);
      cell.input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    function structureChanged(ref, caret) {
      if (ref) app.state.focus = ref;
      render();
      app.changed('table');
      if (ref) focusRef(ref, caret);
    }

    /** Space: the next field, row by row; inside a word it moves the rest on. */
    function onSpace(cell) {
      const input = cell.input;
      const caret = input.selectionStart;
      if (!input.value) return;
      const columns = sheet().words.length;
      // in the main row a space never turns the next word into an "או": it adds a component
      let row = cell.row;
      let column = cell.column + 1;
      if (column >= columns && row > 0 && row < maxRow()) { row++; column = 0; }
      const split = caret > 0 && caret < input.value.length && input.selectionEnd === caret;
      const rest = split ? input.value.slice(caret) : '';
      const grow = column >= columns || !columnHasRow(column, row);
      const next = fieldAt(row, column);
      if (split && !next.text) {
        fieldOf(cell.ref).text = input.value.slice(0, caret);
        next.text = rest;
        useDefaultFlags(next);
        structureChanged(refAt(row, column), 'start');
      } else if (grow) structureChanged(refAt(row, column));
      else focusRef(refAt(row, column));
    }

    function columnHasRow(column, row) { return row === 0 || columnAlts(column).length >= row; }
    function maxRow() {
      return cells.reduce(function (max, c) { return c.phrase ? max : Math.max(max, c.row); }, 0);
    }

    function neighbour(cell, rows, columns) {
      return cells.filter(function (c) {
        return !c.phrase && !cell.phrase && c.row === cell.row + rows && c.column === cell.column + columns;
      })[0];
    }

    function onKey(event, cell) {
      const input = cell.input;
      if (event.key === 'Enter') { event.preventDefault(); app.runSearch(); return; }
      if (event.altKey && !event.ctrlKey && M.FLAGS[event.key] && event.key !== 'פ') {
        event.preventDefault();
        app.toggleFlag(event.key);
        return;
      }
      if (event.key === 'Escape' && app.selected.size) { event.preventDefault(); choose([]); return; }
      if (cell.phrase) return;
      if (event.key === ' ' && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        onSpace(cell);
        return;
      }
      const collapsed = input.selectionStart === input.selectionEnd;
      let target = null;
      // right to left: the left arrow at the end of a word goes to the next component
      if (event.key === 'ArrowLeft' && collapsed && input.selectionStart === input.value.length) target = neighbour(cell, 0, 1);
      else if (event.key === 'ArrowRight' && collapsed && input.selectionStart === 0) target = neighbour(cell, 0, -1);
      else if (event.key === 'ArrowDown') target = neighbour(cell, 1, 0);
      else if (event.key === 'ArrowUp') target = neighbour(cell, -1, 0);
      else if (event.key === 'Backspace' && !input.value) target = neighbour(cell, 0, -1) || neighbour(cell, -1, 0);
      if (target) {
        event.preventDefault();
        focusRef(target.ref);
      }
    }

    // ── choosing several cells ───────────────────────────────────────

    function choose(fields) {
      app.selected = new Set(fields);
      app.changed('flags');
    }

    function onPick(event, ref) {
      if (event.button !== 0) return;
      if (!(event.ctrlKey || event.metaKey)) {
        if (app.selected.size) choose([]);
        return;
      }
      event.preventDefault();
      const next = new Set(app.selected);
      if (!next.size) next.add(app.focusedField());
      const field = fieldOf(ref);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      choose(Array.from(next));
    }

    function chooseColumn(column) {
      let fields = [sheet().words[column]];
      sheet().alts.forEach(function (alt) {
        if (column >= alt.start && column < alt.start + alt.span) fields = fields.concat(alt.words);
      });
      choose(fields.filter(M.isFieldFilled));
    }

    // ── rendering ────────────────────────────────────────────────────

    function shape() {
      return JSON.stringify([sheet().words.length, sheet().alts.map(function (a) {
        return [a.start, a.span, Ch.isSingleAlt(a)];
      })]);
    }

    function render() {
      Ch.padSheet(sheet(), COLUMNS, OR_ROWS);
      const s = sheet();
      const columns = s.words.length;
      cells = [];
      D.clear(table);
      table.style.gridTemplateColumns = '2.2em repeat(' + columns + ', minmax(7.5em, 1fr))';
      function put(el, column, row, span) {
        el.style.gridColumn = column + ' / span ' + (span || 1);
        el.style.gridRow = String(row);
        table.appendChild(el);
        return el;
      }
      const alts = [];
      for (let c = 0; c < columns; c++) alts.push(columnAlts(c));
      const rows = Math.max.apply(null, alts.map(function (a) { return a.length; }));
      s.words.forEach(function (w, c) {
        put(h('div', { class: 'grid-head' + (c ? ' divided' : '') },
          c ? h('span', { class: 'grid-and' }, 'וגם') : null,
          h('button', {
            type: 'button', class: 'grid-title',
            title: 'בחירת כל הטור: המאפיין הבא יחול על המילה ועל כל החלופות שלה',
            onmousedown: function (event) { event.preventDefault(); },
            onclick: function () { chooseColumn(c); },
          }, 'מרכיב ' + (c + 1))), c + 2, 1);
      });
      // DOM order is row by row, so Tab goes across the components as in Bar-Ilan.
      for (let row = 0; row <= rows; row++) {
        if (row) put(h('span', { class: 'grid-or' }, 'או'), 1, row + 2);
        for (let c = 0; c < columns; c++) {
          if (row && alts[c].length < row) continue;
          const ref = row ? { alt: alts[c][row - 1], i: 0 } : { alt: null, i: c };
          const label = row ? 'מרכיב ' + (c + 1) + ', חלופה ' + row : 'מרכיב ' + (c + 1);
          const cell = createCell(ref, row, c, label, false);
          if (c) cell.el.classList.add('divided');
          put(cell.el, c + 2, row + 2);
        }
      }
      let line = rows + 3;
      s.alts.forEach(function (alt, a) {
        if (Ch.isSingleAlt(alt)) return;
        const label = 'ביטוי חלופי ' + (alt.span > 1
          ? 'למרכיבים ' + (alt.start + 1) + '–' + (alt.start + alt.span)
          : 'למרכיב ' + (alt.start + 1));
        const cell = createCell({ alt: a, i: 0 }, null, alt.start, label, true);
        cell.input.title = label + ': כל המילים יחד הן חלופה אחת. מרחקים בתוך הביטוי נקבעים בתצוגת הרצף.';
        cell.el.appendChild(D.iconButton('close', 'מחיקת הביטוי', function () {
          s.alts.splice(a, 1);
          structureChanged({ alt: null, i: alt.start });
        }, 'tiny'));
        cell.el.classList.add('phrase-cell');
        put(h('span', { class: 'grid-or' }, 'או'), 1, line);
        put(cell.el, alt.start + 2, line, alt.span);
        line++;
      });
      s.words.forEach(function (w, c) {
        put(h('div', { class: 'grid-foot' + (c ? ' divided' : '') }, '[טור ' + (c + 1) + ']'), c + 2, line);
      });
      renderedSheet = s;
      renderedShape = shape();
      renderDistances();
    }

    /** The word, its error / negation look and its property letters. */
    function paint(cell) {
      const alt = altOf(cell.ref);
      const fields = cell.phrase ? (alt ? alt.words : []) : [fieldOf(cell.ref)];
      if (!fields.length || !fields[0]) return;
      const text = fields.map(function (f) { return f.text; }).join(' ').trim();
      if (document.activeElement !== cell.input && cell.input.value !== text) cell.input.value = text;
      else if (!cell.phrase && cell.input.value !== text) cell.input.value = text;
      const kind = cell.phrase ? 'word' : M.classifyText(text);
      cell.input.classList.toggle('invalid', kind === 'invalid');
      cell.input.classList.toggle('pattern', kind === 'pattern');
      const flags = [];
      fields.forEach(function (f) { f.flags.forEach(function (x) { if (flags.indexOf(x) === -1) flags.push(x); }); });
      cell.input.classList.toggle('negated', flags.indexOf('ל') !== -1);
      if (!cell.phrase) {
        cell.input.title = kind === 'invalid' ? 'כל שדה מכיל מילה אחת בלבד (בלי מקף). לביטוי: כפתור {{ביטוי}}' :
          kind === 'pattern' ? 'תווים כלליים – החיפוש רץ כביטוי רגולרי' : '';
      }
      D.clear(cell.marks);
      flags.forEach(function (flag) {
        const icon = flag.length > 1 ? root.BIFlagIcons.combined([flag]) : null;
        const off = function () {
          fields.forEach(function (f) { f.flags = f.flags.filter(function (x) { return x !== flag; }); });
          app.changed('flags');
        };
        cell.marks.appendChild(h('button', {
          type: 'button', class: 'grid-mark', tabindex: '-1', title: M.flagLabel(flag) + ' – לחיצה: הסרה',
          'aria-label': 'הסרת ' + M.flagLabel(flag),
          onmousedown: function (event) { event.preventDefault(); },
          onclick: off,
        }, icon || flag));
      });
      const fieldsChosen = fields.some(function (f) { return app.selected.has(f); });
      cell.el.classList.toggle('selected', fieldsChosen || (!!app.state.markAll && M.isFieldFilled(fields[0])));
      cell.el.classList.toggle('focused', sameRef(cell.ref, app.state.focus));
    }

    // ── "{{ביטוי}}" ──────────────────────────────────────────────────

    function openPhrase() {
      Ch.padSheet(sheet(), COLUMNS, OR_ROWS);
      const columns = sheet().words.length;
      const focus = app.state.focus;
      const at = focus.alt == null ? focus.i : (altOf(focus) || { start: 0 }).start;
      function select(label, value) {
        const el = h('select', { class: 'input', 'aria-label': label },
          sheet().words.map(function (w, c) {
            return h('option', { value: String(c) }, 'מרכיב ' + (c + 1) + (w.text ? ' (' + w.text + ')' : ''));
          }));
        el.value = String(Math.min(value, columns - 1));
        return el;
      }
      const input = h('input', { class: 'input', type: 'text', dir: 'rtl', placeholder: 'למשל: צער בעלי חיים', 'aria-label': 'הביטוי' });
      const from = select('ממרכיב', at);
      const to = select('עד מרכיב', at);
      from.addEventListener('change', function () { if (+to.value < +from.value) to.value = from.value; });
      function add(close) {
        const words = M.splitWords(input.value);
        if (!words.length) { input.focus(); return false; }
        const start = Math.min(+from.value, +to.value);
        const alt = { start, span: Math.abs(+to.value - +from.value) + 1, phrase: true, words: words.map(function (w) { return M.createField(w); }) };
        alt.words.forEach(useDefaultFlags);
        sheet().alts.push(alt);
        close();
        structureChanged({ alt: sheet().alts.length - 1, i: 0 });
        return false;
      }
      input.addEventListener('keydown', function (event) { if (event.key === 'Enter') { event.preventDefault(); add(function () { dlg.close(); }); } });
      const dlg = Dlg.openDialog({
        title: 'ביטוי כמילה חלופית',
        size: 'md',
        initialFocus: input,
        body: h('div', { class: 'dialog-stack' },
          h('p', { class: 'muted small' }, 'כמה מילים שנחשבות יחד לחלופה אחת. אפשר להחליף בהן מרכיב אחד (עובד כוכבים במקום גוי) או כמה מרכיבים (גוי במקום עובד כוכבים).'),
          h('label', { class: 'field-label' }, h('span', null, 'הביטוי'), input),
          h('label', { class: 'field-label' }, h('span', null, 'במקום: ממרכיב'), from),
          h('label', { class: 'field-label' }, h('span', null, 'עד מרכיב'), to)),
        actions: ['spacer', { label: 'ביטול' }, { label: 'הוספה', variant: 'filled', onclick: add }],
      });
    }

    function clearAll() {
      app.state.table = Ch.createSheet();
      app.state.presetName = null;
      app.state.markAll = false;
      app.selected.clear();
      const acronyms = !!app.state.options.includeAcronyms;
      app.state.options.includeAcronyms = false;
      structureChanged({ alt: null, i: 0 });
      if (acronyms) app.changed('options');
    }

    function addColumn() {
      const columns = sheet().words.length;
      Ch.padSheet(sheet(), columns + 1, OR_ROWS);
      structureChanged({ alt: null, i: columns });
    }

    // ── distances ────────────────────────────────────────────────────

    function setProximity(kind) {
      sheet().proximity = Ch.cleanProximity({ kind, n: parseInt(rangeInput.value, 10) });
      app.changed('distances');
    }

    function radio(kind, label, title) {
      const input = h('input', { type: 'radio', name: 'grid-proximity', value: kind, onchange: function () { setProximity(kind); } });
      radios[kind] = input;
      return h('label', { class: 'radio', title }, input, h('span', null, label));
    }

    const rangeInput = h('input', {
      class: 'input number', type: 'number', min: '1', max: String(Ch.MAX_RANGE), value: String(Ch.DEFAULT_RANGE),
      'aria-label': 'טווח מילים',
      oninput: function () { setProximity('range'); },
      onkeydown: function (event) { if (event.key === 'Enter') { event.preventDefault(); app.runSearch(); } },
    });
    const pairList = h('div', { class: 'grid-pairs' });

    function renderDistances() {
      D.clear(pairList);
      distanceInputs = [];
      for (let i = 0; i < sheet().words.length - 1; i++) distanceInputs.push(createPair(i));
    }

    function createPair(i) {
      const label = 'בין טור ' + (i + 1) + ' ל-' + (i + 2);
      const input = h('input', {
        class: 'input number', type: 'number', min: '1', max: String(Ch.MAX_GAP + 1), placeholder: '',
        'aria-label': 'מרחק ' + label,
        title: 'ריק = מילים צמודות לפי הסדר. המספר N: המילה הבאה היא עד המקום ה-N מקודמתה',
        oninput: function () {
          const s = sheet();
          const n = parseInt(input.value, 10);
          const was = hasDistance(i);
          if (n >= 1) {
            s.gaps[i] = Math.min(n - 1, Ch.MAX_GAP);
            if (!was) s.dirs[i] = 'both'; // the Bar-Ilan default: either order
          } else {
            s.gaps[i] = 0;
            s.dirs[i] = 'forward';
          }
          s.proximity = { kind: 'pairs' };
          app.changed('distances');
        },
        onkeydown: function (event) { if (event.key === 'Enter') { event.preventDefault(); app.runSearch(); } },
      });
      const dir = h('button', {
        type: 'button', class: 'dir-btn',
        onmousedown: function (event) { event.preventDefault(); },
        onclick: function () {
          const s = sheet();
          s.dirs[i] = s.dirs[i] === 'both' ? 'forward' : 'both';
          s.proximity = { kind: 'pairs' };
          app.changed('distances');
        },
      });
      pairList.appendChild(h('span', { class: 'grid-pair' }, h('span', null, label + ':'), input, dir));
      return { input, dir, i };
    }

    function hasDistance(i) { return (sheet().gaps[i] || 0) > 0 || sheet().dirs[i] === 'both'; }

    function refreshDistances() {
      const s = sheet();
      const kind = s.proximity.kind;
      Object.keys(radios).forEach(function (k) { radios[k].checked = k === kind; });
      if (kind === 'range' && document.activeElement !== rangeInput) rangeInput.value = String(s.proximity.n);
      pairList.classList.toggle('muted-joint', kind !== 'pairs');
      distanceInputs.forEach(function (pair) {
        const i = pair.i;
        if (document.activeElement !== pair.input) pair.input.value = hasDistance(i) ? String((s.gaps[i] || 0) + 1) : '';
        const both = s.dirs[i] === 'both';
        const title = both ? 'בכל סדר (דו-כיווני). לחיצה: רק לפי סדר המילים' : 'לפי סדר המילים. לחיצה: בכל סדר';
        pair.dir.title = title;
        pair.dir.setAttribute('aria-label', 'סדר בין טור ' + (i + 1) + ' ל-' + (i + 2) + ': ' + (both ? 'בכל סדר' : 'לפי הסדר'));
        pair.dir.setAttribute('aria-pressed', String(both));
        D.clear(pair.dir).appendChild(D.icon(both ? 'both' : 'forward'));
      });
    }

    const distancesCard = h('section', { class: 'card grid-distances', 'aria-label': 'מרחקים' },
      h('h3', { class: 'card-title' }, 'מרחקים'),
      h('div', { class: 'grid-dist-row' },
        radio('pairs', 'בין טורים', 'לפי המספרים שבין כל שני טורים'),
        pairList),
      h('div', { class: 'grid-dist-row' },
        h('span', { class: 'pair' }, radio('range', 'טווח מילים', '≈ כל המילים בטווח של N מילים, בכל סדר. אוצריא בודקת את המרחק בין כל שתי מילים סמוכות.'), rangeInput),
        radio('sentence', 'בתוך משפט', '≈ לאוצריא אין גבולות משפט: עד ' + (M.SENTENCE_WINDOW - 1) + ' מילים בין המרכיבים, בכל סדר'),
        radio('paragraph', 'בתוך פסקה', 'כל המילים באותה פסקה (באוצריא: אותה שורה – הלכה, סעיף, דיבור המתחיל)'),
        radio('document', 'בתוך מסמך', '≈ כל המילים תחת אותה כותרת (פרק, סימן)')));

    // ── property letters ─────────────────────────────────────────────

    function letterButton(letter, label, title, action, disabled) {
      const button = h('button', {
        type: 'button', class: 'letter-btn', title, disabled,
        onmousedown: function (event) { event.preventDefault(); },
        onclick: action,
      }, h('span', { class: 'letter-key', 'aria-hidden': 'true' }, letter), h('span', { class: 'letter-name' }, label));
      return button;
    }

    const markAll = h('input', {
      type: 'checkbox',
      onchange: function () { app.state.markAll = markAll.checked; app.changed('flags'); },
    });

    const letterGrid = h('div', { class: 'letter-grid' });
    LETTER_ROWS.forEach(function (row) {
      row.forEach(function (key) {
        if (key === null) { letterGrid.appendChild(h('span')); return; }
        if (key === 'markAll') {
          letterGrid.appendChild(h('label', { class: 'checkbox', title: 'המאפיין הבא יחול על כל השדות המלאים' }, markAll, h('span', null, 'סימון כל הרכיבים')));
          return;
        }
        if (key === 'none') {
          letterGrid.appendChild(letterButton('', 'ללא אפיון', 'הסרת כל המאפיינים מהשדה', function () { app.toggleFlag(''); }));
          return;
        }
        const def = M.FLAGS[key];
        const saved = key === 'פ';
        const title = saved ? 'אוצריא אינה יכולה להשתמש בתוצאות של חיפוש קודם כמרכיב'
          : def.name + (def.note ? '\n' + def.note : '') + '\nקיצור: Alt+' + key;
        const button = letterButton(key, LETTER_LABELS[key] + (def && def.status === 'approx' && key !== 'ש' ? ' ≈' : ''),
          title, function () { app.toggleFlag(key); }, saved);
        if (!saved) letterButtons.push({ flag: key, button });
        letterGrid.appendChild(button);
      });
    });

    const extraRow = h('div', { class: 'letter-extra' }, h('span', { class: 'muted small' }, 'עוד באוצריא:'),
      EXTRA_FLAGS.map(function (pair) {
        const button = h('button', {
          type: 'button', class: 'flag-btn prop-btn', title: M.flagLabel(pair[0]) + ' (אפשרות של אוצריא)',
          onmousedown: function (event) { event.preventDefault(); },
          onclick: function () { app.toggleFlag(pair[0]); },
        }, pair[1]);
        letterButtons.push({ flag: pair[0], button });
        return button;
      }));
    const rootForms = h('button', {
      type: 'button', class: 'flag-btn prop-btn',
      title: 'הגזרות ושורשי המשנה של שורש בן 3 אותיות, עם אפשרות לכבות כל אחד',
      onmousedown: function (event) { event.preventDefault(); },
      onclick: function () { app.openDialog('rootForms'); },
    }, 'צורות השורש');
    extraRow.appendChild(rootForms);

    const target = h('span', { class: 'card-hint' });
    const tipHost = h('span', { class: 'query-tip-host' });
    const lettersCard = h('section', { class: 'card grid-letters', 'aria-label': 'מאפייני המרכיב לחיפוש' },
      h('div', { class: 'card-title-row' }, h('h3', { class: 'card-title' }, 'מאפייני המרכיב לחיפוש'), tipHost, target),
      letterGrid, extraRow);

    function refreshLetters() {
      markAll.checked = !!app.state.markAll;
      const chosen = app.selectedFields();
      const targets = app.flagTargets();
      const field = app.focusedField();
      const focus = app.state.focus;
      const word = field && M.normalizeWord(field.text);
      target.textContent = app.state.markAll ? 'חל על: כל הרכיבים'
        : chosen.length ? 'חל על: ' + (chosen.length === 1 ? 'תא נבחר אחד' : chosen.length + ' תאים נבחרים')
        : 'חל על: ' + (word || (focus.alt != null ? 'מילה חלופית' : 'מרכיב ' + (focus.i + 1)));
      letterButtons.forEach(function (b) {
        const on = targets.length > 0 && targets.every(function (f) { return f.flags.indexOf(b.flag) !== -1; });
        b.button.setAttribute('aria-pressed', String(on));
        if (M.ROOT_NO_EFFECT.indexOf(b.flag) !== -1) b.button.disabled = targets.length > 0 && targets.every(M.isRootField);
      });
      rootForms.disabled = !(field && M.isRootText(field.text));
    }

    // ── "מאפייני החיפוש" ─────────────────────────────────────────────

    const searchProps = root.BIPropsView.createSearchPropsCard(app);

    // ── the page ─────────────────────────────────────────────────────

    const toolbar = h('div', { class: 'comp-toolbar' },
      D.button('ניקוי הכל', { icon: 'erase', onclick: clearAll, title: 'ניקוי המילים, המאפיינים והמרחקים' }),
      D.button('ניקוד…', { icon: 'niqqud', onclick: function () { app.openDialog('niqqud'); } }),
      D.button('{{ביטוי}}', { onclick: openPhrase, title: 'כמה מילים כחלופה אחת, במקום מרכיב אחד או כמה' }),
      D.button('מקלדת', { icon: 'keyboard', onclick: function (e) { app.openKeyboard(e.currentTarget); } }),
      D.button('מרכיב נוסף', { icon: 'add', onclick: addColumn }));

    const componentsCard = h('section', { class: 'card grid-card', 'aria-label': 'מרכיבי החיפוש' },
      h('div', { class: 'card-title-row' },
        h('h3', { class: 'card-title' }, 'מרכיבי החיפוש'),
        h('button', {
          type: 'button', class: 'link-btn',
          title: 'תיבת מילים אחת, עם מרחק וסדר בין כל שתי מילים, גם בתוך ביטוי חלופי',
          onclick: function () { app.setLayout('flow'); },
        }, 'תצוגת רצף')),
      h('div', { class: 'grid-scroll' }, table),
      toolbar);

    const el = h('div', { class: 'form-stack grid-page' }, componentsCard, distancesCard, lettersCard, searchProps.el);

    function refresh() {
      if (renderedSheet !== sheet() || renderedShape !== shape()) {
        const had = cells.some(function (c) { return document.activeElement === c.input; });
        render();
        if (had) focusRef(app.state.focus);
      }
      cells.forEach(paint);
      refreshDistances();
      refreshLetters();
      searchProps.refresh();
    }

    function focusFirst() {
      const has = cells.some(function (c) { return sameRef(c.ref, app.state.focus); });
      focusRef(has ? app.state.focus : { alt: null, i: 0 });
    }

    return { el, refresh, focusFirst, focusRef, clearAll, tipHost };
  }

  root.BIGridView = { createGridView };
})(window);
