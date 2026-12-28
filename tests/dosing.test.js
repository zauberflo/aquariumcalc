import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../docs/js/calc.js';
import * as D from '../docs/js/dosing.js';
import { cleanEntry, cleanSettings, createStore } from '../docs/js/store.js';
import { memoryStorage } from '../docs/js/tanks.js';

const S = { ...cleanSettings({ volume: 500, khFactor: 20, caFactor: 10, mgFactor: 20, system: 'separate' }) };
const e = (type, param, date, value, updatedAt = 1) => ({ id: `${type}:${param}:${date}`, type, param, date, value, updatedAt });
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} statt ${b}`);

test('Vorhandene Einstellungen bleiben beim System mit gleicher Menge', () => {
  const s = cleanSettings({ volume: 572, khFactor: 10, caFactor: 14.2, strategy: 'kh', updatedAt: 3 });
  assert.equal(s.system, 'duo');
  assert.equal(s.base, '');
  assert.equal(s.strategy, 'kh');
  assert.equal(cleanSettings({ system: 'x', base: 'y', since: 'z' }).system, 'duo');
});

test('Getrennt dosieren: KH, Ca und Mg bekommen eigene Mengen', () => {
  const list = [e('d', 'both', '2026-12-01', 10), e('d', 'mg', '2026-12-01', 0),
    e('m', 'kh', '2026-12-01', 8), e('m', 'kh', '2026-12-11', 7.5), // 0,5 dKH × 100 ml = 50 ml in 10 Tagen
    e('m', 'ca', '2026-12-01', 420), e('m', 'ca', '2026-12-11', 440), // 20 mg/l × 5 ml = 100 ml zu viel
    e('m', 'mg', '2026-11-01', 1400), e('m', 'mg', '2026-11-20', 1350), e('m', 'mg', '2026-12-04', 1340), e('m', 'mg', '2026-12-11', 1240)];
  const day = '2026-12-12';
  near(C.plan(list, 'kh', S, day).dose, 15);
  near(C.plan(list, 'ca', S, day).dose, 0);
  const mg = C.plan(list, 'mg', S, day);
  assert.equal(mg.use.prev.date, '2026-11-20'); // älteste Messung innerhalb von 28 Tagen
  assert.equal(C.recommend(list, S, day), null);
});

test('Magnesium: Unterschied im Messfehler ändert die Dosis nicht', () => {
  const list = [e('d', 'mg', '2026-12-01', 4), e('m', 'mg', '2026-12-01', 1330), e('m', 'mg', '2026-12-11', 1320)];
  const x = C.plan(list, 'mg', S, '2026-12-12');
  assert.equal(x.withinNoise, true);
  assert.equal(x.dose, 4);
  assert.equal(x.changed, false);
});

test('Eine einzelne Dosis ändert die andere Lösung nicht und die Vergangenheit auch nicht', () => {
  const store = createStore({ storage: memoryStorage() });
  store.save([e('m', 'kh', '2026-12-01', 8), e('d', 'both', '2026-12-10', 10), e('d', 'mg', '2026-12-10', 3)]);
  store.save(C.newSingleDose(store.entries, '2026-12-10', 'kh', 14));
  assert.equal(C.doseOn(store.entries, 'kh', '2026-12-05'), 10);
  assert.equal(C.doseOn(store.entries, 'kh', '2026-12-10'), 14);
  assert.equal(C.doseOn(store.entries, 'ca', '2026-12-10'), 10);
  // zurück zur gemeinsamen Dosis: ersetzt KH und Ca desselben Tages, Magnesium bleibt
  store.save(C.newDose(store.entries, '2026-12-10', 12));
  assert.deepEqual(['kh', 'ca', 'mg'].map((p) => C.doseOn(store.entries, p, '2026-12-10')), [12, 12, 3]);
});

test('Komplettlösung: eine Gabe zählt für KH und Calcium', () => {
  const s = { ...S, system: 'single' };
  const list = [e('d', 'both', '2026-12-01', 10), e('x', 'both', '2026-12-05', 20), e('m', 'kh', '2026-12-01', 8), e('m', 'kh', '2026-12-11', 8),
    e('m', 'ca', '2026-12-01', 420), e('m', 'ca', '2026-12-11', 420), e('m', 'mg', '2026-12-01', 1300)];
  near(C.consumption(list, 'kh', s).need, 12);
  near(C.consumption(list, 'ca', s).need, 12);
  assert.equal(C.extras(list, 'mg').length, 0);
  near(C.recommend(list, s, '2026-12-12').dose, 12);
});

test('Kalkreaktor ohne Pumpe: Änderung pro Tag und passender Auslauf', () => {
  const s = { ...S, system: 'none', base: 'reactor' };
  const list = [e('m', 'kh', '2026-12-01', 8), e('m', 'kh', '2026-12-11', 7)];
  const c = C.consumption(list, 'kh', s);
  near(c.drift, -0.1);
  const supply = C.reactorSupply({ flow: 25, kh: 27 }, 7, 500); // 36 l/Tag × 20 dKH ÷ 500 l
  near(supply.kh, 1.44);
  near(supply.ca, 1.44 * 7.1568, 0.01);
  near(C.reactorFlow(25, 1.44, c.drift), 25 * 1.54 / 1.44);
  assert.equal(C.reactorSupply({ flow: 25, kh: 6 }, 7, 500), null);
});

test('Nach einer Umstellung zählen nur neue Messungen', () => {
  const list = [e('d', 'both', '2026-12-01', 10), e('m', 'kh', '2026-12-01', 8), e('m', 'kh', '2026-12-08', 7.5), e('m', 'kh', '2026-12-15', 7.5)];
  assert.ok(C.consumption(list, 'kh', S));
  const set = { id: 'n:1', type: 'n', param: 'doc', date: '2026-12-08', value: 0, data: { kind: 'set', text: '' } };
  assert.equal(cleanEntry(set).data.kind, 'set');
  assert.equal(C.consumption([...list, set], 'kh', S).prev.date, '2026-12-08');
  assert.equal(C.consumption([...list, { ...set, date: '2026-12-09' }], 'kh', S), null);
  assert.equal(C.consumption(list, 'kh', { ...S, since: '2026-12-10' }), null);
});

test('Vorlagen: gültig, und KH und Calcium passen beim Kalkaufbau zusammen', () => {
  for (const p of D.PRESETS) {
    assert.ok(p.system in D.SYSTEM_NAMES, p.id);
    if (!p.kh || p.system === 'separate') continue;
    // Bei gleicher Menge muss 1 dKH rund 7,2 mg/l Calcium entsprechen
    const ratio = (p.kh / p.ca) * 10;
    assert.ok(ratio > 6.4 && ratio < 7.6, `${p.id}: ${ratio}`);
    assert.deepEqual(C.setupWarnings({ volume: 500, khFactor: p.kh, caFactor: p.ca }), []);
  }
});

test('ARKA Basic: Herstellerangabe passt zur angesetzten Menge Salz', () => {
  const p = D.PRESETS.find((x) => x.id === 'arka-basic');
  near(D.factorFor('kh', 85), p.kh, 0.5);
  near(D.factorFor('ca', 367), p.ca, 0.1);
  near(D.factorFor('mg', 419), p.mg, 0.1);
});

test('Selbst angesetzte Lösung: Bedarf aus Gramm je Liter', () => {
  near(D.factorFor('ca', 400), 9.17, 0.01); // Herstellerangabe Balling Light: 10 ml = 11 mg/l
  near(D.factorFor('mg', 400), 20.9, 0.1); // 10 ml = 5 mg/l
  near(D.factorFor('kh', 80), 37.5, 0.01);
});

test('Salinität: Oceamo-Beispiele, 6 bzw. 0,6 Liter Osmosewasser pro Woche', () => {
  const duo = cleanSettings({ volume: 1000, khFactor: 10, caFactor: 14.2 });
  assert.equal(duo.salt, 'full');
  const day = '2026-12-12';
  near(C.saltRise([e('d', 'both', '2026-12-01', 100)], duo, day).liters, 6.06, 0.05);
  near(C.saltRise([e('d', 'both', '2026-12-01', 10)], { ...duo, volume: 100 }, day).liters, 0.606, 0.005);
  // 1 dKH und passendes Calcium je Tag, nur Kochsalz: rund 0,6 PSU im Monat
  const rise = C.saltRise([e('d', 'both', '2026-12-01', 100)], { ...duo, salt: 'nacl' }, day);
  near(rise.perMonth, 0.606, 0.005);
  assert.equal(C.saltRise([e('d', 'both', '2026-12-01', 0)], duo, day), null);
  assert.equal(C.saltRise([e('d', 'both', '2026-12-01', 100)], { ...duo, salt: 'none' }, day), null);
  assert.equal(C.saltRise([e('d', 'both', '2026-12-01', 100)], { ...duo, system: 'none' }, day), null);
  assert.equal(C.saltRise([], duo, day), null);
});

test('Salinität: Magnesium zählt mit, ein fehlender Bedarf stört nicht', () => {
  const list = [e('d', 'mg', '2026-12-01', 10)]; // 500 l: 10 ml = 1 mg/l Mg
  near(C.saltRise(list, { ...S, salt: 'nacl' }, '2026-12-12').perDay, 2.917 / 1000 / 1.023, 1e-5);
  assert.equal(C.saltRise(list, { ...S, salt: 'nacl', mgFactor: 0 }, '2026-12-12'), null);
});

test('Salinität: Daten ohne Angabe richten sich nach dem System', () => {
  assert.equal(cleanSettings({ system: 'single', khBrand: 'Eigenes' }).salt, 'none');
  assert.equal(cleanSettings({ system: 'separate', khBrand: 'Balling Light KH' }).salt, 'nacl');
  assert.equal(cleanSettings({ system: 'duo', khBrand: 'Eigenes' }).salt, 'nacl');
  assert.equal(cleanSettings({ system: 'duo', khBrand: 'Eigenes', salt: 'full' }).salt, 'full');
  assert.equal(cleanSettings({ salt: 'toString' }).salt, 'full');
  assert.equal(new Set(D.PRESETS.map((p) => p.id)).size, D.PRESETS.length);
  assert.ok(D.PRESETS.every((p) => p.own || p.system === 'none' || p.salt in D.SALT_NAMES));
});

test('aqua biotica: Bedarf passt zur angesetzten Menge Salz', () => {
  const p = D.PRESETS.find((x) => x.id === 'aqua-biotica');
  near(D.factorFor('kh', 80), p.kh, 0.1);
  near(D.factorFor('ca', 400), p.ca, 0.1);
  near(D.factorFor('mg', 400), p.mg, 1);
});
