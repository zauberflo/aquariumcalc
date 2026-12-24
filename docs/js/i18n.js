// Sprachen. Der deutsche Text im Code ist zugleich der Schlüssel zur Übersetzung in en.js.
import { EN } from './en.js';

let stored = null;
try { stored = localStorage.getItem('aquacalc.lang'); } catch { /* ohne Speicher gilt Deutsch */ }
export const lang = stored === 'en' ? 'en' : 'de';
export function t(strings, ...values) {
  const text = strings.reduce((out, part, i) => `${out}{${i - 1}}${part}`);
  return (lang === 'en' ? EN[text] ?? text : text).replace(/\{(\d+)\}/g, (_, i) => String(values[i] ?? ''));
}
