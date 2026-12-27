// Dosiersysteme zur Auswahl. Bedarf nach Angabe der Hersteller (Stand Dezember 2026):
//   kh = ml für +1 dKH, ca und mg = ml für +10 mg/l, jeweils je 100 Liter
// Fehlt ein Wert, nennt ihn der Hersteller nicht öffentlich, und der Nutzer trägt ihn ein.
import { SALTS } from './reef.js';
import { t } from './i18n.js';

export const SYSTEM_NAMES = {
  duo: t`KH und Calcium in gleicher Menge`,
  separate: t`Jede Lösung mit eigener Menge`,
  single: t`Eine Lösung für KH und Calcium`,
  none: t`Keine Dosierpumpe`,
};
export const BASE_NAMES = { '': t`Nichts`, reactor: t`Kalkreaktor`, kalk: t`Kalkwasser` };

export const PRESETS = [
  // oceamo.com/duo: 10 ml = 1 dKH, 1:1 üblich, Abweichung erlaubt. Calcium: bisheriger Wert der App, entspricht 7 mg/l je dKH.
  { id: 'oceamo', name: 'Oceamo Duo', system: 'duo', khBrand: 'Oceamo Duo KH', caBrand: 'Oceamo Duo Ca', kh: 10, ca: 14.2 },
  // faunamarin.de, Anleitung Balling Light: je 10 ml +0,5 dKH, +11 mg/l Ca, +5 mg/l Mg
  { id: 'balling-light', name: 'Fauna Marin Balling Light', system: 'separate', khBrand: 'Balling Light KH', caBrand: 'Balling Light Ca', mgBrand: 'Balling Light Mg', kh: 20, ca: 9.1, mg: 20,
    note: t`Gilt für 100 g Carbonat-Mix, 400 g Calcium-Mix und 400 g Magnesium-Mix je Liter.` },
  // arka-biotech.de, Anleitung BASICs: 35 ml +1 dKH, 10 ml +10 mg/l Ca, 10 ml +5 mg/l Mg
  { id: 'arka-basic', name: 'ARKA Basic 1, 2, 3', system: 'separate', khBrand: 'ARKA Basic 3 (KH)', caBrand: 'ARKA Basic 1 (Ca)', mgBrand: 'ARKA Basic 2 (Mg)', kh: 35, ca: 10, mg: 20,
    note: t`Gilt für 367 g Basic 1, 419 g Basic 2 und 85 g Basic 3, jeweils mit Osmosewasser auf 1 Liter aufgefüllt. Basic 1 und Basic 3 laut Hersteller immer zeitlich versetzt dosieren.` },
  // tropic-marin.com: je 30 ml auf 35 Liter +2,2 dKH und +15 mg/l Ca, Teile A, B und C gleich
  { id: 'tm-balling', name: 'Tropic Marin Original Balling', system: 'duo', khBrand: 'Balling B (KH)', caBrand: 'Balling A (Ca)', kh: 39, ca: 57.1,
    note: t`Teil C bekommt dieselbe Menge wie A und B.` },
  // Angaben zum Inhalt: 5600 dKH und 40 g Ca je Liter; Hersteller: höchstens 25 ml je 100 Liter und Tag
  { id: 'all-for-reef', name: 'Tropic Marin All-For-Reef', system: 'single', khBrand: 'All-For-Reef', kh: 17.9, ca: 25,
    note: t`Laut Hersteller höchstens 25 ml je 100 Liter und Tag. KH steigt verzögert, weil Bakterien die Lösung erst umsetzen.` },
  // ATI, Tabelle zum Tagesverbrauch: 7 ml je dKH, 1 ml je mg/l Ca
  { id: 'ati', name: 'ATI Essentials Mixed Reef', system: 'duo', khBrand: 'ATI Essentials 1 (KH)', caBrand: 'ATI Essentials 2 (Ca)', kh: 7, ca: 10 },
  // aquaforest.eu: je 25 ml +0,65 dKH und +4,5 mg/l Ca, alle drei gleich
  { id: 'af-component', name: 'Aquaforest Component 1+2+3+', system: 'duo', khBrand: 'Component 2+ (KH)', caBrand: 'Component 1+ (Ca)', kh: 38.5, ca: 55.6,
    note: t`Component 3+ bekommt dieselbe Menge wie 1+ und 2+.` },
  // redseafish.com, Handbuch Foundation: 1 ml = 0,012 meq/l, 2 mg/l Ca, 1 mg/l Mg
  { id: 'red-sea', name: 'Red Sea Foundation A, B, C', system: 'separate', khBrand: 'Foundation B (KH)', caBrand: 'Foundation A (Ca)', mgBrand: 'Foundation C (Mg)', kh: 29.8, ca: 5, mg: 10 },
  { id: 'core7', name: 'Triton Core7 Base Elements', system: 'duo', khBrand: 'Core7 3A + 3B (KH)', caBrand: 'Core7 1 + 2 (Ca)',
    note: t`Alle Teile bekommen dieselbe Menge. Triton nennt keinen Bedarf je dKH, bitte selbst eintragen.` },
  { id: 'own-separate', name: t`Andere Lösungen, einzeln dosiert`, system: 'separate', own: true },
  { id: 'own-duo', name: t`Andere Lösungen, gleiche Menge`, system: 'duo', own: true },
  { id: 'own-single', name: t`Andere Komplettlösung`, system: 'single', own: true },
  { id: 'none', name: t`Nur Kalkreaktor oder Kalkwasser`, system: 'none', base: 'reactor' },
];

/** Bedarf je 100 Liter für eine selbst angesetzte Lösung aus reinem Salz: für +1 dKH bzw. +10 mg/l. */
export function factorFor(param, gramsPerLiter) {
  const grams = SALTS[param][0].perLiter * 100 * (param === 'kh' ? 1 : 10);
  return (grams / gramsPerLiter) * 1000;
}
