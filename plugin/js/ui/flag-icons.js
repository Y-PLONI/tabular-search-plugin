/*
 * The symbols of the word properties. A hollow lying rectangle (3 × longer than
 * high) is the word. A full square on its right = prefixes, on its left =
 * suffixes; inside the square: * any letters, ד grammatical, א Aramaic.
 * The other properties are drawn above, below or inside the rectangle.
 */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';

  function el(name, attrs, text) {
    const node = document.createElementNS(NS, name);
    Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text != null) node.textContent = text;
    return node;
  }
  function line(svg, d, width) {
    svg.appendChild(el('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': width || '1.3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  function letter(svg, text, x, y, size, cls) {
    svg.appendChild(el('text', { x, y, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 'bold', direction: 'ltr', class: cls || 'fi-text' }, text));
  }

  /** A full square beside the word: side 'right' (prefixes) or 'left' (suffixes). */
  function square(svg, side, mark) {
    const x = side === 'right' ? 35.5 : 0.5;
    svg.appendChild(el('rect', { x, y: 7.5, width: 9, height: 9, rx: 1, fill: 'currentColor' }));
    const cx = x + 4.5;
    // the asterisk is drawn: a font asterisk sits too high
    if (mark === '*') {
      svg.appendChild(el('path', { d: 'M' + cx + ' 9V15M' + (cx - 2.6) + ' 10.5L' + (cx + 2.6) + ' 13.5M' + (cx - 2.6) + ' 13.5L' + (cx + 2.6) + ' 10.5', class: 'fi-white-line' }));
    } else {
      letter(svg, mark, cx, 14.7, 8, 'fi-white');
    }
  }

  const DRAW = {
    'ק': function (s) { square(s, 'right', 'ד'); },
    'ד': function (s) { square(s, 'right', '*'); },
    'קידומות ארמיות': function (s) { square(s, 'right', 'א'); },
    'ס': function (s) { square(s, 'left', 'ד'); },
    'מ': function (s) { square(s, 'left', '*'); },
    // תבנית ארמית: א at the left side of the rectangle
    'סיומות ארמיות': function (s) { letter(s, 'א', 13.6, 14.8, 8); },
    // טעמים: the sign of זרקא above the middle
    'טעמים': function (s) { line(s, 'M18.5 3.5C19.5 0.8 21.8 1.2 22.3 3.3S25 6 26.2 2.2'); },
    // ניקוד: קמץ, and on its left פתח, under the rectangle
    'ניקוד': function (s) { line(s, 'M24 19.5H30M27 19.5V22.8M14 19.5H20', '1.5'); },
    // ראשי תיבות: gershayim above the left third
    'acronyms': function (s) { line(s, 'M16 1.5L14.6 5.5M19.4 1.5L18 5.5', '1.5'); },
    'ג': function (s) { letter(s, '(")', 22, 14.6, 7.5); },
    'ח': function (s) { letter(s, '(וי)', 22, 14.6, 7.5); },
    // שורש: the roots of a tree (a short trunk that splits into roots), inside the rectangle
    'ש': function (s) {
      line(s, 'M22 8.7V11', '1.7');
      line(s, 'M22 11C21.4 12.7 19 12.2 17.4 15.1M22 11C22.6 12.7 25 12.2 26.6 15.1M22 11V15.3', '0.9');
      line(s, 'M19.8 12.8L20.1 15.1M24.2 12.8L23.9 15.1', '0.7');
    },
    // משפחה: a small family tree
    'ה': function (s) {
      line(s, 'M22 10.5V12M18 13.5V12H26V13.5', '0.9');
      [[22, 9.8], [18, 14.4], [26, 14.4]].forEach(function (p) {
        s.appendChild(el('circle', { cx: p[0], cy: p[1], r: 1.25, fill: 'currentColor' }));
      });
    },
    'שגיאות כתיב': function (s) { letter(s, 'ש', 22, 14.8, 8.5); },
    'א': function (s) { letter(s, 'ת', 22, 14.8, 8.5); },
  };

  /** The symbol of a property (an SVG element), or null when it has none. */
  function icon(flag) {
    if (!Object.prototype.hasOwnProperty.call(DRAW, flag)) return null;
    const svg = el('svg', { viewBox: '0 0 45 24', 'aria-hidden': 'true', class: 'flag-icon' });
    svg.appendChild(el('rect', { x: 10.5, y: 8, width: 24, height: 8, fill: 'none', stroke: 'currentColor', 'stroke-width': '1' }));
    DRAW[flag](svg);
    return svg;
  }

  const PREFIXES = ['ק', 'ד', 'קידומות ארמיות'];
  const SUFFIXES = ['ס', 'מ'];
  /* drawn inside the rectangle, from right to left; value = where its drawing is centred */
  const INSIDE = { 'ש': 22.5, 'ה': 22, 'ח': 22, 'ג': 23, 'שגיאות כתיב': 22, 'א': 22 };
  const ABOVE_BELOW = { 'טעמים': 22.3, 'ניקוד': 22 };
  const SLOT = 13;

  function moved(svg, dx, dy, draw) {
    const g = el('g', { transform: 'translate(' + dx + ' ' + (dy || 0) + ')' });
    draw(g);
    svg.appendChild(g);
  }

  /**
   * One symbol for all the properties of a word: a single rectangle, with the
   * squares beside it and the other marks above, below and inside it.
   * null when none of the flags has a symbol.
   */
  function combined(flags) {
    const has = function (f) { return flags.indexOf(f) !== -1; };
    const pre = PREFIXES.filter(has);
    const suf = SUFFIXES.filter(has);
    const inside = Object.keys(INSIDE).filter(has);
    const outside = Object.keys(ABOVE_BELOW).filter(has);
    const template = has('סיומות ארמיות'); // א at the left end of the rectangle
    const acronyms = has('acronyms'); // gershayim above the last (left) third
    if (!pre.length && !suf.length && !inside.length && !outside.length && !template && !acronyms) return null;
    const room = template ? 9 : 0;
    const width = Math.max(30, inside.length * SLOT + 6 + room * 2);
    const left = 0.5 + suf.length * 11;
    const total = left + width + pre.length * 11 + 0.5;
    const svg = el('svg', { viewBox: '0 3.5 ' + total + ' 17', 'aria-hidden': 'true', class: 'word-symbol' });
    // the drawings of DRAW were made around a rectangle of height 8 (y 8..16)
    svg.appendChild(el('rect', { x: left, y: 7, width, height: 10, fill: 'none', stroke: 'currentColor', 'stroke-width': '1' }));
    const middle = left + width / 2;
    const first = middle + (inside.length - 1) * SLOT / 2;
    inside.forEach(function (f, i) {
      moved(svg, first - i * SLOT - INSIDE[f], 0, function (g) { DRAW[f](g); });
    });
    outside.forEach(function (f) {
      const below = f === 'ניקוד';
      const g = el('g', { transform: 'translate(' + (middle - ABOVE_BELOW[f]) + ' ' + (below ? 5 : 3.2) + ') scale(1 ' + (below ? 0.67 : 0.53) + ')' });
      DRAW[f](g);
      svg.appendChild(g);
    });
    if (template) letter(svg, 'א', left + 5, 15, 8.5);
    if (acronyms) {
      const x = left + width / 6;
      line(svg, 'M' + (x - 0.8) + ' 3.9L' + (x - 1.8) + ' 6.3M' + (x + 2) + ' 3.9L' + (x + 1) + ' 6.3', '1.2');
    }
    // squares: prefixes on the right, suffixes on the left (their x in DRAW is 35.5 / 0.5)
    pre.forEach(function (f, i) {
      moved(svg, left + width + 1 + i * 11 - 35.5, 0, function (g) { DRAW[f](g); });
    });
    suf.forEach(function (f, i) {
      moved(svg, left - 10 - i * 11 - 0.5, 0, function (g) { DRAW[f](g); });
    });
    return svg;
  }

  function hasSymbol(flag) { return flag !== 'acronyms' && Object.prototype.hasOwnProperty.call(DRAW, flag); }

  root.BIFlagIcons = { icon, combined, hasSymbol, FLAGS: Object.keys(DRAW) };
})(window);
