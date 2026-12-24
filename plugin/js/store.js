/*
 * Persistent plugin data in Otzaria's private storage (storage.*):
 * previous queries, saved searches, word families, corpus groups and prefs.
 * Writes are debounced per key; reads happen once at boot.
 */
(function (root) {
  'use strict';

  const Host = root.BIHost;
  const KEYS = {
    history: 'bi.history.v1',
    saved: 'bi.saved.v1',
    families: 'bi.families.v1',
    scopeGroups: 'bi.scopeGroups.v1',
    prefs: 'bi.prefs.v1',
    eras: 'bi.eras.v1',
    propGroups: 'bi.propGroups.v1',
    timing: 'bi.timing.v1',
  };
  const LIMITS = { history: 200, saved: 100, families: 200, scopeGroups: 50, eras: 30000, propGroups: 50, timing: 300 };
  /** The speed-up options of the settings dialog; all on unless turned off. */
  const SPEED_KEYS = ['progressive', 'noCount', 'earlyStop', 'dedupe', 'eraMemory'];

  const data = {
    history: [],      // [{ syntax, view, query, text, at }]
    saved: [],        // [{ name, syntax, view, query, text, scope, total, at }]
    families: {},     // { name: [words] }
    scopeGroups: [],  // [{ name, scope }]
    prefs: {},        // { scope, options, order, pageSize, speed }
    eras: {},         // { book identity: generation rank }
    timing: [],       // [{ shape, ms, hits, at }] measured search times
    propGroups: [],   // [{ name, flags: [flag] }] (קבוצות מאפיינים)
  };
  const timers = {};
  let available = true;

  async function load() {
    await Promise.all(Object.keys(KEYS).map(async function (name) {
      try {
        const value = await Host.call('storage.get', { key: KEYS[name] });
        if (value != null) data[name] = sanitize(name, value);
      } catch (error) {
        available = false;
      }
    }));
    return data;
  }

  function sanitize(name, value) {
    if (name === 'propGroups') {
      return (Array.isArray(value) ? value : []).filter(function (g) { return g && typeof g.name === 'string' && Array.isArray(g.flags); }).slice(0, LIMITS.propGroups);
    }
    if (name === 'families' || name === 'prefs' || name === 'eras') {
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    }
    return Array.isArray(value) ? value.slice(0, LIMITS[name]) : [];
  }

  function persist(name) {
    if (timers[name]) clearTimeout(timers[name].id);
    const timer = { pending: true };
    timers[name] = timer;
    timer.id = setTimeout(function () {
      timer.pending = false;
      Host.call('storage.set', { key: KEYS[name], value: data[name] }).catch(function () {
        available = false;
        Host.notifyError('שמירת הנתונים של התוסף נכשלה.');
      });
    }, 300);
  }

  function addHistory(entry) {
    data.history = data.history.filter(function (h) { return h.syntax !== entry.syntax || h.view !== entry.view; });
    data.history.unshift(Object.assign({ at: Date.now() }, entry));
    data.history.length = Math.min(data.history.length, LIMITS.history);
    persist('history');
  }

  function removeHistory(index) {
    data.history.splice(index, 1);
    persist('history');
  }

  function clearHistory() {
    data.history = [];
    persist('history');
  }

  function saveSearch(entry) {
    data.saved = data.saved.filter(function (s) { return s.name !== entry.name; });
    data.saved.unshift(Object.assign({ at: Date.now() }, entry));
    data.saved.length = Math.min(data.saved.length, LIMITS.saved);
    persist('saved');
  }

  function removeSaved(index) {
    data.saved.splice(index, 1);
    persist('saved');
  }

  function clearSaved() {
    data.saved = [];
    persist('saved');
  }

  function setFamilies(families) {
    data.families = families;
    persist('families');
  }

  function setScopeGroups(groups) {
    data.scopeGroups = groups.slice(0, LIMITS.scopeGroups);
    persist('scopeGroups');
  }

  function savePropGroup(group) {
    data.propGroups = data.propGroups.filter(function (g) { return g.name !== group.name; });
    const saved = { name: group.name, flags: group.flags.slice() };
    // optional parts of the group: the distances and order, and the corpora of the search
    if (group.distances) saved.distances = JSON.parse(JSON.stringify(group.distances));
    if (group.scope) saved.scope = JSON.parse(JSON.stringify(group.scope));
    data.propGroups.unshift(saved);
    data.propGroups.length = Math.min(data.propGroups.length, LIMITS.propGroups);
    persist('propGroups');
  }

  function removePropGroup(index) {
    data.propGroups.splice(index, 1);
    persist('propGroups');
  }

  /** The group "ברירת מחדל": the properties a newly typed word gets. */
  const DEFAULT_GROUP = 'ברירת מחדל';
  function defaultFlags() {
    let flags = data.prefs && data.prefs.defaultFlags;
    if (!Array.isArray(flags)) {
      // a group the user saved under this name before it became built in
      const old = data.propGroups.filter(function (g) { return g.name === DEFAULT_GROUP; })[0];
      flags = old ? old.flags : [];
    }
    return flags.filter(function (f) { return f !== 'ל'; });
  }
  function setDefaultFlags(flags) { setPrefs({ defaultFlags: flags.slice() }); }

  /**
   * Several tabs of the plugin share this storage (allowMultipleInstances).
   * A tab that comes back to the front reads again what the others saved;
   * keys with a write still waiting are kept as they are.
   */
  async function reload() {
    await Promise.all(Object.keys(KEYS).map(async function (name) {
      if (name === 'eras' || (timers[name] && timers[name].pending)) return;
      try {
        const value = await Host.call('storage.get', { key: KEYS[name] });
        if (value != null && !(timers[name] && timers[name].pending)) data[name] = sanitize(name, value);
      } catch (error) { /* keep what is in memory */ }
    }));
    return data;
  }

  function setPrefs(patch) {
    data.prefs = Object.assign({}, data.prefs, patch);
    persist('prefs');
  }

  /**
   * "Each category in a search of its own": { on, max = how many run at once }.
   * Otzaria documents no limit of its own for searches running together; 4 is
   * the ceiling the plugin sets.
   */
  const PARALLEL_MAX = 4;
  function perCategory() {
    const saved = (data.prefs && data.prefs.perCategory) || {};
    const max = parseInt(saved.max, 10);
    // custom: only the categories in `chosen` get a search of their own
    const chosen = Array.isArray(saved.chosen) ? saved.chosen.slice() : [];
    return { on: !!saved.on, max: max >= 1 ? max : 0, custom: !!saved.on && !!saved.custom, chosen }; // max 0 = no limit
  }
  function setPerCategory(value) {
    setPrefs({ perCategory: { on: !!value.on, max: value.max, custom: !!value.custom, chosen: value.chosen || [] } });
  }

  function multiWindow() { return !!(data.prefs && data.prefs.multiWindow); }

  function showPdf() { return !!(data.prefs && data.prefs.showPdf); }

  function enterAnywhere() { return !!(data.prefs && data.prefs.enterAnywhere); }

  function speed() {
    const saved = (data.prefs && data.prefs.speed) || {};
    const out = {};
    SPEED_KEYS.forEach(function (key) { out[key] = saved[key] !== false; });
    return out;
  }

  /** Keeps the generation of books between openings. A failure is not reported:
   *  the only loss is that the books are asked about again. */
  function rememberEras(cache) {
    const keys = Object.keys(cache);
    if (keys.length === Object.keys(data.eras).length && keys.every(function (k) { return data.eras[k] === cache[k]; })) return;
    const kept = {};
    keys.slice(-LIMITS.eras).forEach(function (k) { kept[k] = cache[k]; });
    data.eras = kept;
    Host.call('storage.set', { key: KEYS.eras, value: kept }).catch(function () {});
  }

  function addTiming(list) {
    data.timing = list;
    persist('timing');
  }

  function clearEras() {
    data.eras = {};
    Host.call('storage.set', { key: KEYS.eras, value: {} }).catch(function () {});
  }

  root.BIStore = {
    speed,
    multiWindow,
    enterAnywhere,
    showPdf,
    perCategory,
    setPerCategory,
    PARALLEL_MAX,
    rememberEras,
    addTiming,
    clearEras,
    data,
    load,
    reload,
    savePropGroup,
    removePropGroup,
    DEFAULT_GROUP,
    defaultFlags,
    setDefaultFlags,
    isAvailable: function () { return available; },
    addHistory,
    removeHistory,
    clearHistory,
    saveSearch,
    removeSaved,
    clearSaved,
    setFamilies,
    setScopeGroups,
    setPrefs,
    LIMITS,
  };
})(window);
