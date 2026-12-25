import test from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENTS, asMeasurements, parseReport, rate } from '../docs/js/icp.js';
import { SPECIES, matchSpecies, searchSpecies, speciesById, speciesWarnings } from '../docs/js/species.js';
import { DEFAULTS, cleanEntry } from '../docs/js/store.js';

const opt = { today: '2026-12-23' };

test('ICP: Zeilen mit Kürzel, Einheit, Wert und Bereich', () => {
  const r = parseReport(`Fauna Marin Reef ICP\nEingang 05.12.2026 Probenentnahme 01.12.2026
Parameter Einheit gemessen Referenzbereich
Chlorid Cl mg/L 19574 18700 - 19500 - 20300 19374
Magnesium Mg mg/L 1388 1200 - 1350 - 1450
Jod I mg/L 0.04 0,055 - 0,065 - 0,080
Phosphor P mg/L 0.013 < 0,06
Li µg/L 197 180 - 350   Zn µg/L 8.62 3,00 - 8,00
Fe µg/L n.n. 0,05 - 2,50
Kupfer (Cu) µg/L <0,5 2 - 6
Osmosewasser
Kupfer (Cu) µg/L 12`, opt);
  assert.equal(r.lab, 'Fauna Marin');
  assert.equal(r.date, '2026-12-01');
  assert.deepEqual(r.values, { cl: 19574, mg: 1388, i: 40, p: 13, li: 197, zn: 8.62, fe: 0, cu: 0 });
});

test('ICP: Sollwert vor Messwert, Tausenderpunkt, Zeilenumbrüche', () => {
  const r = parseReport('Element Sollwert Messwert\nMagnesium 1.250 - 1.400 mg/l 1.388 mg/l\nKalium 380 - 420 mg/l 401,5 mg/l', opt);
  assert.deepEqual(r.values, { mg: 1388, k: 401.5 });
  assert.deepEqual(parseReport('Barium\n17,8\nµg/l\nBor\n4,6\nmg/l', opt).values, { b: 4.6, ba: 17.8 });
});

test('ICP: CSV zeilenweise und mit Elementen als Spalten', () => {
  assert.deepEqual(parseReport('Element,Symbol,Value,Unit\nCalcium,Ca,421.5,mg/l\nNickel,Ni,3.2,µg/l', { ...opt, csv: true }).values, { ca: 421.5, ni: 3.2 });
  const wide = parseReport('Date;Ca;Mg;K;Sr;B;Li;Ba\n2026-01-01;400;1300;390;7;4;170;9\n2026-11-02;420;1310;395;8;4,5;180;10', { ...opt, csv: true });
  assert.deepEqual(wide.values, { ca: 420, mg: 1310, k: 395, sr: 8, b: 4.5, li: 180, ba: 10 });
});

// Aufbau wie im PDF von Fauna Marin, Werte erfunden
test('ICP: Einheit in der Überschrift, gestellte Ziffern, „nicht gemessen“ und Dosiertabelle', () => {
  const r = parseReport(`Entnahmedatum: 03.11.2026\nProbeneingang: 09.11.2026
MAKROELEMENTE UND HALOGENE in mg/Liter
gemessen Referenzbereich
-
Sulfat SO 4 2 2345 2550 - 2700 - 2850
Iod (Gesamtiod, ICP-OES) I 0,071 0,055 - 0,065 - 0,080
MAKRONÄHRSTOFFE in mg/Liter
gemessen Referenzbereich
Phosphor (ICP-OES) P 0,021 0,006 - max. 0,060
Gesamtphosphat (berechnet) PO 4 3 - tot. 0,064 0,02 - 0,18
Silicium Si 0,15 0,1 - 0,2
Silikat (berechnet) SiO 2 0,32 0,2 - 0,4
Dynamic Elements in μg/Liter
gemessen Referenzbereich
Zink Zn 0,9 3 - 5,5 - 8
Vanadium V nicht gemessen
Zirkonium Zr 1,2 n.n. - 2,2
Rubidium Rb nicht gemessen
Thallium Tl nicht gemessen
Messwerte
Uran U nicht gemessen
2 / 3
ORGANIKFAKTOREN
NPOC (mg/l) C nicht gemessen
TRACE V 6,0 ml 3 Tage 2,0 ml/Tag 3`, opt);
  assert.equal(r.date, '2026-11-03');
  assert.deepEqual(r.values, { so4: 2345, i: 71, p: 21, po4: 0.064, si: 150, zn: 0.9, zr: 1.2 });
});

test('ICP: Formeln neben dem Namen zählen nicht als Wert', () => {
  assert.deepEqual(parseReport('Sulfat SO42- 2600 mg/l\nPhosphat PO₄ 0,05 mg/l\nNitrat NO3 mg/l 4,2\nNitrit NO 2 - 0,01 mg/l', opt).values,
    { so4: 2600, po4: 0.05, no3: 4.2, no2: 0.01 });
});

test('ICP: Fließtext ergibt keine Werte', () => {
  assert.deepEqual(parseReport('I think As we said, Calcium is important. Bor und Jod auch.', opt).values, {});
});

test('ICP: Bewertung, Übernahme und Speichern', () => {
  assert.equal(rate('cu', 5, DEFAULTS), 0);
  assert.equal(rate('cu', 13, DEFAULTS), 2);
  assert.equal(rate('mg', 1200, DEFAULTS), -1);
  const list = asMeasurements({ ca: 420, kh: 7, mg: 1300, si: 150, k: 400 }, '2026-12-01', [{ type: 'm', param: 'k', date: '2026-12-01' }]);
  assert.deepEqual(list.map((e) => [e.param, e.value]), [['mg', 1300], ['si', 0.320895]]);
  const e = cleanEntry({ id: 'i:1', type: 'i', param: 'doc', date: '2026-12-01', value: 2, data: { lab: 'X', values: { ca: 420, boese: 1, mg: 'x' } } });
  assert.deepEqual(e.data, { lab: 'X', values: { ca: 420 } });
  for (const el of Object.values(ELEMENTS)) assert.ok(el.range[0] < el.range[1]);
});

test('Artenkatalog: eindeutig, Suche und Hinweise', () => {
  assert.equal(new Set(SPECIES.map((s) => s.id)).size, SPECIES.length);
  assert.equal(matchSpecies('zebrasoma FLAVESCENS').de, 'Gelber Segelflossendoktor');
  assert.ok(searchSpecies('weissband').length === 1);
  const animals = [{ id: 'a:1', value: 1, data: { art: 'zebrasoma-scopas', group: 'fish' } }, { id: 'a:2', value: 1, data: { art: '', group: 'coral' } }];
  const w = speciesWarnings(speciesById('zebrasoma-flavescens'), { volume: 572, animals });
  assert.equal(w.length, 2);
  assert.match(w[0], /572 Liter.*1000 Liter/);
  assert.equal(speciesWarnings(speciesById('zebrasoma-scopas'), { volume: 6000, animals, self: 'a:1' }).length, 0);
});
