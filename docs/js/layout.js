// Reihenfolge und Sichtbarkeit der Abschnitte je Seite. Gespeichert wird in den Einstellungen des Aquariums als
// {Seite: ['values', '-due', …]}, ein Minus davor heißt ausgeblendet. Ohne Eintrag gilt die Vorgabe hier.
import { EXTRA_GROUPS } from './reef.js';

export const SECTIONS = {
  today: ['due', 'hero', 'values', 'details'],
  charts: ['kh', 'ca', ...EXTRA_GROUPS.flatMap(([, keys]) => keys)], // Verlauf, Reiter „Werte“
  animals: ['animals', 'growth', 'photos'], // Becken, Reiter „Tiere“
  tech: ['gadgets', 'lights'], // Becken, Reiter „Technik“
};
const keyOf = (x) => x.replace(/^-/, '');

/** Prüft fremde Angaben. Unbekanntes und Doppeltes fällt weg, ebenso Seiten, die der Vorgabe entsprechen. */
export function cleanLayout(raw) {
  const out = {};
  for (const [page, all] of Object.entries(SECTIONS)) {
    if (!Array.isArray(raw?.[page])) continue;
    const seen = new Set();
    const list = raw[page].filter((x) => typeof x === 'string' && all.includes(keyOf(x)) && !seen.has(keyOf(x)) && seen.add(keyOf(x)));
    if (list.length && arrange(page, { [page]: list }).some((x, i) => !x.on || x.key !== all[i])) out[page] = list;
  }
  return out;
}

/** Alle Abschnitte einer Seite als [{key, on}]. Was erst später dazukam, steht hinter seinem Vorgänger aus der Vorgabe. */
export function arrange(page, layout) {
  const all = SECTIONS[page];
  const list = (layout?.[page] ?? all).map((x) => ({ key: keyOf(x), on: x[0] !== '-' }));
  all.forEach((key, i) => {
    if (!list.some((x) => x.key === key)) list.splice(list.findIndex((x) => x.key === all[i - 1]) + 1, 0, { key, on: true });
  });
  return list;
}

/** Übernimmt die neue Reihenfolge `rows`; Abschnitte, die darin fehlen, behalten ihren Platz. */
export function reorder(page, layout, rows) {
  const queue = [...rows];
  return arrange(page, layout).map((x) => (rows.some((r) => r.key === x.key) ? queue.shift() : x)).map((x) => (x.on ? '' : '-') + x.key);
}
