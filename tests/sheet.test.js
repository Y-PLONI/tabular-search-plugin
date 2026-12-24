'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../plugin/js/core/chain.js');

test('padSheet lays out the Bar-Ilan table and pruneSheet takes the empty fields away', () => {
  const sheet = C.createSheet();
  sheet.words[0].text = 'גוי';
  C.padSheet(sheet, 4, 3);
  assert.equal(sheet.words.length, 4);
  assert.equal(sheet.alts.filter(C.isSingleAlt).length, 12);
  C.padSheet(sheet, 4, 3);
  assert.equal(sheet.alts.length, 12, 'padding twice adds nothing');
  C.pruneSheet(sheet);
  assert.deepEqual(sheet.words.map((w) => w.text), ['גוי']);
  assert.equal(sheet.alts.length, 0);
});

test('a phrase instead of components is not one of the single alternative fields', () => {
  const sheet = C.upgradeSheet({
    schema: 2,
    words: [{ text: 'גוי', flags: [] }, { text: 'אוכל', flags: [] }],
    alts: [{ start: 0, span: 1, phrase: true, words: [{ text: 'עובד', flags: [] }, { text: 'כוכבים', flags: [] }] }],
  });
  assert.equal(sheet.alts[0].phrase, true);
  assert.equal(C.isSingleAlt(sheet.alts[0]), false);
  C.padSheet(sheet, 2, 3);
  C.pruneSheet(sheet);
  assert.equal(sheet.alts.length, 1);
  assert.equal(sheet.words.length, 2);
});
