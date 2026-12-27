// Geräte am Becken, gegliedert nach Herstellern. Einige fragt direct.js im WLAN selbst ab. Für alle
// anderen kommen Messwerte über Home Assistant und den Dienst in push-service/. Hier steht, für welche Geräte es dort eine
// Erweiterung gibt (Stand Dezember 2026, jeweils auf der verlinkten Seite nachgelesen), dazu reine Funktionen.
import { isIsoDate } from './calc.js';
import { probesOf } from './direct.js';
import { EXTRA } from './reef.js';
import { t } from './i18n.js';

/** Werte, die ein Gerät senden kann; dieselben Kennungen kennt push-service/worker.js. */
export const FEED = ['temp', 'ph', 'sal', 'kh', 'ca', 'mg'];
/** Davon als Tagesmittel in den Verlauf. KH, Calcium und Magnesium steuern die Dosierung und werden nur auf Wunsch eingetragen. */
export const AUTO = ['temp', 'ph', 'sal'];

const gh = (path) => `https://github.com/${path}`;
/** models: Vorschläge; gives: Werte, die die Erweiterung laut Beschreibung liefern kann, genauer in givesOf(); via: 'lan', 'cloud' oder 'bt' */
export const MAKERS = {
  reeffactory: { name: 'Reef Factory', url: gh('patrickk88/reef-factory-local'), via: 'lan', gives: ['temp'],
    models: ['Thermo Control', 'Reef Flare Pro S', 'Reef Flare Pro M', 'Reef Flare Pro L', 'Level Keeper', 'Dosing Pump Pro X4', 'Smart Feeder', 'Base Pump', 'Smart Roller'],
    note: t`Thermo Control, Level Keeper und Reef Flare brauchen nur ihre IP-Adresse. Sie erlauben eine einzige lokale Verbindung: Solange Home Assistant verbunden ist, erreicht die App von Reef Factory das Gerät nur über das Internet.` },
  ghl: { name: 'GHL', url: gh('rince-sp/ha-ghl-profilux'), via: 'lan', gives: ['temp', 'ph', 'sal', 'kh', 'ca', 'mg'], models: ['ProfiLux 4', 'ProfiLux 3', 'ProfiLux mini', 'KH Director', 'ION Director', 'Mitras'],
    note: t`Am ProfiLux 4 muss die GHL API eingeschaltet sein, nur Lesen genügt.` },
  redsea: { name: 'Red Sea', url: gh('Elwinmage/ha-reefbeat-component'), via: 'lan', gives: ['temp', 'ph', 'sal'], models: ['ReefControl', 'ReefATO+', 'ReefDose', 'ReefLED', 'ReefMat', 'ReefRun', 'ReefWave'] },
  neptune: { name: 'Neptune Systems', url: gh('itchannel/apex-ha'), via: 'lan', gives: ['temp', 'ph', 'sal'], models: ['Apex', 'Apex EL', 'Apex Jr', 'Trident'] },
  hydros: { name: 'CoralVue HYDROS', url: gh('Bitf1ip/ha-hydros'), via: 'cloud', gives: ['temp', 'ph', 'sal'], models: ['HYDROS Control', 'HYDROS Launch', 'HYDROS Wave Engine'],
    note: t`Dafür brauchst du zwei Schlüssel: einen von CoralVue und einen aus der HYDROS-App.` },
  focustronic: { name: 'Focustronic', url: gh('kevin-willoughby/focustronic-ha'), via: 'cloud', gives: ['kh', 'ph'], models: ['Alkatronic', 'Mastertronic', 'Dosetronic'],
    note: t`Die Erweiterung ist noch neu und bisher nur für Alkatronic beschrieben.` },
  seneye: { name: 'Seneye', url: gh('krisrice1990-alt/seneye'), gives: ['temp', 'ph'], models: ['Seneye Reef', 'Seneye Home'],
    note: t`Die Erweiterung ist eine Testfassung.` },
  reefpi: { name: 'reef-pi', url: gh('tdragon/reef-pi-hass-custom'), via: 'lan', gives: ['temp', 'ph'], models: ['reef-pi'] },
  mobius: { name: 'EcoTech / AquaIllumination', url: gh('r3pek/ha-mobius'), via: 'bt', gives: [], models: ['Radion', 'VorTech', 'Vectra', 'Versa', 'Hydra', 'Prime', 'Orbit'],
    note: t`Diese Geräte messen keine Wasserwerte. In Home Assistant siehst du damit Leistung und Zustand.` },
  eheim: { name: 'EHEIM', url: 'https://www.home-assistant.io/integrations/eheimdigital/', via: 'lan', official: true, gives: [], models: ['reeflexUV+e', 'thermocontrol+e', 'professionel 5e', 'classicVARIO+e'],
    note: t`Ein Messwert für die Wassertemperatur ist in der Beschreibung nicht genannt.` },
  other: { name: t`Anderer Hersteller`, gives: ['temp'], models: [],
    note: t`Es geht mit jedem Messfühler, den Home Assistant kennt.` },
};
const LIGHTS = /flare|mitras|led|radion|hydra|prime|orbit|leuchte|light/i;
/** Leuchten bekommen auf ihrem Blatt die hinterlegten Lichteinstellungen (Einträge vom Typ l) */
export const isLight = (d) => LIGHTS.test(d.model || d.name) && !/controller|control/i.test(d.model);
// Was einzelne Modelle messen, wo es vom Hersteller abweicht; leer = keine Wasserwerte. Die Reef Flare meldet zwar eine
// Temperatur, aber die ihres Gehäuses. Was hier fehlt, gilt als unbekannt und bekommt die Werte des Herstellers.
const none = (...models) => models.map((x) => [x, []]);
const BY_MODEL = {
  reeffactory: none('Level Keeper', 'Dosing Pump', 'Smart Feeder', 'Base Pump', 'Smart Roller'),
  ghl: [['KH Director', ['kh', 'ph']], ['ION Director', ['ca', 'mg']]],
  redsea: none('ReefDose', 'ReefMat', 'ReefRun', 'ReefWave'),
  neptune: [['Trident', ['kh', 'ca', 'mg']]],
  focustronic: [['Mastertronic', ['kh', 'ca', 'mg']], ...none('Dosetronic')],
  mobius: none('VorTech', 'Vectra', 'Versa'),
  eheim: none('reeflexUV+e', 'professionel 5e', 'classicVARIO+e'),
};
/** Wasserwerte, die dieses Gerät liefern kann; null = es misst sicher keine */
export function givesOf(d) {
  const model = (d.model || d.name).toLowerCase();
  const own = BY_MODEL[d.maker]?.find(([x]) => model.startsWith(x.toLowerCase()))?.[1] ?? (isLight(d) ? [] : null);
  return own ? (own.length ? own : null) : MAKERS[d.maker].gives;
}
export const VIA = { lan: t`im eigenen WLAN`, cloud: t`über das Internet`, bt: t`über Bluetooth` };

export const newKey = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
const isKey = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
export const isSensor = (s) => typeof s === 'string' && s.length <= 120 && /^[a-z_]+\.[a-z0-9_]+$/.test(s);
/** Adresse im Heimnetz, ohne http:// davor. Alles andere wird nicht als Link angeboten. */
export const cleanHost = (s) => {
  const host = String(s ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return host.length <= 80 && /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i.test(host) ? host : '';
};

/** Nummern der Messfühler am Controller für die direkte Abfrage, ab 1 */
export const isProbe = (n) => Number.isInteger(n) && n >= 1 && n <= 32;
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const cleanDevice = (d) => {
  const probes = Object.entries(d.probes ?? {}).filter(([p, n]) => probesOf(d.maker).includes(p) && isProbe(n));
  return {
    maker: Object.hasOwn(MAKERS, d.maker ?? '') ? d.maker : 'other', name: text(d.name, 60), model: text(d.model, 60), host: cleanHost(d.host), note: text(d.note, 500),
    key: isKey(d.key) ? d.key : '', // Kennung beim Dienst, leer = sendet nichts
    sensors: Object.fromEntries(FEED.filter((p) => isSensor(d.sensors?.[p])).map((p) => [p, d.sensors[p]])),
    ...(/^[A-Z0-9]{8,24}$/i.test(d.serial ?? '') && { serial: d.serial }), // aus der Suche im WLAN, erkennt das Gerät nach einem Adresswechsel wieder
    ...(probes.length && { probes: Object.fromEntries(probes) }),
  };
};

/** Geräte je Hersteller, in der Reihenfolge von MAKERS */
export const byMaker = (entries) => Object.keys(MAKERS)
  .map((id) => [id, entries.filter((e) => e.type === 'g' && e.data.maker === id).sort((a, b) => (a.data.name < b.data.name ? -1 : 1))]).filter(([, list]) => list.length);

// --- Vorlagen für Home Assistant ---
export const feedUrl = (base, key) => `${base}/v1/values/${key}`;
const command = (key) => `aquacalc_${key.slice(0, 6)}`;
/** Für die configuration.yaml. Nicht verfügbare Messfühler senden „unavailable“, das übergeht der Dienst. */
export const haCommand = (base, { key, sensors }) => `rest_command:
  ${command(key)}:
    url: "${feedUrl(base, key)}"
    method: post
    content_type: "application/json"
    payload: >-
      {${Object.entries(sensors).map(([p, id]) => `"${p}": "{{ states('${id}') }}"`).join(', ')}}
`;
/** Für eine neue Automation, Ansicht „In YAML bearbeiten“ */
export const haAutomation = ({ key, name }) => `alias: ${JSON.stringify(`AquaCalc: ${name}`)}
triggers:
  - trigger: time_pattern
    minutes: "/15"
actions:
  - action: rest_command.${command(key)}
mode: single
`;

// --- Auswertung ---
const HOUR = 36e5;
/** Tag, auf den eine Stunde (seit 1970) am Ort des Geräts fällt */
export function dayFormat(tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (hour) => f.format(new Date(hour * HOUR));
}
/** Letzter Stand je Wert und Spanne der letzten 24 Stunden: {temp: {value, at, lo, hi}} */
export function latest(hours, now) {
  const out = {};
  for (const h of hours) {
    const o = (out[h.param] ??= { at: 0, lo: Infinity, hi: -Infinity });
    if (h.at > o.at) Object.assign(o, { value: h.last, at: h.at });
    if (h.hour > now / HOUR - 25) { o.lo = Math.min(o.lo, h.lo); o.hi = Math.max(o.hi, h.hi); }
  }
  return out;
}
/**
 * Tagesmittel als Messungen, für heute aus den bisherigen Stunden. updatedAt ist die Sekunde des letzten Werts: So ersetzt
 * der neuere Stand den älteren, auch auf anderen Geräten. Eigene Einträge und Gelöschtes tragen Millisekunden und gelten weiter.
 */
export function dailyEntries(hours, today, tz) {
  const dayOf = dayFormat(tz);
  const days = new Map();
  for (const h of hours) {
    if (!AUTO.includes(h.param)) continue;
    const date = dayOf(h.hour);
    if (!isIsoDate(date) || date > today) continue;
    const id = `m:${h.param}:${date}`;
    const d = days.get(id) ?? { param: h.param, date, n: 0, sum: 0, at: 0 };
    d.n += 1; d.at = Math.max(d.at, h.at); d.sum += h.sum / h.n; // jede Stunde zählt gleich viel, auch wenn das Gerät unregelmäßig sendet
    days.set(id, d);
  }
  return [...days].map(([id, d]) => ({ id, type: 'm', param: d.param, date: d.date, value: Number((d.sum / d.n).toFixed(EXTRA[d.param].digits)), auto: true, updatedAt: Math.max(1, Math.floor(d.at / 1000)) }));
}
