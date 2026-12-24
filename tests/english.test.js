// Die Sprache steht beim Laden fest, deshalb laufen die englischen Fälle in einer eigenen Datei.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = {};
globalThis.localStorage = { getItem: (k) => (k === 'aquacalc.lang' ? 'en' : null), setItem() {}, removeItem() {} };
const { lang, t } = await import('../docs/js/i18n.js');
const C = await import('../docs/js/calc.js');
const R = await import('../docs/js/reef.js');
const S = await import('../docs/js/species.js');
const I = await import('../docs/js/icp.js');
const { detectTable, convertLegacy } = await import('../docs/js/legacy.js');
const { DEFAULTS } = await import('../docs/js/store.js');
const { span } = await import('../docs/js/viewer.js');

test('Texte und Werte auf Englisch', () => {
  assert.equal(lang, 'en');
  assert.equal(t`vor ${3} Tagen`, '3 days ago');
  assert.equal(R.EXTRA.no3.name, 'Nitrate');
  assert.equal(span('2024-01-01', '2026-02-02'), '2 years and 1 month');
});

test('Zahlen: Punkt, Komma und Tausendertrennung', () => {
  for (const [s, v] of [['7.5', 7.5], ['7,5', 7.5], ['1,320', 1320], ['1,234.5', 1234.5], ['1.234,5', 1234.5], ['0,035', 0.035], ['0.035', 0.035], ['-1,320', -1320]]) assert.equal(C.parseNumber(s), v, s);
  assert.ok(Number.isNaN(C.parseNumber('')));
  const s = { ...DEFAULTS, meters: { sal: 'sg' } };
  assert.equal(R.reading('sal', '1,026', s).stored, R.reading('sal', '1.026', s).stored);
  assert.ok(R.reading('sal', '1,026', s).stored > 30);
});

test('Alte deutsche Tabellen lesen sich wie bisher', () => {
  const kh = [['Datum', 'Wert'], ['01.12.2026', '7,125']];
  assert.equal(detectTable(kh), 'kh');
  assert.equal(convertLegacy({ kh }, '2026-12-24').entries[0].value, 7.125);
});

test('Arten: englische Namen, deutsche werden weiter erkannt', () => {
  const clown = S.speciesById('amphiprion-ocellaris');
  assert.equal(clown.name, 'Ocellaris clownfish');
  for (const n of ['Falscher Clownfisch', 'ocellaris clownfish', 'Amphiprion ocellaris']) assert.equal(S.matchSpecies(n), clown, n);
  assert.ok(S.searchSpecies('yellow tang').length === 1);
  assert.equal(new Set(S.SPECIES.map((x) => x.name)).size, S.SPECIES.length);
  const tang = S.speciesById('zebrasoma-flavescens');
  assert.match(S.speciesWarnings(tang, { volume: 2000, animals: [], count: 2 })[0], /^Several sailfin tangs /);
});

test('ICP-Berichte beider Sprachen lesen sich auch auf Englisch', () => {
  const de = I.parseReport('Kalium 402 mg/l\nJod 61 µg/l\nZink 6 µg/l', { today: '2026-12-24' });
  const en = I.parseReport('Potassium 402 mg/l\nIodine 61 µg/l\nZinc 6 µg/l', { today: '2026-12-24' });
  assert.deepEqual(de.values, { k: 402, i: 61, zn: 6 });
  assert.deepEqual(en.values, de.values);
});
