import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../docs/js/reef.js';
import * as C from '../docs/js/calc.js';
import * as I from '../docs/js/icp.js';
import { cleanEntry, cleanSettings, DEFAULTS } from '../docs/js/store.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);

test('Dichte und Salinität treffen die UNESCO-Prüfwerte', () => {
  near(R.density(0, 5), 999.96675, 1e-4);
  near(R.density(35, 5), 1027.67547, 1e-4);
  near(R.density(35, 25), 1023.34306, 1e-4);
  near(R.salinityFromConductivity(42.914, 15), 35, 1e-3);
});

test('Umrechnung hin und zurück', () => {
  const r = R.salinity('psu', 35, 25);
  near(r.sg, 1.0264, 1e-4);
  near(r.cond, 53, 0.1);
  for (const k of ['sg', 'dens', 'cond']) near(R.salinity(k, r[k], 25).psu, 35, 1e-3);
  assert.equal(R.salinity('dens', 35, 25), null);
});

test('Spindel: Dichte und Wassertemperatur ergeben PSU', () => {
  // 35 PSU bei der Eichtemperatur: Tabellenwerte der Dichte (1023,34 / 1024,76 / 1025,85 kg/m³) durch die des Bezugswassers
  for (const [k, T, v] of [['dens', 25, 1.0233], ['rel25', 25, 1.0264], ['rel254', 25, 1.0234], ['rel20', 20, 1.0266], ['rel204', 20, 1.0248], ['rel60', 15.56, 1.0269]]) {
    near(R.spindleReading(k, 35, T), v, 6e-5);
  }
  near(R.spindleReading('densk', 35, 25), 1023.34, 0.01);
  for (const k of Object.keys(R.SPINDLES)) for (const T of [15, 20, 28]) near(R.salinity(k, R.salinity('psu', 35, T)[k], T).psu, 35, 1e-3);
  const s = { ...DEFAULTS, meters: { sal: 'dens' } };
  const at = (T) => R.reading('sal', '1,0233', s, T);
  near(at(25).stored, 35, 0.1);
  assert.ok(at(27).stored > at(25).stored + 0.6); // wärmeres Wasser ist leichter, die Spindel sinkt tiefer
  for (const T of [undefined, NaN, 80]) { assert.equal(at(T).needsTemp, true); assert.ok(Number.isNaN(at(T).stored)); }
  assert.equal(R.reading('sal', '35', s, undefined).needsTemp, false); // falsche Skala statt fehlender Temperatur
  near(R.reading('sal', '1023,3', { ...s, meters: { sal: 'densk' } }, 25).stored, 35, 0.1);
});

test('Reinsalze: Gramm aus den Molmassen', () => {
  near(R.raise('kh', 'nahco3', 7, 8, 100).grams, 3.0, 0.01);
  near(R.raise('ca', 'cacl2', 400, 410, 100).grams, 3.668, 0.01);
  near(R.raise('mg', 'mgcl2', 1250, 1350, 100).grams, 83.6, 0.1);
  const n = R.raise('no3', 'nano3', 0, 5, 572);
  near(n.grams, 3.92, 0.01); near(n.ml, 78.4, 0.1); assert.equal(n.days, 3);
});

test('Nährstoffe senken, Salz und Salinität', () => {
  near(R.dilute(10, 9).once, 0.1, 1e-9);
  assert.equal(R.dilute(10, 5).times, 4); // 0,8⁴ = 0,41 ≤ 0,5 < 0,8³
  assert.equal(R.dilute(10, 0), null);
  assert.equal(R.saltFor(10, 35, 38), 380);
  near(R.adjustSalinity(36, 35, 360, 38).liters, 10, 1e-9);
  assert.equal(R.adjustSalinity(33, 35, 100, 38).days, 2);
});

test('Wasserwechsel stellt die Salinität ein', () => {
  near(R.changeWater(100, 500, 34, 35), 39, 1e-9);
  near(R.mixed(34, 39, 0.2), 35, 1e-9);
  assert.equal(R.changeWater(10, 500, 33, 35), null);
  near(R.changeWater(57, 572, 35, 35), 35, 1e-9);
});

test('Referenzlösung: Faktor, aus ohne Eintrag, unsinnige Werte verworfen', () => {
  const s = cleanSettings({ refs: { kh: [7.2, 7.5], ca: [40, 420], x: [1, 1] } });
  assert.deepEqual(s.refs, { kh: [7.2, 7.5] });
  assert.equal(R.corrected('kh', 7.2, s), 7.5);
  assert.equal(R.corrected('ca', 415, s), 415);
});

test('Umrechnung stimmt mit AquaCalculator überein (34,8 PSU bei 25 °C)', () => {
  const r = R.salinity('psu', 34.8, 25);
  assert.equal(r.dens.toFixed(4), '1.0232');
  assert.equal(r.sg.toFixed(4), '1.0262');
  assert.equal(r.cond.toFixed(1), '52.8');
});

test('Aufgaben: Erledigtes zählt ab heute weiter', () => {
  const e = cleanEntry({ id: 'r:1', type: 'r', param: 'doc', date: '2026-12-01', value: 14, data: { text: ' Wasserwechsel ' } });
  assert.equal(R.tasks([e], '2026-12-05')[0].left, -4);
  assert.deepEqual(R.nextTask(e, '2026-12-05'), { id: 'r:1', type: 'r', param: 'doc', date: '2026-12-19', value: 14, data: { text: 'Wasserwechsel' } });
  assert.equal(R.nextTask({ ...e, value: 0 }, '2026-12-05'), null);
});

test('Alte Einstellungen bleiben und bekommen Vorgaben', () => {
  const s = cleanSettings({ volume: 300, updatedAt: 5 });
  assert.equal(s.volume, 300);
  assert.deepEqual(s.active, DEFAULTS.active);
  assert.deepEqual(cleanSettings({ ranges: { mg: [1300, 1200], no3: [0, 5] }, active: ['x', 'mg'] }).ranges, { no3: [0, 5] });
});

test('Neue Einträge verändern die Dosierrechnung nicht', () => {
  const S = { volume: 500, khFactor: 10, caFactor: 14, khTarget: 7.5, caTarget: 420, strategy: 'mean' };
  const e = (type, param, date, value) => ({ id: `${type}${param}${date}`, type, param, date, value, updatedAt: 1, data: {} });
  const base = [e('d', 'both', '2026-12-11', 10), e('m', 'kh', '2026-12-01', 7.5), e('m', 'kh', '2026-12-11', 7.3)];
  const more = [...base, e('m', 'mg', '2026-11-01', 1300), e('a', 'doc', '2025-01-01', 2), e('n', 'doc', '2026-12-05', 50), e('r', 'doc', '2027-01-01', 7)];
  assert.deepEqual(C.recommend(more, S, '2026-12-12'), C.recommend(base, S, '2026-12-12'));
  assert.deepEqual(C.newDose(more, '2026-12-11', 12), C.newDose(base, '2026-12-11', 12));
});

test('Messgeräte: Anzeige umrechnen, dann Referenzkorrektur', () => {
  const s = { ...DEFAULTS, meters: { po4: 'hi736', no2: 'hi764', kh: 'hi755', sal: 'sg' } };
  assert.equal(R.reading('po4', '18', s).stored, 0.0552);
  assert.equal(R.reading('po4', '0', s).stored, 0);
  assert.equal(R.reading('no2', '10', s).stored, 0.0329);
  assert.equal(R.reading('kh', '134', s).stored, 7.51);
  assert.ok(Math.abs(R.reading('sal', '1,0264', s).stored - 35) < 0.1);
  // Versehentlich mg/l statt ppb oder umgekehrt
  assert.ok(Number.isNaN(R.reading('po4', '250', s).stored));
  assert.ok(Number.isNaN(R.reading('sal', '35', s).stored));
  assert.equal(R.reading('po4', '0,055', DEFAULTS).stored, 0.055);
  assert.equal(R.reading('po4', '20', { ...s, refs: { po4: [0.05, 0.1] } }).stored, 0.1226);
  assert.deepEqual(cleanSettings({ meters: { po4: 'hi736', ca: 'x', no3: 'falsch' } }).meters, { po4: 'hi736' });
});

test('Werte: Jeder steht in genau einer Gruppe', () => {
  const flat = (g) => g.flatMap(([, keys]) => keys).toSorted();
  assert.deepEqual(flat(R.EXTRA_GROUPS), R.EXTRA_KEYS.toSorted());
  assert.deepEqual(flat(I.GROUPS), I.KEYS.toSorted());
  for (const k of R.EXTRA_KEYS) if (I.ELEMENTS[k] && k !== 'si') assert.equal(I.ELEMENTS[k].unit, R.EXTRA[k].unit, k);
});

test('Empfohlener Bereich gilt auch für KH und Calcium und lässt sich ändern', () => {
  const s = cleanSettings({ ranges: { kh: [7, 8] } });
  assert.deepEqual(s.ranges, { kh: [7, 8] });
  assert.equal(R.rating('kh', 8.5, s), 1);
  assert.equal(R.rating('ca', 350, s), -1);
  assert.equal(R.rating('ca', 420, s), 0);
});

test('Skala: Bereich in der Mitte, Ausreißer bleiben am Rand', () => {
  const s = cleanSettings({});
  const g = R.gauge('mg', 1325, s);
  assert.ok(Math.abs(g.at - 50) < 1e-9 && g.from < g.at && g.at < g.to);
  assert.deepEqual(g.zones.map(([, , l]) => l), [2, 1, 0, 1, 2]);
  assert.deepEqual([1325, 1240, 1450, 1100, 1600].map((v) => R.level('mg', v, s)), [0, 1, 1, 2, 2]);
  assert.equal(R.level('po4', 0, s), 1);
  assert.equal(R.gauge('mg', 5000, s).at, 100);
  assert.equal(R.gauge('mg', 500, s).at, 0);
  assert.equal(R.gauge('no2', 0, s).from, 0); // Bereich ab null beginnt am linken Rand
});
