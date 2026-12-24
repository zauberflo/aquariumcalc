// Sprachen. Der deutsche Text im Code ist zugleich der Schlüssel zur Übersetzung:
// t`Noch ${x} Tage` sucht in en.js nach „Noch {0} Tage“. Fehlt dort etwas, erscheint der deutsche Text;
// `npm test` findet solche Lücken. t maskiert nichts, fremde Werte also weiterhin mit esc() einsetzen.
// Ein Wechsel lädt die Seite neu, deshalb dürfen auch Konstanten auf Modulebene t`…` verwenden.
import { EN } from './en.js';

const KEY = 'aquacalc.lang';
export const LANGS = { de: 'Deutsch', en: 'English' };
const LOCALE = { de: 'de-AT', en: 'en-GB' };

/** Ohne eigene Wahl gilt die erste Sprache des Geräts, die AquaCalc kann, sonst Englisch. */
export const pickLang = (wanted, chosen) => (Object.hasOwn(LANGS, chosen ?? '') ? chosen
  : wanted.map((l) => l.slice(0, 2).toLowerCase()).find((l) => Object.hasOwn(LANGS, l)) ?? 'en');

const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const lang = typeof document === 'undefined' ? 'de' : pickLang(navigator.languages ?? [navigator.language], stored());
export const locale = LOCALE[lang];

/** Merkt sich die Wahl; sie gilt nach dem Neuladen. Wirft, wenn der Speicher voll oder gesperrt ist. */
export const saveLang = (next) => localStorage.setItem(KEY, next);

/** Übersetzt einen Text, der nicht als Vorlage im Code steht. */
export const tr = (text) => (lang === 'en' && Object.hasOwn(EN, text) ? EN[text] : text);
export function t(strings, ...values) {
  const text = tr(strings.reduce((out, part, i) => `${out}{${i - 1}}${part}`));
  return text.replace(/\{(\d+)\}/g, (_, i) => values[i]);
}
