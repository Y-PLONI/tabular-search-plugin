/*
 * Vowel groups for the niqqud window. Otzaria's search has no vowel classes, so a group is
 * done with automatic alternative words: every vowel of the typed word that belongs to a
 * chosen group is replaced, one position at a time (all combinations), by each vowel
 * of the group.
 *   A: קמץ, פתח, חטף פתח, חטף קמץ    E: צירה, סגול, חטף סגול    I: חיריק
 *   O: חולם                          U: קובוץ                    X: כל תנועה
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BINiqqudGroups = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GROUPS = {
    A: ['ָ', 'ַ', 'ֲ', 'ֳ'],
    E: ['ֵ', 'ֶ', 'ֱ'],
    I: ['ִ'],
    O: ['ֹ'],
    U: ['ֻ'],
  };
  GROUPS.X = [].concat(GROUPS.A, GROUPS.E, GROUPS.I, GROUPS.O, GROUPS.U, ['ְ']);
  const GROUP_NAMES = ['A', 'E', 'I', 'O', 'U', 'X'];
  const NAMES = { 'ָ': 'קמץ', 'ַ': 'פתח', 'ֲ': 'חטף פתח', 'ֳ': 'חטף קמץ', 'ֵ': 'צירה', 'ֶ': 'סגול', 'ֱ': 'חטף סגול', 'ִ': 'חיריק', 'ֹ': 'חולם', 'ֻ': 'קובוץ', 'ְ': 'שווא' };
  const MAX_VARIANTS = 48;

  function describe(group) {
    return 'קבוצה ' + group + ': ' + GROUPS[group].map(function (v) { return NAMES[v]; }).join(', ');
  }

  /** The vowel group (the narrowest one) a mark belongs to, among the chosen groups. */
  function groupFor(mark, chosen) {
    const found = chosen.filter(function (g) { return GROUPS[g] && GROUPS[g].indexOf(mark) !== -1; });
    if (!found.length) return null;
    return found.sort(function (a, b) { return GROUPS[a].length - GROUPS[b].length; })[0];
  }

  /**
   * The other spellings of `text` (not including `text` itself), at most MAX_VARIANTS.
   * Positions whose vowel is not in a chosen group stay as typed.
   */
  function variants(text, chosen) {
    const chars = Array.from(String(text || ''));
    let forms = [''];
    chars.forEach(function (ch) {
      const g = groupFor(ch, chosen || []);
      const options = g ? GROUPS[g] : [ch];
      const next = [];
      forms.forEach(function (f) { options.forEach(function (o) { if (next.length < 5000) next.push(f + o); }); });
      forms = next;
    });
    const seen = new Set([String(text || '')]);
    const out = [];
    forms.forEach(function (f) { if (!seen.has(f) && out.length < MAX_VARIANTS) { seen.add(f); out.push(f); } });
    return out;
  }

  return { GROUPS, GROUP_NAMES, MAX_VARIANTS, describe, variants, groupFor };
});
