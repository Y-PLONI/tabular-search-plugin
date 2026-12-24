/*
 * Text of a result line with its niqqud, read from the book itself
 * (reader.getSectionTextMap), when the search snippet has none:
 *  - cleanLine: the stored line without HTML tags and without te'amim
 *  - marksOf: the words the engine highlighted in the snippet
 *  - sameLine: a check that the line read is the line of the snippet
 *  - segments: the line split to plain text and highlighted words, cut to a
 *    window around the first highlighted word when the line is long
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BINiqqudText = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TEAMIM = /[֑-ֽ֯׀ׅׄ]/g; // te'amim, meteg, paseq, upper/lower dots
  const MARKS = /[֑-ׇ]/g; // everything that is not a letter (keeps maqaf? no: U+05BE is inside)
  const NIQQUD = /[ְ-ׇּׁׂ]/;
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  function decode(text) {
    return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, function (all, name) {
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return isFinite(code) ? String.fromCodePoint(code) : all;
      }
      return ENTITIES[name.toLowerCase()] != null ? ENTITIES[name.toLowerCase()] : all;
    });
  }

  /** The line as plain text: tags removed (a <br> is a space), te'amim removed, niqqud kept. */
  function cleanLine(html) {
    let text = String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
    text = decode(text).replace(/⁠/g, '').replace(TEAMIM, '');
    return text.replace(/\s+/g, ' ').trim();
  }

  function hasNiqqud(text) {
    return NIQQUD.test(String(text || '').replace(/<[^>]*>/g, ''));
  }

  /** A word without niqqud, te'amim, quotes and punctuation; maqaf splits words. */
  function bareParts(word) {
    return String(word || '').replace(MARKS, function (ch) { return ch === '־' ? ' ' : ''; })
      .replace(/[^א-תa-zA-Z0-9 ]+/g, '')
      .split(' ').filter(Boolean);
  }

  function bare(word) { return bareParts(word).join(''); }

  /** The highlighted words of a snippet (<b>, <strong>, <mark>), without niqqud. */
  function marksOf(snippet) {
    const out = [];
    const re = /<(b|strong|mark|font)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = re.exec(String(snippet || '')))) {
      cleanLine(m[2]).split(' ').forEach(function (w) {
        bareParts(w).forEach(function (p) { if (out.indexOf(p) === -1) out.push(p); });
      });
    }
    return out;
  }

  function bareWords(text) {
    const out = [];
    cleanLine(text).split(' ').forEach(function (w) { Array.prototype.push.apply(out, bareParts(w)); });
    return out;
  }

  /**
   * True when the words of the snippet appear, in order, in the line read
   * from the book (so the line index was the line of the result). Short
   * words are skipped: the engine may write the divine name differently.
   */
  function sameLine(snippet, line) {
    const words = bareWords(String(snippet || '').replace(/\.\.\.|…/g, ' ')).filter(function (w) { return w.length > 2; });
    if (!words.length) return false;
    const lineWords = bareWords(line);
    let at = 0;
    let found = 0;
    for (let i = 0; i < words.length; i++) {
      const k = lineWords.indexOf(words[i], at);
      if (k !== -1) { found++; at = k + 1; }
    }
    return found >= Math.max(1, Math.ceil(words.length * 0.8));
  }

  /**
   * The line as [{ text, mark }] parts. A word is marked when one of its parts
   * (split on maqaf) is one of `marks`. A line of more than `maxWords` words is
   * cut around the first marked word; `cutStart` / `cutEnd` tell where.
   */
  function segments(line, marks, maxWords) {
    const words = cleanLine(line).split(' ').filter(Boolean);
    const set = {};
    (marks || []).forEach(function (m) { set[m] = true; });
    const marked = words.map(function (w) { return bareParts(w).some(function (p) { return set[p]; }); });
    let from = 0;
    let to = words.length;
    const max = maxWords || 0;
    if (max && words.length > max) {
      const first = Math.max(0, marked.indexOf(true));
      from = Math.max(0, Math.min(first - Math.floor(max / 3), words.length - max));
      to = from + max;
    }
    const parts = [];
    for (let i = from; i < to; i++) {
      const text = (i > from ? ' ' : '') + words[i];
      const last = parts[parts.length - 1];
      if (marked[i]) {
        if (i > from) {
          if (last && !last.mark) last.text += ' ';
          else parts.push({ text: ' ', mark: false });
        }
        parts.push({ text: words[i], mark: true });
      } else if (last && !last.mark) last.text += text;
      else parts.push({ text, mark: false });
    }
    return { parts, cutStart: from > 0, cutEnd: to < words.length };
  }

  return { cleanLine, hasNiqqud, bare, marksOf, sameLine, segments };
});
