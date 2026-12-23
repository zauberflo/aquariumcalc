import test from 'node:test';
import assert from 'node:assert/strict';
import { growthPair, home, limit, span, zoomAt } from '../docs/js/viewer.js';
import { takenOn } from '../docs/js/exif.js';
import { withoutOverlap } from '../docs/js/legacy.js';
import { consumption } from '../docs/js/calc.js';
import { mergeEntries, DEFAULTS } from '../docs/js/store.js';

test('Fotos: Abstand und Paar für den Vergleich', () => {
  assert.equal(span('2026-01-01', '2026-01-01'), 'am selben Tag');
  assert.equal(span('2026-01-01', '2026-01-02'), '1 Tag');
  assert.equal(span('2026-01-01', '2026-02-20'), '50 Tage');
  assert.equal(span('2026-01-14', '2026-06-14'), '5 Monate');
  assert.equal(span('2024-01-01', '2026-02-01'), '2 Jahre und 1 Monat');
  const list = [{ date: '2026-03-01' }, { date: '2026-02-01' }, { date: '2026-01-01' }];
  assert.deepEqual(growthPair(list), [list[2], list[0]]);
  assert.equal(growthPair(list.slice(0, 1)), null);
  assert.equal(growthPair([list[0], { ...list[0] }]), null);
  assert.equal(growthPair([]), null);
});

test('Fotos: Zoom hält den Punkt unter dem Finger und bleibt in der Fläche', () => {
  const t = zoomAt(home(), 2, 0.25, -0.1);
  assert.deepEqual([t.s, t.x, t.y], [2, -0.25, 0.1]);
  assert.equal(zoomAt(home(), 100, 0, 0).s, 8);
  assert.equal(zoomAt(t, 0.01, 0, 0).s, 1);
  assert.deepEqual(limit({ s: 2, x: 3, y: -3 }), { s: 2, x: 0.5, y: -0.5 });
  assert.deepEqual(limit({ s: 1, x: 0.2, y: 0 }), { s: 1, x: 0, y: 0 });
  assert.equal(limit({ s: 1, x: 0.2, y: 0 }, 0.5).x, 0.2);
});

/** Kleinstes JPEG mit Aufnahmedatum. */
function jpeg(date, little) {
  const v = new DataView(new ArrayBuffer(120));
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 100); v.setUint32(6, 0x45786966);
  const b = 12;
  const u16 = (o, n) => v.setUint16(b + o, n, little);
  const u32 = (o, n) => v.setUint32(b + o, n, little);
  v.setUint16(b, little ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8);
  u16(8, 1); u16(10, 0x8769); u16(12, 4); u32(14, 1); u32(18, 26);
  u16(26, 1); u16(28, 0x9003); u16(30, 2); u32(32, 20); u32(36, 44);
  [...date].forEach((c, i) => v.setUint8(b + 44 + i, c.charCodeAt(0)));
  return v.buffer;
}
test('Fotos: Aufnahmetag aus dem Bild', () => {
  assert.equal(takenOn(jpeg('2026:04:21 21:15:00', true)), '2026-04-21');
  assert.equal(takenOn(jpeg('2026:04:21 21:15:00', false)), '2026-04-21');
  assert.equal(takenOn(jpeg('0000:00:00 00:00:00', true)), '');
  assert.equal(takenOn(jpeg('2026:04:21', true).slice(0, 60)), '');
  assert.equal(takenOn(new ArrayBuffer(0)), '');
  assert.equal(takenOn(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer), '');
});

test('Übernahme: doppelte KH- und Calciumwerte ändern den Verbrauch nicht', () => {
  const m = (param, date, value, updatedAt = 1) => ({ id: `m:${param}:${date}`, type: 'm', param, date, value, updatedAt });
  const mine = [m('kh', '2026-11-01', 7.4, 5), m('kh', '2026-12-06', 7.5, 5), m('kh', '2026-12-13', 7.3, 5),
    { id: 'd:both:2026-11-01', type: 'd', param: 'both', date: '2026-11-01', value: 12, updatedAt: 5 }];
  const other = [m('kh', '2026-01-01', 8), m('kh', '2026-11-02', 7.4), m('kh', '2026-11-20', 7.6), m('kh', '2026-12-09', 7.9),
    m('kh', '2026-12-13', 9), m('kh', '2026-12-14', 7.3), m('po4', '2026-12-14', 0.1)];
  const r = withoutOverlap(mine, other);
  assert.deepEqual(r.entries.map((e) => e.id), ['m:kh:2026-01-01', 'm:kh:2026-11-20', 'm:kh:2026-12-13', 'm:po4:2026-12-14']);
  assert.equal(r.skipped, 3);
  const all = mergeEntries(mine, r.entries);
  assert.deepEqual(consumption(all, 'kh', DEFAULTS), consumption(mine, 'kh', DEFAULTS));
  assert.deepEqual(withoutOverlap(all, other).skipped, 3); // zweites Einlesen ändert nichts

  const none = withoutOverlap([], other);
  assert.deepEqual(none.entries.map((e) => e.param), ['po4']);
  assert.deepEqual(none.waiting, ['kh']);
});
