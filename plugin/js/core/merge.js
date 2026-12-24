/*
 * Merging of result lines, as in Otzaria's search: by range (lines of the same
 * book that are next to each other), by identical text, or both.
 * mode: 'none' | 'range' | 'text' | 'both'. A merged line keeps the first hit
 * and carries mergedCount (how many lines it stands for) and mergedLabel.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BIMerge = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RANGE_GAP = 1; // lines of the same book that are at most this far apart are one range

  /** The text of a line without markup, niqqud and extra spaces. */
  function plain(text) {
    return String(text || '')
      .replace(/<[^>]*>/g, '')
      .replace(/&[a-z]+;/gi, ' ')
      .replace(/[֑-ׇ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function bookKey(hit) {
    return (hit.bookUid || '') + '|' + (hit.bookId == null ? hit.book : hit.bookId) + '|' + (hit.type || 'text');
  }

  function count(hit) { return hit.mergedCount > 1 ? hit.mergedCount : 1; }

  function absorb(first, other, label) {
    return Object.assign({}, first, {
      mergedCount: count(first) + count(other),
      mergedLabel: first.mergedLabel && first.mergedLabel !== label ? first.mergedLabel + ' ו' + label : label,
    });
  }

  /** Lines of one book whose indexes are within RANGE_GAP of the previous merged line. */
  function byRange(hits) {
    const lastOf = {}; // book -> position in `out` of the newest range of that book
    const out = [];
    hits.forEach(function (hit) {
      const key = bookKey(hit);
      const at = lastOf[key];
      if (at != null && hit.index != null && out[at].lastIndex != null &&
        Math.abs(hit.index - out[at].lastIndex) <= RANGE_GAP) {
        out[at].hit = absorb(out[at].hit, hit, 'באותו טווח');
        out[at].lastIndex = hit.index;
        return;
      }
      lastOf[key] = out.length;
      out.push({ hit, lastIndex: hit.index });
    });
    return out.map(function (x) { return x.hit; });
  }

  function byText(hits) {
    const seen = {};
    const out = [];
    hits.forEach(function (hit) {
      const key = plain(hit.text);
      if (!key) { out.push(hit); return; }
      if (key in seen) {
        out[seen[key]] = absorb(out[seen[key]], hit, 'זהים');
        return;
      }
      seen[key] = out.length;
      out.push(hit);
    });
    return out;
  }

  function mergeHits(hits, mode) {
    if (!mode || mode === 'none') return hits;
    let out = hits;
    if (mode === 'range' || mode === 'both') out = byRange(out);
    if (mode === 'text' || mode === 'both') out = byText(out);
    return out;
  }

  return { mergeHits, plain, RANGE_GAP };
});
