import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EN } from '../docs/js/en.js';
import { pickLang, t } from '../docs/js/i18n.js';
import { ELEMENTS } from '../docs/js/icp.js';
import { SPECIES } from '../docs/js/species.js';

const dir = new URL('../docs/js/', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8');
const files = readdirSync(dir).filter((f) => f.endsWith('.js') && !['en.js', 'help.en.js', 'species.en.js'].includes(f));

/** Alle Vorlagen t`…` im Code als Schlüssel, auch verschachtelte. */
function keysIn(code) {
  const found = [];
  const template = (i) => { // i steht hinter dem öffnenden `
    let key = '', n = 0;
    while (code[i] !== '`') {
      if (code.startsWith('${', i)) { i = expression(i + 2); key += `{${n++}}`; } else key += code[i++];
    }
    return [key, i + 1];
  };
  const expression = (i) => {
    let depth = 0;
    for (;;) {
      if (code[i] === '`') { i = tagged(i); continue; }
      if (code[i] === "'") { i++; while (code[i] !== "'") i += code[i] === '\\' ? 2 : 1; }
      if (code[i] === '{') depth++;
      if (code[i] === '}' && depth-- === 0) return i + 1;
      i++;
    }
  };
  const tagged = (i) => {
    const own = /(^|[^\p{L}\w$.])t$/u.test(code.slice(Math.max(0, i - 2), i));
    const [key, end] = template(i + 1);
    if (own) found.push(key);
    return end;
  };
  for (const m of code.matchAll(/(?<![\p{L}\w$.])t`/gu)) tagged(m.index + 1);
  return found;
}
const used = new Set(files.flatMap((f) => keysIn(read(f).replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, ''))));
// Texte aus Tabellen, die über tr() laufen. Hier ist die Sprache Deutsch, also stehen dort die Schlüssel.
for (const e of Object.values(ELEMENTS)) used.add(e.name);
for (const s of SPECIES) for (const x of [s.name, s.text, s.kind, s.light, s.flow, s.only]) if (x) used.add(x);

test('Jeder Text hat eine englische Fassung, und keine ist überflüssig', () => {
  assert.ok(used.size > 500);
  assert.deepEqual([...used].filter((k) => !Object.hasOwn(EN, k)), []);
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k)), []);
});

test('Englische Texte setzen dieselben Werte ein und enthalten kein Deutsch', () => {
  const holes = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();
  for (const [de, en] of Object.entries(EN)) {
    assert.equal(holes(en), holes(de), de);
    assert.doesNotMatch(en, /[äöüß„"]/i, en);
  }
});

test('Außerhalb von t`…` steht kein deutscher Text mit Umlaut', () => {
  for (const f of files.filter((x) => !['icp.js', 'legacy.js', 'photos.js', 'species.js', 'i18n.js', 'webpush.js'].includes(x))) {
    let code = read(f).replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '').replace(/(^|\s)\/\/ .*$/gm, '').replace(/\/\*.*?\*\//g, '');
    for (let last; last !== code;) { last = code; code = code.replace(/(?<![\p{L}\w$.])t`(?:[^`$]|\$(?!\{)|\$\{[^`{}]*\})*`/gu, 'X'); }
    assert.deepEqual(code.split('\n').filter((l) => /[äöüß„]/i.test(l)), [], f);
  }
});

test('Sprache wählen', () => {
  assert.equal(pickLang(['de-AT', 'en']), 'de');
  assert.equal(pickLang(['fr-FR', 'de-CH']), 'de');
  assert.equal(pickLang(['fr-FR']), 'en');
  assert.equal(pickLang(['de'], 'en'), 'en');
  assert.equal(pickLang(['de'], 'constructor'), 'de');
});

test('Werte einsetzen', () => {
  const x = '{0} $& {1}';
  assert.equal(t`vor ${x} Tagen`, `vor ${x} Tagen`);
});

test('Alle Dateien der App stehen in der Offline-Liste', () => {
  const sw = readFileSync(new URL('../docs/sw.js', import.meta.url), 'utf8');
  for (const f of files.concat('en.js', 'help.en.js', 'species.en.js')) if (f !== 'demo-photos.js') assert.ok(sw.includes(`'${f.slice(0, -3)}'`), f);
});
