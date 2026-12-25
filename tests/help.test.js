import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EN } from '../docs/js/en.js';
import { HELP_EN } from '../docs/js/help.en.js';
import { TOPICS, pieces, topic } from '../docs/js/help.js';

const app = readFileSync(new URL('../docs/js/app.js', import.meta.url), 'utf8');
const items = TOPICS.flatMap((g) => g.items);
const texts = items.flatMap((x) => [...x.steps, ...(x.note ? [x.note] : [])]);
const labels = (text) => pieces(text).filter((p) => p.label).map((p) => p.label.slice(1, -1));

test('Text zerlegen', () => {
  assert.deepEqual(pieces('Tippe auf „Speichern“ {plus}.'), [{ text: 'Tippe auf ' }, { label: '„Speichern“' }, { text: ' ' }, { icon: 'plus' }, { text: '.' }]);
  assert.deepEqual(pieces('Tap “Save”.'), [{ text: 'Tap ' }, { label: '“Save”' }, { text: '.' }]);
});

test('Die Hilfe nennt nur Beschriftungen, die es in der App gibt', () => {
  // Vom Betriebssystem, von Laboren oder in beiden Sprachen gleich
  const other = ['Teilen', 'Zum Home-Bildschirm', 'App installieren', 'Zum Startbildschirm hinzufügen', 'ICP'];
  const otherEn = ['Share', 'Add to Home Screen', 'Install app', 'Add to Home screen', 'ICP'];
  const own = Object.keys(EN).filter((k) => !Object.hasOwn(HELP_EN, k));
  const ownEn = new Set(own.map((k) => EN[k]).concat(otherEn));
  const ownDe = new Set(own.concat(other));
  for (const text of texts) {
    assert.deepEqual(labels(text).filter((l) => !ownDe.has(l)), [], text);
    assert.deepEqual(labels(EN[text]).filter((l) => !ownEn.has(l)), [], EN[text]);
    // Dieselben Knöpfe, auch wenn die Reihenfolge im Satz anders ist
    const translated = labels(text).map((l) => EN[l] ?? otherEn[other.indexOf(l)]).sort();
    assert.deepEqual(labels(EN[text]).sort(), translated, text);
    const icons = (s) => pieces(s).filter((p) => p.icon).map((p) => p.icon);
    assert.deepEqual(icons(EN[text]), icons(text));
    assert.ok(icons(text).every((i) => ['plus', 'setup'].includes(i)), text);
  }
});

test('Themen sind eindeutig, und jeder Knopf führt zu einer Aktion', () => {
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  assert.equal(topic('messen').key, 'messen');
  for (const { key, go } of items) {
    if (!go) continue;
    assert.match(app, new RegExp(`^  ${go[1].act}[:(]`, 'm'), key);
    if (go[1].to) assert.match(app, new RegExp(`^  ${go[1].to}(\\(|:)`, 'm'), key);
  }
});
