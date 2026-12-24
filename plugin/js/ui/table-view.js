/*
 * "חיפוש טבלאי": one search box divided into word cells (right to left). Under
 * every word: the symbols of its chosen properties, and in a row of their own a
 * "+" that adds an alternative word and the distance controls between words.
 * An alternative box grows cell by cell with the space key, and the original
 * cell above it widens with it; an alternative can also cover several cells.
 */
(function (root) {
  'use strict';

  const M = root.BIModel;
  const Ch = root.BIChain;
  const D = root.BIDom;
  const h = D.h;

  /** The properties that have a symbol, in the order they are shown under a cell. */
  const SYMBOLS = ['ק', 'ד', 'קידומות ארמיות', 'ס', 'מ', 'סיומות ארמיות', 'ח', 'ג', 'ש', 'ה', 'ניקוד', 'טעמים', 'שגיאות כתיב', 'א']
    .map(function (flag) { return { flag }; });

  const EXTRA_BADGES = {
    'חלק ממילה': 'חמ',
  };

  /** Properties no longer offered in the panel (old searches still keep them). */
  const HIDDEN_FLAGS = ['ע', 'פ'];

  /** The mark of a symbol as it is shown under a cell (also used by the help window). */
  function symbolMark(symbol) {
    return root.BIFlagIcons.icon(symbol.flag) || badgeText(symbol.flag);
  }

  function badgeText(flag) {
    return EXTRA_BADGES[flag] || flag;
  }

  /** The text without the "@" marks that are not inside brackets. */
  function withoutOutsideAt(text) {
    let depth = 0;
    let out = '';
    for (const ch of String(text)) {
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      if (ch !== '@' || depth > 0) out += ch;
    }
    return out;
  }

  function createTableView(app) {
    const box = h('div', { class: 'sheet', role: 'group', 'aria-label': 'תיבת החיפוש' });
    let cells = {}; // key -> { input, symbols, badges, el, ref }
    let renderedSheet = null;
    let renderedShape = '';
    let joints = []; // the distance controls between neighbouring words

    function sheet() { return app.state.table; }
    function keyOf(ref) { return (ref.alt == null ? 'm' : 'a' + ref.alt) + ':' + ref.i; }
    function fieldOf(ref) {
      if (ref.alt == null) return sheet().words[ref.i];
      const alt = sheet().alts[ref.alt];
      return alt ? alt.words[ref.i] : undefined;
    }

    function focusRef(ref, caret) {
      const cell = cells[keyOf(ref)];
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

    // ── one word cell ────────────────────────────────────────────────

    function createCell(ref, label) {
      const input = h('input', {
        class: 'word-input' + (ref.alt == null ? ' main' : ''),
        type: 'text',
        dir: 'rtl',
        size: '1',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': label,
        placeholder: ref.alt == null ? 'מילה' : '',
      });
      input.addEventListener('input', function () {
        // "@" outside the brackets of a pattern moves to the "בחירה מהירה" box.
        const plain = withoutOutsideAt(input.value);
        if (plain !== input.value) {
          fieldOf(ref).text = input.value = plain.trim();
          app.changed('table');
          refreshCell(keyOf(ref));
          app.focusQuickBox();
          return;
        }
        if (/\s/.test(input.value)) { spread(ref, input.value); return; }
        const field = fieldOf(ref);
        const wasEmpty = !M.isFieldFilled(field);
        field.text = input.value;
        if (wasEmpty) useDefaultFlags(field);
        app.changed(wasEmpty && field.flags.length ? 'flags' : 'table');
        refreshCell(keyOf(ref));
      });
      input.addEventListener('paste', function (event) {
        const text = event.clipboardData && event.clipboardData.getData('text');
        if (!text || !/\s/.test(text.trim())) return;
        event.preventDefault();
        const start = input.selectionStart == null ? input.value.length : input.selectionStart;
        const end = input.selectionEnd == null ? start : input.selectionEnd;
        spread(ref, input.value.slice(0, start) + text.trim() + input.value.slice(end));
      });
      input.addEventListener('focus', function () { app.setFocus(ref, input); });
      // the word itself chooses only while "בחירה" is pressed (or with Ctrl)
      input.addEventListener('mousedown', function (event) { onPick(event, ref); });
      input.addEventListener('keydown', function (event) { onKey(event, ref, input); });

      // the properties area is always there, under a line; empty it shows "מאפיינים" (like "מילה")
      const badges = h('div', { class: 'badges', title: 'לחיצה: בחירת המילה; לחיצה נוספת: ביטול הבחירה', 'data-placeholder': ref.alt == null ? 'מאפיינים' : '' });
      badges.addEventListener('mousedown', function (event) {
        if (event.button !== 0) return;
        event.preventDefault();
        const field = fieldOf(ref);
        if (app.selected.has(field)) app.selected.delete(field);
        else app.selected.add(field);
        selectionChanged();
      });
      const el = h('div', { class: 'word-cell' }, input, badges);
      cells[keyOf(ref)] = { input, badges, el, ref };
      return el;
    }

    function refreshCell(key) {
      const cell = cells[key];
      if (!cell) return;
      const field = fieldOf(cell.ref);
      if (!field) return;
      if (cell.input.value !== field.text) cell.input.value = field.text;
      const kind = M.classifyText(field.text);
      cell.input.classList.toggle('invalid', kind === 'invalid');
      cell.input.classList.toggle('pattern', kind === 'pattern');
      cell.input.title = kind === 'invalid'
        ? 'כל תא מכיל מילה אחת בלבד (בלי מקף)'
        : kind === 'pattern' ? 'תווים כלליים – החיפוש רץ כביטוי רגולרי' : '';
      // שלילת המרכיב: no badge, a light red line through the word itself
      const negated = field.flags.indexOf('ל') !== -1;
      cell.input.classList.toggle('negated', negated);
      if (negated) cell.input.title = (cell.input.title ? cell.input.title + ' · ' : '') + 'שלילת המרכיב (להסרה: במאפיינים)';
      D.clear(cell.badges);
      // display only: one combined symbol, then the properties that have no symbol
      const flags = orderedFlags(field.flags).filter(function (f) { return f !== 'ל'; });
      const acronyms = !!app.state.options.includeAcronyms && M.isFieldFilled(field);
      const mark = root.BIFlagIcons.combined(acronyms ? flags.concat('acronyms') : flags);
      if (mark) {
        const names = flags.filter(root.BIFlagIcons.hasSymbol).map(M.flagLabel).concat(acronyms ? ['כולל ראשי תיבות'] : []).join(', ');
        cell.badges.appendChild(h('span', { class: 'word-symbol-box', title: names, role: 'img', 'aria-label': names }, mark));
      }
      flags.filter(function (f) { return !root.BIFlagIcons.hasSymbol(f); }).forEach(function (flag) {
        cell.badges.appendChild(h('span', { class: 'word-symbol-text', title: M.flagLabel(flag) }, badgeText(flag)));
      });
    }

    /** The flags with a symbol first, in the symbols' order, then the rest. */
    function orderedFlags(flags) {
      const first = SYMBOLS.map(function (s) { return s.flag; }).filter(function (f) { return flags.indexOf(f) !== -1; });
      return first.concat(flags.filter(function (f) { return first.indexOf(f) === -1; }));
    }

    // ── layout ───────────────────────────────────────────────────────

    /** Places alternatives in as few rows as possible without overlapping. */
    function lanes() {
      const used = [];
      return sheet().alts.map(function (alt) {
        let lane = 0;
        const clash = function (other) { return alt.start < other.start + other.span && other.start < alt.start + alt.span; };
        while (used[lane] && used[lane].some(clash)) lane++;
        (used[lane] = used[lane] || []).push(alt);
        return lane;
      });
    }

    // In "בחירה" mode a column of row arrows (right side) and a row of column
    // arrows (on top) are added, so everything moves by one place.
    let colOff = 0;
    let rowOff = 0;

    function place(el, column, span, row) {
      el.style.gridColumn = (column + 1 + colOff) + ' / span ' + span;
      el.style.gridRow = String(row + rowOff);
      return el;
    }

    function pickStrip(title, kind, action) {
      return h('div', {
        class: 'pick-strip ' + kind, title, role: 'button', 'aria-label': title,
        onmousedown: function (event) { event.preventDefault(); },
        onclick: action,
      });
    }

    function addButton(title, action) {
      return h('button', { type: 'button', class: 'add-alt', title, 'aria-label': title, onclick: action }, D.icon('add'));
    }

    /*
     * Grid rows: 1 the words, 2 their "+" and distances; then for every row of
     * alternatives: the boxes, and under them again "+" and distances.
     */
    function render() {
      cells = {};
      joints = [];
      D.clear(box);
      const s = sheet();
      // A distance saved between two separate alternatives has no box any more.
      s.alts.forEach(function (alt) { delete alt.lead; delete alt.tail; });
      // Like Excel: a thin strip above every column and one beside the main row;
      // the pointer turns into an arrow over them and a click chooses the column / row.
      const picking = true;
      colOff = 1;
      rowOff = 1;
      box.style.gridTemplateColumns = '12px repeat(' + s.words.length + ', minmax(9em, max-content))';
      const rows = lanes();
      const laneCount = rows.length ? Math.max.apply(null, rows) + 1 : 0;
      // The search box holds the words only; "+", distances and alternatives are outside it.
      const frame = h('div', { class: 'sheet-frame', 'aria-hidden': 'true' });
      frame.style.gridColumn = (1 + colOff) + ' / span ' + s.words.length;
      frame.style.gridRow = String(1 + rowOff);
      box.appendChild(frame);
      for (let i = 1; i < s.words.length; i++) {
        const line = h('div', { class: 'sheet-line', 'aria-hidden': 'true' });
        line.style.gridColumn = String(i + 1 + colOff);
        line.style.gridRow = String(1 + rowOff);
        box.appendChild(line);
      }
      if (picking) {
        // Beside the main row: choose the whole row; above every column: choose the column.
        const rowPick = pickStrip('בחירת כל השורה', 'pick-row', function () { choose(s.words); });
        box.appendChild(h('div', { class: 'pick-side' }, rowPick));
        box.lastChild.style.gridColumn = '1';
        box.lastChild.style.gridRow = String(1 + rowOff);
        s.words.forEach(function (w, i) {
          const colPick = pickStrip('בחירת כל העמודה של מילה ' + (i + 1) + ' (המילה והמילים החילופיות שמתחתיה)', 'pick-col',
            function () { chooseColumn(i); });
          const holder = h('div', { class: 'pick-top' }, colPick);
          holder.style.gridColumn = String(i + 1 + colOff);
          holder.style.gridRow = '1';
          box.appendChild(holder);
        });
      }
      s.words.forEach(function (w, i) {
        box.appendChild(place(h('div', { class: 'main-cell' }, createCell({ alt: null, i }, 'מילה ' + (i + 1))), i, 1, 1));
        const add = addButton('הוספת מילה חילופית למילה ' + (i + 1), function () {
          s.alts.push({ start: i, span: 1, words: [M.createField()] });
          structureChanged({ alt: s.alts.length - 1, i: 0 });
        });
        box.appendChild(place(h('div', { class: 'under-cell' }, add), i, 1, 2));
      });
      for (let i = 0; i < s.words.length - 1; i++) box.appendChild(place(createJoint(mainJoint(i)), i + 1, 1, 2));
      s.alts.forEach(function (alt, a) {
        const row = 3 + 2 * rows[a];
        const words = h('div', { class: 'alt-words' }, alt.words.map(function (w, i) {
          return createCell({ alt: a, i }, 'מילה חילופית ' + (a + 1) + ', מילה ' + (i + 1));
        }));
        function arrow(icon, title, change, disabled) {
          const button = D.iconButton(icon, title, function () {
            change();
            structureChanged({ alt: a, i: 0 });
          }, 'tiny alt-arrow');
          button.disabled = !!disabled;
          return button;
        }
        // Right-to-left page: the first group is on the right side of the box.
        const right = h('span', { class: 'alt-side right' },
          arrow('toRight', 'הגדלה ימינה: התיבה תחליף גם את המילה שמימין', function () { Ch.widenAltBack(s, alt); }),
          arrow('toLeft', 'הקטנה מצד ימין', function () { Ch.narrowAlt(alt, true); }, alt.span === 1));
        const left = h('span', { class: 'alt-side left' },
          arrow('toRight', 'הקטנה מצד שמאל', function () { Ch.narrowAlt(alt, false); }, alt.span === 1),
          arrow('toLeft', 'הגדלה שמאלה: התיבה תחליף גם את המילה שמשמאל', function () { Ch.widenAlt(s, alt); }));
        const tools = h('div', { class: 'alt-tools' },
          right,
          D.iconButton('close', 'מחיקת המילה החילופית', function () {
            s.alts.splice(a, 1);
            structureChanged({ alt: null, i: alt.start });
          }, 'tiny'),
          left);
        box.appendChild(place(h('div', { class: 'alt-box' }, words, tools), alt.start, alt.span, row));
        // Slots as wide as the words above: "+" under the first, distances between.
        const under = h('div', { class: 'alt-under' }, alt.words.map(function (w, i) {
          const slot = h('div', { class: 'alt-slot' });
          if (i === 0) {
            slot.appendChild(addButton('הוספת מילה חילופית נוספת', function () {
              const added = Ch.addSibling(s, a);
              structureChanged({ alt: added, i: 0 });
            }));
          } else {
            slot.classList.add('with-joint');
            slot.appendChild(createJoint(innerJoint(alt, a, i - 1)));
          }
          return slot;
        }));
        box.appendChild(place(under, alt.start, alt.span, row + 1));
      });
      renderedSheet = s;
      renderedShape = shape(s);
      refreshCells();
    }


    // ── distances between neighbouring words ─────────────────────────

    /** Under the line between word i and word i+1 of the first row. */
    function mainJoint(i) {
      return {
        label: 'בין מילה ' + (i + 1) + ' למילה ' + (i + 2),
        gap: function () { return sheet().gaps[i] || 0; },
        dir: function () { return sheet().dirs[i] || 'forward'; },
        setGap: function (n) { sheet().gaps[i] = n || 0; },
        setDir: function (dir) { sheet().dirs[i] = dir; },
      };
    }

    /** Between word k and word k+1 inside one alternative. */
    function innerJoint(alt, a, k) {
      return {
        label: 'בין מילה ' + (k + 1) + ' למילה ' + (k + 2) + ' במילה החילופית ' + (a + 1),
        gap: function () { return (alt.gaps && alt.gaps[k]) || 0; },
        dir: function () { return (alt.dirs && alt.dirs[k]) || 'forward'; },
        setGap: function (n) { Ch.setInner(alt, k, 'gap', n || 0); },
        setDir: function (dir) { Ch.setInner(alt, k, 'dir', dir); },
      };
    }

    function createJoint(spec) {
      function usePairs() {
        if (sheet().proximity.kind !== 'pairs') sheet().proximity = { kind: 'pairs' };
      }
      const input = h('input', {
        class: 'input number',
        type: 'text',
        maxlength: '2',
        inputmode: 'numeric',
        title: 'מרחק ' + spec.label + ': ' + (spec.follows ? 'ריק = כמו בשורה הראשונה, 1 = צמודות' : 'ריק = צמודות') + ', 5 = עד 4 מילים ביניהן',
        'aria-label': 'מרחק ' + spec.label,
        oninput: function () {
          const digits = input.value.replace(/[^0-9]/g, '');
          if (digits !== input.value) input.value = digits;
          const n = parseInt(digits, 10);
          // null: nothing typed (a row of alternatives then follows the first row).
          spec.setGap(n >= 1 ? Math.min(n - 1, Ch.MAX_GAP) : null);
          usePairs();
          app.changed('distances');
        },
        onkeydown: function (event) { if (event.key === 'Enter') { event.preventDefault(); app.runSearch(); } },
      });
      // Two full triangles beside the box. The left one (pointing left, the
      // direction of the text) is pressed all the time: by the order of the words.
      // The right one is a regular button: pressed, the reverse order is searched
      // too, i.e. the words in any order.
      function setBoth(both) {
        spec.setDir(both ? 'both' : 'forward');
        usePairs();
        app.changed('distances');
      }
      const back = h('button', {
        type: 'button',
        class: 'tri-btn tri-right',
        onmousedown: function (event) { event.preventDefault(); },
        onclick: function () { setBoth(spec.dir() !== 'both'); },
      }, '▷');
      const ahead = h('button', {
        type: 'button',
        class: 'tri-btn tri-left',
        'aria-pressed': 'true',
        title: 'לפי סדר המילים (תמיד לחוץ)',
        onmousedown: function (event) { event.preventDefault(); },
        onclick: function () { setBoth(false); },
      }, '◀');
      // Right-to-left row: the first child is on the right.
      const el = h('div', { class: 'joint' }, back, input, ahead);
      joints.push({ el, input, dir: back, spec });
      return el;
    }

    function refreshJoints() {
      const s = sheet();
      joints.forEach(function (joint) {
        const spec = joint.spec;
        const between = spec.gap();
        const typed = spec.typed ? spec.typed() : between > 0;
        const both = spec.dir() === 'both';
        const inherited = spec.inherited ? spec.inherited() : 0;
        joint.input.placeholder = inherited ? String(inherited) : '–';
        if (document.activeElement !== joint.input) joint.input.value = typed ? String(between + 1) : '';
        joint.el.classList.toggle('muted-joint', s.proximity.kind !== 'pairs');
        joint.dir.title = both
          ? 'לחוץ: גם בסדר הפוך (המילים בכל סדר). לחיצה: רק לפי סדר המילים'
          : 'לחיצה: גם בסדר הפוך (המילים בכל סדר)';
        joint.dir.setAttribute('aria-label', 'סדר ' + spec.label + ': ' + (both ? 'בכל סדר' : 'לפי הסדר'));
        joint.dir.setAttribute('aria-pressed', String(both));
        // No frame or background: a full triangle when on, a hollow one when off.
        joint.dir.textContent = both ? '▶' : '▷';
      });
    }

    function shape(s) {
      return JSON.stringify([!!app.state.multi, s.words.length, s.alts.map(function (a) { return [a.start, a.span, a.words.length]; })]);
    }

    function refreshCells() {
      app.selectedFields();
      Object.keys(cells).forEach(refreshCell);
      Object.keys(cells).forEach(function (key) {
        cells[key].el.classList.toggle('selected', app.selected.has(fieldOf(cells[key].ref)));
      });
      refreshSelectBar();
      refreshJoints();
      const focus = app.state.focus;
      Object.keys(cells).forEach(function (key) {
        cells[key].el.classList.toggle('focused', key === keyOf(focus));
      });
    }

    // ── choosing several cells ───────────────────────────────────────

    function selectionChanged() {
      refreshCells();
      app.changed('flags');
    }

    /** Ctrl+click (or any click in "several words" mode) adds or removes a cell. */
    function onPick(event, ref) {
      if (event.button !== 0) return;
      if (!(event.ctrlKey || event.metaKey || app.state.multi)) {
        if (app.selected.size) { app.selected.clear(); selectionChanged(); }
        return;
      }
      event.preventDefault();
      const field = fieldOf(ref);
      // The first Ctrl+click on another word keeps the word the cursor is in.
      if (!app.state.multi && !app.selected.size) {
        app.selected.add(app.focusedField());
        app.selected.add(field);
      } else if (app.selected.has(field)) app.selected.delete(field);
      else app.selected.add(field);
      selectionChanged();
    }

    function choose(fields) {
      app.selected = new Set(fields);
      selectionChanged();
    }

    /** Column `column`: the word and every alternative under it. */
    function chooseColumn(column) {
      const s = sheet();
      let fields = s.words[column] ? [s.words[column]] : [];
      s.alts.forEach(function (alt) {
        if (column < alt.start || column >= alt.start + alt.span) return;
        if (alt.words.length === alt.span) fields.push(alt.words[column - alt.start]);
        else fields = fields.concat(alt.words);
      });
      choose(fields);
    }

    function refreshSelectBar() {
      if (renderedShape && renderedShape !== shape(sheet())) {
        render();
        focusRef(app.state.focus);
      }
      noneButton.disabled = !app.selected.size && !app.state.multi;
    }

    // ── typing ───────────────────────────────────────────────────────

    function allCells() {
      return sheet().alts.reduce(function (list, alt) { return list.concat(alt.words); }, sheet().words.slice());
    }

    /** The group "ברירת מחדל": a word typed into an empty cell that has no
     *  properties of its own gets its properties. */
    function useDefaultFlags(field) {
      if (M.isFieldFilled(field) && !field.flags.length) field.flags = root.BIStore.defaultFlags();
    }

    /** Several words (paste, IME space): one per cell from `ref` on. */
    function spread(ref, text) {
      const words = M.splitWords(text);
      const typedSpace = /\s$/.test(text);
      if (!words.length) { fieldOf(ref).text = ''; refreshCell(keyOf(ref)); return; }
      const blank = allCells().filter(function (f) { return !M.isFieldFilled(f); });
      const known = new Set(allCells());
      if (typedSpace) words.push('');
      fieldOf(ref).text = words[0];
      let i = ref.i;
      for (let k = 1; k < words.length; k++) {
        i++;
        const list = ref.alt == null ? sheet().words : sheet().alts[ref.alt].words;
        if (list[i] && !list[i].text) list[i].text = words[k];
        else if (ref.alt == null) Ch.insertWord(sheet(), i, words[k]);
        else Ch.insertAltWord(sheet().alts[ref.alt], i, words[k]);
      }
      // cells that just got a word (they were empty, or are new)
      const filledBefore = allCells().filter(function (f) { return M.isFieldFilled(f) && blank.indexOf(f) !== -1; });
      const added = allCells().filter(function (f) { return M.isFieldFilled(f) && !known.has(f); });
      filledBefore.concat(added).forEach(useDefaultFlags);
      structureChanged({ alt: ref.alt, i });
    }

    /** Space: next cell; at the end a new cell; inside a word it splits the word. */
    function onSpace(ref, input) {
      const caret = input.selectionStart;
      const s = sheet();
      const list = ref.alt == null ? s.words : s.alts[ref.alt].words;
      if (!input.value) return;
      const split = caret > 0 && caret < input.value.length && input.selectionEnd === caret;
      const next = { alt: ref.alt, i: ref.i + 1 };
      if (!split && list[next.i]) { focusRef(next); return; }
      let rest = '';
      if (split) {
        rest = input.value.slice(caret);
        list[ref.i].text = input.value.slice(0, caret);
      }
      if (list[next.i] && !list[next.i].text) list[next.i].text = rest;
      else if (ref.alt == null) Ch.insertWord(s, next.i, rest);
      else Ch.insertAltWord(s.alts[ref.alt], next.i, rest);
      structureChanged(next, 'start');
    }

    function removeEmpty(ref) {
      const s = sheet();
      if (ref.alt == null) {
        if (s.words.length === 1) return;
        Ch.removeWord(s, ref.i);
        structureChanged({ alt: null, i: Math.max(0, ref.i - 1) });
        return;
      }
      const alt = s.alts[ref.alt];
      if (alt.words.length === 1) {
        s.alts.splice(ref.alt, 1);
        structureChanged({ alt: null, i: alt.start });
        return;
      }
      Ch.removeAltWord(alt, ref.i);
      structureChanged({ alt: ref.alt, i: Math.max(0, ref.i - 1) });
    }

    function onKey(event, ref, input) {
      if (event.key === ' ' && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        onSpace(ref, input);
        return;
      }
      if (event.key === 'Enter') { event.preventDefault(); app.runSearch(); return; }
      if (event.key === 'Escape' && app.selected.size) { event.preventDefault(); app.state.multi = false; choose([]); return; }
      if (event.altKey && !event.ctrlKey && M.FLAGS[event.key] && HIDDEN_FLAGS.indexOf(event.key) === -1) {
        event.preventDefault();
        app.toggleFlag(event.key);
        return;
      }
      if (event.key === 'Backspace' && !input.value) { event.preventDefault(); removeEmpty(ref); return; }
      const collapsed = input.selectionStart === input.selectionEnd;
      // Right-to-left: the left arrow at the end of a word goes to the next cell.
      if (event.key === 'ArrowLeft' && collapsed && input.selectionStart === input.value.length) {
        if (cells[keyOf({ alt: ref.alt, i: ref.i + 1 })]) { event.preventDefault(); focusRef({ alt: ref.alt, i: ref.i + 1 }, 'start'); }
      } else if (event.key === 'ArrowRight' && collapsed && input.selectionStart === 0 && ref.i > 0) {
        event.preventDefault();
        focusRef({ alt: ref.alt, i: ref.i - 1 });
      } else if (event.key === 'Tab') {
        const target = { alt: ref.alt, i: ref.i + (event.shiftKey ? -1 : 1) };
        if (cells[keyOf(target)]) { event.preventDefault(); focusRef(target); }
      }
    }

    function clearAll() {
      app.state.table = Ch.createSheet();
      app.state.presetName = null;
      app.state.multi = false;
      app.selected.clear();
      const acronyms = !!app.state.options.includeAcronyms;
      app.state.options.includeAcronyms = false;
      structureChanged({ alt: null, i: 0 });
      if (acronyms) app.changed('options');
    }

    function focusFirst() {
      const current = cells[keyOf(app.state.focus)] ? app.state.focus : { alt: null, i: 0 };
      focusRef(current);
    }

    const toolbar = h('div', { class: 'comp-toolbar' },
      D.button('ניקוי הכל', { icon: 'erase', onclick: clearAll, title: 'ניקוי המילים, המאפיינים והמרחקים' }),
      D.button('ניקוד…', { icon: 'niqqud', onclick: function () { app.openDialog('niqqud'); } }),
      D.button('מקלדת', { icon: 'keyboard', onclick: function (e) { app.openKeyboard(e.currentTarget); } }));

    /** A button that leaves the cursor in the word cell. */
    function selectButton(label, title, action) {
      return h('button', {
        type: 'button', class: 'btn tonal select-btn', title,
        onmousedown: function (event) { event.preventDefault(); },
        onclick: action,
      }, label);
    }
    const allButton = selectButton('בחר הכל', 'בחירת כל התאים: המילים וכל המילים החילופיות', function () {
      app.state.multi = true;
      choose(Object.keys(cells).map(function (key) { return fieldOf(cells[key].ref); }));
    });
    const noneButton = selectButton('ביטול הבחירה', 'Esc', function () { app.state.multi = false; choose([]); });
    const selectBar = h('div', { class: 'select-bar', role: 'toolbar', 'aria-label': 'בחירת תאים' },
      allButton, noneButton);

    const el = h('section', { class: 'card sheet-card', 'aria-label': 'מילות החיפוש' },
      h('div', { class: 'card-title-row' },
        h('h3', { class: 'card-title' }, 'מילות החיפוש'),
        h('span', { class: 'card-hint', title: 'רווח אחרי מילה עובר לתא הבא. Backspace בתא ריק מוחק אותו. Enter מחפש. @ עובר לתיבת "בחירה מהירה". Ctrl+לחיצה בוחרת כמה תאים; לחיצה מעל עמודה או בצד השורה בוחרת את כולה, והמאפיין שתבחרו יחול על כולם.' },
          'רווח: תא הבא · Enter: חיפוש · Ctrl+לחיצה: כמה תאים · @: בחירה מהירה')),
      h('div', { class: 'sheet-scroll' }, box),
      h('div', { class: 'sheet-bars' }, selectBar, toolbar));

    function refresh() {
      if (renderedSheet !== sheet() || renderedShape !== shape(sheet())) render();
      else refreshCells();
    }

    return { el, refresh, focusFirst, focusRef, clearAll };
  }

  root.BITableView = { createTableView, badgeText, symbolMark, SYMBOLS };
})(window);
