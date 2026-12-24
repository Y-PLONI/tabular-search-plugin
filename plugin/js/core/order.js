/*
 * One ordering for results that were combined from several searches. Each list
 * Otzaria returns is sorted on its own, so after merging them the lines have to
 * be sorted again: by generation (library.getBookDetails) and then by the place
 * of the book in the library, or by the library place alone.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BIOrder = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** The generations in Otzaria's own order; anything else comes last. */
  const ERAS = ['תורה שבכתב', 'חז"ל', 'ראשונים', 'אחרונים', 'מחברי זמננו'];
  const OTHER = ERAS.length;
  const BATCH = 20;
  const PAUSE_MS = 250; // Otzaria allows about 100 calls a second, 50 at once
  const RETRIES = 3;

  function strip(name) { return String(name || '').replace(/["'״׳]/g, '').trim(); }

  function eraRank(name) {
    const wanted = strip(name);
    for (let i = 0; i < ERAS.length; i++) if (strip(ERAS[i]) === wanted) return i;
    return OTHER;
  }

  function rankOfDetails(details) {
    if (!details) return OTHER;
    const first = eraRank(details.generation);
    return first !== OTHER ? first : eraRank(details.era);
  }

  function bookIdentity(hit) {
    if (hit.bookUid) return { bookUid: hit.bookUid };
    const identity = { bookId: hit.bookId };
    if (hit.id != null) identity.id = hit.id;
    if (hit.type) identity.type = hit.type;
    if (hit.source) identity.source = hit.source;
    return identity;
  }

  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  /**
   * Reads into io.cache the generation rank of the books of `hits` (one entry per
   * book identity), a few at a time. Resolves { unknown, aborted }.
   */
  async function ensureEras(hits, io) {
    const cache = io.cache || (io.cache = {});
    const missing = {};
    hits.forEach(function (hit) {
      const key = JSON.stringify(bookIdentity(hit));
      if (!(key in cache)) missing[key] = hit;
    });
    const todo = Object.keys(missing);
    const failed = {};
    async function read(key) {
      for (let attempt = 0; attempt < RETRIES; attempt++) {
        try {
          cache[key] = rankOfDetails(await io.details(bookIdentity(missing[key])));
          return;
        } catch (error) {
          if (!error || error.code !== 'error.rate_limited') break;
          await wait(500);
        }
      }
      failed[key] = true;
    }
    const pause = io.pause == null ? PAUSE_MS : io.pause;
    for (let at = 0; at < todo.length; at += BATCH) {
      if (at) await wait(pause);
      if (!io.alive()) return { unknown: 0, aborted: true };
      await Promise.all(todo.slice(at, at + BATCH).map(read));
    }
    return { unknown: Object.keys(failed).length, aborted: false };
  }

  /**
   * io: order ('generation' | 'catalogue'), details(identity) -> Promise,
   * position(hit) -> number, alive(), cache ({}), pause (ms, for tests),
   * cachedOnly (use only generations already in the cache, ask nothing).
   * Resolves { hits, unknown } : unknown = books whose generation was not read.
   */
  async function sortHits(hits, io) {
    if (!io.cache) io.cache = {};
    const cache = io.cache;
    const keys = hits.map(function (hit) { return JSON.stringify(bookIdentity(hit)); });
    let unknown = 0;
    if (io.order === 'generation' && !io.cachedOnly) {
      const ensured = await ensureEras(hits, io);
      if (ensured.aborted) return { hits, unknown: 0 };
      unknown = ensured.unknown;
    }
    const rows = hits.map(function (hit, i) {
      const era = io.order !== 'generation' ? 0 : keys[i] in cache ? cache[keys[i]] : OTHER;
      return { hit, i, era, place: io.position(hit) };
    });
    rows.sort(function (a, b) {
      return a.era - b.era || a.place - b.place ||
        String(a.hit.bookId).localeCompare(String(b.hit.bookId), 'he') ||
        (a.hit.index || 0) - (b.hit.index || 0) || a.i - b.i;
    });
    return { hits: rows.map(function (r) { return r.hit; }), unknown };
  }

  return { ERAS, OTHER, eraRank, rankOfDetails, bookIdentity, ensureEras, sortHits };
});
