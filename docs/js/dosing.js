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

/**
 * Wirkung der Dosierung auf die Salinität (Rechnung: saltRise in calc.js).
 *   full = steigt, weil neben Kochsalz auch die übrigen Meersalze mitdosiert werden
 *   nacl = steigt, weil vom Dosieren Kochsalz übrig bleibt
 *   none = Formiat oder Acetat, es bleibt kaum Salz übrig
 * 'full' steht nur bei Systemen, die das Ionenverhältnis erhalten sollen, sonst 'nacl' als Mindestwert.
 */
export const SALT_NAMES = { nacl: t`Steigt durch Kochsalz`, full: t`Steigt, übrige Meersalze werden mitdosiert`, none: t`Steigt praktisch nicht` };

// Nach Herstellern sortiert
export const PRESETS = [
  // shop-meeresaquaristik.de, Produktangaben: KH 80 g/l, 37,5 ml +1 dKH; Ca 3,67 g +10 mg/l je 100 Liter; Mg 2 kg auf 5 l, 10 ml +5 mg/l
  { id: 'aqua-biotica', name: 'aqua biotica KH, CA, MG Spezialsalz', system: 'separate', salt: 'nacl', khBrand: 'aqua biotica KH', caBrand: 'aqua biotica CA', mgBrand: 'aqua biotica MG', kh: 37.5, ca: 9.2, mg: 20,
    note: t`Gilt für 80 g KH-Salz, 400 g CA-Salz und 400 g MG-Salz, jeweils mit Osmosewasser auf 1 Liter aufgefüllt. Für das CA-Salz nennt der Hersteller keine Menge je Liter, die 400 g sind ein üblicher Ansatz.` },
  // aquaforest.eu: je 25 ml +0,65 dKH und +4,5 mg/l Ca, alle drei gleich
  { id: 'af-component', name: 'Aquaforest Component 1+2+3+', system: 'duo', salt: 'full', khBrand: 'Component 2+ (KH)', caBrand: 'Component 1+ (Ca)', kh: 38.5, ca: 55.6,
    note: t`Component 3+ bekommt dieselbe Menge wie 1+ und 2+.` },
  // aquaforestlab.com, Components Pro: je 25 ml +1,3 dKH und +9 mg/l Ca, alle drei gleich
  { id: 'af-pro', name: 'Aquaforest Components Pro', system: 'duo', salt: 'full', khBrand: 'Component Pro 2 (KH)', caBrand: 'Component Pro 1 (Ca)', kh: 19.2, ca: 27.8,
    note: t`Component Pro 3 bekommt dieselbe Menge wie 1 und 2.` },
  // aquaforest.eu: 5 ml +2 mg/l Ca, höchstens 25 ml je 100 Liter und Tag. KH nennt der Hersteller nicht, hier aus Calcium berechnet (1 dKH je 7,16 mg/l).
  { id: 'af-3in1', name: 'Aquaforest Component 3in1', system: 'single', salt: 'none', khBrand: 'Component 3in1', kh: 17.9, ca: 25,
    note: t`Laut Hersteller höchstens 25 ml je 100 Liter und Tag. Den Bedarf für KH hat AquaCalc aus der Angabe für Calcium berechnet. KH steigt verzögert, weil Bakterien die Lösung erst umsetzen.` },
  // Aquaforest, Produktangaben: je 10 ml +0,25 dKH, +15 mg/l Ca, +7,5 mg/l Mg
  { id: 'af-plus', name: 'Aquaforest KH, Ca, Mg Plus', system: 'separate', salt: 'nacl', khBrand: 'KH Plus', caBrand: 'Ca Plus', mgBrand: 'Mg Plus', kh: 40, ca: 6.7, mg: 13.3 },
  // arka-biotech.de, Anleitung BASICs: 35 ml +1 dKH, 10 ml +10 mg/l Ca, 10 ml +5 mg/l Mg
  { id: 'arka-basic', name: 'ARKA Basic 1, 2, 3', system: 'separate', salt: 'nacl', khBrand: 'ARKA Basic 3 (KH)', caBrand: 'ARKA Basic 1 (Ca)', mgBrand: 'ARKA Basic 2 (Mg)', kh: 35, ca: 10, mg: 20,
    note: t`Gilt für 367 g Basic 1, 419 g Basic 2 und 85 g Basic 3, jeweils mit Osmosewasser auf 1 Liter aufgefüllt. Basic 1 und Basic 3 laut Hersteller immer zeitlich versetzt dosieren.` },
  // ATI, Tabelle zum Tagesverbrauch: 7 ml je dKH, 1 ml je mg/l Ca
  { id: 'ati', name: 'ATI Essentials Mixed Reef', system: 'duo', salt: 'nacl', khBrand: 'ATI Essentials 1 (KH)', caBrand: 'ATI Essentials 2 (Ca)', kh: 7, ca: 10 },
  // ATI, Tabelle zum Tagesverbrauch: 10 ml je dKH, 1,4 ml je mg/l Ca
  { id: 'ati-sps', name: 'ATI Essentials SPS', system: 'duo', salt: 'nacl', khBrand: 'ATI Essentials SPS 1 (KH)', caBrand: 'ATI Essentials SPS 2 (Ca)', kh: 10, ca: 14 },
  // ATI, Angaben zum Inhalt: 14250 dKH und 100 g Ca je Liter
  { id: 'ati-pro', name: 'ATI Essentials pro', system: 'duo', salt: 'nacl', khBrand: 'ATI Essentials pro 1 (KH)', caBrand: 'ATI Essentials pro 2 (Ca)', kh: 7, ca: 10 },
  // Dupla, Anleitungen: 30 ml +1 dKH; 100 g Ca und 50 g Mg je Liter
  { id: 'dupla', name: 'Dupla Marin KH+, Calcium, Magnesium liquid', system: 'separate', salt: 'nacl', khBrand: 'Dupla KH+ liquid', caBrand: 'Dupla Calcium liquid', mgBrand: 'Dupla Magnesium liquid', kh: 30, ca: 10, mg: 20 },
  // faunamarin.de, Anleitung Balling Light: je 10 ml +0,5 dKH, +11 mg/l Ca, +5 mg/l Mg
  { id: 'balling-light', name: 'Fauna Marin Balling Light', system: 'separate', salt: 'nacl', khBrand: 'Balling Light KH', caBrand: 'Balling Light Ca', mgBrand: 'Balling Light Mg', kh: 20, ca: 9.1, mg: 20,
    note: t`Gilt für 100 g Carbonat-Mix, 400 g Calcium-Mix und 400 g Magnesium-Mix je Liter.` },
  // faunamarin.de: Start mit 5 ml je 100 Liter und Tag, Salinität steigt nicht; Gehalt nicht angegeben
  { id: 'ready2reef', name: 'Fauna Marin Ready2Reef', system: 'single', salt: 'none', khBrand: 'Ready2Reef',
    note: t`Fauna Marin nennt keinen Bedarf je dKH. Der Ready2Reef-Rechner auf lab.faunamarin.de zeigt ihn dir für +1 dKH in 100 Litern. Für +10 mg/l Calcium rechne etwa das 1,4-Fache.` },
  // modernreef.eu: je 10 ml der vier Teile +1 dKH (blau) bzw. +2 dKH (schwarz, 7.7x). Calcium nicht angegeben, aus KH berechnet.
  { id: 'rks', name: 'Modern Reef RKS', system: 'duo', salt: 'nacl', khBrand: 'RKS KH1 + KH2', caBrand: 'RKS CAL', kh: 10, ca: 14,
    note: t`KH1, KH2, CAL und MAG bekommen alle dieselbe Menge. Den Bedarf für Calcium hat AquaCalc aus KH berechnet, der Hersteller nennt ihn nicht.` },
  { id: 'rks-core', name: 'Modern Reef RKS 7.7x', system: 'duo', salt: 'nacl', khBrand: 'RKS 7.7x KH1 + KH2', caBrand: 'RKS 7.7x CAL', kh: 5, ca: 7,
    note: t`KH1, KH2, CAL und MAG bekommen alle dieselbe Menge. Den Bedarf für Calcium hat AquaCalc aus KH berechnet, der Hersteller nennt ihn nicht.` },
  // nyos.info: 10000 dKH und 72 g Ca je Liter, gleiche Mengen, fehlende Ionen werden mitdosiert
  { id: 'nyos', name: 'Nyos Ion-B', system: 'duo', salt: 'full', khBrand: 'Ion-B Alk/pH+', caBrand: 'Ion-B Ca/Mg+', kh: 10, ca: 13.9 },
  // oceamo.com/duo: 10 ml = 1 dKH, 1:1 üblich, Abweichung erlaubt. Calcium: bisheriger Wert der App, entspricht 7 mg/l je dKH.
  { id: 'oceamo', name: 'Oceamo Duo', system: 'duo', salt: 'full', khBrand: 'Oceamo Duo KH', caBrand: 'Oceamo Duo Ca', kh: 10, ca: 14.2 },
  // redseafish.com, Handbuch Foundation: 1 ml = 0,012 meq/l, 2 mg/l Ca, 1 mg/l Mg
  { id: 'red-sea', name: 'Red Sea Foundation A, B, C', system: 'separate', salt: 'nacl', khBrand: 'Foundation B (KH)', caBrand: 'Foundation A (Ca)', mgBrand: 'Foundation C (Mg)', kh: 29.8, ca: 5, mg: 10 },
  // redseafish.com, Handbuch Complete Reef Care: 1 ml = 1,4 mg/l Ca bzw. 0,1 dKH, Verhältnis der Teile 1 : 2 : 0,5 : 0,5
  { id: 'red-sea-4', name: 'Red Sea Complete Reef Care 4-Part', system: 'separate', salt: 'nacl', khBrand: 'Part 2 (KH)', caBrand: 'Part 1 (Ca + Mg)', kh: 10, ca: 7.1,
    note: t`Von Teil 2 brauchst du etwa doppelt so viel wie von Teil 1. Teil 3 und Teil 4 bekommen je die Hälfte von Teil 1.` },
  // Reef Factory, Produktangaben: je 10 ml +0,7 dKH, +20 mg/l Ca, +10 mg/l Mg
  { id: 'rf-minerals', name: 'Reef Factory Minerals', system: 'separate', salt: 'nacl', khBrand: 'Minerals KH Up', caBrand: 'Minerals Calcium', mgBrand: 'Minerals Magnesium', kh: 14.3, ca: 5, mg: 10 },
  // Reef Factory, Produktangaben: je 10 ml +0,57 dKH, +4 mg/l Ca, +0,34 mg/l Mg
  { id: 'rf-smart', name: 'Reef Factory Smart Components', system: 'separate', salt: 'nacl', khBrand: 'KH Smart Component', caBrand: 'Ca Smart Component', kh: 17.5, ca: 25,
    note: t`Die Mg-Komponente hebt Magnesium nur um 0,34 mg/l je 10 ml und 100 Liter. Dosiere sie nach deinem gemessenen Verbrauch, AquaCalc rechnet hier nur KH und Calcium.` },
  // Reef Zlements Z-Complete: 10000 dKH und 71 g Ca je Liter, 10 ml +1 dKH, erhält laut Hersteller das Ionenverhältnis
  { id: 'rz-complete', name: 'Reef Zlements Z-Complete', system: 'duo', salt: 'full', khBrand: 'Z-Complete 1 (KH)', caBrand: 'Z-Complete 2 (Ca)', kh: 10, ca: 14.1 },
  // Reef Zlements: je 10 ml +1 dKH, +20 mg/l Ca, +10 mg/l Mg
  { id: 'rz', name: 'Reef Zlements KH, Ca, Mg', system: 'separate', salt: 'nacl', khBrand: 'KH Buffer', caBrand: 'Reef Zlements Calcium', mgBrand: 'Reef Zlements Magnesium', kh: 10, ca: 5, mg: 10 },
  // royalnature-reef.com: je 1 ml +0,1 dKH, +2 mg/l Ca, +1 mg/l Mg
  { id: 'royal', name: 'Royal Nature KH, Calcium, Magnesium', system: 'separate', salt: 'nacl', khBrand: 'Royal KH Buffer', caBrand: 'Royal Calcium + Strontium', mgBrand: 'Royal Magnesium', kh: 10, ca: 5, mg: 10 },
  { id: 'core7', name: 'Triton Core7 Base Elements', system: 'duo', salt: 'full', khBrand: 'Core7 3A + 3B (KH)', caBrand: 'Core7 1 + 2 (Ca)',
    note: t`Alle Teile bekommen dieselbe Menge. Triton nennt keinen Bedarf je dKH, bitte selbst eintragen.` },
  // Angaben zum Inhalt: 5600 dKH und 40 g Ca je Liter; Hersteller: höchstens 25 ml je 100 Liter und Tag
  { id: 'all-for-reef', name: 'Tropic Marin All-For-Reef', system: 'single', salt: 'none', khBrand: 'All-For-Reef', kh: 17.9, ca: 25,
    note: t`Laut Hersteller höchstens 25 ml je 100 Liter und Tag. KH steigt verzögert, weil Bakterien die Lösung erst umsetzen.` },
  // Tropic Marin, Angaben zum Inhalt: 6000 dKH und 43 g Ca je Liter Lösung, höchstens 25 ml je 100 Liter und Tag
  { id: 'carbo-calcium', name: 'Tropic Marin Carbo-Calcium', system: 'single', salt: 'none', khBrand: 'Carbo-Calcium', kh: 16.7, ca: 23.3,
    note: t`Laut Hersteller höchstens 25 ml je 100 Liter und Tag. KH steigt verzögert, weil Bakterien die Lösung erst umsetzen.` },
  // tropic-marin.com: je 30 ml auf 35 Liter +2,2 dKH und +15 mg/l Ca, Teile A, B und C gleich
  { id: 'tm-balling', name: 'Tropic Marin Original Balling', system: 'duo', salt: 'full', khBrand: 'Balling B (KH)', caBrand: 'Balling A (Ca)', kh: 39, ca: 57.1,
    note: t`Teil C bekommt dieselbe Menge wie A und B.` },
  { id: 'own-separate', name: t`Andere Lösungen, einzeln dosiert`, system: 'separate', own: true },
  { id: 'own-duo', name: t`Andere Lösungen, gleiche Menge`, system: 'duo', own: true },
  { id: 'own-single', name: t`Andere Komplettlösung`, system: 'single', own: true },
  { id: 'none', name: t`Nur Kalkreaktor oder Kalkwasser`, system: 'none', base: 'reactor' },
];

/** Wirkung auf die Salinität, solange der Nutzer nichts gewählt hat, z. B. bei Daten aus älteren Versionen. */
export const saltOf = (s) => PRESETS.find((p) => p.salt && p.khBrand === s.khBrand)?.salt ?? (s.system === 'single' ? 'none' : 'nacl');

/** Bedarf je 100 Liter für eine selbst angesetzte Lösung aus reinem Salz: für +1 dKH bzw. +10 mg/l. */
export function factorFor(param, gramsPerLiter) {
  const grams = SALTS[param][0].perLiter * 100 * (param === 'kh' ? 1 : 10);
  return (grams / gramsPerLiter) * 1000;
}
