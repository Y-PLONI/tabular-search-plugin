/*
 * Search-time measurement and estimate. Every non-simple search (pairs, regex, roots, several
 * parts) records how long it took; the estimate for a new search is the median of the recorded
 * searches of the same shape. Nothing is guessed: with no record of that shape there is no estimate.
 * Pure functions, no DOM.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BITiming = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KEEP = 300;

  /** The shape of a search: what decides most of its time. */
  function shapeOf(info) {
    return [info.regex ? 'regex' : 'engine', 'q' + Math.min(info.searches || 1, 12), 'p' + Math.min(info.parts || 1, 12), info.scope || 'all'].join('|');
  }

  function record(list, info, ms, hits) {
    const next = (Array.isArray(list) ? list : []).concat([{ shape: shapeOf(info), ms: Math.round(ms), hits: hits || 0, at: Date.now() }]);
    return next.slice(-KEEP);
  }

  function median(values) {
    const sorted = values.slice().sort(function (a, b) { return a - b; });
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /** { ms, count, low, high } of the recorded searches of this shape, or null when none. */
  function estimate(list, info) {
    const shape = shapeOf(info);
    const same = (Array.isArray(list) ? list : []).filter(function (r) { return r && r.shape === shape; }).map(function (r) { return r.ms; });
    if (!same.length) return null;
    return { ms: median(same), count: same.length, low: Math.min.apply(null, same), high: Math.max.apply(null, same) };
  }

  function seconds(ms) {
    const s = ms / 1000;
    return s < 10 ? s.toFixed(1) : String(Math.round(s));
  }

  /** "בדרך כלל כ-12 שניות (לפי 5 חיפושים דומים שנמדדו)". */
  function describe(est) {
    if (!est) return 'אין עדיין מדידה של חיפוש כזה';
    return 'בדרך כלל כ-' + seconds(est.ms) + ' שניות (לפי ' + est.count + ' חיפושים דומים שנמדדו' +
      (est.count > 1 ? ', בין ' + seconds(est.low) + ' ל-' + seconds(est.high) : '') + ')';
  }

  return { shapeOf, record, estimate, describe, KEEP };
});
