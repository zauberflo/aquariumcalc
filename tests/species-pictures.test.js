import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { SPECIES } from '../docs/js/species.js';
import { LICENSES, PICTURES } from '../docs/js/species-pictures.js';

test('Jede Art hat ein Bild, und jedes nennt Urheber, Lizenz und Quelle', () => {
  const files = readdirSync(new URL('../docs/species/', import.meta.url)).map((f) => f.replace(/\.webp$/, '')).sort();
  assert.deepEqual(files, Object.keys(PICTURES).sort());
  assert.deepEqual(files, SPECIES.map((s) => s.id).sort());
  for (const [id, [by, license, photo]] of Object.entries(PICTURES)) {
    assert.ok(by && Object.hasOwn(LICENSES, license) && Number.isInteger(photo), id);
  }
});
