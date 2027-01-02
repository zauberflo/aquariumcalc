import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../docs/js/calc.js';
import { cleanSettings } from '../docs/js/store.js';

const S = { volume: 500, khFactor: 10, caFactor: 14, khTarget: 7.5, caTarget: 420, strategy: 'mean' };
const e = (type, param, date, value) => ({ id: `${type}:${param}:${date}`, type, param, date, value, updatedAt: 1 });
const base = [
  e('d', 'both', '2026-12-01', 10),
  e('m', 'kh', '2026-12-01', 7.5), e('m', 'kh', '2026-12-11', 7.3),
  e('m', 'ca', '2026-12-01', 420), e('m', 'ca', '2026-12-11', 420),
];

test('Verbrauch: Pumpe + Einzelgaben − Wertänderung', () => {
  // 10 Tage × 10 ml, −0,2 dKH × 50 ml/dKH = +10 ml → 110 ml / 10 Tage
  const r = C.consumption(base, 'kh', S);
  assert.equal(r.pump, 100);
  assert.ok(Math.abs(r.need - 11) < 1e-9);
  // Einzelgabe am Starttag zählt, am Endtag nicht
  const more = [...base, e('x', 'kh', '2026-12-01', 20), e('x', 'kh', '2026-12-11', 99)];
  assert.ok(Math.abs(C.consumption(more, 'kh', S).need - 13) < 1e-9);
});

test('Dosiswechsel im Intervall; vor dem ersten Eintrag gilt die erste Dosis', () => {
  const list = [...base, e('d', 'both', '2026-12-06', 20)];
  assert.equal(C.consumption(list, 'kh', S).pump, 5 * 10 + 5 * 20);
  assert.equal(C.doseOn(list, 'kh', '2026-11-01'), 10);
  assert.equal(C.doseOn([], 'kh', '2026-11-01'), null);
});

test('Ohne Pumpendosis oder zweite Messung keine Auswertung', () => {
  assert.equal(C.consumption(base.slice(1), 'kh', S), null);
  assert.equal(C.recommend(base.slice(0, 2), S, '2026-12-12'), null);
});

test('Empfehlung: Mittelwert, KH führt, Ca führt', () => {
  assert.equal(C.recommend(base, S, '2026-12-12').dose, 10.5);
  assert.equal(C.recommend(base, { ...S, strategy: 'kh' }, '2026-12-12').dose, 11);
  assert.equal(C.recommend(base, { ...S, strategy: 'ca' }, '2026-12-12').dose, 10);
});

test('Einmalgabe: Tageslimit zählt bereits Gegebenes mit', () => {
  const low = [e('m', 'kh', '2026-12-11', 5.5)];
  assert.equal(C.boost(low, 'kh', S, '2026-12-11').ml, 50); // 1 dKH
  const given = [...low, e('x', 'kh', '2026-12-11', 50)];
  const same = C.boost(given, 'kh', S, '2026-12-11');
  assert.equal(same.ml, 0);
  assert.equal(same.dayLimitReached, true);
  assert.equal(C.boost(given, 'kh', S, '2026-12-12').ml, 50);
});

test('Bilanz warnt bei ungleichen Mengen', () => {
  assert.equal(C.balance(base, '2026-12-12').warn, false);
  const b = C.balance([...base, e('x', 'kh', '2026-12-05', 40)], '2026-12-12');
  assert.equal(b.diff, 40);
  assert.equal(b.warn, true);
  assert.equal(b.less, 'ca');
});

test('Vergleich zurücksetzen: Frühere Gaben zählen nicht mehr, der Verbrauch bleibt', () => {
  const list = [...base, e('x', 'kh', '2026-12-05', 40), e('x', 'kh', '2026-12-12', 40)];
  const s = cleanSettings({ ...S, since: '2026-12-02', balanceSince: '2026-12-13' });
  assert.equal(C.balanceFrom(s), '2026-12-13');
  assert.equal(C.balanceFrom({ ...s, since: '2026-12-20' }), '2026-12-20');
  assert.equal(C.balance(list, '2026-12-12', C.balanceFrom(s)), null); // auch die Gabe von heute warnt nicht gleich wieder
  assert.equal(C.balance(list, '2026-12-14', C.balanceFrom(s)).warn, false);
  assert.equal(C.balance([...list, e('x', 'kh', '2026-12-14', 40)], '2026-12-14', C.balanceFrom(s)).warn, true);
  assert.deepEqual(C.consumption(list, 'kh', s), C.consumption(list, 'kh', { ...s, balanceSince: '' }));
  assert.equal(cleanSettings({ balanceSince: 'x' }).balanceSince, '');
});

test('Zahlen und Datumsrechnung', () => {
  assert.equal(C.parseNumber('1.234,5'), 1234.5);
  assert.equal(C.parseNumber('7,5'), 7.5);
  assert.equal(C.parseNumber('7.5'), 7.5);
  assert.ok(Number.isNaN(C.parseNumber('')));
  assert.ok(Number.isNaN(C.parseNumber('7,5x')));
  assert.equal(C.daysBetween('2026-03-28', '2026-03-30'), 2); // Sommerzeit
  assert.equal(C.isIsoDate('2026-02-30'), false);
});

test('Neue Dosis am Tag der ersten Dosis ändert die Vergangenheit nicht', () => {
  const list = [...base.slice(1), e('d', 'both', '2026-12-11', 10)];
  const added = C.newDose(list, '2026-12-11', 15);
  const next = [...list.filter((x) => x.type !== 'd'), ...added];
  assert.equal(C.consumption(next, 'kh', S).pump, 100);
  assert.equal(C.doseOn(next, 'kh', '2026-12-11'), 15);
  assert.equal(C.newDose(base, '2026-12-05', 12).length, 1);
});

test('Ergebnis einer Anpassung: nächste Messung der betroffenen Werte', () => {
  const list = [...base, e('m', 'temp', '2026-12-01', 25), e('m', 'temp', '2026-12-11', 26), e('m', 'mg', '2026-12-01', 1300)];
  const ids = (x) => C.outcome(x, '2026-12-01').map((r) => [r.param, r.from.value, r.to?.value]);
  assert.deepEqual(ids(list), [['kh', 7.5, 7.3], ['ca', 420, 420]]); // gemeinsame Dosis, nicht Temperatur oder Magnesium
  const event = (kind) => ({ ...e('n', 'doc', '2026-12-01', 50), data: { kind, text: '' } });
  const noDose = list.filter((x) => x.type !== 'd');
  assert.deepEqual(ids([...noDose, event('note')]), []);
  assert.deepEqual(ids([...noDose, e('x', 'mg', '2026-12-01', 30)]), [['mg', 1300, undefined]]);
  assert.equal(ids([...noDose, event('ww')]).length, 4);
  // Tagesmittel eines Geräts sind keine nächste Messung
  const auto = [...noDose, event('ww'), { ...e('m', 'temp', '2026-12-05', 27), auto: true }];
  assert.deepEqual(ids(auto).find(([p]) => p === 'temp'), ['temp', 25, 26]);
});
