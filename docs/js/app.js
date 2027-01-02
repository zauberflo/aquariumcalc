import * as C from './calc.js';
import * as R from './reef.js';
import { cleanSettings, GROUPS } from './store.js';
import { createTanks, memoryStorage, readBackup } from './tanks.js';
import { convertLegacy, detectTable, parseCsv } from './legacy.js';
import { fetchLast, stopReminders } from './sheet.js';
import * as Push from './push.js';
import { lineChart } from './chart.js';
import { createTools } from './tools.js';
import { LANGS, lang, locale, saveLang, t } from './i18n.js';
import * as I from './icp.js';
import * as L from './lights.js';
import { fromB64, toB64 } from './crypt.js';
import * as S from './species.js';
import { LICENSES, PICTURES } from './species-pictures.js';
import { createPhotos, shrink } from './photos.js';
import { createViewer, growthPair, span } from './viewer.js';
import { takenOn } from './exif.js';
import { createAccountUi, privacyPage } from './account-ui.js';
import * as D from './dosing.js';
import * as G from './devices.js';
import * as Feed from './feed.js';
import * as Direct from './direct.js';
import { arrange, reorder } from './layout.js';
import { TOPICS, pieces, topic } from './help.js';
import { pushUrl } from './firebase-config.js';

const { PARAMS, DOSED } = C;
const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const sheet = $('#sheet');

// --- Formatierung -----------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n, digits = 1, min = 0) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: min, useGrouping: false }).format(n);
const signed = (n, d = 1) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n), d);
const val = (p, n) => (R.EXTRA[p] ? fmt(n, R.EXTRA[p].digits) : fmt(n, p === 'kh' ? 2 : 0, p === 'kh' ? 1 : 0));
const input = (n) => (n === undefined || n === null ? '' : fmt(n, 3));
const utc = (iso) => new Date(iso + 'T00:00:00Z');
const dfmt = (opt) => (iso) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opt }).format(utc(iso));
const dateShort = dfmt({ day: 'numeric', month: lang === 'de' ? 'numeric' : 'short' }); // 5/12 liest jeder anders
const dateLong = dfmt({ day: 'numeric', month: 'long' });
const dateFull = dfmt({ day: 'numeric', month: 'long', year: 'numeric' });
const monthName = dfmt({ month: 'long', year: 'numeric' });
function ago(iso) {
  const d = C.daysBetween(iso, C.today());
  return d === 0 ? t`heute` : d === 1 ? t`gestern` : t`vor ${d} Tagen`;
}

// --- Zustand ----------------------------------------------------------
const demo = globalThis.AQUACALC_DEMO || new URLSearchParams(location.search).has('demo');
const tanks = createTanks(demo ? { storage: demoStorage() } : {});
// Tipp auf eine Mitteilung: gleich das gemeinte Aquarium zeigen
const wanted = (url) => { const id = new URL(url).searchParams.get('aquarium'); return tanks.list.find((t) => t.uid === id || t.id === id)?.id ?? null; };
if (new URLSearchParams(location.search).has('aquarium')) {
  try { if (wanted(location.href)) tanks.open(wanted(location.href)); } catch { /* voller Speicher: bisheriges Aquarium zeigen */ }
  history.replaceState(null, '', location.pathname);
}
let store = tanks.store; // das gewählte Aquarium
const photos = createPhotos({ memory: demo });
photos.use(tanks.active);
let photosOk = false; // erst abgleichen, wenn die vorhandenen Fotos bekannt sind
const photosReady = photos.load().then(() => { photosOk = true; });
photosReady.catch(() => {});
const NAMELESS = t`Mein Aquarium`;
const tankName = (s = store) => s.settings.name || NAMELESS;
let view = 'today';
let before = 'today'; // Seite vor dem Setup, dorthin führt das ✕
let range = 90;
let histTab = 'values'; // Verlauf: values, icp oder log
let peek = ''; // ausgeblendeter Verlauf, der nach Antippen des Messwerts trotzdem zu sehen ist
let logKind = 'all';
let tankTab = 'animals'; // Becken: animals, tech oder tasks
let icpAll = false;
const brand = (p, s = store.settings) => (p === 'mg' ? s.mgBrand || t`Mg-Lösung` : s.system === 'single' || p === 'kh' ? s.khBrand : s.caBrand);
/** Lösungen mit eigener Pumpendosis; Magnesium zählt erst, wenn dafür ein Bedarf eingetragen ist. */
const solutions = (s = store.settings) => (s.mgFactor > 0 ? ['kh', 'ca', 'mg'] : ['kh', 'ca']);
const PARAM_NAMES = { kh: t`Karbonathärte`, ca: t`Calcium`, mg: t`Magnesium` };
const fine = (p, n) => fmt(n, p === 'kh' ? 2 : p === 'ca' ? 1 : 0); // Änderungen, feiner als Messwerte

function demoStorage() {
  const m = memoryStorage();
  const day = C.today();
  const m2 = (p, back, value) => { const date = C.addDays(day, -back); return { id: `m:${p}:${date}`, type: 'm', param: p, date, value, updatedAt: 1 }; };
  m.setItem('aquacalc.v1', JSON.stringify(demoData()));
  m.setItem('aquacalc.v1.de000002', JSON.stringify({ settings: cleanSettings({ name: 'Nano', volume: 60, updatedAt: 1, system: 'separate', khBrand: 'Balling Light KH', caBrand: 'Balling Light Ca', mgBrand: 'Balling Light Mg', khFactor: 20, caFactor: 9.1, mgFactor: 20 }), entries: [
    ...[['kh', 1.5], ['ca', 0.5], ['mg', 0.5]].map(([param, value]) => ({ id: `d:${param}:1`, type: 'd', param, date: C.addDays(day, -20), value, updatedAt: 1 })),
    m2('kh', 9, 7.9), m2('kh', 2, 7.4), m2('ca', 9, 430), m2('ca', 2, 424), m2('mg', 16, 1330), m2('mg', 2, 1290), m2('temp', 2, 25.6),
    { id: 'r:demo', type: 'r', param: 'doc', date: day, value: 7, data: { text: t`Scheiben putzen` }, updatedAt: 1 }] }));
  return m;
}
function demoData() {
  const day = C.today();
  const entries = [];
  const add = (type, param, back, value) => {
    const date = C.addDays(day, -back);
    entries.push({ id: `${type}:${param}:${date}`, type, param, date, value, updatedAt: 1 });
  };
  add('d', 'both', 63, 11); add('d', 'both', 28, 12);
  [7.6, 7.5, 7.3, 7.4, 7.2, 7.5, 7.6, 7.5, 7.3].forEach((v, i) => add('m', 'kh', 63 - i * 7.75 | 0, v));
  [424, 420, 416, 412, 415, 421, 424, 420, 412].forEach((v, i) => add('m', 'ca', 63 - i * 7.75 | 0, v));
  add('x', 'kh', 32, 15); add('x', 'ca', 32, 20);
  const extra = { temp: [25.1, 25.4, 25.2], sal: [34.8, 35.1, 34.9], mg: [1290, 1310, 1240], no3: [6, 8, 12], po4: [0.05, 0.07, 0.06], ph: [8.1, 8.2, 8.1] };
  for (const [p, list] of Object.entries(extra)) list.forEach((v, i) => add('m', p, 29 - i * 14, v));
  const doc = (type, days, value, data) => entries.push({ id: `${type}:demo${entries.length}`, type, param: 'doc', date: C.addDays(day, days), value, data, updatedAt: 1 });
  doc('n', -20, 57, { kind: 'ww', text: '' });
  doc('r', 0, 7, { text: t`KH und Calcium messen` }); doc('r', 5, 14, { text: t`Wasserwechsel` }); doc('r', 40, 90, { text: t`Osmosefilter tauschen` });
  doc('a', -400, 2, { name: t`Falscher Clownfisch`, art: 'amphiprion-ocellaris', group: 'fish', note: t`Paar`, gone: '' });
  doc('a', -200, 1, { name: 'Acropora millepora', art: 'acropora-millepora', group: 'coral', note: '', gone: '' });
  doc('i', -90, 6, { lab: t`Beispiellabor`, values: { ca: 418, mg: 1320, k: 402, i: 61, zn: 6, cu: 2.1 } });
  doc('i', -15, 10, { lab: t`Beispiellabor`, values: { ca: 409, mg: 1265, k: 391, sr: 7.4, b: 4.6, i: 38, zn: 14, cu: 1.8, ba: 12, mo: 11 } });
  const device = (data) => doc('g', -60, 0, { host: '', note: '', sensors: {}, key: '', ...data });
  device({ maker: 'reeffactory', model: 'Thermo Control', name: 'Thermo Control', key: 'd'.repeat(64), sensors: { temp: 'sensor.thermo_control_temperature' } });
  device({ maker: 'reeffactory', model: 'Reef Flare Pro L', name: t`Leuchte links` });
  device({ maker: 'reeffactory', model: 'Reef Flare Pro L', name: t`Leuchte rechts` });
  const hour = Math.floor(Date.now() / 36e5);
  Feed.preset('d'.repeat(64), { state: 'ok', at: Date.now(), hours: [[25.1, 5], [25.6, 0]].map(([v, back]) => ({ param: 'temp', hour: hour - back, n: 4, sum: v * 4, lo: v - 0.1, hi: v, last: v, at: Date.now() - back * 36e5 - 24e4 })) });
  const curve = (list) => list.map(([k, v]) => ({ k, p: [[0, 0], [600, 0], [720, v], [1140, v], [1260, v / 10], [1320, 0], [1440, 0]] }));
  doc('l', -120, 7, { name: t`Leuchte links`, also: [t`Leuchte rechts`], level: 60, channels: curve([['uv', 60], ['violet', 60], ['indigo', 70], ['blue', 70], ['green', 10], ['red', 5], ['white', 25]]) });
  doc('l', -30, 7, { name: t`Leuchte links`, also: [t`Leuchte rechts`], level: 70, channels: curve([['uv', 80], ['violet', 80], ['indigo', 90], ['blue', 85], ['green', 10], ['red', 5], ['white', 15]]) });
  return { settings: cleanSettings({ name: t`Wohnzimmer`, updatedAt: 1 }), entries };
}

// --- Ansichten --------------------------------------------------------
const views = {
  today() {
    const s = store.settings;
    const list = store.entries;
    const day = C.today();
    if (!list.length) return welcome();
    const due = R.tasks(list, day).filter((e) => e.left <= 0);
    const mg = s.mgFactor > 0 && s.system !== 'none' && (s.system === 'separate' || C.doseOn(list, 'mg', day) !== null);
    const values = valuesCard(list, s);
    if (!list.some((e) => PARAMS[e.param] || e.param === 'both')) return `${taskCard(due)}${welcome()}${values}`;
    const rec = C.recommend(list, s, day);
    const warnings = C.setupWarnings(s);
    return `
      ${warnings.length ? `<div class="note warn wide"><b>${t`Setup prüfen.`}</b> ${warnings.map(esc).join(' ')}</div>` : ''}
      ${arranged('today', {
    due: () => taskCard(due),
    hero: () => mainHero(list, s, day, rec),
    values: () => values,
    details: () => `<section class="card stack wide"><h2>${t`Dosierung im Einzelnen`}</h2><div class="items">
        ${(mg ? ['kh', 'ca', 'mg'] : ['kh', 'ca']).map((p) => paramItem(p, list, s, day)).join('')}
        ${balanceItem(rec?.mismatch, s.system === 'duo' ? C.balance(list, day, C.balanceFrom(s)) : null, s.system === 'duo' && s.balanceSince >= day ? s.balanceSince : '')}
        ${s.system === 'separate' ? amountsItem(C.amounts(list, solutions(s), day, s.since)) : ''}
        ${saltItem(list, s, day)}</div></section>`,
  })}`;
  },

  history() {
    const tabs = `<div class="wide">${segment('histtab', histTab, [['values', t`Werte`], ['icp', 'ICP'], ['log', t`Logbuch`]])}</div>`;
    if (histTab === 'icp') return tabs + icpView(store.entries);
    const ranges = `<div class="seg wide" role="group" aria-label="${t`Zeitraum`}">${[[30, t`30 Tage`], [90, t`90 Tage`], [0, t`Alles`]]
    .map(([n, l]) => `<button data-act="range" data-n="${n}" aria-pressed="${range === n}">${l}</button>`).join('')}</div>`;
    const from = range ? C.addDays(C.today(), -range) : '';
    const all = store.entries.filter((e) => e.date >= from && !['a', 'r', 'g'].includes(e.type));
    if (histTab === 'values') return tabs + ranges + valueCharts(all);
    const list = all.filter((e) => LOG_KINDS[logKind].includes(e.type) && !e.auto); // Tagesmittel der Geräte stehen nur im Verlauf
    const order = { m: 0, x: 1, d: 2, i: 3, n: 4, l: 5 };
    const sorted = list.toSorted((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1
      : order[a.type] - order[b.type] || (a.param > b.param ? -1 : 1)));
    let month = '';
    let day = '';
    const log = sorted.map((e) => {
      if (e.type === 'm' && e.date === day) return ''; // steht schon beim ersten Wert des Tages
      const m = monthName(e.date);
      const head = m === month ? '' : `<li><h3>${esc(month = m)}</h3></li>`;
      if (e.type === 'm') {
        day = e.date;
        return `${head}<li class="measured"><span class="muted num">${dateShort(day)}</span><div>${dayDials(sorted.filter((x) => x.type === 'm' && x.date === day))}${dayChanges(sorted.filter((x) => x.date === day && CHANGES.includes(x.type)))}</div></li>`;
      }
      if (e.date === day && CHANGES.includes(e.type)) return ''; // steht bei den Messwerten des Tages
      return `${head}<li><button data-act="edit" data-id="${esc(e.id)}"><span class="muted num">${dateShort(e.date)}</span>
        <span class="${e.param}"><i class="key ${e.param}"></i>${entryTitle(e)}</span><b>${entryValue(e)}</b></button></li>`;
    }).join('');
    return `${tabs}${ranges}
      <section class="card wide stack"><h2>${t`Logbuch`}</h2>
        ${segment('logkind', logKind, [['all', t`Alles`], ['m', t`Messungen`], ['x', t`Dosierung`], ['n', t`Notizen`]])}
        ${log ? `<ul class="log">${log}</ul>` : `<p class="muted">${t`Keine Einträge in diesem Zeitraum.`}</p>`}</section>`;
  },

  calc: () => tools.html(),

  tank() {
    const day = C.today();
    const list = store.entries;
    const all = R.tasks(list, day);
    const animals = list.filter((e) => e.type === 'a').sort((a, b) => a.data.name.localeCompare(b.data.name, lang));
    const row = (e) => `<li><button data-act="animal" data-id="${esc(e.id)}">${animalPic(e)}<span>${e.value > 1 ? `${fmt(e.value, 0)} × ` : ''}${esc(e.data.name)}
      <span class="muted small">${e.data.gone ? t`bis zum ${dateFull(e.data.gone)}` : t`seit ${dateFull(e.date)}`}${e.data.note ? ` · ${esc(e.data.note)}` : ''}</span></span></button></li>`;
    const gone = animals.filter((e) => e.data.gone);
    const tabs = `<div class="wide">${segment('tanktab', tankTab, [['animals', t`Tiere`], ['tech', t`Technik`], ['tasks', t`Aufgaben`]])}</div>`;
    if (tankTab === 'tech') return tabs + arranged('tech', { gadgets: () => gadgetCard(list), lights: () => lightCard(list) });
    if (tankTab === 'tasks') {
      return `${tabs}
      <section class="card stack wide"><h2>${t`Aufgaben`}</h2>
        ${all.length ? `<ul class="log plain">${all.map(taskRow).join('')}</ul>` : `<p class="muted">${t`Zum Beispiel Wasserwechsel alle 14 Tage oder Osmosefilter alle 6 Monate.`}</p>`}
        ${remindNote()}
        <div class="btns"><button class="btn soft" data-act="task">${t`Aufgabe anlegen`}</button><button class="btn soft" data-act="remind">${t`Mitteilungen`}</button></div></section>`;
    }
    const animalCard = () => `<section class="card stack"><h2>${t`Tiere`}</h2>
        ${Object.entries(GROUPS).map(([g, name]) => {
    const live = animals.filter((e) => e.data.group === g && !e.data.gone);
    return live.length ? `<div><h3>${name}</h3><ul class="log plain">${live.map(row).join('')}</ul></div>` : '';
  }).join('') || `<p class="muted">${t`Noch keine Tiere eingetragen.`}</p>`}
        ${gone.length ? `<details data-key="gone"><summary>${t`Nicht mehr im Becken (${gone.length})`}</summary><ul class="log plain">${gone.map(row).join('')}</ul></details>` : ''}
        <div class="btns"><button class="btn soft" data-act="animal">${t`Tier eintragen`}</button><button class="btn soft" data-act="catalog">${t`Artenkatalog`}</button></div></section>`;
    return tabs + arranged('animals', { animals: animalCard, growth: () => growthCard(list), photos: photoCard });
  },

  more() {
    const s = store.settings;
    const cards = account.cards();
    const state = account.summary();
    return `
      ${sheetCard()}
      <section class="card stack"><h2>${t`Dieses Aquarium`}</h2><div class="items">
      ${setupItem('tank', t`Name, Volumen, Wunschwerte`, `<form class="stack" data-settings>
        ${field(t`Name`, 'name', s.name, '', 'text').replace('maxlength="60"', `maxlength="40" placeholder="${NAMELESS}"`)}
        ${field(t`Volumen`, 'volume', input(s.volume), t`Liter netto`)}
        <div class="pair">${field(t`Wunsch-KH`, 'khTarget', input(s.khTarget), 'dKH')}${field(t`Wunsch-Calcium`, 'caTarget', input(s.caTarget), 'mg/l')}${s.mgFactor > 0 ? field(t`Wunsch-Magnesium`, 'mgTarget', input(s.mgTarget), 'mg/l') : ''}</div>
        <p class="error" role="alert"></p>
      </form>`)}
      ${setupItem('dosing', t`Dosierung`, `<form class="stack" data-settings>
        <p>${D.SYSTEM_NAMES[s.system]}${s.base ? ` ${t`und zusätzlich ${D.BASE_NAMES[s.base]}`}` : ''}</p>
        <div class="btns"><button type="button" class="btn soft" data-act="system">${t`Dosiersystem wählen`}</button>${s.base === 'reactor' ? reactorBtn : ''}</div>
        ${['duo', 'single'].includes(s.system) ? `<label class="field"><span>${t`Gemeinsame Dosis richtet sich nach`}</span><select name="strategy">
          ${options([['mean', t`Mittelwert aus KH und Ca`], ['kh', t`KH-Verbrauch`], ['ca', t`Ca-Verbrauch`]], s.strategy)}</select></label>` : ''}
        ${solutionFields(s)}
        <p class="error" role="alert"></p>
      </form>`)}
      ${setupItem('salt', t`Meersalz`, `<form class="stack" data-settings>
        ${field(t`Bedarf`, 'saltPer', input(s.saltPer), t`g je Liter für 35 PSU, laut Packung`)}
        <p class="small"><b>${t`Gehalt des Meersalzes bei 35 PSU`}</b> <span class="muted">${t`laut Hersteller, falls bekannt`}</span></p>
        <div class="pair">${field('KH', 'saltKh', s.saltKh ? input(s.saltKh) : '', 'dKH')}${field(t`Calcium`, 'saltCa', s.saltCa ? input(s.saltCa) : '', 'mg/l')}${field(t`Magnesium`, 'saltMg', s.saltMg ? input(s.saltMg) : '', 'mg/l')}</div>
        <p class="error" role="alert"></p>
      </form>`)}
      ${setupItem('values', t`Weitere Werte`, `<form class="stack" data-settings>
        <p class="muted small">${t`Was du auswählst, erscheint beim Eintragen und unter „Heute“.`}</p>
        ${R.EXTRA_GROUPS.map(([name, keys]) => `<div class="stack"><h3>${name}</h3><div class="chips">${keys.map((p) => `<label><input type="checkbox" name="active" value="${p}"${s.active.includes(p) ? ' checked' : ''}><span>${R.EXTRA[p].name}</span></label>`).join('')}</div></div>`).join('')}
        <details data-key="ranges"><summary>${t`Bereiche anpassen`}</summary><div class="stack">${['kh', 'ca', ...s.active].map((p) => {
    const [lo, hi] = R.rangeOf(p, s);
    return `<div class="pair">${field(t`${nameOf(p)} von`, `lo:${p}`, input(lo), R.info(p).unit)}${field(t`bis`, `hi:${p}`, input(hi), R.info(p).unit)}</div>`;
  }).join('')}</div></details>
        <p class="error" role="alert"></p>
      </form>`)}
      ${setupItem('refs', t`Tests mit Referenzlösung prüfen`, `<form class="stack" data-settings>
        <p class="muted small">${t`Miss eine Lösung mit bekanntem Gehalt und trage beide Werte ein. Neue Messungen rechnet die App dann um. Leere Felder schalten die Korrektur aus.`}</p>
        ${R.REF_KEYS.map((p) => {
    const r = s.refs[p];
    return `<div><h3>${R.info(p).name}${r ? t`, Faktor ${fmt(R.refFactor(p, s), 3)}` : ''}</h3><div class="pair">${field(t`Dein Test`, `own:${p}`, r ? input(r[0]) : '', R.info(p).unit)}${field(t`Sollwert`, `ref:${p}`, r ? input(r[1]) : '', R.info(p).unit)}</div></div>`;
  }).join('')}
        <div class="note">${t`Vorhandene Messungen bleiben, wie sie sind. Schaltest du die Korrektur für KH oder Calcium ein, um oder aus, passt der berechnete Verbrauch erst wieder nach zwei neuen Messungen.`}</div>
        <p class="error" role="alert"></p>
      </form>`)}
      ${setupItem('layout', t`Abschnitte anordnen`, `<p class="muted small">${t`Lege je Seite fest, was du in welcher Reihenfolge siehst.`}</p>
        <div class="btns">${Object.entries(PAGE_NAMES).map(([page, name]) => `<button class="btn soft" data-act="layout" data-page="${page}">${name}</button>`).join('')}</div>`)}
      </div></section>
      <section class="card stack"><h2>${t`App`}</h2><div class="items">
      ${cards ? item('profile', t`Profil und Google Drive`, state.text, '', cards, { off: state.off }) : ''}
      ${setupItem('lang', lang === 'de' ? 'Sprache / Language' : 'Language / Sprache', langPick())}
      ${setupItem('data', t`Daten`, `        <p class="muted small">${t`Alles liegt in diesem Browser. Eine Sicherung enthält alle Aquarien. Fotos sind dabei. Ohne Abgleich ist eine Sicherung ab und zu sinnvoll.`}</p>
        <div class="btns"><button class="btn soft" data-act="backup">${t`Sicherung speichern`}</button>
        <button class="btn soft" data-act="import">${t`Datei einlesen`}</button></div>
        <p class="muted small">${t`Einlesen geht mit einer Sicherung oder mit CSV-Dateien der alten App (KH, Ca, Setup).`}</p>
        <div><button class="btn danger" data-act="reset">${t`Alle Daten auf diesem Gerät löschen`}</button></div>`)}
      </div>
        <p class="small"><a href="${privacyPage}">${t`Datenschutz`}</a></p>
      </section>`;
  },
};

// --- Anordnung der Abschnitte (layout.js) -------------------------------
const PAGE_NAMES = { today: t`Heute`, charts: t`Verlauf`, animals: t`Becken: Tiere`, tech: t`Becken: Technik` };
const SECTION_NAMES = { due: t`Heute fällig`, hero: t`Tagesdosis`, values: t`Messwerte`, details: t`Dosierung im Einzelnen`,
  animals: t`Tiere`, growth: t`Wachstum der Korallen`, photos: t`Fotos`, gadgets: t`Geräte`, lights: t`Beleuchtung` };
/** Im unberührten Aquarium fehlt der Knopf, dort gibt es noch nichts anzuordnen. */
const layoutBtn = (page) => (!store.entries.length && !Object.keys(store.settings.layout).length ? '' : `<div class="wide arrangebtn"><button class="btn" data-act="layout" data-page="${page}">${t`Abschnitte anordnen`}</button></div>`);
/** Zeichnet die Abschnitte einer Seite in der gewählten Reihenfolge. */
function arranged(page, draw) {
  const on = arrange(page, store.settings.layout).filter((x) => x.on || x.key === peek);
  return (on.map((x) => draw[x.key]()).join('') || `<p class="muted wide">${t`Hier ist gerade nichts zu sehen. Ausgeblendete Abschnitte holst du unten zurück.`}</p>`) + layoutBtn(page);
}
const measured = (list) => new Set(['kh', 'ca', ...list.filter((e) => e.type === 'm').map((e) => e.param)]);
const layoutRows = (page, layout) => {
  const have = page === 'charts' && measured(store.entries);
  return arrange(page, layout).filter((x) => !have || have.has(x.key)).map(({ key, on }) => {
    const name = page === 'charts' ? nameOf(key) : SECTION_NAMES[key];
    return `<li data-key="${key}"><span class="grip" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 8h14M5 12h14M5 16h14"/></svg></span>
      <label><input type="checkbox"${on ? ' checked' : ''}><span>${name}</span></label>
      <button type="button" data-act="layoutmove" data-n="-1" aria-label="${t`${name} nach oben`}">↑</button><button type="button" data-act="layoutmove" data-n="1" aria-label="${t`${name} nach unten`}">↓</button></li>`;
  }).join('');
};
function openLayout(page) {
  const own = store;
  openSheet(t`Abschnitte anordnen`, `<h3>${PAGE_NAMES[page]}</h3>
    <p class="muted small">${t`Zieh am Griff links oder nimm die Pfeile. Ohne Haken ist ein Abschnitt ausgeblendet, auch mit seinen Warnungen.`}</p>
    <ul class="arrange">${layoutRows(page, own.settings.layout)}</ul><p class="sr" role="status" id="moved"></p>
    <button class="btn">${t`Speichern`}</button><button type="button" class="btn soft" data-act="layoutreset" data-page="${page}">${t`Standard wiederherstellen`}</button>`, () => {
    const rows = [...sheet.querySelectorAll('.arrange li')].map((li) => ({ key: li.dataset.key, on: $('input', li).checked }));
    try { own.saveSettings({ layout: { ...own.settings.layout, [page]: reorder(page, own.settings.layout, rows) } }); } catch { return t`Nicht gespeichert: Der Speicher des Browsers ist voll oder gesperrt.`; }
    toast(t`Gespeichert`);
    return '';
  });
  dragRows($('.arrange', sheet));
}
/** Verschiebt eine Zeile um einen Platz. Bewegt wird der Nachbar, so bleiben Fokus und Fingerführung erhalten. */
function moveRow(li, n) {
  const other = n < 0 ? li.previousElementSibling : li.nextElementSibling;
  if (!other) return;
  if (n < 0) li.after(other); else li.before(other);
  const all = [...li.parentElement.children];
  $('#moved', sheet).textContent = t`Platz ${all.indexOf(li) + 1} von ${all.length}`;
}
function dragRows(ul) {
  let li = null;
  ul.addEventListener('pointerdown', (ev) => {
    const grip = ev.target.closest('.grip');
    if (!grip || ev.button || li) return;
    ev.preventDefault();
    li = grip.parentElement;
    li.classList.add('drag');
    grip.setPointerCapture(ev.pointerId);
  });
  ul.addEventListener('pointermove', (ev) => {
    if (!li) return;
    const box = sheet.getBoundingClientRect();
    if (ev.clientY > box.bottom - 50) sheet.scrollTop += 10; else if (ev.clientY < box.top + 50) sheet.scrollTop -= 10;
    const middle = (x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; };
    while (li.previousElementSibling && ev.clientY < middle(li.previousElementSibling)) moveRow(li, -1);
    while (li.nextElementSibling && ev.clientY > middle(li.nextElementSibling)) moveRow(li, 1);
  });
  const stop = () => { li?.classList.remove('drag'); li = null; };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) ul.addEventListener(type, stop);
}

/** Zeile, die beim Antippen aufklappt. Hinweise in `alert` stehen darunter und sind immer zu sehen. */
const item = (key, title, sub, value, body, { cls = '', off = false, alert = '' } = {}) => `<div class="item ${cls}"><details data-key="${key}">
  <summary><span>${title}<span class="small ${off ? 'off' : 'muted'}" data-sum="${key}">${esc(sub)}</span></span>${value ? `<span class="val">${value}</span>` : ''}</summary>
  <div class="stack">${body}</div></details>${alert}</div>`;
/** Kurzfassung der Einstellungen in den Zeilen im Setup. */
const SETUP_SUMS = {
  tank: (s) => [tankName(), t`${fmt(s.volume)} Liter`, `KH ${val('kh', s.khTarget)}`, `Ca ${val('ca', s.caTarget)}`, ...(s.mgFactor > 0 ? [`Mg ${val('mg', s.mgTarget)}`] : [])].join(' · '),
  dosing: (s) => [systemLabel(s), ...(s.base && s.system !== 'none' ? [D.BASE_NAMES[s.base]] : [])].join(' + '),
  salt: (s) => t`${fmt(s.saltPer)} g je Liter`,
  values: (s) => t`${s.active.length} ausgewählt`,
  refs: (s) => Object.keys(s.refs).map((p) => R.info(p).name).join(', ') || t`keine Korrektur`,
  layout: (s) => (Object.keys(s.layout).length ? t`angepasst` : t`Standard`),
  lang: () => LANGS[lang],
  data: () => t`Sicherung, Einlesen, Löschen`,
};
const setupItem = (key, title, body) => item(key, title, SETUP_SUMS[key](store.settings), '', body);
/** Im Setup wird beim Speichern nicht neu gezeichnet, nur die Kurzfassungen ziehen nach. */
function drawSums() {
  for (const [key, text] of Object.entries(SETUP_SUMS)) { const out = $(`[data-sum="${key}"]`, main); if (out) out.textContent = text(store.settings); }
}

const LOG_KINDS = { all: ['m', 'x', 'd', 'n', 'i', 'l'], m: ['m', 'i'], x: ['x', 'd'], n: ['n', 'l'] };
function valueCharts(list) {
  const card = (p) => { const [lo, hi] = R.rangeOf(p, store.settings); return `<section class="card"><div class="row"><h2>${unitName(p)}</h2>
        <span class="muted small"><i class="swatch"></i>${t`Bereich ${val(p, lo)} bis ${val(p, hi)}`}</span></div><div class="chart" data-chart="${p}"></div></section>`; };
  const mainCard = (p) => `<section class="card ${p}"><div class="row"><h2><i class="key"></i>${PARAMS[p].name} in ${PARAMS[p].unit}</h2>
        <span class="muted small"><i class="swatch"></i>${rangeText(p, store.settings)} <i class="dash"></i>${t`Wunsch ${val(p, p === 'kh' ? store.settings.khTarget : store.settings.caTarget)}`}</span></div>
        <div class="chart" data-chart="${p}"><p class="muted">${t`Keine Messungen in diesem Zeitraum.`}</p></div></section>`;
  const have = measured(list);
  if (store.settings.layout.charts) { // eigene Reihenfolge, dann ohne Überschriften der Gruppen
    return arranged('charts', Object.fromEntries(R.RANGE_KEYS.map((p) => [p, () => (!have.has(p) ? '' : PARAMS[p] ? mainCard(p) : card(p))])));
  }
  return `
      ${['kh', 'ca'].map(mainCard).join('')}
      ${R.EXTRA_GROUPS.map(([name, keys]) => {
    const own = keys.filter((p) => have.has(p));
    return own.length ? `<h2 class="group wide">${name}</h2>${own.map(card).join('')}` : '';
  }).join('')}${layoutBtn('charts')}`;
}

const unitName = (p) => `${R.EXTRA[p].name}${R.EXTRA[p].unit ? ` in ${R.EXTRA[p].unit}` : ''}`;

const TARGETS = { kh: 'khTarget', ca: 'caTarget', mg: 'mgTarget' };
const nameOf = (p) => PARAM_NAMES[p] ?? R.EXTRA[p].name;
const rangeText = (p, s) => R.rangeOf(p, s).map((n) => val(p, n)).join('\u2060–\u2060'); // ohne Umbruch am Strich
const rateText = (p, v, s) => { const [lo, hi] = R.rangeOf(p, s); const r = R.rating(p, v, s); return r < 0 ? t`unter ${val(p, lo)}` : r > 0 ? t`über ${val(p, hi)}` : t`im Bereich`; };
const LEVELS = ['good', 'off', 'crit']; // Farben je Stufe aus R.level
const shortName = (p) => (p === 'kh' ? 'KH' : nameOf(p));
/** Gerade Skala im Eingabeformular; der Zeiger erscheint beim Tippen. */
const gauge = (p, s) => `<span class="gauge" aria-hidden="true">${R.gauge(p, 0, s).zones.map(([a, b, l]) => `<i class="${LEVELS[l]}" style="left:${a}%;width:${b - a}%"></i>`).join('')}<i class="pin" hidden></i></span>`;
/** Runde Skala mit dem Wert in der Mitte: grün = empfohlen, gelb = knapp daneben, rot = deutlich daneben. */
function dial(p, value, s, target) {
  const g = R.gauge(p, value, s);
  const point = (pct, r) => { const a = ((135 + pct * 2.7) * Math.PI) / 180; return `${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}`; };
  const arc = ([a, b, l]) => `<path class="${LEVELS[l]}" d="M${point(a, 42)}A42 42 0 ${(b - a) * 2.7 > 180 ? 1 : 0} 1 ${point(b, 42)}"/>`;
  const wish = target > 0 ? R.gauge(p, target, s).at : null;
  const [x, y] = point(g.at, 42).split(' ');
  return `<span class="dial"><svg viewBox="0 0 100 100" aria-hidden="true">${g.zones.map(arc).join('')}${wish === null ? '' : `<path class="wish" d="M${point(wish, 30)}L${point(wish, 37)}"/>`}
    <circle class="${LEVELS[R.level(p, value, s)]}" cx="${x}" cy="${y}" r="6.5"/></svg><b>${val(p, value)}</b><small>${R.info(p).unit}</small></span>`;
}
/** Errechnete Salinität nach einem Tausch gegen Osmosewasser. Ist keine Messung, deshalb nur als Zusatz. */
function saltNow(p, list, s) {
  const x = p === 'sal' && C.diluted(list, p, s, C.today());
  return x ? `<span class="small">${t`rechnerisch jetzt ${val(p, x.value)}`}</span>` : '';
}
/** Alle gemessenen Werte nebeneinander, jeder mit seinem empfohlenen Bereich. */
function valuesCard(list, s) {
  const rows = ['kh', 'ca', ...R.EXTRA_KEYS.filter((p) => s.active.includes(p))].map((p) => [p, C.measurements(list, p).at(-1)]).filter(([, m]) => m);
  if (!rows.length) return '';
  const off = rows.filter(([p, m]) => R.rating(p, m.value, s)).length;
  const wish = (p) => (p === 'mg' && !(s.mgFactor > 0) ? 0 : s[TARGETS[p]]);
  return `<section class="card stack wide"><div class="row"><h2>${t`Messwerte`}</h2><span class="small ${off ? 'off' : 'ok'}">${off ? t`${off} von ${rows.length} außerhalb` : t`alle im Bereich`}</span></div>
    <ul class="dials">${rows.map(([p, m]) => `<li><button type="button" data-act="trend" data-param="${p}">${dial(p, m.value, s, wish(p))}
      <span class="gname">${shortName(p)}</span><span class="small ${LEVELS[R.level(p, m.value, s)]}">${rateText(p, m.value, s)}</span>${saltNow(p, list, s)}
      <span class="small muted"><span class="sr">${t`empfohlener Bereich`} </span>${rangeText(p, s)}</span><span class="small muted">${ago(m.date)}</span></button></li>`).join('')}</ul>
    <p class="muted small"><i class="swatch good"></i>${t`empfohlener Bereich`} <i class="wishkey"></i>${t`dein Wunschwert`}</p></section>`;
}
/** Messungen eines Tages nebeneinander im Logbuch. */
const dayDials = (list) => `<ul class="dials day">${R.RANGE_KEYS.flatMap((p) => list.filter((e) => e.param === p)).map((e) => `<li><button type="button" data-act="edit" data-id="${esc(e.id)}">${dial(e.param, e.value, store.settings)}
  <span class="gname">${shortName(e.param)}</span></button></li>`).join('')}</ul>`;

function taskRow(e) {
  const when = e.left < 0 ? t`seit ${-e.left} ${e.left === -1 ? t`Tag` : t`Tagen`} fällig` : e.left === 0 ? t`heute fällig` : e.left === 1 ? t`morgen` : t`in ${e.left} Tagen`;
  return `<li class="task"><button data-act="task" data-id="${esc(e.id)}"><span>${esc(e.data.text)}
    <span class="small ${e.left <= 0 ? 'off' : 'muted'}">${when}</span></span></button><button class="btn soft" data-act="done" data-id="${esc(e.id)}" aria-label="${t`${esc(e.data.text)} erledigt`}">${t`Erledigt`}</button></li>`;
}
// --- Mitteilungen ---
function remindNote() {
  const off = `<p class="muted small">${t`Fällige Aufgaben stehen unter „Heute“. Auf Wunsch bekommst du dazu eine Mitteilung, auch wenn die App geschlossen ist.`}</p>`;
  if (Push.isOld()) return `<div class="note"><b>${t`Mitteilungen gehen jetzt ohne Google Sheet.`}</b> ${t`Tippe auf „Mitteilungen“ und schalte sie dafür einmal neu ein.`}</div>`;
  if (!Push.isOn() || Push.isBlocked()) return off;
  if (Push.trouble() === 'error') return `<div class="note warn"><b>${t`Mitteilungen sind gestört.`}</b> ${t`AquaCalc versucht es beim nächsten Öffnen wieder.`}</div>`;
  return `<p class="muted small">${t`Mitteilungen auf diesem Gerät: täglich ab ${Push.hour()} Uhr, solange etwas fällig ist.`}</p>`;
}
function openRemind() {
  const title = t`Mitteilungen`;
  if (demo) { openSheet(title, `<p>${t`In der Demo gibt es keine Mitteilungen.`}</p>`); return; }
  if (Push.support() === 'install') {
    openSheet(title, `<p>${t`Am iPhone und iPad gibt es Mitteilungen nur, wenn AquaCalc auf dem Home-Bildschirm liegt.`}</p><ol class="steps"><li>${t`In Safari auf <b>Teilen</b> tippen, dann <b>Zum Home-Bildschirm</b>.`}</li><li>${t`AquaCalc von dort öffnen und hier weitermachen.`}</li></ol>`);
    return;
  }
  if (Push.support() === 'none') { openSheet(title, `<p>${t`Dieser Browser kann keine Mitteilungen empfangen.`}</p>`); return; }
  if (Push.isBlocked()) {
    openSheet(title, `<p>${t`Mitteilungen sind für AquaCalc nicht erlaubt. Am iPhone änderst du das unter <b>Einstellungen → Mitteilungen → AquaCalc</b>, am Computer in den Einstellungen des Browsers.`}</p>`);
    return;
  }
  const on = Push.isOn();
  openSheet(title, `<p>${t`Ist etwas fällig, meldet sich AquaCalc auf diesem Gerät einmal am Tag, bis du die Aufgabe erledigt hast. Das gilt für alle deine Aquarien.`}</p>
    <label class="field"><span>${t`Ab wann am Tag`}</span><select name="hour">${Array.from({ length: 17 }, (_, i) => i + 6).map((h) => `<option value="${h}"${h === Push.hour() ? ' selected' : ''}>${t`${h} Uhr`}</option>`).join('')}</select></label>
    ${account.signedIn ? '' : `<p class="muted small">${t`Mit einem Profil gilt „Erledigt“ auch für die Mitteilungen auf deinen anderen Geräten.`}</p>`}
    <p class="muted small">${t`Dein Gerät verschlüsselt die Mitteilungen und gibt sie an einen Dienst bei Cloudflare, der sie zur richtigen Zeit verschickt. Er sieht nur Empfangsadresse und Uhrzeiten, keine Aufgaben.`} <a href="${privacyPage}">${t`Datenschutz`}</a></p>
    <button class="btn">${on ? t`Speichern und testen` : t`Einschalten`}</button>${on ? `<button type="button" class="btn danger" data-act="remindoff">${t`Ausschalten`}</button>` : ''}`, (f) => {
    const btn = $('form .btn:not([type=button])', sheet);
    btn.disabled = true;
    Push.enable(Number(f.elements.hour.value)).then(() => {
      if (sheet.contains(f)) sheet.close();
      toast(t`Eingeschaltet, eine Testmitteilung ist unterwegs.`);
    }, (err) => {
      if (sheet.contains(f)) { $('.error', f).textContent = err.message; btn.disabled = false; } else toast(err.message);
    }).finally(() => {
      render();
    });
    return t`Wird eingeschaltet …`;
  });
}
async function remindOff() {
  sheet.close();
  await Push.disable();
  render();
  toast(t`Mitteilungen sind aus.`);
}
const openTasks = () => tanks.list.flatMap(({ uid, store: s }) => s.entries.filter((e) => e.type === 'r')
  .map((e) => ({ uid, name: s.settings.name, text: e.data.text, date: e.date })));
/** Vor dem Trennen oder Löschen: An dieses Aquarium soll niemand mehr erinnern, auch nicht eine frühere Fassung des Skripts. */
function forgetRemind(s) {
  Push.soon();
  if (s.sync?.url && !demo) stopReminders(s.sync, Push.sheetId()).catch(() => {});
}
// --- ICP-Analysen ---
const reports = (list) => list.filter((e) => e.type === 'i').sort((a, b) => (a.date < b.date ? 1 : -1));
const icpTitle = (e) => `${t`ICP-Analyse`}${e.data.lab ? ` ${esc(e.data.lab)}` : ''}`;
const icpNum = (n) => fmt(n, n >= 100 ? 0 : n >= 10 ? 1 : n >= 1 ? 2 : 3);
const offCount = (e) => Object.entries(e.data.values).filter(([k, v]) => I.rate(k, v, store.settings)).length;
const dateTiny = lang === 'de' ? (iso) => iso.split('-').map((x, i) => (i ? Number(x) : x.slice(2))).reverse().join('.')
  : dfmt({ day: 'numeric', month: 'short', year: '2-digit' });
const icpMark = (k, v) => {
  const r = I.rate(k, v, store.settings);
  return `<b class="${r ? 'off' : ''}">${v === 0 ? t`n. n.` : icpNum(v)}</b>${r ? `<span class="off" role="img" aria-label="${r < 0 ? t`zu niedrig` : t`zu hoch`}">${r < 0 ? '▼' : '▲'}</span>` : ''}`;
};
/** Alle Analysen im Vergleich: Elemente als Zeilen, die neuesten Berichte als Spalten. */
function icpView(list) {
  const all = reports(list);
  const add = `<div class="btns"><button class="btn" data-act="icpnew">${t`Berichte einlesen`}</button><button class="btn soft" data-act="icpmanual">${t`Von Hand eintragen`}</button></div>`;
  if (!all.length) {
    return `<section class="card stack wide"><h2>${t`ICP-Analysen`}</h2>
      <p>${t`Lies die Berichte deines Labors als PDF oder CSV ein, gern mehrere auf einmal. Danach siehst du hier jedes Element im Vergleich.`}</p>${add}
      <p class="muted small">${t`Erkannt werden ${I.LAB_NAMES.join(', ')} und die meisten anderen Berichte mit Elementnamen und Einheiten.`}</p></section>`;
  }
  const cols = all.slice(0, 6);
  const [last] = all;
  const off = offCount(last);
  const rows = I.GROUPS.map(([name, keys]) => {
    const have = keys.filter((k) => cols.some((e) => e.data.values[k] !== undefined)
      && (icpAll || I.rate(k, last.data.values[k] ?? NaN, store.settings)));
    return have.length ? `<tr><th colspan="${cols.length + 1}" scope="colgroup">${name}</th></tr>${have.map((k) => `<tr>
      <th scope="row"><button data-act="icptrend" data-k="${k}">${I.ELEMENTS[k].name}<span class="muted small">${I.ELEMENTS[k].unit}</span></button></th>
      ${cols.map((e) => `<td>${e.data.values[k] === undefined ? '<span class="muted">–</span>' : icpMark(k, e.data.values[k])}</td>`).join('')}</tr>`).join('')}` : '';
  }).join('');
  return `<section class="card stack wide"><div class="row"><h2>${t`ICP-Analysen`}</h2><span class="muted small">${all.length === 1 ? t`1 Bericht` : t`${all.length} Berichte`}</span></div>
      <p>${t`Neueste Probe vom`} <b>${dateFull(last.date)}</b>${last.data.lab ? ` (${esc(last.data.lab)})` : ''}: ${off ? `<b class="off">${t`${off} von ${last.value} Werten`}</b> ${t`außerhalb des Bereichs.`}` : t`alle ${last.value} Werte im Bereich.`}</p>${add}</section>
    <section class="card stack wide"><h2>${t`Vergleich`}</h2>
      ${segment('icpall', icpAll ? '1' : '', [['', t`Auffällige`], ['1', t`Alle Werte`]])}
      ${rows ? `<div class="scroll"><table class="matrix"><thead><tr><td></td>${cols.map((e) => `<th scope="col"><button data-act="icp" data-id="${esc(e.id)}" aria-label="${t`Analyse vom ${dateFull(e.date)}`}">${dateTiny(e.date)}</button></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted small">${t`Tippe auf ein Element für den Verlauf oder auf ein Datum für den ganzen Bericht. ▲ zu hoch, ▼ zu niedrig, n. n. nicht nachweisbar.`}</p>` : `<p class="ok">${t`In der neuesten Analyse ist alles im Bereich`}</p>`}</section>
    <section class="card stack wide"><h2>${t`Alle Berichte`}</h2><ul class="log plain">${all.map((e) => `<li><button data-act="icp" data-id="${esc(e.id)}"><span>${dateFull(e.date)}
      <span class="muted small">${esc(e.data.lab || t`Labor nicht angegeben`)} · ${t`${e.value} Werte,`} ${offCount(e) ? t`${offCount(e)} außerhalb des Bereichs` : t`alle im Bereich`}</span></span></button></li>`).join('')}</ul></section>`;
}
function openIcpTrend(k) {
  const el = I.ELEMENTS[k];
  const [lo, hi] = I.icpRange(k, store.settings);
  const points = reports(store.entries).filter((e) => e.data.values[k] !== undefined).reverse()
    .map((e) => ({ id: e.id, date: e.date, value: e.data.values[k], lab: e.data.lab }));
  openSheet(`${el.name} in ${el.unit}`, `<p class="muted small"><i class="swatch"></i>${t`Bereich ${icpNum(lo)} bis ${icpNum(hi)} ${el.unit}`}</p>
    <div class="chart" id="trend"></div>
    <ul class="log plain">${points.toReversed().map((p) => `<li><button type="button" data-act="icp" data-id="${esc(p.id)}"><span class="row"><span>${dateFull(p.date)}<br><span class="muted small">${esc(p.lab)}</span></span><span>${icpMark(k, p.value)}</span></span></button></li>`).join('')}</ul>`);
  lineChart($('#trend', sheet), { points, band: [lo, hi], minSpan: (hi - lo) * 1.4, color: 'var(--accent)', label: `${el.name} in ${el.unit}`, fmt: icpNum, fmtDate: dateTiny });
}

// --- Fotos ---
const thumb = (p) => `<img class="thumb" data-photo="${esc(p.id)}" alt="">`;
const ICONS = {
  fish: '<path d="M3 12c3-5 9-6 13-2l4-3v10l-4-3c-4 4-10 3-13-2Z"/><path d="M8 11.5h.01"/>',
  coral: '<path d="M12 21v-9M12 16l-5-4V7M12 14l5-4V5M12 12V3M7 10 4 8M17 8l3-2M8 21h8"/>',
  other: '<path d="M3 19h18M6 19a7 7 0 1 1 13-3.5 4.5 4.5 0 0 1-9 0 2.5 2.5 0 0 1 5 0"/>',
};
/** Bild der Art, ohne Bild ein Zeichen für die Gruppe. */
const speciesPic = (id, group) => (Object.hasOwn(PICTURES, id ?? '') ? `<img class="thumb" src="species/${id}.webp" alt="" loading="lazy">`
  : `<svg class="thumb none" viewBox="0 0 24 24" aria-hidden="true">${ICONS[group] ?? ICONS.other}</svg>`);
/** Eigenes Foto, sonst das Bild der Art. */
const animalPic = (e) => (photos.of(e.id)[0] ? thumb(photos.of(e.id)[0]) : speciesPic(e.data.art, e.data.group));
const photoGrid = (items) => `<div class="photos">${items.map((p) => `<button type="button" data-act="photo" data-id="${esc(p.id)}" aria-label="${t`Foto vom ${dateFull(p.date)}`}${p.text ? `: ${esc(p.text)}` : ''}">${thumb(p)}</button>`).join('')}</div>`;
let photoLimit = 12;
function photoCard() {
  const all = photos.items;
  return `<section class="card stack"><h2>${t`Fotos`}</h2>
    ${all.length ? photoGrid(all.slice(0, photoLimit)) : `<p class="muted">${t`Halte fest, wie sich dein Becken entwickelt. Tippe auf ein Foto, um es groß zu sehen.`}</p>`}
    <div class="btns"><button class="btn soft" data-act="addphoto" data-owner="tank">${t`Foto hinzufügen`}</button>
    ${photos.of('tank').length > 1 ? `<button class="btn soft" data-act="compare" data-owner="tank">${t`Vergleichen`}</button>` : ''}
    ${all.length > photoLimit ? `<button class="btn soft" data-act="morephotos">${t`Weitere ${all.length - photoLimit} zeigen`}</button>` : ''}</div></section>`;
}
/** Früher und heute nebeneinander, für jede Koralle mit Fotos von verschiedenen Tagen. */
function growthCard(list) {
  const rows = list.filter((e) => e.type === 'a' && e.data.group === 'coral' && !e.data.gone)
    .map((e) => [e, growthPair(photos.of(e.id))]).filter(([, pair]) => pair);
  const corals = list.some((e) => e.type === 'a' && e.data.group === 'coral' && !e.data.gone);
  if (!rows.length && !corals) return '';
  return `<section class="card stack"><h2>${t`Wachstum der Korallen`}</h2>
    ${rows.length ? `<ul class="growth">${rows.map(([e, [a, b]]) => `<li><button data-act="compare" data-owner="${esc(e.id)}">
      <span class="duo">${thumb(a)}${thumb(b)}</span><span><b>${esc(e.data.name)}</b><span class="muted small">${t`${span(a.date, b.date)} Unterschied, ${photos.of(e.id).length} Fotos`}</span></span></button></li>`).join('')}</ul>`
    : `<p class="muted">${t`Fotografiere eine Koralle alle paar Wochen aus demselben Blickwinkel. Ab dem zweiten Foto siehst du hier den Vergleich.`}</p>`}</section>`;
}
/** Bilder kommen verzögert aus der Datenbank und werden nachgetragen. */
function loadPhotos(root) {
  root.querySelectorAll('img[data-photo]:not([src])').forEach(async (img) => {
    try { const url = await photos.url(img.dataset.photo); if (url) img.src = url; } catch { /* Platzhalter bleibt */ }
  });
}

// --- Aquarien ---
const dueCount = (s) => R.tasks(s.entries, C.today()).filter((e) => e.left <= 0).length;
function tankRows() {
  return `<ul class="log plain tanks">${tanks.list.map(({ id, store: s }) => {
    const kh = C.measurements(s.entries, 'kh').at(-1);
    const due = dueCount(s);
    return `<li><button type="button" class="pick" data-act="tankopen" data-id="${id}" aria-current="${id === tanks.active}"><span><b>${esc(tankName(s))}</b>
      <span class="muted small">${id === tanks.active ? `${t`Ausgewählt`} · ` : ''}${t`${fmt(s.settings.volume)} Liter`}${kh ? ` · KH ${val('kh', kh.value)} ${ago(kh.date)}` : ''}</span>
      ${due ? `<span class="small off">${due === 1 ? t`1 Aufgabe fällig` : t`${due} Aufgaben fällig`}</span>` : ''}</span></button>
      <button type="button" class="btn soft" data-act="tankedit" data-id="${id}" aria-label="${t`${esc(tankName(s))} bearbeiten`}">${t`Bearbeiten`}</button></li>`;
  }).join('')}</ul>`;
}
const newTankBtn = `<button type="button" class="btn soft" data-act="tankedit">${t`Weiteres Aquarium anlegen`}</button>`;

function openTank(id) {
  if (id === tanks.active) { sheet.close(); return; }
  try { tanks.open(id); } catch { toast(t`Wechsel fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.`); return; }
  showTank();
}
/** Zeigt das gewählte Aquarium; Reste des vorigen (Rückgängig, offenes Blatt) verschwinden. */
function showTank() {
  hideToast();
  icpFile++;
  if (sheet.open) sheet.close();
  store = tanks.store;
  watch(store);
  photos.use(tanks.active);
  photoLimit = 12;
  go(view === 'more' || view === 'history' ? view : 'today');
  account.soon();
}
function openTankForm(id) {
  const tank = tanks.list.find((x) => x.id === id);
  const s = tank?.store.settings;
  const first = tank && s.updatedAt === 0 && !tank.store.entries.length;
  openSheet(first ? t`Aquarium einrichten` : tank ? t`Aquarium bearbeiten` : t`Weiteres Aquarium`, `
    ${field(t`Name`, 'name', s?.name ?? '', '', 'text').replace('maxlength="60"', `maxlength="40" placeholder="${t`Zum Beispiel Wohnzimmer`}"`)}
    ${field(t`Volumen`, 'volume', tank && !first ? input(s.volume) : '', t`Liter netto`)}
    ${tank ? '' : `<label class="check"><input type="checkbox" name="copy" checked><span>${t`Lösungen, Wunschwerte und Bereiche von „${esc(tankName())}“ übernehmen`}</span></label>`}
    <button class="btn">${tank ? t`Speichern` : t`Anlegen`}</button>
    ${tank && tanks.list.length > 1 ? `<button type="button" class="btn danger" data-act="tankdelete" data-id="${id}">${t`Aquarium löschen`}</button>` : ''}`, (f) => {
    const name = f.elements.name.value.trim();
    const volume = C.parseNumber(f.elements.volume.value);
    if (!tank && !name) return t`Bitte einen Namen eingeben.`;
    if (!(volume > 0)) return t`Bitte das Volumen in Litern eingeben.`;
    try {
      if (tank) {
        tank.store.saveSettings({ name, volume });
        toast(t`Gespeichert`);
        render();
      } else {
        tanks.open(tanks.create({ ...(f.elements.copy.checked && store.settings), name, volume }));
        showTank();
        go('today');
        toast(t`${name} ist angelegt`);
      }
    } catch { return t`Nicht gespeichert: Der Speicher des Browsers ist voll oder gesperrt.`; }
    return '';
  });
}
function askDeleteTank(id) {
  const tank = tanks.list.find((x) => x.id === id);
  openSheet(t`${esc(tankName(tank.store))} löschen?`, `<p>${account.signedIn ? t`Alle Einträge, Fotos und Einstellungen dieses Aquariums werden auf allen Geräten mit deinem Profil gelöscht. Das lässt sich nicht rückgängig machen. Deine anderen Aquarien bleiben.`
    : t`Alle Einträge, Fotos und Einstellungen dieses Aquariums werden von diesem Gerät entfernt. Das lässt sich nicht rückgängig machen. Deine anderen Aquarien bleiben.`}</p>
    <button type="button" class="btn soft" data-act="backup">${t`Vorher sichern`}</button><button class="btn danger">${t`Endgültig löschen`}</button>`, () => {
    const name = tankName(tank.store);
    forgetRemind(tank.store);
    if (!demo) tank.store.entries.filter((e) => e.type === 'g' && e.data.key).forEach((e) => Feed.drop(e.data.key));
    account.forget(tank.uid);
    try { tanks.remove(id); } catch { return t`Löschen fehlgeschlagen.`; }
    showTank();
    toast(t`${name} ist gelöscht`);
    photos.clearTank(id).catch(() => toast(t`Die Fotos ließen sich nicht löschen.`));
    return '';
  });
}

const taskCard = (due) => (due.length ? `<section class="card wide"><h2>${t`Heute fällig`}</h2><ul class="log plain">${due.map(taskRow).join('')}</ul></section>` : '');

function welcome() {
  const s = store.settings;
  if (s.updatedAt === 0 && !store.entries.length) {
    return `<section class="card stack wide"><h2>${t`Willkommen bei AquaCalc`}</h2>
      <p>${t`Die App begleitet dein Riffaquarium: Wasserwerte, Dosierung, Aufgaben, Tiere und Fotos. Ein Konto brauchst du nicht, alles bleibt auf diesem Gerät.`}</p>
      <div class="btns"><button class="btn" data-act="tankedit" data-id="${tanks.active}">${t`Aquarium einrichten`}</button>
      <button class="btn soft" data-act="takeover">${t`Vorhandene Daten einlesen`}</button>${account.welcome()}
      <button class="btn soft" data-act="help">${t`Wie funktioniert das?`}</button></div>
      ${langPick()}</section>`;
  }
  return `<section class="card stack wide"><h2>${t`Los geht’s mit ${esc(tankName())}`}</h2>
    <p>${t`Aus zwei Messungen von KH und Calcium berechnet die App, wie viel dein Becken verbraucht und wie viel du täglich dosieren solltest.`}</p>
    <div class="btns">${s.system === 'none' ? `<button class="btn" data-act="add">${t`Messung eintragen`}</button>` : `<button class="btn" data-act="add" data-type="d">${t`Pumpendosis eintragen`}</button>`}
    <button class="btn soft" data-act="takeover">${t`Vorhandene Daten einlesen`}</button></div>
    <p class="small">${t`Eingestellt sind ${fmt(s.volume)} Liter und das Dosiersystem „${esc(systemLabel(s))}“. Nutzt du ein anderes, wähle es zuerst aus, sonst stimmt die Dosis nicht.`}</p>
    <div><button class="btn soft" data-act="system">${t`Dosiersystem wählen`}</button></div></section>`;
}

function heroEmpty(list, day) {
  if (store.settings.system !== 'none' && ['kh', 'ca'].every((p) => C.doseOn(list, p, day) === null)) {
    return `<section class="hero wide"><h2>${t`Pumpendosis fehlt`}</h2><p>${t`Ohne die laufende Tagesdosis lässt sich kein Verbrauch berechnen.`}</p>
      <button class="btn" data-act="add" data-type="d">${t`Pumpendosis eintragen`}</button></section>`;
  }
  return `<section class="hero wide"><h2>${t`Noch keine Empfehlung`}</h2>
    <p>${t`Dafür braucht es zwei Messungen von KH oder Calcium an verschiedenen Tagen, am besten mit mindestens 3 Tagen Abstand.`}${changedNote(list)}</p>
    <button class="btn" data-act="add">${t`Messung eintragen`}</button></section>`;
}

/** Nach einem Wechsel zählen frühere Messungen nicht mehr. */
function changedNote(list) {
  const from = C.since(list, store.settings);
  return from ? ` ${t`Seit der Umstellung am ${dateLong(from)} zählen nur neue Messungen.`}` : '';
}
const baseNote = (s) => (s.base ? `<p class="small">${t`${D.BASE_NAMES[s.base]} läuft mit. Die Dosis ist das, was daneben noch fehlt.`}</p>` : '');
const systemLabel = (s) => (s.system === 'none' ? D.BASE_NAMES[s.base || 'reactor'] : s.system === 'single' ? s.khBrand : `${s.khBrand} + ${s.caBrand}`);
const reactorBtn = `<button type="button" class="btn soft" data-act="reactor">${t`Kalkreaktor einstellen`}</button>`;
/** Was nach der Messung angepasst wurde, mit dem Ergebnis der nächsten Messung. Gehört über den Tag zur Messung. */
const CHANGES = ['x', 'd', 'n'];
function dayChanges(list) {
  if (!list.length) return '';
  const results = C.outcome(store.entries, list[0].date).sort((a, b) => R.RANGE_KEYS.indexOf(a.param) - R.RANGE_KEYS.indexOf(b.param));
  const next = results.filter((r) => r.to).map((r) => `<span>${shortName(r.param)} ${val(r.param, r.from.value)} → <b>${val(r.param, r.to.value)}</b> (${dateShort(r.to.date)})</span>`);
  const swap = list.some((e) => e.data?.water === 'ro') && C.diluted(store.entries, 'sal', store.settings, list[0].date);
  return `<div class="changes"><h4>${list.every((e) => e.data?.kind === 'note') ? t`Notiz` : t`Danach angepasst`}</h4>${list.map((e) => `<button type="button" data-act="edit" data-id="${esc(e.id)}"><span class="${e.param}"><i class="key ${e.param}"></i>${entryTitle(e)}</span><b>${entryValue(e)}</b></button>`).join('')}
    ${swap && swap.from.date === list[0].date ? `<p class="small">${t`Rechnerisch danach: Salinität ${val('sal', swap.from.value)} → <b>${val('sal', swap.value)}</b>`}</p>` : ''}
    ${results.length ? `<p class="small muted">${next.length ? `${t`Nächste Messung:`} ${next.join(' ')}` : t`Die nächste Messung zeigt, was es gebracht hat.`}</p>` : ''}</div>`;
}

function mainHero(list, s, day, rec) {
  if (rec) return hero(rec);
  if (s.system === 'separate') {
    const plans = solutions(s).map((p) => C.plan(list, p, s, day)).filter(Boolean);
    if (plans.length) return planHero(plans, s);
  }
  if (s.system === 'none') {
    const use = ['kh', 'ca'].map((p) => [p, C.consumption(list, p, s)]).filter(([, c]) => c);
    if (use.length) return baseHero(use, s);
  }
  return heroEmpty(list, day);
}

/** Jede Lösung mit eigener Menge. */
function planHero(plans, s) {
  const next = plans.filter((x) => x.changed);
  return `<section class="hero wide">
    <h2>${next.length ? t`Empfohlene Tagesdosis` : t`Tagesdosis passt`}</h2>
    <ul class="plan">${plans.map((x) => `<li><span>${esc(brand(x.param, s))}<small>${x.changed ? t`aktuell ${fmt(x.current)} ml` : t`bleibt gleich`}${x.changed && x.withinNoise ? `, ${t`Unterschied im Messfehler`}` : ''}</small></span>
      <b>${fmt(x.dose, 1, 1)} <small>ml</small></b></li>`).join('')}</ul>
    ${baseNote(s)}
    ${next.length ? `<button class="btn" data-act="activateplan" data-doses="${next.map((x) => `${x.param}:${x.dose}`).join()}">${t`Ab heute so dosieren`}</button>` : ''}
  </section>`;
}

/** Ohne Pumpe: Reicht, was Kalkreaktor oder Kalkwasser liefert? */
function baseHero(use, s) {
  const [p, c] = use[0]; // KH, sonst Calcium
  const state = Math.abs(c.drift) <= c.tol ? 0 : Math.sign(c.drift);
  const name = s.base ? D.BASE_NAMES[s.base] : t`Versorgung`;
  return `<section class="hero wide">
    <h2>${state === 0 ? t`${name}: passt` : state < 0 ? t`${name}: liefert zu wenig` : t`${name}: liefert zu viel`}</h2>
    <p class="big">${signed(c.drift, p === 'kh' ? 2 : 1)} <small>${t`${DOSED[p].unit} pro Tag`}</small></p>
    <p>${state === 0 ? t`Die Änderung von ${DOSED[p].name} liegt innerhalb der Messgenauigkeit.` : t`So ändert sich ${DOSED[p].name} ohne weitere Zugaben.`}</p>
    ${use.length > 1 ? `<ul>${use.slice(1).map(([q, x]) => `<li><span>${DOSED[q].name}</span><b>${t`${signed(x.drift, 1)} ${DOSED[q].unit} pro Tag`}</b></li>`).join('')}</ul>` : ''}
    ${s.base === 'reactor' ? `<button class="btn" data-act="reactor">${t`Kalkreaktor einstellen`}</button>` : ''}
  </section>`;
}

function hero(r) {
  const s = store.settings;
  const cur = r.current.kh === r.current.ca ? `${fmt(r.current.kh)} ml` : `KH ${fmt(r.current.kh)} ml, Ca ${fmt(r.current.ca)} ml`;
  const drift = r.have.map((p) => {
    const d = r.drift[p];
    const stable = Math.abs(d) < (p === 'kh' ? 0.005 : 0.05);
    return `<li><span>${t`${PARAMS[p].name} mit dieser Dosis`}</span><b>${stable ? t`stabil` : t`${signed(d, p === 'kh' ? 2 : 1)} ${PARAMS[p].unit} pro Tag`}</b></li>`;
  }).join('');
  return `<section class="hero wide">
    <h2>${r.changed ? t`Empfohlene Tagesdosis` : t`Tagesdosis passt`}</h2>
    <p class="big">${fmt(r.dose, 1, 1)} <small>${s.system === 'single' ? 'ml' : t`ml je Lösung`}</small></p>
    <p>${r.changed ? t`Aktuell ${cur} (${signed(r.delta)} ml).` : t`Pumpe läuft bereits mit dieser Dosis.`}
      ${r.changed && r.withinNoise ? ` ${t`Der Unterschied liegt innerhalb der Messgenauigkeit von ±${fmt(r.err)} ml.`}` : ''}
      ${r.have.length === 1 ? ` ${t`Beruht vorerst nur auf ${PARAMS[r.have[0]].name}.`}` : ''}</p>
    <ul>${drift}</ul>
    ${baseNote(s)}
    ${r.changed ? `<button class="btn" data-act="activate" data-dose="${r.dose}">${t`Ab heute mit ${fmt(r.dose, 1, 1)} ml dosieren`}</button>` : ''}
  </section>`;
}

function paramItem(p, list, s, day) {
  const b = C.boost(list, p, s, day);
  const { name, unit } = DOSED[p];
  const title = `<b><i class="key"></i>${shortName(p)}</b>`;
  const single = s.system === 'single' && p !== 'mg';
  if (!b) {
    return item(p, title, t`Noch nicht gemessen.`, '', `<div><button class="btn soft" data-act="add">${t`Messung eintragen`}</button></div>`, { cls: p });
  }
  const c = C.consumption(list, p, s);
  let action;
  let sub = t`unter dem Wunschwert`;
  if (b.missing <= 1e-9 || (b.ml === 0 && !b.dayLimitReached)) action = `<p class="ok">${sub = t`Wunschwert erreicht`}</p>`;
  else if (b.dayLimitReached) {
    sub = t`Für heute reicht es`;
    action = `<div class="note">${t`Für heute reicht es: höchstens +${fmt(b.maxStep)} ${unit} pro Tag. Morgen geht es weiter.`}</div>`;
  } else if (single && p === 'ca') {
    action = `<div class="note">${t`${esc(s.khBrand)} hebt immer auch KH. Fehlt nur Calcium, gleiche es mit einem reinen Calciumpräparat aus, siehe Rechner.`}</div>`;
  } else {
    sub = t`Einmalgabe ${fmt(b.ml)} ml möglich`;
    action = `<div class="note stack"><p>${t`<b>Einmalgabe ${fmt(b.ml)} ml</b> hebt ${name} um ${fmt(b.ml / C.mlPerUnit(p, s), p === 'kh' ? 2 : 0)} ${unit}.`}${single ? ` ${t`Calcium steigt dabei um etwa ${fmt(b.ml / C.mlPerUnit('ca', s), 0)} mg/l.`}` : ''}
      ${b.limited ? t`Mehr als +${fmt(b.maxStep)} ${unit} pro Tag ist zu viel, der Rest verteilt sich auf insgesamt ${b.daysNeeded} Tage.` : ''}</p>
      ${s.system === 'duo' && p !== 'mg' ? `<p class="small muted">${t`Eine Gabe nur einer Lösung verschiebt das Verhältnis KH zu Ca.`}</p>` : ''}
      <div><button class="btn soft" data-act="book" data-param="${single ? 'both' : p}" data-ml="${b.ml}" style="background:var(--surface)">${t`${fmt(b.ml)} ml als gegeben buchen`}</button></div></div>`;
  }
  const need = c && (s.system === 'none' ? t`${fine(p, Math.max(0, -c.drift))} ${unit} pro Tag` : t`${fmt(c.need)} ml/Tag`);
  return item(p, title, sub, need ? `<b>${need}</b><span class="small muted">${useName(s)}</span>` : '', `
    <p class="row"><span>${t`Gemessen`} <b>${val(p, b.last.value)} ${unit}</b> <span class="muted small">${ago(b.last.date)}</span></span><span>${t`Wunsch ${val(p, b.target)}`}</span></p>
    ${b.pending > 0 ? `<p class="small muted">${t`Seither ${fmt(b.pending)} ml gegeben, geschätzt jetzt ${fmt(b.now, p === 'kh' ? 2 : 0)} ${unit}.`}</p>`
    : b.diluted ? `<p class="small muted">${t`Seither mit Osmosewasser verdünnt, geschätzt jetzt ${fmt(b.now, p === 'kh' ? 2 : 0)} ${unit}.`}</p>` : ''}
    ${action}
    ${c ? consumptionBlock(p, c, s) : `<p class="small muted">${s.system !== 'none' && C.doseOn(list, p, day) === null ? t`Für den Verbrauch fehlt die Pumpendosis. Trage 0 ein, wenn du nichts dosierst.` : `${t`Der Verbrauch erscheint nach der zweiten Messung.`}${changedNote(list)}`}</p>`}`, { cls: p, alert: c ? consumptionAlerts(p, c, s) : '' });
}

const useName = (s) => (s.base ? t`Restbedarf` : t`Verbrauch`);
/** Was den Verbrauch unbrauchbar macht, bleibt auch bei zugeklappter Zeile sichtbar. */
const consumptionAlerts = (p, c, s) => `${c.negative && !s.base ? `<div class="note warn"><b>${t`Messung prüfen.`}</b> ${t`Der Wert stieg stärker, als die Zugaben erklären. Verbrauch auf 0 gesetzt.`}</div>` : ''}
    ${c.days < 3 && p !== 'mg' ? `<div class="note warn"><b>${t`Kurzes Intervall.`}</b> ${t`Nur ${c.days} ${c.days === 1 ? t`Tag` : t`Tage`} zwischen den Messungen, das Ergebnis ist sehr ungenau.`}</div>` : ''}`;
function consumptionBlock(p, c, s) {
  const { unit } = DOSED[p];
  const over = c.negative && s.base; // mit Kalkreaktor ist das kein Messfehler
  return `<p class="row"><span>${useName(s)}</span><span>${s.system === 'none' ? `<b>${t`${fine(p, Math.max(0, -c.drift))} ${unit} pro Tag`}</b> <span class="muted small">±${fine(p, c.tol)}</span>`
    : `<b>${t`${fmt(c.need)} ml/Tag`}</b> <span class="muted small">±${fmt(c.err)}</span>`}</span></p>
    ${over && -c.total > c.err * c.days ? `<div class="note">${t`${D.BASE_NAMES[s.base]} liefert mehr, als dein Becken verbraucht. ${DOSED[p].name} steigt auch ohne Dosierung um ${fine(p, c.drift)} ${unit} pro Tag.`}</div>` : ''}
    ${store.entries.some((e) => e.type === 'n' && e.data.kind === 'ww' && e.data.water !== 'ro' && e.date >= c.prev.date && e.date < c.last.date)
    ? `<div class="note">${t`Zwischen den Messungen gab es einen Wasserwechsel. Er ist nicht eingerechnet und kann den Verbrauch verfälschen.`}</div>` : ''}
    <details data-key="calc-${p}"><summary>${t`Rechenweg`}</summary><table class="calc">
      <tr><td>${t`${dateLong(c.prev.date)} bis ${dateLong(c.last.date)}`}</td><td>${c.days} ${c.days === 1 ? t`Tag` : t`Tage`}</td></tr>
      <tr><td>${t`Pumpe`}</td><td>${fmt(c.pump)} ml</td></tr>
      <tr><td>${t`+ Einzelgaben`}</td><td>${fmt(c.extra)} ml</td></tr>
      <tr><td>${t`− Änderung ${signed(c.change, 2)} ${unit} × ${fmt(c.mpe, 2)} ml`}</td><td>${signed(-c.change * c.mpe)} ml</td></tr>
      ${c.loss ? `<tr><td>${t`− Verdünnung durch Osmosewasser ${fmt(c.loss, 2)} ${unit} × ${fmt(c.mpe, 2)} ml`}</td><td>${signed(-c.loss * c.mpe)} ml</td></tr>` : ''}
      <tr><td><b>${t`Verbrauch gesamt`}</b></td><td><b>${fmt(c.total)} ml</b></td></tr></table></details>`;
}

/** Passen KH und Calcium zusammen? Verbrauch und bisher dosierte Mengen in einer Zeile; `reset` = Neubeginn des Vergleichs. */
function balanceItem(m, b, reset) {
  if (!m && !b && !reset) return '';
  const max = b && Math.max(b.kh.total, b.ca.total);
  const body = `${m ? `<div><h3>${t`Verbrauch KH und Ca`}</h3>${m.warn ? '' : `<p class="ok">${t`Passt zusammen, die gleiche Dosis ist stimmig.`}</p>`}
      <p class="small muted">${t`Unterschied ${fmt(m.diff)} ml/Tag bei ±${fmt(m.noise)} ml Messgenauigkeit.`}</p></div>` : ''}
    ${b ? `<div class="row"><h3>${t`Dosierte Mengen`}</h3><span class="muted small">${t`seit ${dateLong(b.start)}`}</span></div>
    ${['kh', 'ca'].map((p) => amountBar(p, b[p], max)).join('')}
    ${b.warn ? '' : `<p class="ok">${t`KH und Ca sind im Gleichgewicht`}</p>`}` : reset ? `<p class="small muted">${t`Der Vergleich der dosierten Mengen beginnt am ${dateLong(reset)} neu.`}</p>` : ''}`;
  const alert = `${m?.warn ? `<div class="note warn">${t`<b>${PARAMS[m.higher].name}-Verbrauch ist höher,</b> um ${fmt(m.diff)} ml/Tag. Das ist mehr als die Messgenauigkeit (±${fmt(m.noise)}). Mit gleicher Dosis driftet ein Wert langsam weg: Messungen gegenprüfen und beobachten.`}</div>${store.settings.system === 'duo' ? `<p class="small muted">${t`Bleibt der Unterschied, kannst du auf eigene Mengen je Lösung umstellen.`}</p><div><button class="btn soft" data-act="system" data-id="own-separate">${t`Einzeln dosieren`}</button></div>` : ''}` : ''}
    ${b?.warn ? `<div class="note warn"><b>${t`Ungleich dosiert.`}</b> ${t`Von ${esc(brand(b.less))} kamen ${fmt(Math.abs(b.diff), 0)} ml weniger ins Becken. Auf Dauer droht eine Ionenverschiebung.`}</div>
      <div><button class="btn soft" data-act="balancereset">${t`Vergleich zurücksetzen`}</button></div>` : ''}`;
  const off = Boolean(m?.warn || b?.warn);
  return item('balance', `<b>${t`Gleichgewicht`}</b>`, off ? t`KH und Ca laufen auseinander` : m || b ? t`KH und Ca passen zusammen` : t`Vergleich zurückgesetzt`, '', body, { off, alert });
}
const amountBar = (p, x, max) => `<div class="${p}"><div class="row small"><span>${esc(brand(p))}</span><span><b>${fmt(x.total, 0)} ml</b>${x.extra ? ` <span class="muted">${t`davon ${fmt(x.extra, 0)} einzeln`}</span>` : ''}</span></div>
      <div class="bar" style="width:${(x.total / max) * 100}%"></div></div>`;

function amountsItem(b) {
  if (!b) return '';
  const max = Math.max(...b.list.map((x) => x.total));
  return item('amounts', `<b>${t`Dosierte Mengen`}</b>`, t`seit ${dateLong(b.start)}`, '', b.list.map((x) => amountBar(x.param, x, max)).join(''));
}

/** Dosieren hebt die Salinität: wie stark, und wie viel Beckenwasser dafür gegen Osmosewasser zu tauschen ist. */
function saltItem(list, s, day) {
  const last = C.measurements(list, 'sal').at(-1);
  const rise = C.saltRise(list, s, day, last?.value || undefined);
  if (!rise || rise.liters < 0.05) return '';
  const calc = C.diluted(list, 'sal', s, day);
  const state = last ? R.rating('sal', calc?.value ?? last.value, s) : 0;
  const liters = fmt(rise.liters, rise.liters < 10 ? 1 : 0);
  const now = last ? `${t`Zuletzt gemessen: ${val('sal', last.value)} PSU, ${ago(last.date)}.`}${calc ? ` ${t`Nach dem Tausch gegen Osmosewasser rechnerisch ${val('sal', calc.value)} PSU.`}` : ''}` : t`Noch nicht gemessen, gerechnet mit 35 PSU.`;
  return item('saltrise', `<b>${t`Salinität durch Dosierung`}</b>`, state < 0 ? t`Vorerst nichts tauschen` : t`jede Woche gegen Osmosewasser tauschen`, state < 0 ? '' : `<b>${t`${liters} l`}</b>`, `
    <p class="row"><span>${t`Anstieg`}</span><b>${t`etwa ${signed(rise.perMonth, 2)} PSU im Monat`}</b></p>
    ${state < 0 ? `<div class="note">${t`<b>Vorerst nichts tauschen.</b> Die Salinität liegt unter deinem Bereich und steigt durch die Dosierung langsam an.`}</div>`
    : `<div class="note">${t`<b>Tausche einmal pro Woche ${liters} Liter Beckenwasser gegen Osmosewasser,</b> dann bleibt die Salinität gleich.`}</div>
      <p class="small muted">${t`Beim Wasserwechsel geht es auch: Ersetze für jede Woche seit dem letzten Wechsel ${liters} Liter des neuen Salzwassers durch Osmosewasser.`}</p>`}
    <p class="small muted">${now} ${t`Abschäumer und Wasserproben entziehen auch Salz. Miss deshalb regelmäßig nach.`}</p>`, { alert: state > 0 ? `<div class="note warn">${t`Die Salinität liegt schon über deinem Bereich. Senke sie zuerst mit dem Rechner „Salz“.`}</div>` : '' });
}

const doseName = (p) => (p === 'both' ? 'KH + Ca' : DOSED[p].name);
const eventName = (e) => ({ ww: e.data.water === 'ro' ? t`Gegen Osmosewasser getauscht` : t`Wasserwechsel`, set: t`Versorgung umgestellt` })[e.data.kind];
const entryTitle = (e) => (e.type === 'i' ? icpTitle(e) : e.type === 'l' ? t`${esc(L.lampNames(e.data).join(', '))} eingestellt` : e.type === 'n' ? (eventName(e) ? `${eventName(e)}${e.data.text ? `: ${esc(e.data.text)}` : ''}` : esc(e.data.text))
  : e.type === 'm' ? t`${R.info(e.param).name} gemessen` : e.type === 'x' ? t`${doseName(e.param)}-Einzelgabe`
  : `${t`Pumpendosis`}${e.param === 'both' ? '' : ` ${DOSED[e.param].name}`}`);
const entryValue = (e) => (e.type === 'i' ? t`${e.value} Werte` : e.type === 'n' ? (e.data.kind === 'ww' ? t`${fmt(e.value)} l` : '') : e.type === 'l' ? ''
  : e.type === 'm' ? `${val(e.param, e.value)} ${R.info(e.param).unit}` : e.type === 'x' ? `${fmt(e.value)} ml` : t`${fmt(e.value)} ml/Tag`);

function field(label, name, value = '', hint = '', mode = 'decimal') {
  return `<label class="field"><span>${label}${hint ? ` <em>${hint}</em>` : ''}</span>
    <input name="${name}" value="${esc(value)}" inputmode="${mode}" autocomplete="off"${mode === 'text' ? ' maxlength="60"' : ''}></label>`;
}
// Vorschläge unter einem Textfeld. Eigene Knöpfe statt <datalist>: Das zeigt nicht jeder Browser an.
let picks = null; // {name, find}: Feld und passende Vorschläge zum Text, je Blatt höchstens eine Liste
const pickField = (label, name, value, hint, find) => {
  picks = { name, find };
  return `${field(label, name, value, hint, 'text')}<div class="chips" id="picks">${pickButtons(value)}</div>`;
};
const pickButtons = (text) => picks.find(text.trim().toLowerCase()).map((x) => `<button type="button" data-act="pick" data-v="${esc(x)}" aria-pressed="${x.toLowerCase() === text.trim().toLowerCase()}">${esc(x)}</button>`).join('');
function drawPicks() {
  const box = $('#picks', sheet);
  if (box) box.innerHTML = pickButtons($('form', sheet).elements[picks.name].value);
}
const segment = (act, active, items) => `<div class="seg" role="group">${items
  .map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${v === active}">${l}</button>`).join('')}</div>`;

// --- Sprache ----------------------------------------------------------
const langPick = () => segment('lang', lang, Object.entries(LANGS));
const VIEW_KEY = 'aquacalc.view'; // welche Seite nach dem Neuladen offen sein soll
function switchLang(next) {
  if (next === lang) return;
  try { saveLang(next); sessionStorage.setItem(VIEW_KEY, view); } catch { toast(t`Speichern fehlgeschlagen.`); return; }
  location.reload();
}
/** Feste Texte aus index.html übersetzen. */
function translatePage() {
  document.documentElement.lang = lang;
  if (lang === 'de') return;
  $('link[rel=manifest]').href = 'manifest.en.webmanifest';
  $('meta[name=description]').content = t`Riffaquarium im Griff: Wasserwerte, Dosierung, Rechner, Aufgaben und Tiere.`;
  $('#help span').textContent = t`Hilfe`;
  const nav = $('.nav');
  nav.setAttribute('aria-label', t`Bereiche`);
  $('.add', nav).setAttribute('aria-label', t`Eintrag hinzufügen`);
  $('.add span', nav).textContent = t`Eintragen`;
  for (const [name, label] of [['today', t`Heute`], ['history', t`Verlauf`], ['calc', t`Rechner`], ['tank', t`Becken`]]) $(`[data-view=${name}]`, nav).lastChild.textContent = label;
}

// --- Rechner ----------------------------------------------------------
const tools = createTools({ field, segment, fmt, input, esc }, {
  settings: () => store.settings,
  last: (p) => C.measurements(store.entries, p).at(-1)?.value,
  temp: () => knownTemp(C.today())?.value,
});
function calcOutput() {
  const f = $('#calc');
  if (f) $('#calc-out').innerHTML = tools.output(f);
}

// --- Abschied vom Google Sheet (sheet.js) -------------------------------
const LEFT_KEY = 'aquacalc.sheet'; // gesetzt, bis der Hinweis zum Ende des Abgleichs gelesen ist
let leaving = null;
let sheetError = '';
const linked = () => tanks.list.filter((x) => x.store.sync?.url);
/** Nur auf Geräten, die noch mit einem Sheet verbunden sind */
function sheetCard() {
  if (demo || !linked().length) return '';
  return `<section class="card stack"><h2>${t`Abgleich mit Google Sheet endet`}</h2>
    <p>${t`AquaCalc braucht das Google Sheet nicht mehr. Es holt noch einmal alles von dort und trennt dann die Verbindung. Dein Sheet und die Fotos in deinem Google Drive bleiben, wie sie sind.`}</p>
    ${leaving ? `<p class="muted small" role="status">${t`Daten werden geholt. Lass die App so lange offen.`}</p>` : `${sheetError ? `<div class="note warn"><b>${t`Das hat noch nicht geklappt.`}</b> ${esc(sheetError)}</div>` : ''}
    <div class="btns"><button class="btn soft" data-act="sheetretry">${t`Noch einmal versuchen`}</button>
    <button class="btn danger" data-act="sheetdrop">${t`Ohne letzten Abgleich trennen`}</button></div>`}</section>`;
}
function sheetNote() {
  let left = false;
  try { left = !demo && localStorage.getItem(LEFT_KEY) === '1'; } catch { /* ohne Speicher kein Hinweis */ }
  if (!left || (account.signedIn && !Push.isOld())) return '';
  return `<section class="note wide stack"><p><b>${t`Der Abgleich mit dem Google Sheet ist beendet.`}</b> ${t`Deine Daten sind auf diesem Gerät.`}
    ${account.signedIn ? '' : t`Für mehrere Geräte und als Sicherung gibt es jetzt das Profil im Setup, für Fotos dein Google Drive.`}
    ${Push.isOld() ? t`Mitteilungen schaltest du unter „Becken“ bei „Aufgaben“ einmal neu ein.` : ''}</p>
    <div class="btns">${account.signedIn ? '' : `<button class="btn" data-act="show" data-to="more" data-tab="profile">${t`Setup öffnen`}</button>`}<button class="btn${account.signedIn ? '' : ' soft'}" data-act="sheetseen">${t`Verstanden`}</button></div></section>`;
}
function unlink(s) {
  s.setSync(null);
  try { localStorage.setItem(LEFT_KEY, '1'); } catch { /* voller Speicher: dann ohne Hinweis */ }
}
function leaveSheets() {
  if (demo || leaving || !linked().length) return;
  sheetError = '';
  leaving = (async () => {
    try { await photosReady; } catch { sheetError = t`Die Fotos auf diesem Gerät lassen sich nicht lesen.`; return; }
    for (const { id, store: s } of linked()) {
      const conf = s.sync;
      const alive = () => s.sync === conf && tanks.list.some((x) => x.store === s);
      try {
        await fetchLast({ conf, store: s, photos, tank: id, alive, remindId: Push.sheetId() });
        if (alive()) unlink(s);
      } catch (e) {
        console.warn(e);
        sheetError = e?.name === 'QuotaExceededError' ? t`Der Speicher des Geräts ist voll.` : e.message;
      }
    }
  })().finally(() => { leaving = null; account.soon(); render(); });
  render();
}

// --- Darstellung ------------------------------------------------------
function render() {
  // Offene Eingaben nicht durch einen Abgleich im Hintergrund verwerfen
  if (main.contains(document.activeElement) && document.activeElement.matches('input,select')) return;
  const open = [...main.querySelectorAll('details[open]')].map((d) => d.dataset.key);
  main.innerHTML = (view === 'today' ? account.notice() + sheetNote() : '') + views[view]();
  main.querySelectorAll('details').forEach((d) => { d.open = open.includes(d.dataset.key); });
  document.querySelectorAll('.nav [data-view]').forEach((b) => (b.dataset.view === view
    ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('#tankswitch').hidden = false;
  $('#tankswitch').textContent = tankName();
  $('#tankswitch').setAttribute('aria-label', t`Aquarium wechseln, ausgewählt: ${tankName()}`);
  $('#title').textContent = { today: t`Heute`, history: t`Verlauf`, calc: t`Rechner`, tank: t`Becken`, more: t`Setup` }[view];
  $('#setup').toggleAttribute('data-on', view === 'more');
  $('#setup').setAttribute('aria-label', view === 'more' ? t`Setup schließen` : t`Setup`);
  loadPhotos(main);
  if (view === 'history') drawCharts();
  if (view === 'calc') calcOutput();
}
function drawCharts() {
  if (histTab !== 'values') return;
  const from = range ? C.addDays(C.today(), -range) : '';
  for (const p of ['kh', 'ca']) {
    const points = C.measurements(store.entries, p).filter((e) => e.date >= from);
    const box = $(`[data-chart=${p}]`);
    if (!box || !points.length) continue;
    lineChart(box, {
      points, band: R.rangeOf(p, store.settings), target: p === 'kh' ? store.settings.khTarget : store.settings.caTarget, minSpan: p === 'kh' ? 1 : 30,
      color: `var(--${p})`, label: `${PARAMS[p].name} in ${PARAMS[p].unit}`, fmt: (n) => val(p, n), fmtDate: dateShort,
    });
  }
  for (const p of R.EXTRA_KEYS) {
    const box = $(`[data-chart=${p}]`);
    const points = C.measurements(store.entries, p).filter((e) => e.date >= from);
    if (!box || !points.length) continue;
    const band = R.rangeOf(p, store.settings);
    lineChart(box, { points, band, minSpan: (band[1] - band[0]) * 1.4, color: 'var(--accent)', label: unitName(p),
      fmt: (n) => val(p, n), fmtDate: dateShort });
  }
}
function go(v) {
  document.activeElement?.blur?.();
  if (v !== 'history') peek = '';
  if (v === 'more' && view !== 'more') before = view;
  view = v; render(); scrollTo(0, 0);
}

let toastTimer;
function hideToast() {
  const box = $('#toast');
  if (!box.hidden) box.hidePopover?.();
  box.hidden = true;
}
function toast(msg, undo) {
  const box = $('#toast');
  box.textContent = msg;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = t`Rückgängig`;
    b.onclick = () => { hideToast(); undo(); };
    box.append(b);
  } else box.append(' ');
  hideToast();
  box.hidden = false;
  box.showPopover?.(); // legt die Meldung über ein offenes Eingabeblatt
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 7000 : 4000);
}

/** Speichert und bietet Rückgängig an. `later`: erst wenn das Folgeblatt zu ist, darüber ließe sich der Knopf nicht antippen. */
let afterSheet = null;
sheet.addEventListener('close', () => { afterSheet?.(); afterSheet = null; });
function change(list, removeIds, msg, later = false) {
  const own = store; // Rückgängig gilt immer für dieses Aquarium
  const before = new Map(store.entries.map((e) => [e.id, e]));
  try { store.save(list, removeIds); } catch { toast(t`Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.`); return false; }
  const after = new Map(store.entries.map((e) => [e.id, e]));
  const restore = [...before.values()].filter((e) => after.get(e.id) !== e);
  const added = [...after.keys()].filter((id) => !before.has(id));
  const say = () => toast(msg, () => own.save(restore, added));
  afterSheet = later ? say : null;
  if (!later) say();
  return true;
}

// --- Eingabeblatt -----------------------------------------------------
function openSheet(title, body, submit) {
  sheet.innerHTML = `<form method="dialog" novalidate><div class="row"><h2 id="sheet-title">${title}</h2>
    <button type="button" class="close" data-act="close" aria-label="${t`Schließen`}">✕</button></div>${body}
    <p class="error" role="alert"></p></form>`;
  const form = $('form', sheet);
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const err = submit?.(form);
    if (!form.isConnected) return; // ein Folgeblatt ist schon offen
    if (err) $('.error', form).textContent = err;
    else sheet.close();
  };
  loadPhotos(sheet);
  waterOutput();
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const stepper = (label, name, value, step, hint) => `<div class="field"><label for="f-${name}">${label} <em>${hint}</em></label>
  <div class="step"><button type="button" data-act="step" data-n="${-step}" aria-label="${t`weniger`}">−</button>
  <input id="f-${name}" name="${name}" value="${esc(value)}" inputmode="decimal" autocomplete="off">
  <button type="button" data-act="step" data-n="${step}" aria-label="${t`mehr`}">+</button></div></div>`;
const dateField = (d) => `<label class="field"><span>${t`Datum`}</span><input type="date" name="date" value="${d}" max="${C.today()}"></label>`;
const saveBtn = `<button class="btn">${t`Speichern`}</button>`;

function readDate(f) {
  const d = f.elements.date.value;
  return C.isIsoDate(d) && d <= C.today() ? d : null;
}
const LIMITS = { kh: [3, 20], ca: [200, 700], ...Object.fromEntries(R.EXTRA_KEYS.map((p) => [p, R.EXTRA[p].limits])) };
/** Null ist nur bei Nährstoffen und Ähnlichem ein echter Messwert. */
const validValue = (p, v) => (LIMITS[p][0] === 0 ? v >= 0 : v > 0);
/** Tippfehler wie 75 statt 7,5 abfangen: beim ersten Mal nachfragen, beim zweiten speichern. */
function implausible(f, p, v) {
  if (v >= LIMITS[p][0] && v <= LIMITS[p][1]) return '';
  const key = `${p}${v}`;
  if (f.dataset.confirmed === key) return '';
  f.dataset.confirmed = key;
  return t`${R.info(p).name} ${fmt(v, 3)} ${R.info(p).unit} ist ungewöhnlich. Zum Speichern noch einmal tippen.`;
}

const refHint = () => (R.REF_KEYS.some((p) => R.refFactor(p, store.settings) !== 1)
  ? `<p class="note small">${t`Bitte den abgelesenen Wert eintragen. Die Korrektur mit der Referenzlösung rechnet die App ein.`}</p>` : '');

/** Bekannte Wassertemperatur eines Tages: heute zuerst der frische Wert eines Geräts, sonst die Messung des Tages. */
function knownTemp(date) {
  const live = date !== C.today() ? [] : store.entries.filter((e) => e.type === 'g')
    .map((e) => [e.data.name, G.latest(gadgetFeed(e)?.hours ?? [], Date.now()).temp])
    .filter(([, x]) => x && Date.now() - x.at <= STALE).sort((a, b) => b[1].at - a[1].at);
  if (live.length) return { value: live[0][1].value, from: esc(live[0][0]) };
  const m = C.measurements(store.entries, 'temp').findLast((e) => e.date === date);
  return m && { value: m.value, from: t`Messwert vom ${dateShort(date)}` };
}
/** Temperatur zum Umrechnen der Spindel: eigene Angabe, dann das Feld „Temperatur“ im selben Blatt, dann Bekanntes. */
function spindleTemp(f) {
  const own = f.elements.spindleTemp?.value.trim();
  if (own) return { value: C.parseNumber(own) };
  const typed = f.elements.temp?.value.trim();
  if (typed) return { value: C.parseNumber(typed), from: t`deine Eingabe` };
  return knownTemp(readDate(f));
}

/** Eingabefeld als Kachel: Einheit oder Gerät, empfohlener Bereich und letzter Wert auf einen Blick. */
function valueTile(p) {
  const s = store.settings;
  const last = C.measurements(store.entries, p).at(-1);
  const list = R.METERS[p];
  const unit = list ? `<select class="meter${R.meterFor(p, s) ? ' set' : ''}" data-meter="${p}" aria-label="${t`Messgerät für ${nameOf(p)}`}">${options([['', R.info(p).unit],
    ...list.map((m) => [m.id, m.label ?? `${m.name} (${m.unit})`])], R.meterFor(p, s)?.id ?? '')}</select>` : `<span class="muted small">${R.info(p).unit}</span>`;
  return `<div class="vtile"><label for="v-${p}">${shortName(p)}</label>${unit}
    <input id="v-${p}" name="${p}" inputmode="decimal" autocomplete="off" aria-describedby="r-${p} s-${p}">
    ${R.meterFor(p, s)?.temp ? `<label class="sub" for="v-spindle">${t`Wassertemperatur °C`}</label>
    <input id="v-spindle" name="spindleTemp" inputmode="decimal" autocomplete="off">` : ''}
    ${gauge(p, s)}
    <span class="small muted" id="r-${p}">${t`Empfohlen ${rangeText(p, s)}`}</span>
    <output class="small muted" id="s-${p}" data-state="${p}" data-last="${esc(last ? t`zuletzt ${val(p, last.value)}, ${ago(last.date)}` : t`noch nie gemessen`)}"></output>
    <output class="calcline small" data-out="${p}"></output></div>`;
}
const valueTiles = (keys) => `<div class="vtiles">${keys.map(valueTile).join('')}</div>`;
const groups = (keys, draw) => R.EXTRA_GROUPS.map(([name, all]) => [name, all.filter((p) => keys.includes(p))])
  .filter(([, have]) => have.length).map(([name, have]) => draw(name, have)).join('');
const NEED_TEMP = t`Bitte die Wassertemperatur eingeben, ${R.SPINDLE_TEMP[0]} bis ${R.SPINDLE_TEMP[1]} °C.`;
/** Zeigt unter jedem Feld, was gespeichert wird. */
function showReadings() {
  const f = $('form', sheet);
  const temp = f.elements.spindleTemp && spindleTemp(f);
  if (temp?.from) f.elements.spindleTemp.placeholder = fmt(temp.value);
  else if (f.elements.spindleTemp) f.elements.spindleTemp.placeholder = '';
  sheet.querySelectorAll('[data-out]').forEach((out) => {
    const p = out.dataset.out;
    const raw = f.elements[p].value.trim();
    const { shown, meter, needsTemp, value, stored } = R.reading(p, raw, store.settings, temp?.value);
    const unit = R.info(p).unit;
    const digits = R.info(p).digits + (p === 'kh' ? 1 : 0);
    const state = $(`[data-state="${p}"]`, sheet);
    const good = raw !== '' && stored >= 0;
    const tone = good ? LEVELS[R.level(p, stored, store.settings)] : 'muted';
    state.textContent = good ? rateText(p, stored, store.settings) : state.dataset.last;
    state.className = `small ${tone}`;
    const pin = $('.pin', state.parentElement);
    pin.hidden = !good;
    pin.className = `pin ${tone}`;
    if (good) pin.style.left = `${R.gauge(p, stored, store.settings).at}%`;
    if (!raw || (!meter && stored === value)) { out.textContent = ''; return; }
    if (needsTemp) { out.textContent = NEED_TEMP; return; }
    if (!(value >= 0)) { out.textContent = t`Außerhalb des Messbereichs`; return; }
    out.innerHTML = [meter && `${fmt(shown, 4)} ${meter.temp ? t`bei ${fmt(temp.value)} °C` + (temp.from ? ` (${temp.from})` : '') : meter.how} = <b>${fmt(value, digits)} ${unit}</b> ${R.info(p).name}`,
      stored !== value && `${t`mit Referenzkorrektur`} <b>${fmt(stored, digits)} ${unit}</b>`].filter(Boolean).join(', ');
  });
}

let addState = { type: 'm', param: 'kh' };
function openAdd(type = 'm') {
  addState.type = type;
  drawAdd(C.today());
}
/** Welche Lösungen bei Einzelgaben zur Wahl stehen. */
const extraChoices = (s) => [...(s.system === 'single' ? [['both', esc(s.khBrand)]] : [['kh', t`KH-Lösung`], ['ca', t`Ca-Lösung`]]), ...(s.mgFactor > 0 ? [['mg', t`Mg-Lösung`]] : [])];
/** Felder der Pumpe: gemeinsame Dosis oder je Lösung eine, Name d:<Lösung>. */
const pumpParams = (s) => (s.system === 'separate' ? solutions(s) : solutions(s).map((p) => (p === 'kh' ? 'both' : p)).filter((p) => p !== 'ca'));
function drawAdd(date, suggested = {}) {
  const s = store.settings;
  const choices = extraChoices(s);
  if (!choices.some(([p]) => p === addState.param)) [[addState.param]] = choices;
  const { type, param } = addState;
  const list = store.entries;
  const converted = Object.keys(suggested).length > 0;
  const extra = store.settings.active;
  const rest = R.EXTRA_KEYS.filter((p) => !extra.includes(p));
  const seg = segment('addtype', type, [['m', t`Messung`], ['x', t`Einzelgabe`], ['d', t`Pumpe`], ['n', t`Ereignis`], ['i', 'ICP']].filter(([v]) => v !== 'd' || s.system !== 'none'));
  const body = {
    m: () => `${seg}${dateField(date)}
      ${valueTiles(['kh', 'ca', ...extra])}
      <details data-key="allvalues"><summary>${t`Weitere Werte (${rest.length})`}</summary>${groups(rest, (name, keys) => `<fieldset class="values"><legend>${name}</legend>${valueTiles(keys)}</fieldset>`)}
        <p class="muted small">${t`Was du regelmäßig misst, kannst du im Setup unter „Weitere Werte“ fest einblenden.`}</p></details>
      <p class="muted small">${t`Was du nicht gemessen hast, bleibt leer. Ein zweiter Wert am selben Tag ersetzt den ersten.`}</p>${refHint()}${saveBtn}`,
    x: () => `${seg}${dateField(date)}${choices.length > 1 ? segment('addparam', param, choices) : ''}
      ${stepper(t`Menge`, 'ml', '', 5, 'ml')}<p class="muted small" id="effect">${t`Zählt als nach der Messung des Tages gegeben.`}</p>${saveBtn}`,
    d: () => `${seg}${dateField(date)}
      ${converted ? `<div class="note">${t`Vorgeschlagen ist deine bisherige Dosis, umgerechnet auf die neue Lösung.`}</div>` : ''}
      ${pumpParams(s).map((p) => stepper(p === 'both' && s.system === 'duo' ? t`Pumpendosis je Lösung` : t`Pumpendosis ${esc(brand(p === 'both' ? 'kh' : p))}`, `d:${p}`,
    input(suggested[p] ?? C.doseOn(list, p === 'both' ? 'kh' : p, date) ?? undefined), 0.5, t`ml/Tag`)).join('')}
      <p class="muted small">${s.system === 'duo' ? t`Gilt ab diesem Tag für KH und Ca gemeinsam.` : t`Gilt ab diesem Tag.`} ${t`Trage 0 ein, wenn du eine Lösung nicht dosierst.`}</p>${saveBtn}`,
    n: () => `${seg}${dateField(date)}${eventFields()}${saveBtn}`,
    i: () => seg + icpImportBody,
  }[type]();
  if (type === 'i') { openSheet(t`Eintragen`, body, submitIcpText); return; }
  openSheet(t`Eintragen`, body, (f) => {
    const d = readDate(f);
    if (!d) return t`Bitte ein gültiges Datum bis heute wählen.`;
    if (type === 'm') {
      const items = [];
      for (const p of ['kh', 'ca', ...R.EXTRA_KEYS]) {
        const raw = f.elements[p].value.trim();
        if (!raw) continue;
        const { value, stored, meter, needsTemp } = R.reading(p, raw, store.settings, spindleTemp(f)?.value);
        if (needsTemp) { f.elements.spindleTemp.focus(); return NEED_TEMP; }
        if (meter && !(value >= 0)) return t`${R.info(p).name}: ${meter.name} zeigt Werte von ${fmt(meter.limits[0], 2)} bis ${fmt(meter.limits[1], 2)} an. Bitte Zahl und Gerät prüfen.`;
        if (!validValue(p, value)) return t`${R.info(p).name}: Das ist keine gültige Zahl.`;
        const odd = implausible(f, p, value);
        if (odd) return odd;
        items.push({ type: 'm', param: p, date: d, value: stored });
      }
      if (!items.length) return t`Bitte mindestens einen Messwert eingeben.`;
      if (!change(items, [], t`Messung gespeichert`, true)) return t`Nicht gespeichert.`;
      openAdjust(d, t`Messung gespeichert`);
      return '';
    }
    if (type === 'n') {
      const e = readEvent(f, d);
      return typeof e === 'string' ? e : change([e], [], t`Ereignis gespeichert`) ? '' : t`Nicht gespeichert.`;
    }
    if (type === 'd') {
      const items = [];
      for (const p of pumpParams(s)) {
        const raw = f.elements[`d:${p}`].value.trim();
        if (!raw) continue; // leer heißt: nicht ändern
        const ml = C.parseNumber(raw);
        if (!(ml >= 0)) return t`Bitte eine gültige Menge eingeben.`;
        // Unverändertes nicht neu eintragen, sonst füllt sich das Logbuch
        if (s.system === 'separate' && ml === C.doseOn(list, p, d)) continue;
        if (p === 'mg' && ml === C.doseOn(list, p, d)) continue;
        items.push(...(p === 'both' ? C.newDose(list, d, ml) : C.newSingleDose(list, d, p, ml)));
      }
      if (!items.length) return pumpParams(s).some((p) => f.elements[`d:${p}`].value.trim()) ? '' : t`Bitte eine gültige Menge eingeben.`;
      return change(items, [], t`Pumpendosis gespeichert`) ? '' : FAIL;
    }
    const value = C.parseNumber(f.elements.ml.value);
    if (!(value > 0)) return t`Bitte eine gültige Menge eingeben.`;
    return change([{ type, param, date: d, value }], [], t`Einzelgabe gespeichert`) ? '' : t`Nicht gespeichert.`;
  });
}

// --- Anpassung nach einer Messung ---
/** Eigene Einträge am Tag der Messung, damit der Verbrauch sie mitrechnet. Alles ist freiwillig. */
function openAdjust(date, done = '') {
  const s = store.settings;
  const list = store.entries;
  const solution = (p) => esc(brand(p === 'both' ? 'kh' : p));
  // Vorschläge gelten nur für jetzt, nicht für nachgetragene Tage
  const now = date === C.today();
  const suggest = (name, value, unit) => (now && value > 0 ? `<div class="chips"><button type="button" data-act="fill" data-name="${name}" data-v="${input(value)}">${t`Vorschlag ${fmt(value)} ${unit} übernehmen`}</button></div>` : '');
  const extra = extraChoices(s).map(([p]) => {
    const b = C.boost(list, p === 'both' ? 'kh' : p, s, date);
    return [p, b?.last.date === date ? b.ml : 0];
  });
  const rec = C.recommend(list, s, date);
  const pumps = (s.system === 'none' ? [] : pumpParams(s)).map((p) => {
    const plan = p === 'both' ? rec : s.system === 'separate' ? C.plan(list, p, s, date) : null;
    // Aus einem kurzen Abstand oder im Messfehler keine neue Dosis vorschlagen
    const sure = plan?.changed && !plan.withinNoise && (plan.use ? [plan.use] : plan.have.map((q) => plan[q])).every((c) => c.days >= 3);
    return [p, input(C.doseOn(list, p === 'both' ? 'kh' : p, date)), sure ? plan.dose : 0];
  });
  const day = list.filter((e) => e.type === 'm' && e.date === date && !e.auto);
  const measuredNow = R.RANGE_KEYS.flatMap((p) => day.filter((e) => e.param === p)).map((e) => `${shortName(e.param)} ${val(e.param, e.value)}`).join(' · ');
  openSheet(t`Danach etwas angepasst?`, `<div>${done ? `<p class="ok">${done}</p>` : ''}<p><b>${measuredNow}</b></p></div>
    <p class="muted small">${t`Trag ein, was du nach dieser Messung getan hast. AquaCalc rechnet Zugaben und Pumpendosis in den Verbrauch ein.`}</p>
    ${dateField(date)}
    <div class="items">
      ${item('adj-x', t`Einmal zugegeben`, extra.map(([p]) => brand(p === 'both' ? 'kh' : p)).join(', '), '', extra.map(([p, ml]) => `${stepper(solution(p), `x:${p}`, '', 5, 'ml')}<output class="calcline small" data-lift="${p}"></output>${suggest(`x:${p}`, ml, 'ml')}`).join(''))}
      ${pumps.length ? item('adj-d', t`Pumpe umgestellt`, pumps.every(([, dose]) => dose) ? t`bisher ${pumps.map(([, dose]) => dose).join(' / ')} ml/Tag` : t`neue Tagesdosis`, '', pumps.map(([p, dose, next]) => `${stepper(p === 'both' && s.system === 'duo' ? t`Pumpendosis je Lösung` : t`Pumpendosis ${solution(p)}`, `d:${p}`, dose, 0.5, t`ml/Tag`)}${suggest(`d:${p}`, next, t`ml/Tag`)}`).join('')) : ''}
      ${item('adj-ww', t`Wasser gewechselt`, t`Menge in Litern`, '', waterFields())}
      ${item('adj-n', t`Etwas anderes`, t`zum Beispiel Adsorber oder Futter`, '', `<label class="field"><span>${t`Notiz`}</span><textarea name="text" rows="3" maxlength="500"></textarea></label>`)}
    </div>
    <button class="btn">${t`Anpassung speichern`}</button><button type="button" class="btn soft" data-act="close">${t`Nichts angepasst`}</button>`, (f) => {
    const d = readDate(f);
    if (!d) return BAD_DATE;
    const wrong = (name, msg) => { const i = f.elements[name]; i.closest('details').open = true; i.focus(); return msg; };
    const items = [];
    for (const [p] of extra) {
      const raw = f.elements[`x:${p}`].value.trim();
      const ml = C.parseNumber(raw);
      if (raw && !(ml >= 0)) return wrong(`x:${p}`, t`Bitte eine gültige Menge eingeben.`);
      if (ml > 0) items.push({ type: 'x', param: p, date: d, value: ml });
    }
    for (const [p, dose] of pumps) {
      const raw = f.elements[`d:${p}`].value.trim();
      if (!raw || raw === dose) continue; // nicht umgestellt
      const ml = C.parseNumber(raw);
      if (!(ml >= 0)) return wrong(`d:${p}`, t`Bitte eine gültige Menge eingeben.`);
      items.push(...(p === 'both' ? C.newDose(list, d, ml) : C.newSingleDose(list, d, p, ml)));
    }
    const text = f.elements.text.value.trim();
    const raw = f.elements.liters.value.trim();
    const liters = C.parseNumber(raw);
    if (raw && !(liters > 0)) return wrong('liters', t`Bitte die gewechselte Menge in Litern eingeben.`);
    if (raw && tooMuch(f, liters)) return wrong('liters', TOO_MUCH);
    if (raw) items.push({ type: 'n', param: 'doc', date: d, value: liters, data: { kind: 'ww', text: '', water: f.elements.water.value } });
    if (text) items.push({ type: 'n', param: 'doc', date: d, value: 0, data: { kind: 'note', text } });
    if (!items.length) return t`Noch nichts eingetragen. Tippe auf eine Zeile oder auf „Nichts angepasst“.`;
    return change(items, [], t`Anpassung gespeichert`) ? '' : FAIL;
  });
}

// --- Dosiersystem ---
function solutionFields(s) {
  const per = t`ml je 100 Liter`;
  const mg = `${field(t`Mg-Lösung`, 'mgBrand', s.mgBrand, t`falls vorhanden`, 'text')}${field(t`Bedarf für +10 mg/l Magnesium`, 'mgFactor', s.mgFactor ? input(s.mgFactor) : '', per)}`;
  if (s.system === 'single') {
    return `${field(t`Lösung`, 'khBrand', s.khBrand, '', 'text')}${field(t`Bedarf für +1 dKH`, 'khFactor', input(s.khFactor), per)}
      ${field(t`Bedarf für +10 mg/l Calcium`, 'caFactor', input(s.caFactor), per)}${mg}`;
  }
  return `${s.system === 'none' ? `<p class="muted small">${t`Lösungen für gelegentliche Einzelgaben:`}</p>` : ''}
    ${field(t`KH-Lösung`, 'khBrand', s.khBrand, '', 'text')}${field(t`Bedarf für +1 dKH`, 'khFactor', input(s.khFactor), per)}
    ${field(t`Ca-Lösung`, 'caBrand', s.caBrand, '', 'text')}${field(t`Bedarf für +10 mg/l Calcium`, 'caFactor', input(s.caFactor), per)}${mg}`;
}
function openSystems() {
  const s = store.settings;
  openSheet(t`Dosiersystem wählen`, `<p class="muted small">${t`Kalkreaktor oder Kalkwasser kannst du danach zu jedem System dazunehmen.`}</p>
    <ul class="log plain"><li><button type="button" data-act="system" data-id="current"><span><b>${esc(systemLabel(s))}</b><span class="muted small">${t`Dein jetziges System anpassen`}</span></span></button></li>
    ${D.PRESETS.map((p) => `<li><button type="button" data-act="system" data-id="${p.id}"><span>${p.name}<span class="muted small">${D.SYSTEM_NAMES[p.system]}</span></span></button></li>`).join('')}</ul>`);
}
/** Vorlage prüfen, anpassen und übernehmen. */
function openSystem(id) {
  const old = store.settings;
  const preset = D.PRESETS.find((p) => p.id === id);
  // Bei „Andere Lösungen“ und ohne Pumpe bleiben die jetzigen Angaben als Ausgangspunkt stehen
  const keep = !preset || preset.own || preset.system === 'none';
  const s = { ...old, ...(preset && { system: preset.system }), ...(preset?.base && !old.base && { base: preset.base }),
    ...(preset?.own && (preset.system === 'single') !== (old.system === 'single') && { salt: preset.system === 'single' ? 'none' : 'nacl' }),
    ...(!keep && { khBrand: preset.khBrand, caBrand: preset.caBrand ?? old.caBrand, khFactor: preset.kh, caFactor: preset.ca, salt: preset.salt, ...(preset.mg && { mgBrand: preset.mgBrand, mgFactor: preset.mg }) }) };
  const own = !preset || preset.own;
  openSheet(preset && !keep ? preset.name : t`Dosiersystem`, `
    <label class="field"><span>${t`Dosierung`}</span><select name="system">${options(Object.entries(D.SYSTEM_NAMES).filter(([k]) => (k === 'single') === (s.system === 'single') || k === 'none'), s.system)}</select></label>
    <label class="field"><span>${t`Läuft zusätzlich`}</span><select name="base">${options(Object.entries(D.BASE_NAMES), s.base)}</select></label>
    ${preset?.note ? `<p class="note small">${preset.note}</p>` : ''}
    ${solutionFields(s)}
    <label class="field"><span>${t`Salinität beim Dosieren`}</span><select name="salt">${options(Object.entries(D.SALT_NAMES), s.salt)}</select></label>
    ${keep ? '' : `<p class="muted small">${t`Bedarf nach Angabe des Herstellers. Vergleiche ihn mit deiner Packung, Rezepturen ändern sich.`}</p>`}
    ${own && s.system !== 'single' ? `<details><summary>${t`Selbst angesetzt? Bedarf berechnen`}</summary><div class="stack">
      <p class="muted small">${t`Gramm reines Salz je Liter fertiger Lösung. Der Bedarf oben füllt sich von selbst aus.`}</p>
      ${['kh', 'ca', 'mg'].map((p) => field(R.SALTS[p][0].name, `g:${p}`, '', t`g je Liter`)).join('')}</div></details>` : ''}
    ${saveBtn}`, (f) => {
    const v = (k) => f.elements[k]?.value.trim();
    const next = { system: v('system'), base: v('base'), salt: v('salt'), khBrand: v('khBrand'), caBrand: v('caBrand') || old.caBrand, mgBrand: v('mgBrand'),
      khFactor: C.parseNumber(v('khFactor')), caFactor: C.parseNumber(v('caFactor')), mgFactor: v('mgFactor') ? C.parseNumber(v('mgFactor')) : 0 };
    if (!next.khBrand) return t`Bitte einen Namen eingeben.`;
    if (!(next.khFactor > 0 && next.caFactor > 0 && next.mgFactor >= 0)) return t`Bitte den Bedarf je Lösung eintragen. Er steht auf der Packung oder in der Anleitung.`;
    return saveSystem(old, next);
  });
}
function ownFactor(el) {
  const p = el.name.slice(2);
  const grams = C.parseNumber(el.value);
  if (grams > 0) el.form.elements[`${p}Factor`].value = fmt(D.factorFor(p, grams), 1);
}
function saveSystem(old, next) {
  const day = C.today();
  const list = store.entries;
  const changed = ['kh', 'ca', 'mg'].filter((p) => old[`${p}Factor`] !== next[`${p}Factor`]);
  // Andere Lösung oder andere Grundversorgung: Was vorher gemessen wurde, passt nicht mehr zur Rechnung.
  // Kommt nur Magnesium neu dazu, bleibt der Verbrauch von KH und Calcium gültig.
  const restart = list.length > 0 && (old.base !== next.base || changed.some((p) => p !== 'mg' || old.mgFactor > 0));
  const running = (p) => C.doseOn(list, p, day);
  const suggested = {};
  if (next.system !== 'none') {
    for (const p of ['kh', 'ca', 'mg']) if (running(p) > 0 && changed.includes(p) && old[`${p}Factor`] > 0 && next[`${p}Factor`] > 0) suggested[p] = C.round1((running(p) * next[`${p}Factor`]) / old[`${p}Factor`]);
    if (next.system !== 'separate' && (suggested.kh ?? suggested.ca)) suggested.both = suggested.kh ?? C.round1(running('kh'));
  }
  const off = next.system === 'none' ? ['kh', 'ca', 'mg'].filter((p) => running(p) > 0).flatMap((p) => C.newSingleDose(list, day, p, 0)) : [];
  try {
    if (off.length) store.save(off);
    store.saveSettings({ ...next, ...(restart && { since: day }) });
  } catch { return t`Nicht gespeichert: Der Speicher des Browsers ist voll oder gesperrt.`; }
  document.activeElement?.blur?.();
  render();
  toast(t`Dosiersystem gespeichert`);
  if (Object.keys(suggested).length) { addState.type = 'd'; drawAdd(day, suggested); return ' '; } // Folgeblatt offen lassen
  return '';
}

// --- Kalkreaktor ---
function openReactor() {
  const { reactor } = store.settings;
  openSheet(t`Kalkreaktor einstellen`, `<p>${t`Miss, wie viel Wasser aus dem Reaktor läuft und welche KH es hat. Daraus folgt, was er liefert.`}</p>
    ${field(t`Auslauf`, 'flow', reactor.flow ? input(reactor.flow) : '', t`ml pro Minute`)}
    ${field(t`KH im Auslauf`, 'rkh', reactor.kh ? input(reactor.kh) : '', 'dKH')}
    <div id="reactor-out" class="stack" aria-live="polite"></div>
    <label class="check"><input type="checkbox" name="changed"><span>${t`Heute umgestellt: Der Verbrauch zählt ab jetzt neu`}</span></label>${saveBtn}`, (f) => {
    const flow = C.parseNumber(f.elements.flow.value);
    const kh = C.parseNumber(f.elements.rkh.value);
    if (!(flow > 0 && kh > 0)) return t`Bitte zwei gültige Zahlen eingeben.`;
    try { store.saveSettings({ reactor: { flow, kh } }); } catch { return FAIL; }
    if (!f.elements.changed.checked) { toast(t`Gespeichert`); render(); return ''; }
    return change([{ type: 'n', param: 'doc', date: C.today(), value: 0, data: { kind: 'set', text: t`${fmt(flow)} ml/min, KH ${fmt(kh)} dKH im Auslauf` } }], [], t`Umstellung gespeichert`) ? '' : FAIL;
  });
  reactorOutput();
}
function reactorOutput() {
  const out = $('#reactor-out', sheet);
  if (!out) return;
  const f = $('form', sheet);
  const s = store.settings;
  const flow = C.parseNumber(f.elements.flow.value);
  const kh = C.parseNumber(f.elements.rkh.value);
  const tank = C.measurements(store.entries, 'kh').at(-1)?.value;
  if (!(flow > 0 && kh > 0)) { out.innerHTML = ''; return; }
  if (!tank) { out.innerHTML = `<p class="muted">${t`Dafür braucht es eine KH-Messung im Becken.`}</p>`; return; }
  const supply = C.reactorSupply({ flow, kh }, tank, s.volume);
  if (!supply) { out.innerHTML = `<div class="note warn">${t`Die KH im Auslauf muss über der KH im Becken liegen (${fmt(tank, 2)} dKH).`}</div>`; return; }
  const c = C.consumption(store.entries, 'kh', s);
  const need = c && C.reactorFlow(flow, supply.kh, c.drift);
  out.innerHTML = `<table class="calc"><tr><td>${t`Liefert`}</td><td><b>${t`${fmt(supply.kh, 2)} dKH pro Tag`}</b></td></tr>
      <tr><td>${t`Dazu Calcium, etwa`}</td><td>${t`${fmt(supply.ca)} mg/l pro Tag`}</td></tr>
      ${c ? `<tr><td>${t`Damit KH ohne Dosierpumpe stabil bleibt`}</td><td><b>${t`${fmt(need)} ml/min`}</b></td></tr>` : ''}</table>
    <p class="muted small">${c ? t`Gilt, wenn der Reaktor seit den letzten beiden Messungen so lief und die KH im Auslauf gleich bleibt. Mehr Durchfluss braucht meist auch mehr CO₂. In kleinen Schritten ändern und nachmessen.` : t`Den passenden Auslauf siehst du nach zwei KH-Messungen.`}</p>`;
}

const FAIL = t`Nicht gespeichert.`;
const BAD_DATE = t`Bitte ein gültiges Datum bis heute wählen.`;
const deleteBtn = (id, label) => `<button type="button" class="btn danger" data-act="delete" data-id="${esc(id)}">${label}</button>`;
const options = (items, active) => items.map(([v, l]) => `<option value="${v}"${v === active ? ' selected' : ''}>${l}</option>`).join('');

/** Menge und Art des neuen Wassers. Osmosewasser lässt sich ausrechnen, der Gehalt von Salzwasser ist nicht bekannt. */
const waterFields = (e) => `${field(t`Menge`, 'liters', e?.value ? input(e.value) : '', t`Liter`)}
  <label class="field"><span>${t`Ersetzt durch`}</span><select name="water">${options([['', t`Salzwasser`], ['ro', t`Osmosewasser`]], e?.data.water ?? '')}</select></label>
  <output class="small muted" data-water="${esc(e?.id ?? '')}"></output>`;
const TOO_MUCH = t`Das ist mehr Wasser, als im Becken ist.`;
const tooMuch = (f, liters) => f.elements.water.value === 'ro' && liters >= store.settings.volume;
function waterOutput() {
  const out = $('[data-water]', sheet);
  if (!out) return;
  const f = $('form', sheet);
  const s = store.settings;
  const liters = C.parseNumber(f.elements.liters.value);
  if (f.elements.water.value !== 'ro') { out.textContent = t`Steht im Logbuch, geht aber nicht in den Verbrauch ein.`; return; }
  if (!(liters > 0) || tooMuch(f, liters)) { out.textContent = t`AquaCalc rechnet aus, wie weit die Salinität dadurch sinkt.`; return; }
  const date = readDate(f) ?? C.today();
  const list = store.entries.filter((e) => e.id !== out.dataset.water);
  const before = C.diluted(list, 'sal', s, date)?.value ?? C.measurements(list, 'sal').findLast((e) => e.date <= date)?.value;
  const part = liters / s.volume;
  out.innerHTML = `${before ? `${t`Salinität rechnerisch ${val('sal', before)} → <b>${val('sal', before * (1 - part))} PSU</b>.`} ` : ''}${t`KH, Calcium und Magnesium sinken dabei um etwa ${fmt(part * 100)} %. Das rechnet AquaCalc mit.`}`;
}

// Ereignis: Wasserwechsel oder Notiz
const eventFields = (e) => `<label class="field"><span>${t`Art`}</span><select name="kind">${options([['ww', t`Wasserwechsel`], ['note', t`Notiz`], ...(store.settings.base || e?.data.kind === 'set' ? [['set', t`Kalkreaktor oder Kalkwasser umgestellt`]] : [])], e?.data.kind ?? 'ww')}</select></label>
  <div class="only-ww">${waterFields(e)}</div>
  <label class="field"><span>${t`Notiz`}</span><textarea name="text" rows="3" maxlength="500">${esc(e?.data.text ?? '')}</textarea></label>`;
function readEvent(f, date) {
  const kind = f.elements.kind.value;
  const text = f.elements.text.value.trim();
  const liters = kind === 'ww' ? C.parseNumber(f.elements.liters.value) : 0;
  if (kind === 'ww' && !(liters > 0)) return t`Bitte die gewechselte Menge in Litern eingeben.`;
  if (kind === 'ww' && tooMuch(f, liters)) return TOO_MUCH;
  if (kind === 'note' && !text) return t`Bitte eine Notiz eingeben.`;
  return { type: 'n', param: 'doc', date, value: liters, data: { kind, text, ...(kind === 'ww' && { water: f.elements.water.value }) } };
}

function openTask(id) {
  const e = store.entries.find((x) => x.id === id);
  openSheet(e ? t`Aufgabe ändern` : t`Aufgabe anlegen`, `${field(t`Was ist zu tun?`, 'text', e?.data.text ?? '', '', 'text')}
    <label class="field"><span>${t`Nächster Termin`}</span><input type="date" name="date" value="${e?.date ?? C.today()}"></label>
    ${field(t`Wiederholen alle`, 'every', e ? (e.value || '') : '14', t`Tage, leer für einmalig`)}${saveBtn}${e ? deleteBtn(id, t`Aufgabe löschen`) : ''}`, (f) => {
    const text = f.elements.text.value.trim();
    const date = f.elements.date.value;
    const raw = f.elements.every.value.trim();
    const value = raw ? C.parseNumber(raw) : 0;
    if (!text) return t`Bitte eintragen, was zu tun ist.`;
    if (!C.isIsoDate(date)) return t`Bitte ein gültiges Datum wählen.`;
    if (!Number.isInteger(value) || value < 0 || value > 3650) return t`Bitte ganze Tage eingeben, zum Beispiel 14.`;
    return change([{ ...(e && { id }), type: 'r', param: 'doc', date, value, data: { text } }], [], t`Aufgabe gespeichert`) ? '' : FAIL;
  });
}

const living = () => store.entries.filter((e) => e.type === 'a' && !e.data.gone);
/** Bild der Art mit Urheber und Lizenz, wie es die Creative-Commons-Lizenzen verlangen. */
function speciesFigure(sp) {
  if (!Object.hasOwn(PICTURES, sp.id)) return '';
  const [by, license, photo, shows] = PICTURES[sp.id];
  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  return `<figure class="species">${speciesPic(sp.id)}<figcaption class="muted small">${shows ? `${t`Das Bild zeigt eine Koralle der Gattung ${shows}.`} ` : ''}${t`Foto: ${esc(by)}`},
    ${link(`https://www.inaturalist.org/photos/${photo}`, 'iNaturalist')}, ${link(LICENSES[license], license)}, ${t`zugeschnitten und verkleinert`}</figcaption></figure>`;
}
const LEVEL = { 1: t`einfach`, 2: t`mittel`, 3: t`anspruchsvoll` };
function speciesFacts(sp) {
  const rows = [[t`Pflege`, LEVEL[sp.care]], sp.kind && [t`Art`, sp.kind], sp.size && [t`Größe`, t`bis etwa ${sp.size} cm`],
    sp.min && [t`Becken`, t`ab ${sp.min} Liter`], sp.light && [t`Licht`, sp.light], sp.flow && [t`Strömung`, sp.flow]].filter(Boolean);
  return `${speciesFigure(sp)}<p>${esc(sp.text)}</p><table class="calc">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
}
const speciesNotes = (sp, self, count) => S.speciesWarnings(sp, { volume: store.settings.volume, animals: living(), self, count })
  .map((w) => `<div class="note warn">${esc(w)}</div>`).join('');

let catalogGroup = '';
function openCatalog(query = '') {
  openSheet(t`Artenkatalog`, `<label class="field"><span>${t`Suchen`}</span><input id="catalog-q" name="q" value="${esc(query)}" autocomplete="off" placeholder="${t`Name, deutsch oder lateinisch`}"></label>
    ${segment('cataloggroup', catalogGroup, [['', t`Alle`], ['fish', t`Fische`], ['coral', t`Korallen`], ['other', t`Andere`]])}
    <ul class="log plain" id="catalog"></ul>
    <p class="muted small">${t`Kurztexte und Größen sind Richtwerte. Die Beckengrößen lehnen sich an die österreichische Tierhaltungsverordnung (Stand 2017) an.`}</p>`, () => ' '); // Eingabetaste im Suchfeld soll nicht schließen
  drawCatalog();
}
function drawCatalog() {
  const out = $('#catalog', sheet);
  if (!out) return;
  const list = S.searchSpecies($('#catalog-q', sheet).value, catalogGroup);
  out.innerHTML = list.map((s) => `<li><button type="button" data-act="species" data-id="${s.id}">${speciesPic(s.id, s.group)}<span>${s.name}<span class="muted small"><i>${s.la}</i></span></span></button></li>`).join('')
    || `<li class="muted">${t`Nicht im Katalog. Du kannst das Tier trotzdem frei eintragen.`}</li>`;
}
function openSpecies(id) {
  const sp = S.speciesById(id);
  openSheet(sp.name, `<p class="muted"><i>${sp.la}</i></p>${speciesNotes(sp)}${speciesFacts(sp)}
    <button type="button" class="btn" data-act="animal" data-art="${id}">${t`Ins Becken eintragen`}</button>
    <button type="button" class="btn soft" data-act="catalog">${t`Zurück zum Katalog`}</button>`);
}

/** Bis zu sechs Arten zum getippten Text. Steht die Art schon da, keine mehr. */
const findSpecies = (text) => (text.length < 2 || S.matchSpecies(text) ? [] : S.searchSpecies(text).slice(0, 6).map((s) => s.name));
function openAnimal(id, art) {
  const e = store.entries.find((x) => x.id === id);
  const pick = !e && S.speciesById(art);
  const d = e?.data ?? (pick ? { name: pick.name, group: pick.group } : {});
  const sp = e ? S.speciesById(d.art) : null;
  if (!e) newPhotos = [];
  openSheet(e ? esc(d.name) : t`Tier eintragen`, `${sp ? `${speciesNotes(sp, id, e.value)}<details><summary>${t`Pflege`}</summary><p class="muted"><i>${sp.la}</i></p>${speciesFacts(sp)}</details>` : ''}
    ${e ? `${photoGrid(photos.of(id))}<div class="btns"><button type="button" class="btn soft" data-act="addphoto" data-owner="${esc(id)}">${t`Foto hinzufügen`}</button>
      ${photos.of(id).length > 1 ? `<button type="button" class="btn soft" data-act="compare" data-owner="${esc(id)}">${t`Vergleichen`}</button>` : ''}</div>` : `<div class="photos" id="newphotos"></div><div class="btns"><button type="button" class="btn soft" data-act="newphoto">${t`Foto hinzufügen`}</button></div>`}
    ${pickField(t`Name oder Art`, 'name', d.name ?? '', '', findSpecies)}
    <div class="pair"><label class="field"><span>${t`Gruppe`}</span><select name="group">${options(Object.entries(GROUPS), d.group ?? 'fish')}</select></label>
    ${field(t`Anzahl`, 'count', input(e?.value ?? 1))}</div>
    <label class="field"><span>${t`Eingesetzt am`}</span><input type="date" name="date" value="${e?.date ?? C.today()}" max="${C.today()}"></label>
    ${e ? `<label class="field"><span>${t`Nicht mehr im Becken seit`} <em>${t`leer, solange es da ist`}</em></span><input type="date" name="gone" value="${d.gone}" max="${C.today()}"></label>` : ''}
    <label class="field"><span>${t`Notiz`}</span><textarea name="note" rows="3" maxlength="500">${esc(d.note ?? '')}</textarea></label>${saveBtn}${e ? deleteBtn(id, t`Tier löschen`) : ''}`, (f) => {
    const name = f.elements.name.value.trim();
    const date = readDate(f);
    const value = C.parseNumber(f.elements.count.value);
    const gone = f.elements.gone?.value ?? '';
    if (!name) return t`Bitte einen Namen eingeben.`;
    if (!date) return BAD_DATE;
    if (!Number.isInteger(value) || value < 1) return t`Bitte eine ganze Anzahl ab 1 eingeben.`;
    if (gone && (gone < date || gone > C.today())) return t`Das Enddatum muss zwischen dem Einsetzen und heute liegen.`;
    const own = id ?? `a:${crypto.randomUUID()}`;
    const saved = change([{ id: own, type: 'a', param: 'doc', date, value,
      data: { name, art: S.matchSpecies(name)?.id ?? (name === d.name ? d.art : ''), group: f.elements.group.value, note: f.elements.note.value, gone } }], [], t`Tier gespeichert`);
    if (!saved) return FAIL;
    if (!e && newPhotos.length) savePhotos(newPhotos, own);
    return '';
  });
}

/** Aufnahmetag aus dem Foto, sonst heute. */
async function photoDate(file) {
  const day = takenOn(await file.slice(0, 131072).arrayBuffer());
  return day && day <= C.today() ? day : C.today();
}
function chooseFiles(use) {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = 'image/*'; i.multiple = true;
  i.onchange = () => { if (i.files.length) use([...i.files]); };
  i.click();
}
function pickPhotos(owner) {
  const tank = tanks.active;
  chooseFiles((files) => savePhotos(files, owner, tank));
}
// Fotos für ein Tier, das noch nicht gespeichert ist. Sie warten im Formular.
let newPhotos = [];
function pickNewPhotos() {
  const box = $('#newphotos', sheet);
  chooseFiles((files) => {
    if (!box.isConnected) return; // Formular inzwischen geschlossen
    for (const file of files) {
      newPhotos.push(file);
      const b = document.createElement('button');
      const img = document.createElement('img');
      b.type = 'button'; b.className = 'drop'; b.ariaLabel = t`Foto wieder entfernen`;
      img.className = 'thumb'; img.alt = '';
      img.src = URL.createObjectURL(file);
      img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
      b.append(img);
      b.onclick = () => { newPhotos = newPhotos.filter((x) => x !== file); b.remove(); };
      box.append(b);
    }
  });
}
/** Verkleinert und speichert gewählte Fotos. */
async function savePhotos(files, owner, tank = tanks.active) {
  toast(files.length > 1 ? t`Fotos werden gespeichert …` : t`Foto wird gespeichert …`);
  let n = 0;
  let failed = '';
  for (const file of files) {
    try { await photos.add(await shrink(file), { owner, tank, date: await photoDate(file) }); n++; } catch (err) {
      failed = err?.name === 'QuotaExceededError' ? t`Der Speicher des Geräts ist voll.` : t`„${file.name}“ ließ sich nicht speichern.`;
    }
  }
  if (n) { navigator.storage?.persist?.(); if (tanks.list.some((x) => x.id === tank)) account.soon(); }
  toast(failed || (n > 1 ? t`${n} Fotos gespeichert` : t`Foto gespeichert`));
  render();
  // Offenes Tier aktualisieren, ohne Eingaben zu verwerfen
  const grid = owner !== 'tank' && sheet.open && $(`[data-act=addphoto][data-owner="${owner}"]`, sheet) && $('.photos', sheet);
  if (grid) { grid.outerHTML = photoGrid(photos.of(owner)); loadPhotos(sheet); }
}
const viewer = createViewer({
  photos, esc, date: dateFull, onEdit: openPhoto,
  title: (p) => store.entries.find((e) => e.id === p.owner)?.data.name ?? t`Becken`,
});
function openPhoto(id) {
  const p = photos.items.find((x) => x.id === id);
  if (!p) return;
  const animals = store.entries.filter((e) => e.type === 'a').sort((a, b) => a.data.name.localeCompare(b.data.name, lang));
  const animal = animals.find((e) => e.id === p.owner);
  openSheet(animal ? esc(animal.data.name) : t`Becken`, `<img class="photo" data-photo="${esc(id)}" alt="${t`Foto vom ${dateFull(p.date)}`}">
    ${dateField(p.date)}
    <label class="field"><span>${t`Gehört zu`}</span><select name="owner">${options([['tank', t`Ganzes Becken`], ...animals.map((e) => [esc(e.id), esc(e.data.name)])], esc(animal?.id ?? 'tank'))}</select></label>
    <label class="field"><span>${t`Kommentar`}</span><textarea name="text" rows="2" maxlength="300">${esc(p.text)}</textarea></label>${saveBtn}
    <button type="button" class="btn danger" data-act="askphoto" data-id="${esc(id)}">${t`Foto löschen`}</button>`, (f) => {
    const date = readDate(f);
    if (!date) return BAD_DATE;
    photos.update(id, { date, owner: f.elements.owner.value, text: f.elements.text.value.trim() }).then(() => { render(); account.soon(); toast(t`Foto gespeichert`); }, () => toast(FAIL));
    return '';
  });
}

// ICP: erst einlesen, dann zur Kontrolle anzeigen, dann speichern
let icpFile = 0;
const icpImportBody = `<p>${t`Wähle einen oder mehrere Berichte deines Labors aus. Vor dem Speichern siehst du alle erkannten Werte.`}</p>
    <button type="button" class="btn" data-act="icpfile">${t`PDF oder CSV auswählen`}</button>
    <label class="field"><span>${t`Oder Text aus dem Bericht einfügen`}</span><textarea name="text" rows="5"></textarea></label>
    <button class="btn soft">${t`Text auswerten`}</button>
    <button type="button" class="btn soft" data-act="icpmanual">${t`Werte von Hand eintragen`}</button>`;
function submitIcpText(f) {
  const r = I.parseReport(f.elements.text.value, { today: C.today() });
  if (!Object.keys(r.values).length) return t`Im Text wurden keine Messwerte gefunden. Er sollte Elementnamen und Zahlen enthalten.`;
  openIcpCheck(r);
  return ' ';
}
const openIcpImport = () => openSheet(t`ICP-Berichte einlesen`, icpImportBody, submitIcpText);
function pickIcp() {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = true; i.accept = '.pdf,.csv,.txt,application/pdf,text/csv,text/plain';
  i.onchange = async () => {
    if (!i.files.length) return;
    const run = ++icpFile;
    const found = [];
    const failed = [];
    for (const file of i.files) {
      toast(i.files.length > 1 ? t`Bericht ${found.length + failed.length + 1} von ${i.files.length} wird gelesen …` : t`Bericht wird gelesen …`);
      try {
        const pdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
        const text = pdf ? await I.pdfText(new Uint8Array(await file.arrayBuffer())) : await file.text();
        const r = I.parseReport(text, { today: C.today(), csv: /\.csv$/i.test(file.name) });
        if (Object.keys(r.values).length) found.push({ ...r, file: file.name });
        else failed.push(`${t`„${file.name}“:`} ${text.trim() ? t`keine Messwerte erkannt` : t`enthält nur ein Bild`}`);
      } catch { failed.push(t`„${file.name}“: ließ sich nicht lesen`); }
      if (run !== icpFile || !sheet.open) return;
    }
    hideToast();
    const msg = failed.length ? `${failed.join('. ')}. ${t`Du kannst den Text aus dem Bericht kopieren und einfügen.`}` : '';
    found.sort((a, b) => ((a.date ?? '') < (b.date ?? '') ? -1 : 1));
    if (found.length) openIcpCheck(found[0], undefined, found.slice(1), found.length);
    const el = $('.error', sheet);
    if (el) el.textContent = msg;
  };
  i.click();
}
/** r = {date, lab, values}; id = gespeicherte Analyse, die geändert wird; queue = weitere gelesene Berichte */
function openIcpCheck(r, id, queue = [], total = 1) {
  const found = I.KEYS.filter((k) => r.values[k] !== undefined);
  const rest = I.KEYS.filter((k) => r.values[k] === undefined);
  const odd = id || r.manual ? [] : found.filter((k) => I.implausible(k, r.values[k]));
  const cell = (k) => field(I.ELEMENTS[k].name, k, r.values[k] === undefined ? '' : fmt(r.values[k], 4), I.ELEMENTS[k].unit);
  const next = () => { openIcpCheck(queue[0], undefined, queue.slice(1), total); return ' '; };
  openSheet(id ? t`Analyse ändern` : r.manual ? t`ICP-Werte eintragen` : total > 1 ? t`Bericht ${total - queue.length} von ${total}` : t`Werte prüfen`, `${id || r.manual ? '' : `<p>${total > 1 ? `${esc(r.file)}: ` : ''}${t`<b>${found.length} Werte erkannt.</b> Bitte mit dem Bericht vergleichen, auch die Einheiten. 0 heißt nicht nachweisbar.`}</p>`}
    <div class="pair"><label class="field"><span>${t`Probenahme`}</span><input type="date" name="date" value="${r.date ?? ''}" max="${C.today()}"></label>${field(t`Labor`, 'lab', r.lab, '', 'text')}</div>
    ${odd.length ? `<p class="note warn"><b>${t`Bitte genau prüfen:`}</b> ${odd.map((k) => I.ELEMENTS[k].name).join(', ')}. ${t`Diese Werte sind für ein Riffbecken sehr ungewöhnlich, vielleicht wurden sie falsch gelesen.`}</p>` : ''}
    <div class="pair">${found.map(cell).join('')}</div>
    <details${r.manual ? ' open' : ''}><summary>${r.manual ? t`Werte` : t`Fehlende Werte ergänzen`}</summary>${I.GROUPS.map(([name, keys]) => {
    const have = keys.filter((k) => rest.includes(k));
    return have.length ? `<fieldset class="values"><legend>${name}</legend><div class="pair">${have.map(cell).join('')}</div></fieldset>` : '';
  }).join('')}</details>
    ${id ? '' : `<label class="check"><input type="checkbox" name="log" checked><span>${t`Magnesium, Kalium, Strontium, Bor, Jod und Silikat auch in den Verlauf übernehmen`}</span></label>
    <p class="muted small">${t`KH und Calcium bleiben nur in der Analyse, damit sie deine Dosierempfehlung nicht verändern.`}</p>`}${saveBtn}
    ${queue.length ? `<button type="button" class="btn soft" data-act="icpskip">${t`Diesen Bericht überspringen`}</button>` : ''}`, (f) => {
    const date = readDate(f);
    if (!date) return t`Bitte das Datum der Probenahme eintragen.`;
    const values = {};
    for (const k of I.KEYS) {
      const raw = f.elements[k].value.trim();
      if (!raw) continue;
      values[k] = C.parseNumber(raw);
      if (!(values[k] >= 0)) return t`${I.ELEMENTS[k].name}: Das ist keine gültige Zahl.`;
    }
    const n = Object.keys(values).length;
    if (!n) return t`Bitte mindestens einen Wert eintragen.`;
    const lab = f.elements.lab.value.trim();
    // Derselbe Bericht noch einmal eingelesen: ersetzen statt doppelt anlegen
    const same = id ?? reports(store.entries).find((e) => e.date === date && e.data.lab === lab)?.id;
    const report = { ...(same && { id: same }), type: 'i', param: 'doc', date, value: n, data: { lab, values } };
    const extra = f.elements.log?.checked ? I.asMeasurements(values, date, store.entries) : [];
    if (!change([report, ...extra], [], same && !id ? t`Vorhandene Analyse ersetzt` : t`Analyse gespeichert`)) return FAIL;
    if (queue.length) return next();
    if (!id) { view = 'history'; histTab = 'icp'; render(); }
    return '';
  });
  $('[data-act=icpskip]', sheet)?.addEventListener('click', next);
}
function openIcp(id) {
  const e = store.entries.find((x) => x.id === id);
  if (!e) return;
  const s = store.settings;
  const prev = reports(store.entries).find((x) => x.date < e.date);
  const rows = (keys) => keys.map((k) => {
    const v = e.data.values[k];
    const r = I.rate(k, v, s);
    const [lo, hi] = I.icpRange(k, s);
    const old = prev?.data.values[k];
    return `<tr><td>${I.ELEMENTS[k].name}<span class="muted small">${lo ? t`${fmt(lo, 2)} bis ${fmt(hi, 2)}` : t`bis ${fmt(hi, 2)}`} ${I.ELEMENTS[k].unit}</span></td>
      <td><b class="${r ? 'off' : ''}">${v === 0 ? t`n. n.` : icpNum(v)}</b><span class="small ${r ? 'off' : 'muted'}">${[t`zu niedrig`, '', t`zu hoch`, t`deutlich zu hoch`][r + 1]}</span>
      ${old === undefined ? '' : `<span class="muted small">${t`zuvor ${old === 0 ? t`n. n.` : icpNum(old)}`}</span>`}</td></tr>`;
  }).join('');
  const keys = I.KEYS.filter((k) => e.data.values[k] !== undefined);
  const off = keys.filter((k) => I.rate(k, e.data.values[k], s));
  const fine = keys.filter((k) => !off.includes(k));
  openSheet(icpTitle(e), `<p class="muted">${t`Probe vom ${dateFull(e.date)}`}${prev ? t`, verglichen mit ${dateFull(prev.date)}` : ''}</p>
    ${off.length ? `<div><h3>${t`Außerhalb des Bereichs`}</h3><table class="calc icp">${rows(off)}</table></div>` : `<p class="ok">${t`Alle Werte im Bereich`}</p>`}
    ${fine.length ? `<details${off.length ? '' : ' open'}><summary>${t`Im Bereich (${fine.length})`}</summary><table class="calc icp">${rows(fine)}</table></details>` : ''}
    <p class="muted small">${t`Die Bereiche sind übliche Richtwerte. Maßgeblich sind Bericht und Empfehlung deines Labors, n. n. heißt nicht nachweisbar.`}</p>
    <button type="button" class="btn soft" data-act="icpedit" data-id="${esc(id)}">${t`Werte ändern`}</button>${deleteBtn(id, t`Analyse löschen`)}`);
}

// --- Beleuchtung ------------------------------------------------------
const clock = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`;
const minutes = (hhmm) => (/^\d\d:\d\d/.test(hhmm) ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : NaN);
const percent = (v) => `${fmt(v, v < 10 ? 1 : 0)} %`;
function lightFacts(d) {
  const lit = L.litSpan(d.channels);
  const time = !d.channels.length ? '' : !lit ? t`dauerhaft aus` : lit.to - lit.from >= L.DAY ? t`rund um die Uhr` : t`${clock(lit.from)} bis ${clock(lit.to)} Uhr`;
  return [time, d.level === null ? '' : t`Gesamtstärke ${percent(d.level)}`].filter(Boolean).join(' · ');
}
/** Anfang der Notiz, meist der Name des Programms */
const lightTitle = (d) => { const s = d.note.split('\n')[0]; return esc(s.length > 40 ? `${s.slice(0, 39)}…` : s); };
/** Kleine Vorschau aller Kanäle übereinander mit einem Strich bei der jetzigen Uhrzeit */
function lightMini({ channels }) {
  const lit = channels.filter((c) => L.peak(c.p) > 0);
  if (!lit.length) return '';
  const max = Math.max(100, ...lit.map((c) => L.peak(c.p)));
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  return `<svg class="lightmini" viewBox="0 0 1440 100" preserveAspectRatio="none" aria-hidden="true">${lit.map(({ k, p }) => `<path style="--c:${L.channelColor(k)}" d="M${L.wholeDay(p).map(([x, v]) => `${x} ${(97 - (v / max) * 94).toFixed(1)}`).join('L')}"/>`).join('')}<path class="now" d="M${now} 0V100"/></svg>`;
}
/** Tagesverlauf mit einer Zeile je Kanal: Blautöne lägen in einem gemeinsamen Diagramm ununterscheidbar übereinander. */
function lightChart(channels, prev = []) {
  const max = Math.max(100, ...channels.map((c) => L.peak(c.p)));
  const line = (p) => L.wholeDay(p).map(([x, v]) => `${x} ${(100 - (v / max) * 100).toFixed(1)}`).join('L');
  return `<div class="light"><ul>${channels.map(({ k, p }) => {
    const old = prev.find((c) => c.k === k);
    const changed = old && L.peak(old.p) !== L.peak(p);
    return `<li style="--c:${L.channelColor(k)}"><span>${esc(L.channelName(k))}</span>
      <svg viewBox="0 0 1440 100" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="M0 100L${line(p)}L1440 100Z"/><path class="edge" d="M${line(p)}"/>${old && line(old.p) !== line(p) ? `<path class="was" d="M${line(old.p)}"/>` : ''}</svg>
      <span class="num"><b data-channel="${esc(k)}">${percent(L.peak(p))}</b>${changed ? `<small class="muted">${t`zuvor ${percent(L.peak(old.p))}`}</small>` : ''}</span></li>`;
  }).join('')}</ul>
    <div class="hours muted" aria-hidden="true">${[0, 6, 12, 18, 24].map((h) => `<span>${h}</span>`).join('')}</div>
    <input type="range" min="0" max="${L.DAY}" step="15" value="720" aria-label="${t`Uhrzeit`}">
    <output class="muted small">${t`Höchstwerte. Mit dem Regler liest du eine Uhrzeit ab.`}</output></div>`;
}
/** Regler unter dem Verlauf: zeigt die Werte zur gewählten Uhrzeit. */
function watchLight(channels) {
  const box = $('.light', sheet);
  if (!box) return;
  const slider = $('input[type=range]', box);
  slider.oninput = () => {
    const at = Number(slider.value);
    box.style.setProperty('--at', at / L.DAY);
    box.dataset.at = '';
    slider.setAttribute('aria-valuetext', clock(at));
    channels.forEach((c, i) => { box.querySelectorAll('[data-channel]')[i].textContent = percent(L.valueAt(c.p, at)); });
    $('output', box).textContent = t`Werte um ${clock(at)} Uhr`;
  };
}
/** Name einer Leuchte; gleich benannte Geräte als „2 × Name“ */
function lampLabel(name, list = store.entries) {
  const n = list.filter((e) => e.type === 'g' && G.isLight(e.data) && e.data.name.toLowerCase() === name.toLowerCase()).length;
  return `${n > 1 ? `${n} × ` : ''}${esc(name)}`;
}
function lightCard(list) {
  const row = ({ entry: e, names }) => `<li><button data-act="light" data-id="${esc(e.id)}"><span>${names.map((x) => lampLabel(x, list)).join('<br>')}
      <span class="muted small">${[names.length > 1 && t`${names.length} Leuchten gemeinsam`, lightTitle(e.data), lightFacts(e.data), t`seit ${dateFull(e.date)}`].filter(Boolean).join(' · ')}</span>${lightMini(e.data)}</span></button></li>`;
  const all = L.lamps(list);
  return `<section class="card stack"><h2>${t`Beleuchtung`}</h2>
    ${all.length ? `<ul class="log plain">${all.map(row).join('')}</ul>` : `<p class="muted">${t`Hinterlege, wie deine Leuchten eingestellt sind. So findest du frühere Einstellungen wieder.`}</p>`}
    <div class="btns"><button class="btn soft" data-act="lightnew">${t`Einstellung hinterlegen`}</button></div></section>`;
}
function openLight(id) {
  const e = store.entries.find((x) => x.id === id);
  if (!e) return;
  const d = e.data;
  const names = L.lampNames(d);
  const own = L.history(store.entries, d.name);
  const prev = own[own.findIndex((x) => x.id === id) + 1];
  const others = L.history(store.entries).filter((x) => x.id !== id && names.some((n) => L.isFor(x.data, n)));
  // Teile der Gruppe können inzwischen anders eingestellt sein
  const moved = names.length < 2 ? [] : names.map((n) => [n, L.history(store.entries, n)[0]]).filter(([, x]) => x.id !== id);
  const isLatest = names.some((n) => L.history(store.entries, n)[0]?.id === id);
  openSheet(names.map((n) => lampLabel(n)).join(', '), `<p class="muted">${[t`Eingestellt am ${dateFull(e.date)}`, lightFacts(d)].filter(Boolean).join(' · ')}</p>
    ${d.channels.length ? lightChart(d.channels, prev?.data.channels) : `<p class="note">${t`Zu dieser Datei gibt es keinen Verlauf. Du kannst die Werte unter „Eintrag ändern“ ergänzen.`}</p>`}
    ${moved.map(([n, x]) => `<p class="note small">${t`${esc(n)} hat seit ${dateFull(x.date)} eine neuere Einstellung.`}</p>`).join('')}
    ${isLatest ? lampChange(names) : ''}
    ${d.note ? `<p>${esc(d.note)}</p>` : ''}
    ${d.file ? `<button type="button" class="btn soft" data-act="lightsave" data-id="${esc(id)}">${t`Exportdatei speichern`}</button>
    <p class="muted small">${t`Die Datei „${esc(d.file.name)}“ ist unverändert hinterlegt. Du kannst sie in der App deiner Leuchte wieder einlesen oder weitergeben.`}</p>` : ''}
    ${others.length ? `<details><summary>${t`Weitere Einstellungen (${others.length})`}</summary><ul class="log plain">${others.map((o) => `<li><button type="button" data-act="light" data-id="${esc(o.id)}"><span>${dateFull(o.date)}<span class="muted small">${[names.length > 1 || o.data.also ? esc(L.lampNames(o.data).join(', ')) : '', lightFacts(o.data)].filter(Boolean).join(' · ')}</span></span></button></li>`).join('')}</ul></details>` : ''}
    <button type="button" class="btn soft" data-act="lightedit" data-id="${esc(id)}">${t`Eintrag ändern`}</button>${deleteBtn(id, t`Einstellung löschen`)}`);
  watchLight(d.channels);
}
let lampName; // vom Gerät vorgegebener Name der Leuchte
const openLightImport = () => openSheet(t`Einstellung hinterlegen`, `<p>${t`Exportiere die Einstellung in der App oder auf der Website deiner Leuchte und wähle die Datei hier aus.`}</p>
    <button type="button" class="btn" data-act="lightfile">${t`Exportdatei auswählen`}</button>
    <button type="button" class="btn soft" data-act="lightmanual">${t`Von Hand eintragen`}</button>
    <p class="muted small">${t`Reef Flare Pro: Rufe im WLAN die IP-Adresse der Leuchte im Browser auf. Der Export steht in der Liste der Programme.`}</p>
    <p class="muted small">${t`Den Tagesverlauf liest AquaCalc aus Dateien der Reef Flare Pro (.json), aus Mobius von EcoTech und AquaIllumination (.mob) und aus myAI (.aip). Andere Dateien kannst du hinterlegen und die Werte dazu selbst eintragen.`}</p>`);
function pickLight() {
  const i = document.createElement('input');
  i.type = 'file'; // ohne accept: iOS sperrt sonst Dateien mit unbekannter Endung
  i.onchange = async () => {
    const [file] = i.files;
    if (!file) return;
    const fail = (msg) => { const el = $('.error', sheet); if (el) el.textContent = msg; };
    if (!file.size) { fail(t`Die Datei ist leer.`); return; }
    if (file.size > L.MAX_FILE) { fail(t`Die Datei ist zu groß für eine Leuchteneinstellung.`); return; }
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { fail(t`Die Datei ließ sich nicht lesen.`); return; }
    if (!sheet.open) return;
    const read = L.parseLight(new TextDecoder().decode(bytes));
    openLightForm({ ...read, name: lampName, file: { name: file.name, data: toB64(bytes) } });
  };
  i.click();
}
/** d = gelesene Datei oder gespeicherte Angaben; e = Eintrag, der geändert wird */
function openLightForm(d, e) {
  const all = L.lamps(store.entries);
  const read = d.channels?.length && !d.hand; // aus der Datei, wird nur angezeigt
  const first = d.hand ? d.channels[0]?.p : null;
  const known = L.uniqueNames([...all.flatMap((x) => x.names), ...store.entries.filter((x) => x.type === 'g' && G.isLight(x.data)).map((x) => x.data.name)]);
  // Dieselbe Leuchte noch einmal: bisherige Leuchte samt Gruppe vorschlagen
  const group = d.name ? all.find((x) => L.isFor({ name: x.names[0], also: x.names.slice(1) }, d.name)) : d.model ? all.find((x) => x.names.some((n) => n.includes(d.model))) : all.length === 1 ? all[0] : null;
  const chosen = e ? L.lampNames(d) : group?.names ?? [d.name ?? d.model ?? (known.length === 1 ? known[0] : '')];
  const isKnown = (n) => known.some((x) => x.toLowerCase() === n.toLowerCase());
  const other = chosen.filter((n) => !isKnown(n)).join(', ');
  const time = (label, key, i, standard) => `<label class="field"><span>${label}</span><input type="time" name="${key}" value="${first ? clock(first[i][0]) : standard}"></label>`;
  openSheet(e ? t`Eintrag ändern` : t`Einstellung hinterlegen`, `
    ${e ? `<p class="note small">${t`Hier änderst du nur den Eintrag in AquaCalc. An der Leuchte ändert sich dadurch nichts.`}${read ? ` ${t`Die Kanäle stammen aus der Leuchte oder ihrer Datei und lassen sich hier nicht ändern.`}` : ''}</p>` : ''}
    ${d.live ? `<p class="ok">${t`Programm aus der Leuchte gelesen. Prüfe es und tippe auf „Speichern“.`}</p>` : e || !d.file ? '' : read ? `<p class="ok">${t`Datei gelesen. Bitte mit der App deiner Leuchte vergleichen.`}</p>`
    : `<p class="note warn"><b>${t`Dieses Format kann AquaCalc nicht lesen.`}</b> ${t`Die Datei wird trotzdem hinterlegt. Die wichtigsten Werte kannst du hier dazuschreiben.`}</p>`}
    ${read ? lightChart(d.channels) : ''}
    ${known.length ? `<fieldset class="values"><legend>${t`Gilt für`}</legend><div class="chips">${known.map((n) => `<label><input type="checkbox" name="lamp" value="${esc(n)}"${L.isFor({ name: '', also: chosen }, n) ? ' checked' : ''}><span>${lampLabel(n)}</span></label>`).join('')}</div>
      <p class="muted small">${t`Laufen mehrere Leuchten gleich, wähle alle aus. AquaCalc zeigt sie dann gemeinsam.`}</p></fieldset>` : ''}
    ${field(known.length ? t`Weitere Leuchte` : t`Leuchte`, 'name', other, t`mehrere mit Komma trennen`, 'text')}
    <label class="field"><span>${t`Eingestellt am`}</span><input type="date" name="date" value="${e?.date ?? C.today()}" max="${C.today()}"></label>
    ${field(t`Gesamtstärke`, 'level', input(d.level), t`%, falls eingestellt`)}
    ${read ? '' : `<fieldset class="values"><legend>${t`Tagesablauf`}</legend><div class="pair">${time(t`Licht an`, 'a', 0, '10:00')}${time(t`Volle Stärke ab`, 'b', 1, '12:00')}${time(t`Volle Stärke bis`, 'c', 2, '19:00')}${time(t`Licht aus`, 'd', 3, '21:00')}</div></fieldset>
    <fieldset class="values"><legend>${t`Volle Stärke je Kanal in %, nicht vorhandene leer lassen`}</legend><div class="pair">${Object.keys(L.CHANNELS).map((k) => {
    const p = d.hand && d.channels.find((c) => c.k === k)?.p;
    return field(L.channelName(k), `ch:${k}`, p ? input(L.peak(p)) : '');
  }).join('')}</div></fieldset>`}
    <label class="field"><span>${t`Notiz`} <em>${t`z. B. Name des Programms`}</em></span><textarea name="note" rows="3" maxlength="500">${esc(d.note ?? '')}</textarea></label>${saveBtn}`, (f) => {
    const names = L.uniqueNames([...[...f.querySelectorAll('[name=lamp]:checked')].map((x) => x.value), ...f.elements.name.value.split(',')]);
    const date = readDate(f);
    if (!names.length) return t`Bitte eine Leuchte auswählen oder eintragen.`;
    if (!date) return BAD_DATE;
    const rawLevel = f.elements.level.value.trim();
    const level = rawLevel ? C.parseNumber(rawLevel) : null;
    if (level !== null && !(level >= 0 && level <= 250)) return t`Die Gesamtstärke muss zwischen 0 und 250 % liegen.`;
    let channels = d.channels ?? [];
    if (!read) {
      const times = ['a', 'b', 'c', 'd'].map((k) => minutes(f.elements[k].value));
      channels = [];
      for (const k of Object.keys(L.CHANNELS)) {
        const raw = f.elements[`ch:${k}`].value.trim();
        if (!raw) continue;
        const v = C.parseNumber(raw);
        if (!(v >= 0 && v <= 250)) return t`${L.channelName(k)}: Bitte einen Wert zwischen 0 und 250 % eingeben.`;
        channels.push({ k, p: L.ramp(times, v) });
      }
      if (channels.length && !times.every((x, i) => x >= (times[i - 1] ?? 0))) return t`Die Uhrzeiten müssen aufeinander folgen und am selben Tag liegen.`;
      if (!channels.length && !d.file && !f.elements.note.value.trim()) return t`Bitte mindestens einen Kanal oder eine Notiz eintragen.`;
    }
    // Je Leuchte und Tag eine Einstellung: ersetzen statt doppelt anlegen
    const { list, gone } = L.release(store.entries, names, date, e?.id);
    const data = { name: names[0], also: names.slice(1), note: f.elements.note.value, channels, level, hand: !read, file: d.file ?? null };
    const replaced = gone.length > 0;
    const id = e?.id ?? gone.shift();
    return change([{ ...(id && { id }), type: 'l', param: 'doc', date, value: channels.length, data }, ...list], gone,
      replaced ? t`Einstellung dieses Tages ersetzt` : t`Einstellung gespeichert`) ? '' : FAIL;
  });
  if (read) watchLight(d.channels);
}

// --- Geräte -----------------------------------------------------------
const gadget = (id) => store.entries.find((e) => e.type === 'g' && e.id === id);
const outLink = (url, label) => `<a class="btn soft" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
function agoMs(at) {
  const min = Math.max(0, Math.round((Date.now() - at) / 6e4));
  return min < 1 ? t`gerade eben` : min < 60 ? t`vor ${min} Min.` : min < 2880 ? t`vor ${Math.round(min / 60)} Std.` : t`vor ${Math.round(min / 1440)} Tagen`;
}
const STALE = 36e5; // älter ist kein aktueller Wert mehr
const withUnit = (p, v) => `${p === 'temp' || p === 'sal' ? '' : `${shortName(p)} `}${val(p, v)}${R.info(p).unit ? ` ${R.info(p).unit}` : ''}`;
const gadgetFeed = (e) => (e.data.key ? Feed.stateOf(e.data.key) : Direct.wayOf(e.data) && Direct.stateOf(e.id, e.data));
/** Eine Zeile zum Stand eines Geräts, leer ohne Verbindung */
function gadgetState(e) {
  const s = gadgetFeed(e);
  if (!s && !e.data.key) return '';
  if (!s) return `<span class="muted small">${t`Werte werden geholt …`}</span>`;
  const now = G.latest(s.hours, Date.now());
  const have = G.FEED.filter((p) => now[p]);
  if (!have.length) return `<span class="muted small">${s.state === 'offline' ? t`Werte gerade nicht abrufbar` : t`Noch keine Werte angekommen`}</span>`;
  const at = Math.max(...have.map((p) => now[p].at));
  return `<span class="small">${have.map((p) => `<b class="${LEVELS[R.level(p, now[p].value, store.settings)]}">${withUnit(p, now[p].value)}</b>`).join(' · ')}
    <span class="${Date.now() - at > STALE ? 'off' : 'muted'}">${agoMs(at)}</span></span>`;
}
/** Hinterlegtes Programm einer Leuchte in einer Zeile */
function lampState(d, list) {
  const [last] = G.isLight(d) ? L.history(list, d.name) : [];
  return last ? `<span class="muted small">${[lightTitle(last.data), lightFacts(last.data)].filter(Boolean).join(' · ')}</span>` : '';
}
function gadgetCard(list) {
  const row = (e) => `<li><button data-act="gadget" data-id="${esc(e.id)}"><span>${esc(e.data.name)}${e.data.model && e.data.model !== e.data.name ? `<span class="muted small">${esc(e.data.model)}</span>` : ''}${gadgetState(e)}${lampState(e.data, list)}</span></button></li>`;
  const all = G.byMaker(list);
  return `<section class="card stack"><h2>${t`Geräte`}</h2>
    ${all.map(([id, own]) => `<div><h3>${G.MAKERS[id].name}</h3><ul class="log plain">${own.map(row).join('')}</ul></div>`).join('')
    || `<p class="muted">${t`Lege Temperatursteuerung, Controller oder Leuchten an. Einige liest AquaCalc direkt im WLAN aus, die anderen über Home Assistant.`}</p>`}
    <div class="btns"><button class="btn soft" data-act="gadgetnew">${t`Gerät anlegen`}</button><button class="btn soft" data-act="gadgetfind">${t`Geräte im WLAN suchen`}</button></div></section>`;
}
const openMakers = () => openSheet(t`Hersteller wählen`, `<ul class="log plain">${Object.entries(G.MAKERS).map(([id, m]) => `<li><button type="button" data-act="gadgetnew" data-maker="${id}"><span>${m.name}<span class="muted small">${m.models.slice(0, 4).join(', ')}</span></span></button></li>`).join('')}</ul>`);
function openGadgetForm(maker, e) {
  const m = G.MAKERS[maker];
  const d = e?.data ?? {};
  const probes = Direct.probesOf(maker);
  openSheet(e ? t`Gerät ändern` : m.name, `${pickField(t`Gerät`, 'model', d.model ?? '', m.models.length ? t`auswählen oder eintippen` : '', () => m.models)}
    ${field(t`Eigener Name`, 'name', d.name && d.name !== d.model ? d.name : '', t`freiwillig`, 'text')}
    ${field(t`IP-Adresse`, 'host', d.host ?? '', t`freiwillig, z. B. 192.168.1.20`, 'text')}
    ${probes.map((p) => field(t`Messfühler-Nummer: ${nameOf(p)}`, `n:${p}`, d.probes?.[p] ?? '', t`1 bis 32, nur für die direkte Abfrage im WLAN`, 'text')).join('')}
    <label class="field"><span>${t`Notiz`}</span><textarea name="note" rows="2" maxlength="500">${esc(d.note ?? '')}</textarea></label>${saveBtn}`, (f) => {
    const [model, name, host, note] = ['model', 'name', 'host', 'note'].map((k) => f.elements[k].value.trim());
    if (!model && !name) return t`Bitte das Gerät oder einen Namen eintragen.`;
    if (host && !G.cleanHost(host)) return t`Die IP-Adresse ist ungültig. Beispiel: 192.168.1.20`;
    const picked = {};
    for (const p of probes) {
      const raw = f.elements[`n:${p}`].value.trim();
      if (!raw) continue;
      if (!G.isProbe(Number(raw))) return t`${nameOf(p)}: Bitte eine Nummer von 1 bis 32 eintragen.`;
      picked[p] = Number(raw);
    }
    const id = e?.id ?? `g:${crypto.randomUUID()}`;
    // Schlüssel und Messfühler frisch lesen: Sie können sich inzwischen über das Profil geändert haben
    const { key, sensors, host: oldHost, serial } = gadget(id)?.data ?? {};
    if (!change([{ id, type: 'g', param: 'doc', date: e?.date ?? C.today(), value: 0, data: { maker, model, name: name || model, host, note, key, sensors, probes: picked, ...(host === oldHost && { serial }) } }], [], t`Gerät gespeichert`)) return FAIL;
    openGadget(id);
    return '';
  });
}
const KINDS = { thermo: 'Thermo Control', flare: 'Reef Flare', profilux: 'ProfiLux 4', reef: 'Reef Factory' };
/** Sucht Geräte im WLAN und trägt ihre IP-Adressen bei den vorhandenen ein. Dabei wird nur gefragt, wer dort ist. */
function openFinder() {
  if (demo) { toast(t`In der Demo lässt sich nichts verbinden.`); return; }
  if (isApple) {
    openSheet(t`Geräte im WLAN suchen`, `<p class="note">${t`Am iPhone und iPad lässt der Browser keine Suche im WLAN zu. Öffne AquaCalc in Chrome am Computer oder an Android. Mit demselben Profil kommen die neuen Adressen danach auch hier an.`}</p>`);
    return;
  }
  const own = store.entries.filter((e) => e.type === 'g');
  const nets = [...new Set(own.map((e) => Direct.netOf(e.data.host)).filter(Boolean))];
  openSheet(t`Geräte im WLAN suchen`, `<p>${t`AquaCalc sucht in deinem WLAN nach Geräten von Reef Factory und nach dem ProfiLux 4 und findet ihre IP-Adressen. Verstellt wird dabei nichts.`}</p>
    ${field(t`Dein Netz`, 'net', nets[0] ?? '', t`die ersten drei Zahlen der IP-Adresse`, 'text')}
    ${nets.length ? '' : `<div class="chips">${['192.168.178', '192.168.1', '192.168.0', '10.0.0'].map((n) => `<button type="button" data-net="${n}">${n}</button>`).join('')}</div>
    <p class="muted small">${t`Du findest sie im Router oder am Computer in den WLAN-Einstellungen. Bei einer FRITZ!Box ist es meist 192.168.178.`}</p>`}
    <button class="btn">${t`Suchen`}</button><p class="muted small" role="status">${t`Geht in Chrome am Computer und an Android. Die Suche dauert bis zu einer Minute.`}</p>`, (f) => {
    const net = Direct.netOf(f.elements.net.value);
    if (!net) return t`Bitte die ersten drei Zahlen eintragen, zum Beispiel 192.168.1.`;
    find(net, f);
    return ' '; // Blatt bleibt offen
  });
  const form = $('form', sheet);
  form.onclick = (ev) => { const b = ev.target.closest('[data-net]'); if (b) form.elements.net.value = b.dataset.net; };
}
async function find(net, form) {
  const btn = $('button.btn', form);
  const status = $('[role=status]', form);
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = t`Suche läuft …`;
  try {
    const found = await Direct.scan(net, { ghl: store.entries.some((e) => e.type === 'g' && e.data.maker === 'ghl'), step: (done, total, list) => {
      status.textContent = t`${Math.round((done / total) * 100)} % geprüft, ${list.length} gefunden`;
      return form.isConnected && sheet.open;
    } });
    if (!form.isConnected || !sheet.open) return;
    if (found.length) { openFound(found); return; }
    status.textContent = '';
    $('.error', form).textContent = t`In diesem Netz wurde kein Gerät gefunden. Stimmen die drei Zahlen, und ist das Gerät eingeschaltet und im selben WLAN?`;
  } catch (err) {
    if (!err.shown) console.warn(err);
    $('.error', form).textContent = err.shown ? err.message : t`Die Suche ist fehlgeschlagen.`;
  }
  btn.disabled = false;
  btn.textContent = t`Suchen`;
}
function openFound(found) {
  const own = store.entries.filter((e) => e.type === 'g');
  const picks = Direct.matchFound(found, own);
  const label = (f) => `${KINDS[f.kind]}${f.serial ? ` ${f.serial.slice(-4)}` : ''}`;
  const row = (f, i) => {
    const fits = own.filter((e) => Direct.kindOf(e.data) === f.kind);
    const now = own.find((e) => e.id === picks[i]);
    return `<label class="field"><span>${esc(label(f))} <em>${esc(f.host)}</em></span>
      <select name="f${i}">${options([['', t`nicht übernehmen`], ...fits.map((e) => [esc(e.id), `${esc(e.data.name)}${e.data.host ? ` (${esc(e.data.host)})` : ''}`]), ['new', t`als neues Gerät anlegen`]], picks[i])}</select>
      ${now ? `<span class="muted small">${now.data.host === f.host ? t`Adresse stimmt schon.` : now.data.host ? t`Bisher eingetragen: ${esc(now.data.host)}` : t`Noch keine Adresse eingetragen.`}</span>` : ''}</label>`;
  };
  const unsure = found.some((f, i) => !picks[i] && own.some((e) => Direct.kindOf(e.data) === f.kind));
  openSheet(t`Gefundene Geräte`, `<p>${t`Zu welchem Gerät gehört welche Adresse?`}</p>
    ${unsure ? `<p class="note small">${t`Gleiche Geräte kann AquaCalc beim ersten Mal nicht unterscheiden. Die vier Zeichen hinter dem Namen sind das Ende der Seriennummer. Nach dem Übernehmen erkennt AquaCalc sie daran wieder.`}</p>` : ''}
    ${found.map(row).join('')}
    ${own.some((e) => e.data.key) ? `<p class="muted small">${t`Home Assistant hat eine eigene Adresse für das Gerät. Ändere sie dort extra, falls keine Werte mehr kommen.`}</p>` : ''}
    <button class="btn">${t`Adressen übernehmen`}</button>
    <p class="muted small">${t`Mit einer festen IP-Adresse im Router ändert sich die Adresse nicht mehr.`}</p>`, (f) => {
    const ids = found.map((_, i) => f.elements[`f${i}`].value);
    const used = ids.filter((id) => id && id !== 'new');
    if (new Set(used).size !== used.length) return t`Jedes Gerät kann nur eine Adresse bekommen.`;
    const list = found.flatMap(({ host, kind, serial }, i) => {
      if (!ids[i]) return [];
      if (ids[i] === 'new') {
        const model = { thermo: 'Thermo Control', profilux: 'ProfiLux 4' }[kind] ?? '';
        return [{ id: `g:${crypto.randomUUID()}`, type: 'g', param: 'doc', date: C.today(), value: 0, data: { maker: kind === 'profilux' ? 'ghl' : 'reeffactory', model, name: label(found[i]), host, serial } }];
      }
      const e = gadget(ids[i]);
      return !e || (e.data.host === host && (e.data.serial ?? '') === serial) ? [] : [{ ...e, data: { ...e.data, host, serial } }];
    });
    if (!list.length) return used.length ? (toast(t`Alle Adressen stimmen schon`), '') : t`Wähle bei mindestens einem Gerät aus, wozu es gehört.`;
    return change(list, [], list.length > 1 ? t`${list.length} Adressen übernommen` : t`Adresse übernommen`) ? '' : FAIL;
  });
  // Der Hinweis gilt nur für den Vorschlag
  $('form', sheet).onchange = (ev) => ev.target.parentElement.querySelector('.small')?.remove();
}
/** iPhone und iPad: Dort lässt jeder Browser die unverschlüsselte Verbindung zu Geräten im WLAN nicht zu */
const isApple = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const NEED_HOST = () => `<p class="note small">${t`Trag unter „Gerät ändern“ die IP-Adresse aus deinem Heimnetz ein, dann kann AquaCalc das Programm der Leuchte auslesen.`}</p>`;
const appleNote = () => `<p class="note"><b>${t`Am iPhone und iPad kann AquaCalc die Leuchte nicht ändern oder auslesen.`}</b> ${t`Der Browser lässt dort keine Verbindung zu Geräten im WLAN zu. Öffne AquaCalc in Chrome am Computer oder an Android. Am iPhone änderst du Kanäle und Zeiten auf der Seite der Leuchte.`}</p>`;
const programsBtn = (id) => `<button type="button" class="btn soft" data-act="programs" data-id="${esc(id)}">${t`Programme der Leuchte ändern`}</button>`;
/** Weg vom Eintrag im Lichtverlauf zur Leuchte selbst */
function lampChange(names) {
  const e = store.entries.find((x) => x.type === 'g' && Direct.lightWayOf(x.data) && Direct.isLan(x.data.host) && names.some((n) => n.toLowerCase() === x.data.name.toLowerCase()));
  if (!e) return '';
  return isApple ? `${appleNote()}${outLink(`http://${e.data.host}`, t`Seite der Leuchte öffnen`)}` : programsBtn(e.id);
}
/** Lichteinstellungen derselben Leuchte; verbunden sind sie über den Namen. */
function gadgetLight(id, d) {
  const [last] = L.history(store.entries, d.name);
  const mates = last ? L.lampNames(last.data).filter((x) => x.toLowerCase() !== d.name.toLowerCase()) : [];
  return `${last ? `<ul class="log plain"><li><button type="button" data-act="light" data-id="${esc(last.id)}"><span>${t`Lichteinstellung`}<span class="muted small">${[mates.length && t`gemeinsam mit ${esc(mates.join(', '))}`, lightTitle(last.data), t`seit ${dateFull(last.date)}`, lightFacts(last.data)].filter(Boolean).join(' · ')}</span></span></button></li></ul>${last.data.channels.length ? lightChart(last.data.channels) : ''}` : ''}
    ${Direct.lightWayOf(d) ? (!Direct.isLan(d.host) ? NEED_HOST() : isApple ? appleNote() : `<button type="button" class="btn" data-act="lightread" data-id="${esc(id)}">${t`Programm im WLAN auslesen`}</button>
    <p class="muted small">${t`AquaCalc liest das laufende Programm und verstellt nichts. Geht in Chrome am Computer und an Android, wenn du im selben WLAN bist. Chrome fragt einmal um Erlaubnis.`}</p>
    ${programsBtn(id)}`) : ''}
    <button type="button" class="btn soft" data-act="lightnew" data-name="${esc(d.name)}">${last ? t`Neue Einstellung hinterlegen` : t`Einstellung hinterlegen`}</button>`;
}
function openGadget(id) {
  const e = gadget(id);
  if (!e) return;
  const d = e.data;
  const m = G.MAKERS[d.maker];
  const s = gadgetFeed(e);
  const way = Direct.wayOf(d);
  const now = s ? G.latest(s.hours, Date.now()) : {};
  const have = G.FEED.filter((p) => now[p]);
  const rows = have.map((p) => `<tr><td>${nameOf(p)}${Number.isFinite(now[p].lo) ? `<br><span class="muted small">${t`24 Stunden: ${val(p, now[p].lo)} bis ${val(p, now[p].hi)}`}</span>` : ''}</td>
    <td><b class="${LEVELS[R.level(p, now[p].value, store.settings)]}">${val(p, now[p].value)} ${R.info(p).unit}</b><br><span class="small ${Date.now() - now[p].at > STALE ? 'off' : 'muted'}">${agoMs(now[p].at)}</span></td></tr>`).join('');
  const book = have.filter((p) => (way || !G.AUTO.includes(p)) && Date.now() - now[p].at < 864e5);
  openSheet(esc(d.name), `<p class="muted">${[m.name, d.model !== d.name && esc(d.model)].filter(Boolean).join(' · ')}</p>
    ${d.note ? `<p>${esc(d.note)}</p>` : ''}
    ${rows ? `<table class="calc">${rows}</table>` : d.key ? `<p class="note">${gadgetState(e)}</p>` : ''}
    ${book.map((p) => `<button type="button" class="btn soft" data-act="gadgetbook" data-param="${p}" data-value="${now[p].value}">${t`${withUnit(p, now[p].value)} als Messung von heute eintragen`}</button>`).join('')}
    ${way ? gadgetDirect(id, d, way) : ''}
    ${!way && have.some((p) => G.AUTO.includes(p)) ? `<p class="muted small">${t`Temperatur, pH und Salinität stehen als Tagesmittel bei deinen Messwerten. Das Mittel von heute ändert sich laufend. Eigene Messungen haben Vorrang.`}</p>` : ''}
    ${G.isLight(d) ? gadgetLight(id, d) : ''}
    ${d.host ? `${outLink(`http://${d.host}`, t`Seite des Geräts öffnen`)}<p class="muted small">${t`Geht nur in deinem WLAN und nur bei Geräten mit eigener Webseite.`}</p>` : ''}
    ${!G.givesOf(d) && !d.key ? `<p class="muted small">${t`Dieses Gerät misst keine Wasserwerte. Eine Verbindung zu Home Assistant brauchst du dafür nicht.`}</p>`
    : Feed.available ? `<button type="button" class="btn soft" data-act="gadgetlink" data-id="${esc(id)}">${d.key ? t`Verbindung ansehen oder ändern` : t`Messwerte über Home Assistant holen`}</button>` : ''}
    <button type="button" class="btn soft" data-act="gadgetedit" data-id="${esc(id)}">${t`Gerät ändern`}</button>
    <button type="button" class="btn danger" data-act="gadgetdelete" data-id="${esc(id)}">${t`Gerät löschen`}</button>`);
  if (G.isLight(d)) watchLight(L.history(store.entries, d.name)[0]?.data.channels ?? []);
}
/** Direkte Abfrage im WLAN: Knopf oder der Hinweis, was dafür noch fehlt */
function gadgetDirect(id, d, way) {
  if (!Direct.isLan(d.host)) return `<p class="note small">${t`Trag unter „Gerät ändern“ die IP-Adresse aus deinem Heimnetz ein, dann kann AquaCalc das Gerät direkt auslesen.`}</p>`;
  if (way.probes && !Object.keys(d.probes ?? {}).length) return `<p class="note small">${t`Trag unter „Gerät ändern“ ein, welcher Messfühler Temperatur und pH misst, dann kann AquaCalc das Gerät direkt auslesen.`}</p>`;
  return `<button type="button" class="btn" data-act="gadgetread" data-id="${esc(id)}">${t`Jetzt im WLAN auslesen`}</button>
    <p class="muted small">${t`Geht in Chrome am Computer und an Android, wenn du im selben WLAN bist. Chrome fragt einmal um Erlaubnis. Danach liest AquaCalc das Gerät bei jedem Öffnen aus. Am iPhone nimmst du den Weg über Home Assistant.`}
    ${way.untested ? t`Diese Abfrage ist nach der Beschreibung des Herstellers gebaut und noch an keinem echten Gerät geprüft.` : ''}</p>`;
}
/** Liest aus und übergibt das Ergebnis an done, solange das Blatt noch offen ist. */
async function readNow(id, btn, read, done) {
  const e = gadget(id);
  const label = btn.textContent;
  const form = btn.closest('form');
  const out = $('.error', form);
  if (!e) return;
  if (demo) { out.textContent = t`In der Demo lässt sich nichts verbinden.`; return; }
  btn.disabled = true;
  out.textContent = '';
  btn.textContent = t`Wird ausgelesen …`;
  try {
    const got = await read(e.data);
    if (form.isConnected && sheet.open) done(got, e.data);
  } catch (err) {
    if (!err.shown) console.warn(err);
    out.textContent = err.shown ? err.message : t`Das Auslesen ist fehlgeschlagen.`;
    btn.textContent = label;
    btn.disabled = false;
  }
}
const readGadget = (id, btn) => readNow(id, btn, async (d) => { await Direct.read(id, d); if (view === 'tank') render(); }, () => openGadget(id));
/** Programm der Leuchte zum Prüfen und Speichern zeigen, außer es steht schon so da */
const readLamp = (id, btn) => readNow(id, btn, async (d) => L.parseLight(await Direct.readLight(d)), (got, d) => {
  const [last] = L.history(store.entries, d.name);
  const same = last && last.data.level === got.level && JSON.stringify(last.data.channels) === JSON.stringify(got.channels);
  if (same) { openGadget(id); toast(t`Unverändert seit ${dateFull(last.date)}`); } else openLightForm({ ...got, name: d.name, live: true });
});
// --- Programme der Reef Flare ändern ------------------------------------
// Jede Änderung geht über confirmProgram: lesen, alt und neu zeigen, auf den Knopf warten, schreiben, Ergebnis prüfen.
const lampChannels = (points) => L.FLARE.map((k, i) => ({ k, p: points.map((x) => [x[0], x[i + 1]]) }));
const lampFacts = (now) => lightFacts({ channels: lampChannels(now.points), level: now.level });
const programName = (now, slot = now.slot) => esc(now.slots[slot] || t`leerer Platz`);
/** Stände vor den letzten Änderungen, nur auf diesem Gerät: [{at, name, points, level}] */
const OLD_KEY = 'aquacalc.flare.';
function oldPrograms(id) {
  try { return JSON.parse(localStorage.getItem(OLD_KEY + id) ?? '[]').filter((x) => Direct.isProgram(x) && typeof x.name === 'string'); } catch { return []; }
}
/** false, wenn der Speicher voll ist: dann wird die Leuchte auch nicht verstellt */
function keepProgram(id, now) {
  if (!Direct.isProgram(now)) return true; // leerer Platz
  const x = { at: Date.now(), name: now.slots[now.slot], points: now.points, level: now.level };
  try {
    localStorage.setItem(OLD_KEY + id, JSON.stringify([x, ...oldPrograms(id).filter((o) => o.name !== x.name || !Direct.sameProgram(o, x))].slice(0, 8)));
    return true;
  } catch { return false; }
}
/** Andere Reef Flares, die mitgeändert werden können */
const otherFlares = (id) => store.entries.filter((e) => e.type === 'g' && e.id !== id && Direct.lightWayOf(e.data) && Direct.isLan(e.data.host));

/** draft = noch nicht geschriebene Werte, nach „Abbrechen“ in der Rückfrage */
function openPrograms(id, now, draft) {
  const e = gadget(id);
  if (!e) return;
  const running = Direct.isProgram(now) && now.slots[now.slot] !== '';
  const others = otherFlares(id);
  const mates = L.history(store.entries, e.data.name)[0]?.data;
  const old = running ? oldPrograms(id).filter((x) => x.name === now.slots[now.slot] && !Direct.sameProgram(x, now)) : [];
  openSheet(t`Programme der Leuchte`, `<p class="muted">${esc(e.data.name)}</p>
    <ul class="log plain">${now.slots.map((name, i) => (!name && i !== now.slot ? '' : `<li><button type="button" data-slot="${i}"${i === now.slot ? ' aria-current="true"' : ''}><span>${programName(now, i)}<span class="muted small">${i === now.slot ? [t`läuft gerade`, running && lampFacts(now)].filter(Boolean).join(' · ') : t`antippen, um es laufen zu lassen`}</span></span></button></li>`)).join('')}</ul>
    ${others.length ? `<fieldset class="values"><legend>${t`Auch ändern`}</legend><div class="chips">${others.map((o) => `<label><input type="checkbox" name="mate" value="${esc(o.id)}"${mates && L.isFor(mates, o.data.name) ? ' checked' : ''}><span>${esc(o.data.name)}</span></label>`).join('')}</div></fieldset>` : ''}
    ${running ? `${stepper(t`Gesamtstärke`, 'level', now.level, 1, t`in %`)}
    <div class="curve"></div>
    <button type="button" class="btn" data-do="save">${t`Weiter zur Rückfrage`}</button>
    <button type="button" class="btn soft" data-do="copy">${t`Programm kopieren`}</button>` : ''}
    <button type="button" class="btn soft" data-do="new">${t`Neues Programm`}</button>
    ${old.length ? `<details><summary>${t`Frühere Stände (${old.length})`}</summary><ul class="log plain">${old.map((x, i) => `<li><button type="button" data-old="${i}"><span>${t`geändert ${agoMs(x.at)}`}<span class="muted small">${lampFacts(x)}</span></span></button></li>`).join('')}</ul></details>` : ''}
    <p class="muted small">${t`Vor jeder Änderung fragt AquaCalc nach. Bearbeiten lässt sich nur das laufende Programm. Umbenennen und löschen kannst du auf der Seite der Leuchte.`}</p>`);
  const form = $('form', sheet);
  const again = () => openPrograms(id, now);
  const ask = (op, back = again) => confirmProgram([id, ...[...form.querySelectorAll('[name=mate]:checked')].map((x) => x.value)], id, now, op, back);
  const say = (msg) => { $('.error', form).textContent = msg; };
  let curve;
  form.onclick = (ev) => {
    const b = ev.target.closest('[data-slot], [data-do], [data-old]');
    if (!b) return;
    const { slot, old: i, do: act } = b.dataset;
    if (slot !== undefined) { if (Number(slot) !== now.slot) ask({ kind: 'select', slot: Number(slot) }); return; }
    if (i !== undefined) { ask({ kind: 'update', points: old[i].points, level: old[i].level }); return; }
    if (act !== 'save' && !now.slots.includes('')) { say(Direct.FULL); return; }
    const own = { points: now.points, level: now.level }; // samt schon verstellter Werte
    if (running) {
      own.points = curve.points();
      own.level = C.parseNumber(form.elements.level.value);
      const error = curve.error() || (Number.isInteger(own.level) && own.level >= 0 && own.level <= 100 ? '' : BAD_SHARE);
      if (error) { say(error); return; }
    }
    const back = () => openPrograms(id, now, running ? own : undefined);
    if (act === 'save') {
      if (Direct.sameProgram(now, own)) say(t`Du hast noch nichts geändert.`);
      else ask({ kind: 'update', ...own }, back);
    } else if (act === 'copy') openProgramForm(t`Programm kopieren`, { ...own, name: copyName(now) }, ask, back);
    else openProgramForm(t`Neues Programm`, { points: SAMPLE, level: running ? Math.min(50, now.level) : 50, name: '', fresh: true }, ask, back);
  };
  // Eingabetaste im Feld ist kein Speichern
  form.onsubmit = (ev) => { ev.preventDefault(); form.querySelector('[data-do=save]')?.click(); };
  if (!running) return;
  curve = curveEditor($('.curve', form), (draft ?? now).points);
  if (draft) form.elements.level.value = draft.level;
}
const BAD_SHARE = t`Bitte ganze Zahlen von 0 bis 100 % eingeben.`;
function copyName(now) {
  const base = now.slots[now.slot];
  for (let i = 2; ; i++) {
    const name = `${base.slice(0, Direct.MAX_NAME - String(i).length - 1).trim()} ${i}`;
    if (!now.slots.includes(name)) return name;
  }
}
/** Schwaches Beispiel für den Anfang, Reihenfolge der Kanäle wie in L.FLARE */
const SAMPLE = [[0, 0, 0, 0, 0, 0, 0, 0], [600, 0, 0, 0, 0, 0, 0, 0], [720, 20, 20, 40, 40, 0, 0, 10], [1080, 20, 20, 40, 40, 0, 0, 10], [1200, 0, 0, 0, 0, 0, 0, 0], [1440, 0, 0, 0, 0, 0, 0, 0]];

/**
 * Kurve zum Bearbeiten: Punkte des gewählten Kanals antippen oder ziehen, darunter alle Kanäle des gewählten Punkts.
 * Liefert {points(), error(), set(points)}.
 */
function curveEditor(box, start) {
  let points = start.map((x) => [...x]);
  let bad = ''; // Eingabe, die nicht übernommen wurde
  const top = (i) => Math.max(...points[i].slice(1));
  const strongest = () => points.reduce((a, _, i) => (top(i) > top(a) ? i : a), 0);
  let at = strongest();
  let ch = points[at].reduce((a, v, i) => (i && v > points[at][a + 1] ? i - 1 : a), 0);
  const edge = (i) => i === 0 || i === points.length - 1;
  const name = (n) => L.channelName(L.FLARE[n]);
  box.innerHTML = `<p class="muted small">${t`Tippe einen Punkt an oder ziehe ihn: nach oben oder unten für die Stärke, zur Seite für die Uhrzeit.`}</p>
    <div class="plot"><svg viewBox="0 0 1440 100" preserveAspectRatio="none" aria-hidden="true">${[25, 50, 75].map((y) => `<path class="grid" d="M0 ${y}H1440"/>`).join('')}<path class="now"/>${L.FLARE.map((k) => `<path class="line" style="--c:${L.channelColor(k)}"/>`).join('')}</svg><div class="dots"></div></div>
    <div class="hours muted" aria-hidden="true">${[0, 6, 12, 18, 24].map((h) => `<span>${h}</span>`).join('')}</div>
    <div class="spot"><button type="button" data-go="-1" aria-label="${t`Voriger Punkt`}">‹</button><label><span class="muted small"></span><input type="time" aria-label="${t`Uhrzeit`}"><b>24:00</b></label><button type="button" data-go="1" aria-label="${t`Nächster Punkt`}">›</button></div>
    ${L.FLARE.map((k, n) => `<div class="mix" style="--c:${L.channelColor(k)}"><button type="button" data-ch="${n}">${name(n)}</button><input type="range" min="0" max="100" data-mix="${n}" aria-label="${name(n)}"><input data-mix="${n}" inputmode="numeric" autocomplete="off" maxlength="3" aria-label="${t`${name(n)} in %`}"></div>`).join('')}
    <div class="btns"><button type="button" class="btn soft" data-add>${t`Punkt hinzufügen`}</button><button type="button" class="btn danger" data-drop>${t`Punkt löschen`}</button></div>`;
  const dots = $('.dots', box);
  const time = $('input[type=time]', box);
  /** Alles nach points zeichnen; keep = Feld, in dem gerade getippt wird */
  const draw = (keep) => {
    box.querySelectorAll('.line').forEach((path, n) => {
      path.setAttribute('d', `M${points.map((x) => `${x[0]} ${100 - x[n + 1]}`).join('L')}`);
      path.classList.toggle('on', n === ch);
    });
    $('.now', box).setAttribute('d', `M${points[at][0]} 0V100`);
    if (dots.children.length !== points.length) dots.innerHTML = points.map((_, i) => `<button type="button" data-dot="${i}"></button>`).join('');
    points.forEach((x, i) => {
      const b = dots.children[i];
      b.style.left = `${x[0] / 14.4}%`;
      b.style.top = `${100 - x[ch + 1]}%`;
      b.style.setProperty('--c', L.channelColor(L.FLARE[ch]));
      b.classList.toggle('on', i === at);
      b.setAttribute('aria-label', `${clock(x[0])}, ${name(ch)} ${percent(x[ch + 1])}`);
    });
    $('.spot span', box).textContent = t`Punkt ${at + 1} von ${points.length}`;
    time.hidden = edge(at);
    $('.spot b', box).hidden = !edge(at);
    $('.spot b', box).textContent = clock(points[at][0]);
    if (time !== keep) time.value = edge(at) ? '' : clock(points[at][0]);
    box.querySelectorAll('[data-mix]').forEach((x) => { if (x !== keep) x.value = points[at][Number(x.dataset.mix) + 1]; });
    box.querySelectorAll('[data-ch]').forEach((b, n) => b.setAttribute('aria-pressed', n === ch));
    $('[data-go="-1"]', box).disabled = at === 0;
    $('[data-go="1"]', box).disabled = at === points.length - 1;
    $('[data-drop]', box).disabled = edge(at);
  };
  const say = (msg) => { bad = msg; $('.error', box.closest('form')).textContent = msg; };
  const go = (i) => { at = i; say(''); draw(); };
  /** Uhrzeit nur zwischen den Nachbarn */
  const fits = (i, min) => min > points[i - 1][0] && min < points[i + 1][0];

  box.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el === time) {
      const min = minutes(time.value);
      if (!Number.isFinite(min)) { say(t`Bitte jede Uhrzeit ausfüllen.`); return; }
      if (!fits(at, min)) { say(t`Die Uhrzeit muss zwischen ${clock(points[at - 1][0])} und ${clock(points[at + 1][0])} liegen.`); return; }
      points[at][0] = min;
    } else if (el.dataset.mix !== undefined) {
      const raw = el.value.trim();
      if (!/^\d{1,3}$/.test(raw) || Number(raw) > 100) { say(BAD_SHARE); return; }
      ch = Number(el.dataset.mix);
      points[at][ch + 1] = Number(raw);
    } else return;
    say('');
    draw(el);
  });
  let dragged = false;
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b?.dataset.dot) { if (!dragged) go(Number(b.dataset.dot)); dragged = false; return; }
    if (b?.dataset.go) { go(at + Number(b.dataset.go)); return; }
    if (b?.dataset.ch) { ch = Number(b.dataset.ch); draw(); return; }
    if (b && 'drop' in b.dataset) { points.splice(at, 1); go(at - 1); return; }
    if (b && 'add' in b.dataset) {
      if (points.length >= 31) { say(t`Mehr als 31 Punkte kann die Leuchte nicht speichern.`); return; }
      // Hinter dem gewählten Punkt, auf der bisherigen Linie
      const next = Math.min(at + 1, points.length - 1);
      const min = Math.floor((points[next - 1][0] + points[next][0]) / 2);
      if (min === points[next - 1][0]) { say(t`Hier ist kein Platz für einen weiteren Punkt.`); return; }
      points.splice(next, 0, [min, ...lampChannels(points).map((c) => Math.round(L.valueAt(c.p, min)))]);
      go(next);
      return;
    }
    const plot = ev.target.closest('.plot');
    if (!plot) return;
    const r = plot.getBoundingClientRect();
    const min = ((ev.clientX - r.left) / r.width) * L.DAY;
    go(points.reduce((a, x, i) => (Math.abs(x[0] - min) < Math.abs(points[a][0] - min) ? i : a), 0));
  });
  dots.addEventListener('pointerdown', (ev) => {
    const b = ev.target.closest('[data-dot]');
    if (!b || ev.button) return;
    dragged = false;
    const i = Number(b.dataset.dot);
    const r = dots.getBoundingClientRect();
    const [min0, v0] = [points[i][0], points[i][ch + 1]];
    let axis = ''; // die erste Richtung gilt, sonst verrutscht beim Heben die Uhrzeit
    b.setPointerCapture(ev.pointerId);
    b.onpointermove = (m) => {
      const [dx, dy] = [m.clientX - ev.clientX, m.clientY - ev.clientY];
      if (!axis) {
        if (Math.hypot(dx, dy) < 6) return;
        axis = Math.abs(dx) > Math.abs(dy) && !edge(i) ? 'x' : 'y';
        dragged = true;
        go(i);
      }
      if (axis === 'y') points[i][ch + 1] = Math.round(Math.max(0, Math.min(100, v0 - (dy / r.height) * 100)));
      else points[i][0] = Math.max(points[i - 1][0] + 1, Math.min(points[i + 1][0] - 1, Math.round((min0 + (dx / r.width) * L.DAY) / 5) * 5));
      draw();
    };
    b.onpointerup = b.onpointercancel = () => { b.onpointermove = null; };
  });
  draw();
  return { points: () => points.map((x) => [...x]), error: () => bad, set: (list) => { points = list.map((x) => [...x]); go(strongest()); } };
}

/** Neues Programm oder Kopie. prog: {points, level, name, fresh?}; done(op, back) führt zur Rückfrage */
function openProgramForm(title, prog, done, cancel) {
  const saved = prog.fresh ? L.history(store.entries).map((x) => ({ x, points: L.flarePoints(x.data.channels), level: Math.round(x.data.level ?? 100) })).filter((o) => o.points && Direct.isProgram(o)).slice(0, 20) : [];
  let curve;
  openSheet(title, `${field(t`Name des Programms`, 'name', prog.name, t`höchstens ${Direct.MAX_NAME} Zeichen`, 'text').replace('maxlength="60"', `maxlength="${Direct.MAX_NAME}"`)}
    ${saved.length ? `<label class="field"><span>${t`Vorlage`}</span><select name="from">${options([['', t`Beispiel`], ...saved.map((o, i) => [String(i), `${dateFull(o.x.date)} · ${lightTitle(o.x.data) || esc(o.x.data.name)}`])], '')}</select></label>` : ''}
    ${prog.fresh ? `<p class="note small">${t`Das Beispiel ist bewusst schwach und keine Empfehlung für deine Korallen. Passe es an.`}</p>` : ''}
    ${stepper(t`Gesamtstärke`, 'level', prog.level, 1, t`in %`)}
    <div class="curve"></div>
    <button class="btn">${t`Weiter zur Rückfrage`}</button>
    <button type="button" class="btn soft" data-back>${t`Abbrechen`}</button>`, (f) => {
    if (curve.error()) return curve.error();
    const level = C.parseNumber(f.elements.level.value);
    if (!Number.isInteger(level) || level < 0 || level > 100) return BAD_SHARE;
    const name = f.elements.name.value.trim();
    if (!Direct.isProgramName(name)) return t`Bitte einen Namen eintragen.`;
    const next = { points: curve.points(), level, name };
    done({ kind: 'create', ...next }, () => openProgramForm(title, { ...prog, ...next }, done, cancel));
    return '';
  });
  const form = $('form', sheet);
  curve = curveEditor($('.curve', form), prog.points);
  $('[data-back]', form).onclick = cancel;
  if (form.elements.from) form.elements.from.onchange = (ev) => {
    const o = saved[Number(ev.target.value)];
    curve.set(ev.target.value ? o.points : SAMPLE);
    form.elements.level.value = ev.target.value ? o.level : prog.level;
  };
}

/** Was op an einer Leuchte bewirkt: {op} mit dem Platz dieser Leuchte oder {error} */
function lampPlan(main, now, op) {
  const name = main.slots[op.kind === 'select' ? op.slot : main.slot];
  if (op.kind === 'create') return now.slots.includes('') ? { op } : { error: Direct.FULL };
  if (op.kind === 'select') {
    const same = now.slots.flatMap((x, i) => (x === name ? [i] : []));
    const slot = now.slots[op.slot] === name ? op.slot : same.length === 1 ? same[0] : -1;
    if (slot < 0) return { error: t`Das Programm „${esc(name)}“ gibt es dort nicht eindeutig.` };
    return slot === now.slot ? { error: t`Dieses Programm läuft dort schon.` } : { op: { ...op, slot } };
  }
  if (now.slots[now.slot] !== name || JSON.stringify(now.points) !== JSON.stringify(main.points)) return { error: t`Dort läuft ein anderes Programm.` };
  return Direct.sameProgram(now, op) ? { error: t`Dort ist es schon so eingestellt.` } : { op };
}
/** Rückfrage mit alt und neu je Leuchte. main = Stand der Leuchte mainId, von der die Änderung ausgeht. */
async function confirmProgram(ids, mainId, main, op, back) {
  openSheet(t`Wirklich ändern?`, `<p class="muted">${t`Wird ausgelesen …`}</p>`);
  const waiting = $('form', sheet);
  const plans = [];
  for (const id of ids) {
    const e = gadget(id);
    if (!e) continue;
    try {
      const now = id === mainId ? main : await Direct.readPrograms(e.data);
      plans.push({ id, d: e.data, now, ...lampPlan(main, now, op) });
    } catch (err) {
      if (!err.shown) console.warn(err);
      plans.push({ id, d: e.data, error: esc(err.shown ? err.message : t`Das Auslesen ist fehlgeschlagen.`) });
    }
  }
  if (!waiting.isConnected || !sheet.open) return; // inzwischen geschlossen
  const ready = plans.filter((p) => p.op);
  const sum = (x) => L.daySum(lampChannels(x.points), x.level);
  const more = op.kind === 'select' ? 0 : Math.max(0, ...ready.filter((p) => Direct.isProgram(p.now)).map((p) => (sum(p.now) ? (sum(op) / sum(p.now) - 1) * 100 : 100)));
  const levelOnly = op.kind === 'update' && JSON.stringify(op.points) === JSON.stringify(main.points);
  const what = ({ now, op: o }) => (o.kind === 'select' ? t`Es läuft „${programName(now, o.slot)}“ statt „${programName(now)}“.`
    : o.kind === 'create' ? t`„${esc(o.name)}“ wird angelegt und läuft statt „${programName(now)}“. Gesamtstärke ${percent(o.level)}.`
      : o.level === now.level ? t`„${programName(now)}“ bekommt einen neuen Tagesverlauf. Gesamtstärke bleibt ${percent(o.level)}.`
        : levelOnly ? t`„${programName(now)}“: Gesamtstärke ${percent(o.level)} statt ${percent(now.level)}.`
          : t`„${programName(now)}“ wird überschrieben. Gesamtstärke ${percent(o.level)} statt ${percent(now.level)}.`);
  const curve = op.kind !== 'select' && !levelOnly;
  openSheet(t`Wirklich ändern?`, `<ul class="log plain">${plans.map((p) => `<li><span>${esc(p.d.name)}<span class="${p.op ? '' : 'off'} small">${p.op ? what(p) : `${t`Bleibt unverändert.`} ${p.error}`}</span></span></li>`).join('')}</ul>
    ${curve ? lightChart(lampChannels(op.points), Direct.isProgram(main) ? lampChannels(main.points) : []) : ''}
    ${curve && Direct.isProgram(main) ? `<p class="muted small">${t`Gestrichelt: der bisherige Verlauf.`}</p>` : ''}
    ${ready.length && op.kind === 'select' ? `<p class="note warn small">${t`Wie hell dieses Programm ist, zeigt die Leuchte erst, wenn es läuft. Sieh danach nach, ob es zu deinen Korallen passt.`}</p>` : ''}
    ${ready.length && more >= 1 ? `<p class="note warn small"><b>${t`Etwa ${fmt(more, 0)} % mehr Licht am Tag als bisher.`}</b> ${t`Zu viel Licht auf einmal kann Korallen schaden. Steigere es lieber in kleinen Schritten über Wochen.`}</p>` : ''}
    ${ready.length && op.kind === 'create' ? `<p class="muted small">${t`Beim Anlegen kann die Leuchte einige Sekunden dunkel sein. Das bisherige Programm bleibt gespeichert.`}</p>` : ''}
    ${ready.length ? `<p class="muted small">${t`Die Leuchte übernimmt die Änderung sofort und dauerhaft. Lass AquaCalc offen, bis die Bestätigung kommt.`} ${t`Das Ändern ist bisher nur mit einer nachgebauten Leuchte geprüft. Sieh danach auf der Seite der Leuchte nach.`}</p>
    <button type="button" class="btn" data-yes>${ready.length > 1 ? t`Ja, ${ready.length} Leuchten ändern` : t`Ja, Leuchte ändern`}</button>` : ''}
    <button type="button" class="btn soft" data-no>${t`Abbrechen`}</button>`);
  if (curve) watchLight(lampChannels(op.points));
  const form = $('form', sheet);
  $('[data-no]', form).onclick = back;
  form.onsubmit = (ev) => ev.preventDefault();
  if (ready.length) $('[data-yes]', form).onclick = () => applyProgram(ready, form);
}
let applying = false;
async function applyProgram(plans, form) {
  if (applying) return;
  applying = true;
  form.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  $('[data-yes]', form).textContent = t`Leuchte wird geändert …`;
  for (const p of plans) {
    if (!keepProgram(p.id, p.now)) { p.failed = t`Der Speicher des Browsers ist voll. Ohne Sicherung des bisherigen Programms ändert AquaCalc nichts.`; continue; }
    try { p.after = await Direct.writeProgram(p.d, p.now, p.op); } catch (err) {
      if (!err.shown) console.warn(err);
      p.failed = err.shown ? err.message : t`Das Ändern ist fehlgeschlagen.`;
    }
  }
  applying = false;
  const good = plans.filter((p) => p.after);
  logPrograms(good);
  if (view === 'tank') render();
  if (!form.isConnected || !sheet.open) { toast(good.length === plans.length ? t`Leuchte geändert` : t`Nicht alle Änderungen haben geklappt.`); return; }
  const [first] = good;
  openSheet(good.length === plans.length ? t`Leuchte geändert` : t`Nicht alles hat geklappt`, `<ul class="log plain">${plans.map((p) => `<li><span>${esc(p.d.name)}<span class="${p.after ? 'muted' : 'off'} small">${p.after ? `${programName(p.after)} · ${lampFacts(p.after)}` : esc(p.failed)}</span></span></li>`).join('')}</ul>
    ${first ? `<p class="ok">${t`Die Leuchte meldet das neue Programm. Es steht auch in deinem Lichtverlauf.`}</p>${first.after.points.length ? lightChart(lampChannels(first.after.points)) : ''}
    <button type="button" class="btn soft" data-undo>${t`Zurück zum vorherigen Stand`}</button>` : ''}
    <button type="button" class="btn" data-act="close">${t`Fertig`}</button>`);
  if (!first) return;
  if (first.after.points.length) watchLight(lampChannels(first.after.points));
  // Auch der Rückweg fragt nach. Ein neu angelegtes Programm bleibt dabei gespeichert.
  $('[data-undo]', sheet).onclick = () => {
    const op = first.op.kind === 'update' ? { kind: 'update', points: first.now.points, level: first.now.level } : { kind: 'select', slot: first.now.slot };
    confirmProgram(good.map((p) => p.id), first.id, first.after, op, () => openPrograms(first.id, first.after));
  };
}
/** Neuen Stand in den Lichtverlauf schreiben, gleiche Leuchten gemeinsam */
function logPrograms(good) {
  const groups = new Map();
  for (const p of good) {
    if (!Direct.isProgram(p.after)) continue;
    const key = JSON.stringify([p.after.slots[p.after.slot], p.after.points, p.after.level]);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  for (const list of groups.values()) {
    const { after } = list[0];
    const got = L.parseLight(JSON.stringify(Direct.toExport(after)));
    if (!got) continue;
    const [name, ...also] = L.uniqueNames(list.map((p) => p.d.name));
    const { list: rest, gone } = L.release(store.entries, [name, ...also], C.today());
    const id = gone.shift();
    try {
      store.save([{ ...(id && { id }), type: 'l', param: 'doc', date: C.today(), value: got.channels.length, data: { name, also, note: got.note, channels: got.channels, level: got.level, hand: false, file: null } }, ...rest], gone);
    } catch { toast(t`Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.`); }
  }
}
/** Geräte im WLAN beim Öffnen auslesen, aber nur, wenn die Erlaubnis schon da ist. Unterwegs bleibt es still. */
let reading = false;
async function readGadgets() {
  if (demo || reading || document.visibilityState !== 'visible') return;
  const ready = store.entries.filter((e) => e.type === 'g' && Direct.wayOf(e.data) && Direct.isLan(e.data.host));
  if (!ready.length) return;
  reading = true;
  try {
    if (await Direct.permission() !== 'granted') return;
    await Promise.all(ready.map((e) => Direct.read(e.id, e.data).catch(() => {})));
  } finally { reading = false; }
  if (view === 'tank' && !sheet.open) render();
}
const SENSOR_HINT = { sal: t`in PSU oder ppt`, kh: t`in dKH`, ca: t`in mg/l`, mg: t`in mg/l` };
function openGadgetLink(id) {
  const e = gadget(id);
  if (!e) return;
  const { data: d } = e;
  const m = G.MAKERS[d.maker];
  const box = (p) => field(nameOf(p), `s:${p}`, d.sensors[p] ?? '', SENSOR_HINT[p] ?? '', 'text').replace(' maxlength="60"', ' maxlength="120" autocapitalize="none" spellcheck="false" placeholder="sensor.…"');
  const gives = G.givesOf(d) ?? [];
  const more = G.FEED.filter((p) => !gives.includes(p));
  openSheet(t`Messwerte über Home Assistant holen`, `<p>${t`Home Assistant liest das Gerät rund um die Uhr aus und schickt die Werte alle 15 Minuten hierher. Du siehst sie dann auch am iPhone und unterwegs. Dafür brauchst du ein laufendes Home Assistant.`}</p>
    ${m.url ? `<h3>${t`1. Gerät in Home Assistant einbinden`}</h3>
    <p>${m.official ? t`Die Erweiterung für ${m.name} gehört zu Home Assistant.` : t`Für ${m.name} gibt es eine Erweiterung von Freiwilligen, nicht vom Hersteller. Prüfe selbst, ob du ihr vertraust.`}${m.via ? ` ${t`Sie verbindet sich ${G.VIA[m.via]}.`}` : ''}</p>` : ''}
    ${m.note ? `<p class="note small">${m.note}</p>` : ''}
    ${m.url ? outLink(m.url, t`Anleitung der Erweiterung`) : ''}
    <h3>${m.url ? t`2. Messfühler eintragen` : t`1. Messfühler eintragen`}</h3>
    <p class="muted small">${t`Die Kennung steht in Home Assistant in den Einstellungen der Entität, zum Beispiel sensor.riff_temperatur.`}</p>
    ${gives.map(box).join('')}
    <details${more.some((p) => d.sensors[p]) ? ' open' : ''}><summary>${t`Weitere Werte`}</summary>${more.map(box).join('')}</details>
    <button class="btn">${d.key ? t`Speichern und Vorlagen zeigen` : t`Verbindung anlegen`}</button>
    ${d.key ? `<button type="button" class="btn danger" data-act="gadgetoff" data-id="${esc(id)}">${t`Verbindung trennen`}</button>` : ''}`, (f) => {
    const sensors = {};
    for (const p of G.FEED) {
      const raw = f.elements[`s:${p}`].value.trim().toLowerCase();
      if (!raw) continue;
      if (!G.isSensor(raw)) return t`${nameOf(p)}: Die Kennung sieht aus wie sensor.riff_temperatur.`;
      sensors[p] = raw;
    }
    if (!Object.keys(sensors).length) return t`Bitte mindestens einen Messfühler eintragen.`;
    if (demo) return t`In der Demo lässt sich nichts verbinden.`;
    const btn = $('.btn:not([type])', f);
    const own = store;
    const key = d.key || G.newKey();
    btn.disabled = true;
    Feed.register(key).then(() => {
      const cur = own.entries.find((x) => x.id === id);
      if (!cur) { if (!d.key) Feed.drop(key); return; }
      try { own.save([{ ...cur, data: { ...cur.data, key, sensors } }]); } catch { if (!d.key) Feed.drop(key); toast(FAIL); return; }
      if (f.isConnected && own === store) openGadgetCode(id);
      pullFeeds();
    }, () => { $('.error', f).textContent = t`Keine Verbindung zum Dienst. Prüfe dein Internet und versuch es noch einmal.`; }).finally(() => { btn.disabled = false; });
    return ' '; // offen lassen, bis der Dienst geantwortet hat
  });
}
function openGadgetCode(id) {
  const { data: d } = gadget(id);
  const code = (text, what) => `<textarea rows="${Math.min(10, text.split('\n').length)}" readonly aria-label="${t`Vorlage`}">${esc(text)}</textarea>
    <button type="button" class="btn soft" data-act="gadgetcopy" data-id="${esc(id)}" data-what="${what}">${t`Kopieren`}</button>`;
  openSheet(t`In Home Assistant einfügen`, `<h3>${t`1. Befehl zum Senden`}</h3>
    <p>${t`Kommt in die Datei configuration.yaml. Gibt es dort schon „rest_command:“, füge nur die Zeilen darunter ein. Danach Home Assistant neu starten.`}</p>${code(G.haCommand(pushUrl, d), 'command')}
    <h3>${t`2. Automation alle 15 Minuten`}</h3>
    <p>${t`Lege eine neue Automation an, wähle im Menü „In YAML bearbeiten“ und ersetze den Inhalt.`}</p>${code(G.haAutomation(d), 'automation')}
    <p class="muted small">${t`Die Adresse im Befehl ist geheim: Wer sie kennt, kann Werte senden und lesen.`}</p>
    <details><summary>${t`Ohne Home Assistant`}</summary><p class="small">${t`Jedes Programm, das alle paar Minuten eine POST-Anfrage mit JSON an diese Adresse schickt, geht auch. Beispiel für den Inhalt:`} <code>{"temp": 25.3, "ph": 8.1}</code></p>
      <button type="button" class="btn soft" data-act="gadgetcopy" data-id="${esc(id)}" data-what="url">${t`Adresse kopieren`}</button></details>
    <button class="btn">${t`Fertig`}</button>`);
}
function askDeleteGadget(id) {
  const e = gadget(id);
  if (!e) return;
  sheet.close();
  if (change([], [id], t`Gerät gelöscht`) && e.data.key) Feed.drop(e.data.key); // nach „Rückgängig“ legt pullFeeds() die Verbindung neu an
}
/** Holt die Werte aller Geräte und trägt Tagesmittel ein. */
let pulling = false;
async function pullFeeds() {
  if (demo || pulling || !Feed.available || document.visibilityState !== 'visible') return;
  pulling = true;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const { store: s } of tanks.list) {
      const taken = new Set(); // Liefern zwei Geräte denselben Wert, gilt das erste, sonst spränge er hin und her
      for (const { id, data } of s.entries.filter((e) => e.type === 'g' && e.data.key).sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const got = await Feed.pull(data.key, account.current);
        if (!s.entries.some((e) => e.id === id && e.data.key === data.key)) continue; // inzwischen gelöscht
        const days = G.dailyEntries(got.hours, C.today(), tz).filter((e) => !taken.has(e.id));
        days.forEach((e) => taken.add(e.id));
        const known = new Map(s.entries.map((e) => [e.id, e.value]));
        // Gleiche Werte weglassen, sonst gliche das Profil alle paar Minuten ohne Anlass ab
        try { s.merge({ entries: days.filter((e) => known.get(e.id) !== e.value) }); } catch (e) { console.warn(e); }
      }
    }
  } finally { pulling = false; }
  if (view === 'tank' && !sheet.open) render();
}

function openEdit(id) {
  const e = store.entries.find((x) => x.id === id);
  if (!e) return;
  if (e.type === 'i') { openIcp(id); return; }
  if (e.type === 'l') { openLight(id); return; }
  if (e.type === 'n') {
    openSheet(t`Ereignis ändern`, `${dateField(e.date)}${eventFields(e)}${saveBtn}${deleteBtn(id, t`Eintrag löschen`)}`, (f) => {
      const date = readDate(f);
      if (!date) return BAD_DATE;
      const next = readEvent(f, date);
      return typeof next === 'string' ? next : change([{ ...next, id }], [], t`Änderung gespeichert`) ? '' : FAIL;
    });
    return;
  }
  const unit = e.type === 'm' ? R.info(e.param).unit : e.type === 'x' ? 'ml' : t`ml/Tag`;
  const step = e.type === 'm' ? R.info(e.param).step : e.type === 'x' ? 5 : 0.5;
  openSheet(entryTitle(e), `${dateField(e.date)}${stepper(t`Wert`, 'value', input(e.value), step, unit)}${saveBtn}
    ${e.type === 'm' ? `<button type="button" class="btn soft" data-act="adjust" data-date="${e.date}">${t`Anpassung eintragen`}</button>` : ''}
    ${deleteBtn(id, t`Eintrag löschen`)}`, (f) => {
    const date = readDate(f);
    if (!date) return t`Bitte ein gültiges Datum bis heute wählen.`;
    const value = C.parseNumber(f.elements.value.value);
    if (!(e.type === 'd' ? value >= 0 : e.type === 'm' ? validValue(e.param, value) : value > 0)) return t`Bitte eine gültige Zahl eingeben.`;
    const odd = e.type === 'm' && implausible(f, e.param, value);
    if (odd) return odd;
    const next = { type: e.type, param: e.param, date, value };
    if (e.type === 'x' || date === e.date) next.id = id;
    return change([next], next.id ? [] : [id], t`Änderung gespeichert`) ? '' : t`Nicht gespeichert.`;
  });
}

// --- Hilfe ------------------------------------------------------------
const actionBtn = ([label, data], cls = '') => `<button type="button" class="btn${cls}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;
/** Was in diesem Aquarium als Nächstes zu tun ist: Überschrift, Text und Knopf. */
function nextStep() {
  const s = store.settings;
  const list = store.entries;
  const day = C.today();
  const today = [t`Zur Seite „Heute“`, { act: 'show', to: 'today' }];
  const measure = [t`Messung eintragen`, { act: 'add' }];
  if (s.updatedAt === 0 && !list.length) return [t`Aquarium einrichten`, t`Gib deinem Aquarium einen Namen und trag das Volumen ein.`, [t`Aquarium einrichten`, { act: 'tankedit', id: tanks.active }]];
  const due = R.tasks(list, day).filter((e) => e.left <= 0);
  if (due.length) return [due.length === 1 ? t`1 Aufgabe fällig` : t`${due.length} Aufgaben fällig`, due.map((e) => esc(e.data.text)).join(', '), today];
  if (s.system !== 'none' && ['kh', 'ca'].every((p) => C.doseOn(list, p, day) === null)) return [t`Pumpendosis fehlt`, t`Ohne die laufende Tagesdosis lässt sich kein Verbrauch berechnen.`, [t`Pumpendosis eintragen`, { act: 'add', type: 'd' }]];
  if (!['kh', 'ca'].some((p) => C.consumption(list, p, s))) return [t`Noch keine Empfehlung`, `${t`Dafür braucht es zwei Messungen von KH oder Calcium an verschiedenen Tagen, am besten mit mindestens 3 Tagen Abstand.`}${changedNote(list)}`, measure];
  const last = ['kh', 'ca'].map((p) => C.measurements(list, p).at(-1)?.date ?? '').sort().at(-1);
  if (C.daysBetween(last, day) > 7) return [t`Messung eintragen`, t`Es ist Zeit für eine neue Messung. Die letzte war ${ago(last)}.`, measure];
  if (C.recommend(list, s, day)?.changed || (s.system === 'separate' && solutions(s).some((p) => C.plan(list, p, s, day)?.changed))) return [t`Empfohlene Tagesdosis`, t`AquaCalc empfiehlt dir eine neue Tagesdosis.`, [t`Tagesdosis ansehen`, today[1]]];
  return [t`Du musst gerade nichts tun`, t`Die letzte Messung von KH oder Calcium war ${ago(last)}.`];
}
function openHelp() {
  const [title, text, button] = nextStep();
  openSheet(t`Hilfe`, `<section class="note stack"><div><p class="muted small">${t`Dein nächster Schritt`}</p><h3>${title}</h3><p>${text}</p></div>${button ? actionBtn(button) : ''}</section>
    <h3>${t`Was möchtest du wissen?`}</h3>
    ${TOPICS.map((g) => `<section><h4>${g.name}</h4><ul class="log plain topics">${g.items.map((x) => `<li><button type="button" data-act="topic" data-key="${x.key}">${x.title}</button></li>`).join('')}</ul></section>`).join('')}`);
}
/** Beschriftungen fett, Symbole so, wie sie in der App aussehen. */
const helpText = (text) => pieces(text).map((p) => (p.label ? `<b>${p.label}</b>` : p.icon ? $({ plus: '.nav .add svg', setup: '#setup svg' }[p.icon]).outerHTML : p.text)).join('');
function openTopic(key) {
  const x = topic(key);
  openSheet(x.title, `<ol class="steps big">${x.steps.map((s) => `<li><span>${helpText(s)}</span></li>`).join('')}</ol>
    ${x.note ? `<p class="note">${helpText(x.note)}</p>` : ''}${x.go ? actionBtn(x.go) : ''}
    <button type="button" class="btn soft" data-act="help">${t`Zurück zur Hilfe`}</button>`);
}

// --- Übernahme alter Daten, Sicherung ----------------------------------
function takeOver(tables) {
  const r = convertLegacy(tables, C.today());
  if (!r.entries.length && !r.settings) { toast(t`Keine alten Daten gefunden.`); return; }
  try {
    const n = store.merge({ entries: r.entries });
    // Eigene Einstellungen nicht überschreiben
    const useSettings = r.settings && store.settings.updatedAt === 0;
    if (useSettings) store.saveSettings(r.settings);
    go('today');
    openSheet(t`Daten übernommen`, `<p><b>${n}</b> ${n === 1 ? t`Eintrag` : t`Einträge`} ${t`neu im Logbuch.`}</p>
      ${useSettings ? `<p>${t`Die Einstellungen wurden mit übernommen.`}</p>` : ''}
      ${r.settings && !useSettings ? `<p>${t`Deine Einstellungen in der App sind geblieben, wie sie waren.`}</p>` : ''}
      ${r.skipped ? `<div class="note warn">${t`<b>${r.skipped} Zeilen ohne gültiges Datum</b> wurden ausgelassen.`}</div>` : ''}
      ${r.doseConflict ? `<div class="note warn">${t`<b>Pumpendosis prüfen.</b> Im alten Setup standen KH ${fmt(r.doseConflict[0])} und Ca ${fmt(r.doseConflict[1])} ml. Übernommen wurde der KH-Wert.`}</div>` : ''}
      <button class="btn">${t`Fertig`}</button>`);
  } catch { toast(t`Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.`); }
}
function startTakeover() {
  openSheet(t`Daten einlesen`, `<p>${t`<b>Sicherung oder CSV-Dateien.</b> Eine Sicherung aus AquaCalc oder die CSV-Dateien der alten Fassung (KH und Ca zusammen auswählen).`}</p>
    <button type="button" class="btn" data-act="import">${t`Datei auswählen`}</button>`);
}
function pickFiles() {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = true; i.accept = '.json,.csv,application/json,text/csv';
  i.onchange = async () => {
    const tables = {};
    const unknown = [];
    const found = [];
    for (const f of i.files) {
      const text = await f.text();
      if (text.trimStart().startsWith('{')) {
        try {
          const parts = readBackup(JSON.parse(text));
          if (!parts) throw 0;
          found.push(...parts);
        } catch { unknown.push(f.name); }
      } else {
        const rows = parseCsv(text);
        const kind = detectTable(rows, f.name);
        if (kind) tables[kind] = rows; else unknown.push(f.name);
      }
    }
    if (sheet.open) sheet.close();
    if (Object.keys(tables).length) takeOver(tables);
    else if (found.length) restoreParts(tanks.plan(found.sort((a, b) => a.transfer - b.transfer))); // Übernahmen zuletzt, sie richten sich nach vorhandenen Werten
    if (unknown.length) toast(t`Nicht erkannt: ${unknown.join(', ')}`);
  };
  i.click();
}
/** Liest Aquarien aus Sicherungen ein und fragt nach, wenn unklar ist, wohin sie gehören. */
async function restoreParts(parts) {
  const open = parts.find((p) => p.target === 'ask');
  if (open) {
    const name = open.part.settings?.name;
    openSheet(t`Wohin mit den Daten?`, `<p>${typeof name === 'string' && name ? t`Die Sicherung von „${esc(name)}“` : t`Die Sicherung`} ${open.part.entries.length === 1 ? t`enthält einen Eintrag.` : t`enthält ${open.part.entries.length} Einträge.`} ${t`Beim Einlesen in ein vorhandenes Aquarium gilt pro Tag der neuere Messwert.`}</p>
      <label class="field"><span>${t`Einlesen in`}</span><select name="target">${options([['new', t`Neues Aquarium`], ...tanks.list.map((t) => [t.id, esc(tankName(t.store))])], open.part.uid ? 'new' : tanks.active)}</select></label>
      <button class="btn">${t`Einlesen`}</button>`, (f) => { open.target = f.elements.target.value; sheet.close(); restoreParts(parts); return ' '; });
    return;
  }
  let changed = 0;
  let hint = '';
  let pics = 0;
  let id = tanks.active;
  let error = '';
  for (const { part, target } of parts) {
    try {
      const r = tanks.restore(part, target);
      changed += r.changed;
      if (r.waiting) hint = ` ${t`KH und Calcium fehlen noch: Lies zuerst deine bisherigen AquaCalc-Daten ein und danach diese Datei noch einmal.`}`;
      else if (r.skipped) hint = ` ${t`${r.skipped} Werte für KH und Calcium ausgelassen, weil sie sich mit deinen überschneiden.`}`;
      if (part === parts[0].part) id = r.id;
      try { pics += await photos.import(part.photos, r.id); } catch { error = ` ${t`Nicht alle Fotos ließen sich speichern.`}`; }
    } catch { error = ` ${t`Nicht alles ließ sich speichern, der Speicher des Browsers ist voll oder gesperrt.`}`; }
  }
  try { tanks.open(id); } catch { /* bleibt beim bisherigen */ }
  showTank();
  go('today');
  toast(`${t`Sicherung eingelesen, ${changed} Einträge geändert`}${pics ? t`, ${pics} Fotos übernommen` : ''}.${error}${hint}`);
}
function saveFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function downloadBackup() {
  let pics = [];
  if (photos.count) {
    toast(t`Sicherung wird erstellt …`);
    try { pics = await photos.export(); } catch { toast(t`Die Fotos ließen sich nicht lesen. Es wurde keine Sicherung erstellt.`); return; }
  }
  saveFile(new Blob([tanks.backup(pics)], { type: 'application/json' }), `aquacalc-${C.today()}.json`);
  if (pics.length) toast(pics.length === 1 ? t`Sicherung mit einem Foto erstellt` : t`Sicherung mit ${pics.length} Fotos erstellt`);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch {
    openSheet(t`Zum Kopieren`, `<textarea rows="10" readonly aria-label="${t`Text`}">${esc(text)}</textarea><button class="btn">${t`Fertig`}</button>`);
    $('textarea', sheet).select();
  }
}

// --- Ereignisse -------------------------------------------------------
const actions = {
  help: openHelp,
  topic: (d) => openTopic(d.key),
  /** `tab` ist ein Reiter im Verlauf oder Becken, im Setup die Zeile, die offen sein soll. */
  show(d) {
    sheet.close();
    if (d.tab && d.to === 'history') histTab = d.tab;
    if (d.tab && d.to === 'tank') tankTab = d.tab;
    go(d.to);
    const row = d.to === 'more' && $(`details[data-key="${d.tab}"]`, main);
    if (row) { row.open = true; row.scrollIntoView({ block: 'nearest' }); }
  },
  lang: (d) => switchLang(d.v),
  layout: (d) => { peek = ''; openLayout(d.page); },
  layoutmove: (d, b) => moveRow(b.closest('li'), Number(d.n)),
  layoutreset: (d) => { $('.arrange', sheet).innerHTML = layoutRows(d.page, {}); },
  add: (d) => openAdd(d.type),
  addtype: (d) => { const date = ($('form', sheet).elements.date && readDate($('form', sheet))) ?? C.today(); addState.type = d.v; drawAdd(date); },
  addparam: (d, b) => {
    addState.param = d.v;
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    // onsubmit liest den Parameter beim Zeichnen, deshalb neu zeichnen und Eingaben behalten
    const f = $('form', sheet); const ml = f.elements.ml.value;
    drawAdd(readDate(f) ?? C.today()); $('form', sheet).elements.ml.value = ml; effect();
  },
  step(d, b) {
    const i = $('input', b.parentElement);
    const n = Number(d.n);
    const cur = C.parseNumber(i.value);
    // Leeres Feld startet beim letzten Messwert
    const start = PARAMS[i.name] ? C.measurements(store.entries, i.name).at(-1)?.value ?? store.settings[`${i.name}Target`] : 0;
    i.value = input(Math.max(0, Number(((Number.isNaN(cur) ? start : cur) + n).toFixed(3))));
    effect();
  },
  fill: (d) => { $('form', sheet).elements[d.name].value = d.v; effect(); },
  adjust: (d) => openAdjust(d.date),
  edit: (d) => openEdit(d.id),
  delete: (d) => { sheet.close(); change([], [d.id], t`Eintrag gelöscht`); },
  close: () => sheet.close(),
  range: (d) => { range = Number(d.n); render(); },
  tool: (d) => { tools.setTool(d.v); render(); },
  toolopt: (d) => { tools.setOption(d.v); render(); },
  task: (d) => openTask(d.id),
  animal: (d) => openAnimal(d.id, d.art),
  catalog: () => openCatalog(),
  cataloggroup: (d, b) => {
    catalogGroup = d.v;
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    drawCatalog();
  },
  species: (d) => openSpecies(d.id),
  light: (d) => openLight(d.id),
  lightnew: (d) => { lampName = d.name; openLightImport(); },
  lightfile: pickLight,
  lightmanual: () => openLightForm({ name: lampName }),
  lightedit: (d) => { const e = store.entries.find((x) => x.id === d.id); if (e) openLightForm(e.data, e); },
  lightsave: (d) => { const file = store.entries.find((x) => x.id === d.id)?.data.file; if (file) saveFile(new Blob([fromB64(file.data)]), file.name); },
  pick: (d) => { const i = $('form', sheet).elements[picks.name]; i.value = d.v; drawPicks(); $('#picks [aria-pressed=true]', sheet)?.focus({ preventScroll: true }); }, // nicht ins Feld, sonst klappt am Handy die Tastatur auf
  gadget: (d) => openGadget(d.id),
  gadgetfind: openFinder,
  gadgetnew: (d) => (d.maker ? openGadgetForm(d.maker) : openMakers()),
  gadgetedit: (d) => { const e = gadget(d.id); if (e) openGadgetForm(e.data.maker, e); },
  gadgetdelete: (d) => askDeleteGadget(d.id),
  gadgetread: (d, btn) => readGadget(d.id, btn),
  lightread: (d, btn) => readLamp(d.id, btn),
  programs: (d, btn) => readNow(d.id, btn, Direct.readPrograms, (now) => openPrograms(d.id, now)),
  gadgetlink: (d) => openGadgetLink(d.id),
  gadgetoff: (d) => {
    const e = gadget(d.id);
    if (!e || demo) return;
    sheet.close();
    if (change([{ ...e, data: { ...e.data, key: '' } }], [], t`Verbindung getrennt`)) Feed.drop(e.data.key);
  },
  gadgetcopy: (d) => {
    const e = gadget(d.id);
    if (e) copy({ command: () => G.haCommand(pushUrl, e.data), automation: () => G.haAutomation(e.data), url: () => G.feedUrl(pushUrl, e.data.key) }[d.what](), t`Kopiert`);
  },
  gadgetbook: (d) => { sheet.close(); change([{ type: 'm', param: d.param, date: C.today(), value: Number(Number(d.value).toFixed(3)) }], [], t`Messung eingetragen`); },
  icp: (d) => openIcp(d.id),
  icpnew: openIcpImport,
  icpfile: pickIcp,
  icpmanual: () => openIcpCheck({ manual: true, date: C.today(), lab: '', values: {} }),
  icpskip: () => {}, // siehe openIcpCheck
  icptrend: (d) => openIcpTrend(d.k),
  icpall: (d) => { icpAll = d.v === '1'; render(); },
  trend(d) { histTab = 'values'; peek = d.param; if (![30, 90].includes(range) || C.measurements(store.entries, d.param).at(-1)?.date < C.addDays(C.today(), -range)) range = 0; go('history'); $(`[data-chart=${d.param}]`)?.closest('.card').scrollIntoView({ block: 'center' }); },
  histtab: (d) => { histTab = d.v; render(); },
  tanktab: (d) => { tankTab = d.v; render(); },
  logkind: (d) => { logKind = d.v; render(); },
  icpedit: (d) => { const e = store.entries.find((x) => x.id === d.id); if (e) openIcpCheck({ date: e.date, ...e.data }, e.id); },
  addphoto: (d) => pickPhotos(d.owner),
  newphoto: pickNewPhotos,
  morephotos: () => { photoLimit += 24; render(); },
  photo: (d) => { const p = photos.items.find((x) => x.id === d.id); if (p) viewer.open(sheet.open ? photos.of(p.owner) : photos.items, d.id); },
  compare: (d) => viewer.compare(photos.of(d.owner)),
  askphoto: (d) => openSheet(t`Foto löschen?`, `<p>${account.driveOn ? t`Das Foto wird auf allen verbundenen Geräten gelöscht. In deinem Google Drive liegt es danach noch 30 Tage im Papierkorb.` : t`Das Foto wird von diesem Gerät entfernt. Das lässt sich nicht rückgängig machen.`}</p><button class="btn danger">${t`Foto löschen`}</button>`, () => {
    photos.remove(d.id).then(() => { render(); account.soon(); toast(t`Foto gelöscht`); }, () => toast(t`Das Foto ließ sich nicht löschen.`));
  }),
  done(d) {
    const e = store.entries.find((x) => x.id === d.id);
    if (!e) return;
    const next = R.nextTask(e, C.today());
    change(next ? [next] : [], next ? [] : [e.id], next ? t`Erledigt, wieder am ${dateLong(next.date)}` : t`Erledigt`);
  },
  activate: (d) => change(C.newDose(store.entries, C.today(), Number(d.dose)), [], t`Dosis ${fmt(Number(d.dose))} ml gilt ab heute. Pumpe umstellen!`),
  activateplan(d) {
    const doses = d.doses.split(',').map((x) => x.split(':'));
    change(doses.flatMap(([p, ml]) => C.newSingleDose(store.entries, C.today(), p, Number(ml))), [], t`Neue Dosis gilt ab heute. Pumpen umstellen!`);
  },
  system: (d) => (d.id ? openSystem(d.id) : openSystems()),
  reactor: openReactor,
  /** Neubeginn am nächsten Tag: Eine Einzelgabe von heute würde sonst gleich wieder warnen. */
  balancereset() {
    const own = store;
    const { balanceSince } = own.settings;
    const next = C.addDays(C.today(), 1);
    try { own.saveSettings({ balanceSince: next }); } catch { toast(FAIL); return; }
    toast(t`Der Vergleich beginnt am ${dateLong(next)} neu.`, () => own.saveSettings({ balanceSince }));
  },
  book: (d) => change([{ type: 'x', param: d.param, date: C.today(), value: Number(d.ml) }], [], t`${fmt(Number(d.ml))} ml gebucht`),
  tanks: () => openSheet(t`Aquarien`, `${tankRows()}${newTankBtn}`),
  tankopen: (d) => openTank(d.id),
  tankedit: (d) => openTankForm(d.id),
  tankdelete: (d) => askDeleteTank(d.id),
  remind: openRemind,
  remindoff: remindOff,
  sheetretry: leaveSheets,
  sheetdrop: () => openSheet(t`Verbindung trennen?`, `<p>${t`Deine Daten bleiben auf diesem Gerät. Was nur im Google Sheet steht, kommt nicht mehr hierher.`}</p><button class="btn danger">${t`Trennen`}</button>`,
    () => { linked().forEach(({ store: s }) => { forgetRemind(s); unlink(s); }); }),
  sheetseen: () => { localStorage.removeItem(LEFT_KEY); render(); },
  takeover: startTakeover,
  import: pickFiles,
  backup: downloadBackup,
  reset: () => openSheet(t`Alles löschen?`, `<p>${tanks.list.length > 1 ? t`Alle ${tanks.list.length} Aquarien mit Einträgen, Fotos, Einstellungen und Verbindungen werden von diesem Gerät entfernt.` : t`Einträge, Fotos, Einstellungen und Verbindung werden von diesem Gerät entfernt.`} ${t`Das lässt sich nicht rückgängig machen.`}${account.signedIn ? ` ${t`Dein Profil bleibt mit allen gesicherten Aquarien bestehen, du wirst hier nur abgemeldet.`}` : ''}</p>
    <button type="button" class="btn soft" data-act="backup">${t`Vorher sichern`}</button><button class="btn danger">${t`Endgültig löschen`}</button>`, () => { tanks.list.forEach((t) => forgetRemind(t.store)); Push.disable(); account.signOut(); tanks.clear(); showTank(); photos.clear().catch(() => toast(t`Die Fotos ließen sich nicht löschen.`)).finally(render); go('today'); }),
};
const lifts = (q, ml) => `${DOSED[q].name} ${t`um etwa`} ${fmt(ml / C.mlPerUnit(q, store.settings), q === 'kh' ? 2 : 1)} ${DOSED[q].unit}`;
const lifted = (p, ml) => (p === 'both' ? `${lifts('kh', ml)}, ${lifts('ca', ml)}` : lifts(p, ml));
function effect() {
  showReadings();
  reactorOutput();
  waterOutput();
  sheet.querySelectorAll('[data-lift]').forEach((out) => {
    const ml = C.parseNumber($('form', sheet).elements[`x:${out.dataset.lift}`].value);
    out.textContent = ml > 0 ? t`Hebt ${lifted(out.dataset.lift, ml)}.` : '';
  });
  const out = $('#effect', sheet);
  if (!out) return;
  const ml = C.parseNumber($('form', sheet).elements.ml.value);
  out.textContent = ml > 0 ? t`Hebt ${lifted(addState.param, ml)}. Zählt als nach der Messung des Tages gegeben.`
    : t`Zählt als nach der Messung des Tages gegeben.`;
}

// --- Profil und Google Drive -------------------------------------------
const account = createAccountUi({
  openSheet, toast, esc, render, sheet, tanks, photos, photosReady,
  applied() { tanks.list.forEach((x) => watch(x.store)); render(); },
  /** Der Abgleich über das Profil ist durch oder das Profil hat sich geändert. */
  synced: () => Push.soon(100),
  /** Ein Aquarium wurde auf einem anderen Gerät gelöscht. */
  removed(id) {
    const shown = id === tanks.active;
    forgetRemind(tanks.list.find((x) => x.id === id).store);
    if (tanks.list.length > 1) tanks.remove(id); else tanks.clear();
    photos.clearTank(id).catch((e) => console.warn(e));
    if (shown) showTank();
  },
}, demo ? { firebaseConfig: null, driveClientId: null } : undefined);
Object.assign(actions, account.actions);
Push.setup({ tasks: openTasks, secret: () => account.secret, ready: () => account.current && !demo,
  status: () => { if (view === 'tank' && !sheet.open) render(); } });

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act],[data-view]');
  if (!b) { if (ev.target === sheet) sheet.close(); return; }
  if (b.dataset.view) go(b.id === 'setup' && view === 'more' ? before : b.dataset.view); else actions[b.dataset.act](b.dataset, b);
});
document.addEventListener('input', (ev) => {
  if (ev.target.closest('#calc')) calcOutput();
  if (/^g:/.test(ev.target.name)) ownFactor(ev.target);
  if (ev.target.closest('#sheet')) effect();
  if (ev.target.name === picks?.name && ev.target.closest('#sheet')) drawPicks();
  if (ev.target.id === 'catalog-q') drawCatalog();
});
sheet.addEventListener('change', (ev) => {
  const p = ev.target.dataset.meter;
  if (!p) return;
  const { meters } = store.settings;
  try { store.saveSettings({ meters: { ...meters, [p]: ev.target.value } }); } catch { toast(t`Speichern fehlgeschlagen.`); return; }
  // Neu zeichnen und Eingaben behalten; der umgestellte Wert hat jetzt eine andere Einheit
  const f = $('form', sheet);
  const kept = [...f.querySelectorAll('input')].map((i) => [i.name, i.value]);
  const open = $('details', f).open;
  const top = sheet.scrollTop;
  drawAdd(readDate(f) ?? C.today());
  for (const [name, value] of kept) if (name !== p && $('form', sheet).elements[name]) $('form', sheet).elements[name].value = value;
  $('details', sheet).open = open;
  sheet.scrollTop = top;
  effect();
  $(`[name=${p}]`, sheet).focus({ preventScroll: true });
});
document.addEventListener('submit', (ev) => ev.preventDefault());
main.addEventListener('change', (ev) => {
  if (ev.target.matches('[data-toolunit]')) { tools.setOption(ev.target.value); ev.target.blur(); render(); return; }
  if (ev.target.closest('#calc')) { calcOutput(); return; }
  const f = ev.target.closest('[data-settings]');
  if (!f) return;
  const { name, value } = ev.target;
  if (name === 'active') { saveActive(f); return; }
  if (/^(own|ref):/.test(name)) { saveRef(f, name.split(':')[1]); return; }
  if (name.includes(':')) { saveRange(f, name.split(':')[1]); return; }
  const optional = ['mgFactor', 'saltKh', 'saltCa', 'saltMg'].includes(name);
  const text = ['strategy', 'khBrand', 'caBrand', 'mgBrand', 'name'].includes(name);
  const v = text ? value.trim() : optional && !value.trim() ? 0 : C.parseNumber(value);
  const err = $('.error', f);
  if (text ? !v && !['name', 'mgBrand'].includes(name) : !(v > 0 || (optional && v === 0))) { err.textContent = t`Bitte einen gültigen Wert eingeben. Der alte Wert gilt weiter.`; return; }
  err.textContent = '';
  try { store.saveSettings({ [name]: v }); toast(t`Gespeichert`); if (name === 'name') $('#tankswitch').textContent = tankName(); } catch { toast(t`Speichern fehlgeschlagen.`); }
});

function saveSetup(patch) {
  try { store.saveSettings(patch); toast(t`Gespeichert`); } catch { toast(t`Speichern fehlgeschlagen.`); }
}
function saveActive(f) {
  saveSetup({ active: [...f.querySelectorAll('[name=active]:checked')].map((c) => c.value) });
  const box = document.activeElement?.value;
  document.activeElement?.blur?.(); // sonst zeichnet render() nicht neu
  render();
  $(`[name=active][value="${box}"]`)?.focus({ preventScroll: true });
}
function saveRef(f, p) {
  const raw = ['own', 'ref'].map((k) => f.elements[`${k}:${p}`].value.trim());
  const err = $('.error', f);
  err.textContent = '';
  const refs = { ...store.settings.refs };
  if (!raw[0] && !raw[1]) {
    if (!refs[p]) return;
    delete refs[p];
  } else if (!raw[0] || !raw[1]) return; // erst speichern, wenn beide Werte da sind
  else {
    const [own, ref] = raw.map((x) => C.parseNumber(x));
    if (!(own > 0 && ref > 0)) { err.textContent = t`${R.info(p).name}: Bitte zwei gültige Zahlen eingeben.`; return; }
    if (ref / own < 0.5 || ref / own > 1.5) { err.textContent = t`${R.info(p).name}: Die Werte liegen zu weit auseinander. Bitte Zahlen und Test prüfen.`; return; }
    refs[p] = [own, ref];
  }
  saveSetup({ refs });
}
function saveRange(f, p) {
  const lo = C.parseNumber(f.elements[`lo:${p}`].value);
  const hi = C.parseNumber(f.elements[`hi:${p}`].value);
  const ok = lo >= 0 && hi > lo;
  $('.error', f).textContent = ok ? '' : t`${nameOf(p)}: „von“ muss kleiner sein als „bis“. Der alte Bereich gilt weiter.`;
  if (ok) saveSetup({ ranges: { ...store.settings.ranges, [p]: [lo, hi] } });
}

const watched = new WeakSet();
function watch(s) {
  if (watched.has(s)) return;
  watched.add(s);
  s.subscribe((source) => {
    // Im Setup nicht neu zeichnen, solange dort getippt wird
    if (s === store) { if (view === 'more' && source === 'local') drawSums(); else render(); }
    account.soon();
    Push.soon();
    // Neues Gerät, auch über das Profil oder „Rückgängig“
    if (s.entries.some((e) => e.type === 'g' && e.data.key && !Feed.stateOf(e.data.key))) pullFeeds();
  });
}
tanks.list.forEach((t) => watch(t.store));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (!sheet.open) render(); leaveSheets(); account.refresh(); pullFeeds(); readGadgets(); if (!account.signedIn) Push.soon(); } else { account.flush(); Push.flush(); }
});
addEventListener('online', () => { leaveSheets(); account.refresh(); pullFeeds(); readGadgets(); if (!account.signedIn) Push.soon(); });
// iPhone Duo: Das System hält auf einer Seite eine Leiste mit Uhr und Kamera frei. Die Navigation zieht
// dorthin um. Meldet iOS keine Leiste oder ist das Fenster zu niedrig, bleibt sie unten.
const probe = document.createElement('div');
probe.className = 'probe';
document.body.append(probe);
function placeNav() {
  const { paddingLeft, paddingRight } = getComputedStyle(probe);
  const left = parseFloat(paddingLeft), right = parseFloat(paddingRight);
  const side = innerHeight < 520 || Math.abs(right - left) < 60 ? '' : right > left ? 'right' : 'left';
  if ((document.documentElement.dataset.rail ?? '') === side) return;
  if (side) document.documentElement.dataset.rail = side;
  else delete document.documentElement.dataset.rail;
  if (view === 'history') drawCharts();
}
placeNav();
new ResizeObserver(placeNav).observe(probe);

let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; if (view === 'history') drawCharts(); } });

translatePage();
try {
  if (sessionStorage.getItem(VIEW_KEY) in views) view = sessionStorage.getItem(VIEW_KEY);
  sessionStorage.removeItem(VIEW_KEY);
} catch { /* ohne Speicher geht es bei „Heute“ weiter */ }
render();
if (demo) import('./demo-photos.js').then((m) => m.addDemoPhotos(photos, store.entries.find((e) => e.data?.group === 'coral').id, C.today())).then(render, () => {});
photosReady.then(() => { if (photos.items.length) render(); }, () => {}); // ohne Datenbank läuft der Rest weiter
if (tanks.list.some((t) => t.store.broken)) toast(t`Die gespeicherten Daten waren unlesbar und wurden beiseitegelegt.`);
if (!demo) {
  navigator.storage?.persist?.();
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  navigator.serviceWorker?.addEventListener('message', (ev) => {
    if (!ev.data?.open || sheet.open) return; // offene Eingaben nicht verwerfen
    const id = wanted(ev.data.open);
    if (id && id !== tanks.active) { tanks.open(id); showTank(); }
    go('today');
  });
  account.start();
  Push.soon(100);
  leaveSheets();
  pullFeeds();
  readGadgets();
  setInterval(() => { pullFeeds(); readGadgets(); }, 5 * 6e4);
}
