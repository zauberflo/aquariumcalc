import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTIONS, arrange, cleanLayout, reorder } from '../docs/js/layout.js';
import { cleanSettings } from '../docs/js/store.js';

const show = (list) => list.map((x) => (x.on ? '' : '-') + x.key);

test('Ohne Angabe gilt die Vorgabe', () => {
  for (const page of Object.keys(SECTIONS)) assert.deepEqual(show(arrange(page, {})), SECTIONS[page]);
  assert.deepEqual(cleanSettings({}).layout, {});
});

test('Eigene Reihenfolge, Neues rückt hinter seinen Vorgänger', () => {
  assert.deepEqual(show(arrange('today', { today: ['values', '-hero', 'due'] })), ['values', 'details', '-hero', 'due']);
  assert.deepEqual(show(arrange('today', { today: ['details', 'values'] })), ['due', 'hero', 'details', 'values']);
});

test('Fremde Angaben prüfen', () => {
  assert.deepEqual(cleanLayout({ today: ['values', 'values', '-values', 'x', 3, null, '-due'], nix: ['a'], tech: 'lights' }), { today: ['values', '-due'] });
  assert.deepEqual(cleanLayout({ today: SECTIONS.today }), {}); // entspricht der Vorgabe
  for (const bad of [null, undefined, 5, 'x', [], { today: [] }]) assert.deepEqual(cleanLayout(bad), {});
  const s = cleanSettings({ layout: { tech: ['lights', '-gadgets'] } });
  assert.deepEqual(cleanSettings(JSON.parse(JSON.stringify(s))).layout, { tech: ['lights', '-gadgets'] });
});

test('Nicht gezeigte Abschnitte behalten beim Sortieren ihren Platz', () => {
  const next = reorder('today', { today: ['due', '-hero', 'values', 'details'] }, [{ key: 'details', on: true }, { key: 'due', on: false }]);
  assert.deepEqual(next, ['details', '-hero', 'values', '-due']);
});
