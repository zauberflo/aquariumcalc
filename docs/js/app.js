import * as C from './calc.js';
import * as R from './reef.js';
import { cleanSettings, GROUPS } from './store.js';
import { createTanks, memoryStorage, readBackup } from './tanks.js';
import { convertLegacy, detectTable, parseCsv } from './legacy.js';
import { syncScript } from './gas.js';
import * as Sync from './sync.js';
import * as Push from './push.js';
import { lineChart } from './chart.js';
import { createTools } from './tools.js';
import { LANGS, lang, locale, saveLang, t } from './i18n.js';
import * as I from './icp.js';
import * as S from './species.js';
import { createPhotos, shrink } from './photos.js';
import { createViewer, growthPair, span } from './viewer.js';
import { takenOn } from './exif.js';
import { createAccountUi, privacyPage } from './account-ui.js';
import * as D from './dosing.js';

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
let range = 90;
let histTab = 'values'; // Verlauf: values, icp oder log
let logKind = 'all';
let icpAll = false;
const syncStates = new WeakMap(); // je Aquarium
const syncState = (s = store) => syncStates.get(s) ?? { busy: false, error: '', at: null, photosLeft: 0, photoError: '', oldScript: false };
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
    const extras = extraCard(list, mg ? { ...s, active: s.active.filter((p) => p !== 'mg') } : s);
    if (!list.some((e) => PARAMS[e.param] || e.param === 'both')) return `${taskCard(due)}${welcome()}${extras}`;
    const rec = C.recommend(list, s, day);
    const warnings = C.setupWarnings(s);
    return `
      ${warnings.length ? `<div class="note warn wide"><b>${t`Setup prüfen.`}</b> ${warnings.map(esc).join(' ')}</div>` : ''}
      ${taskCard(due)}
      ${mainHero(list, s, day, rec)}
      ${(mg ? ['kh', 'ca', 'mg'] : ['kh', 'ca']).map((p) => paramCard(p, list, s, day)).join('')}
      ${extras}
      ${rec?.mismatch ? mismatchCard(rec.mismatch) : ''}
      ${s.system === 'duo' ? balanceCard(C.balance(list, day, s.since)) : s.system === 'separate' ? amountsCard(C.amounts(list, solutions(s), day, s.since)) : ''}`;
  },

  history() {
    const tabs = `<div class="wide">${segment('histtab', histTab, [['values', t`Werte`], ['icp', 'ICP'], ['log', t`Logbuch`]])}</div>`;
    if (histTab === 'icp') return tabs + icpView(store.entries);
    const ranges = `<div class="seg wide" role="group" aria-label="${t`Zeitraum`}">${[[30, t`30 Tage`], [90, t`90 Tage`], [0, t`Alles`]]
    .map(([n, l]) => `<button data-act="range" data-n="${n}" aria-pressed="${range === n}">${l}</button>`).join('')}</div>`;
    const from = range ? C.addDays(C.today(), -range) : '';
    const all = store.entries.filter((e) => e.date >= from && !['a', 'r'].includes(e.type));
    if (histTab === 'values') return tabs + ranges + valueCharts(all);
    const list = all.filter((e) => LOG_KINDS[logKind].includes(e.type));
    const order = { m: 0, x: 1, d: 2, i: 3, n: 4 };
    const sorted = list.toSorted((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1
      : order[a.type] - order[b.type] || (a.param > b.param ? -1 : 1)));
    let month = '';
    const log = sorted.map((e) => {
      const m = monthName(e.date);
      const head = m === month ? '' : `<li><h3>${esc(month = m)}</h3></li>`;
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
    const row = (e) => `<li><button data-act="animal" data-id="${esc(e.id)}">${photos.of(e.id)[0] ? thumb(photos.of(e.id)[0]) : ''}<span>${e.value > 1 ? `${fmt(e.value, 0)} × ` : ''}${esc(e.data.name)}
      <span class="muted small">${e.data.gone ? t`bis zum ${dateFull(e.data.gone)}` : t`seit ${dateFull(e.date)}`}${e.data.note ? ` · ${esc(e.data.note)}` : ''}</span></span></button></li>`;
    const gone = animals.filter((e) => e.data.gone);
    return `
      ${tankCard()}
      <section class="card stack"><h2>${t`Aufgaben`}</h2>
        ${all.length ? `<ul class="log plain">${all.map(taskRow).join('')}</ul>` : `<p class="muted">${t`Zum Beispiel Wasserwechsel alle 14 Tage oder Osmosefilter alle 6 Monate.`}</p>`}
        ${remindNote()}
        <div class="btns"><button class="btn soft" data-act="task">${t`Aufgabe anlegen`}</button><button class="btn soft" data-act="remind">${t`Mitteilungen`}</button></div></section>
      <section class="card stack"><h2>${t`Tiere`}</h2>
        ${Object.entries(GROUPS).map(([g, name]) => {
    const live = animals.filter((e) => e.data.group === g && !e.data.gone);
    return live.length ? `<div><h3>${name}</h3><ul class="log plain">${live.map(row).join('')}</ul></div>` : '';
  }).join('') || `<p class="muted">${t`Noch keine Tiere eingetragen.`}</p>`}
        ${gone.length ? `<details data-key="gone"><summary>${t`Nicht mehr im Becken (${gone.length})`}</summary><ul class="log plain">${gone.map(row).join('')}</ul></details>` : ''}
        <div class="btns"><button class="btn soft" data-act="animal">${t`Tier eintragen`}</button><button class="btn soft" data-act="catalog">${t`Artenkatalog`}</button></div></section>
      ${growthCard(list)}
      ${photoCard()}
`;
  },

  more() {
    const s = store.settings;
    return `
      <section class="card stack"><h2>${lang === 'de' ? 'Sprache / Language' : 'Language / Sprache'}</h2>${langPick()}</section>
      ${account.cards()}
      <form class="card stack" data-settings>
        <h2>${t`Aquarium`}</h2>
        ${field(t`Name`, 'name', s.name, '', 'text').replace('maxlength="60"', `maxlength="40" placeholder="${NAMELESS}"`)}
        ${field(t`Volumen`, 'volume', input(s.volume), t`Liter netto`)}
        <div class="pair">${field(t`Wunsch-KH`, 'khTarget', input(s.khTarget), 'dKH')}${field(t`Wunsch-Calcium`, 'caTarget', input(s.caTarget), 'mg/l')}${s.mgFactor > 0 ? field(t`Wunsch-Magnesium`, 'mgTarget', input(s.mgTarget), 'mg/l') : ''}</div>
        <p class="error" role="alert"></p>
      </form>
      <form class="card stack" data-settings>
        <h2>${t`Dosierung`}</h2>
        <p>${D.SYSTEM_NAMES[s.system]}${s.base ? ` ${t`und zusätzlich ${D.BASE_NAMES[s.base]}`}` : ''}</p>
        <div class="btns"><button type="button" class="btn soft" data-act="system">${t`Dosiersystem wählen`}</button>${s.base === 'reactor' ? reactorBtn : ''}</div>
        ${['duo', 'single'].includes(s.system) ? `<label class="field"><span>${t`Gemeinsame Dosis richtet sich nach`}</span><select name="strategy">
          ${options([['mean', t`Mittelwert aus KH und Ca`], ['kh', t`KH-Verbrauch`], ['ca', t`Ca-Verbrauch`]], s.strategy)}</select></label>` : ''}
        ${solutionFields(s)}
        <p class="error" role="alert"></p>
      </form>
      <form class="card stack" data-settings>
        <h2>${t`Meersalz`}</h2>
        ${field(t`Bedarf`, 'saltPer', input(s.saltPer), t`g je Liter für 35 PSU, laut Packung`)}
        <p class="small"><b>${t`Gehalt des Meersalzes bei 35 PSU`}</b> <span class="muted">${t`laut Hersteller, falls bekannt`}</span></p>
        <div class="pair">${field('KH', 'saltKh', s.saltKh ? input(s.saltKh) : '', 'dKH')}${field(t`Calcium`, 'saltCa', s.saltCa ? input(s.saltCa) : '', 'mg/l')}${field(t`Magnesium`, 'saltMg', s.saltMg ? input(s.saltMg) : '', 'mg/l')}</div>
        <p class="error" role="alert"></p>
      </form>
      <form class="card stack" data-settings>
        <h2>${t`Weitere Werte`}</h2>
        <p class="muted small">${t`Was du auswählst, erscheint beim Eintragen und unter „Heute“.`}</p>
        ${R.EXTRA_GROUPS.map(([name, keys]) => `<div class="stack"><h3>${name}</h3><div class="chips">${keys.map((p) => `<label><input type="checkbox" name="active" value="${p}"${s.active.includes(p) ? ' checked' : ''}><span>${R.EXTRA[p].name}</span></label>`).join('')}</div></div>`).join('')}
        <details data-key="ranges"><summary>${t`Bereiche anpassen`}</summary><div class="stack">${s.active.map((p) => {
    const [lo, hi] = R.rangeOf(p, s);
    return `<div class="pair">${field(t`${R.EXTRA[p].name} von`, `lo:${p}`, input(lo), R.EXTRA[p].unit)}${field(t`bis`, `hi:${p}`, input(hi), R.EXTRA[p].unit)}</div>`;
  }).join('')}</div></details>
        <p class="error" role="alert"></p>
      </form>
      <form class="card stack" data-settings>
        <h2>${t`Tests mit Referenzlösung prüfen`}</h2>
        <p class="muted small">${t`Miss eine Lösung mit bekanntem Gehalt und trage beide Werte ein. Neue Messungen rechnet die App dann um. Leere Felder schalten die Korrektur aus.`}</p>
        ${R.REF_KEYS.map((p) => {
    const r = s.refs[p];
    return `<div><h3>${R.info(p).name}${r ? t`, Faktor ${fmt(R.refFactor(p, s), 3)}` : ''}</h3><div class="pair">${field(t`Dein Test`, `own:${p}`, r ? input(r[0]) : '', R.info(p).unit)}${field(t`Sollwert`, `ref:${p}`, r ? input(r[1]) : '', R.info(p).unit)}</div></div>`;
  }).join('')}
        <div class="note">${t`Vorhandene Messungen bleiben, wie sie sind. Schaltest du die Korrektur für KH oder Calcium ein, um oder aus, passt der berechnete Verbrauch erst wieder nach zwei neuen Messungen.`}</div>
        <p class="error" role="alert"></p>
      </form>
      ${syncCard()}
      <section class="card stack"><h2>${t`Daten`}</h2>
        <p class="muted small">${t`Alles liegt in diesem Browser. Eine Sicherung enthält alle Aquarien. Fotos sind dabei. Ohne Abgleich ist eine Sicherung ab und zu sinnvoll.`}</p>
        <div class="btns"><button class="btn soft" data-act="backup">${t`Sicherung speichern`}</button>
        <button class="btn soft" data-act="import">${t`Datei einlesen`}</button></div>
        <p class="muted small">${t`Einlesen geht mit einer Sicherung oder mit CSV-Dateien der alten App (KH, Ca, Setup).`}</p>
        <div><button class="btn danger" data-act="reset">${t`Alle Daten auf diesem Gerät löschen`}</button></div>
        <p class="small"><a href="${privacyPage}">${t`Datenschutz`}</a></p>
      </section>`;
  },
};

const LOG_KINDS = { all: ['m', 'x', 'd', 'n', 'i'], m: ['m', 'i'], x: ['x', 'd'], n: ['n'] };
function valueCharts(list) {
  const card = (p) => { const [lo, hi] = R.rangeOf(p, store.settings); return `<section class="card"><div class="row"><h2>${unitName(p)}</h2>
        <span class="muted small"><i class="swatch"></i>${t`Bereich ${val(p, lo)} bis ${val(p, hi)}`}</span></div><div class="chart" data-chart="${p}"></div></section>`; };
  return `
      ${['kh', 'ca'].map((p) => `<section class="card ${p}"><div class="row"><h2><i class="key"></i>${PARAMS[p].name} in ${PARAMS[p].unit}</h2>
        <span class="muted small"><i class="dash"></i>${t`Wunsch ${val(p, p === 'kh' ? store.settings.khTarget : store.settings.caTarget)}`}</span></div>
        <div class="chart" data-chart="${p}"><p class="muted">${t`Keine Messungen in diesem Zeitraum.`}</p></div></section>`).join('')}
      ${R.EXTRA_GROUPS.map(([name, keys]) => {
    const have = keys.filter((p) => list.some((e) => e.type === 'm' && e.param === p));
    return have.length ? `<h2 class="group wide">${name}</h2>${have.map(card).join('')}` : '';
  }).join('')}`;
}

const unitName = (p) => `${R.EXTRA[p].name}${R.EXTRA[p].unit ? ` in ${R.EXTRA[p].unit}` : ''}`;

function extraCard(list, s) {
  const rows = s.active.map((p) => [p, C.measurements(list, p).at(-1)]).filter(([, m]) => m);
  if (!rows.length) return '';
  return `<section class="card stack wide"><h2>${t`Weitere Werte`}</h2><ul class="tiles">${rows.map(([p, m]) => {
    const r = R.rating(p, m.value, s);
    const [lo, hi] = R.rangeOf(p, s);
    return `<li><span class="small">${R.EXTRA[p].name}</span><span class="tile">${val(p, m.value)} <small>${R.EXTRA[p].unit}</small></span>
      <span class="small ${r ? 'off' : 'ok'}">${r < 0 ? t`unter ${val(p, lo)}` : r > 0 ? t`über ${val(p, hi)}` : t`im Bereich`}</span><span class="muted small">${ago(m.date)}</span></li>`;
  }).join('')}</ul></section>`;
}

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
      tanks.list.forEach((x) => queueSync(100, x.store)); // meldet das Gerät beim Skript im Sheet ab
      render();
    });
    return t`Wird eingeschaltet …`;
  });
}
async function remindOff() {
  sheet.close();
  await Push.disable();
  tanks.list.forEach((x) => queueSync(100, x.store));
  render();
  toast(t`Mitteilungen sind aus.`);
}
const openTasks = () => tanks.list.flatMap(({ uid, store: s }) => s.entries.filter((e) => e.type === 'r')
  .map((e) => ({ uid, name: s.settings.name, text: e.data.text, date: e.date })));
/** Vor dem Trennen oder Löschen: An dieses Aquarium soll niemand mehr erinnern, auch nicht eine frühere Fassung des Skripts. */
function forgetRemind(s) {
  Push.soon();
  const remind = Push.sheetOff(true);
  if (s.sync?.url && remind && !demo) Sync.call(s.sync, { action: 'remind', remind }).catch(() => {});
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
const tankCard = () => `<section class="card stack"><h2>${tanks.list.length > 1 ? t`Aquarien` : t`Aquarium`}</h2>${tankRows()}<div>${newTankBtn}</div></section>`;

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
  queueSync(100);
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
    : t`Alle Einträge, Fotos und Einstellungen dieses Aquariums werden von diesem Gerät entfernt. Das lässt sich nicht rückgängig machen. Deine anderen Aquarien bleiben.`}${tank.store.sync?.url ? ` ${t`Google Sheet und Google Drive bleiben unverändert.`}` : ''}</p>
    <button type="button" class="btn soft" data-act="backup">${t`Vorher sichern`}</button><button class="btn danger">${t`Endgültig löschen`}</button>`, () => {
    const name = tankName(tank.store);
    forgetRemind(tank.store);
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
      <button class="btn soft" data-act="takeover">${t`Vorhandene Daten einlesen`}</button>${account.welcome()}</div>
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

function paramCard(p, list, s, day) {
  const b = C.boost(list, p, s, day);
  const { name, unit, range: [lo, hi] } = DOSED[p];
  const single = s.system === 'single' && p !== 'mg';
  if (!b) {
    return `<section class="card stack ${p}"><h2><i class="key"></i>${PARAM_NAMES[p]}</h2>
      <p class="muted">${t`Noch nicht gemessen.`}</p><div><button class="btn soft" data-act="add">${t`Messung eintragen`}</button></div></section>`;
  }
  const c = C.consumption(list, p, s);
  const pct = (v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
  let action;
  if (b.missing <= 1e-9 || (b.ml === 0 && !b.dayLimitReached)) action = `<p class="ok">${t`Wunschwert erreicht`}</p>`;
  else if (b.dayLimitReached) {
    action = `<div class="note">${t`Für heute reicht es: höchstens +${fmt(b.maxStep)} ${unit} pro Tag. Morgen geht es weiter.`}</div>`;
  } else if (single && p === 'ca') {
    action = `<div class="note">${t`${esc(s.khBrand)} hebt immer auch KH. Fehlt nur Calcium, gleiche es mit einem reinen Calciumpräparat aus, siehe Rechner.`}</div>`;
  } else {
    action = `<div class="note stack"><p>${t`<b>Einmalgabe ${fmt(b.ml)} ml</b> hebt ${name} um ${fmt(b.ml / C.mlPerUnit(p, s), p === 'kh' ? 2 : 0)} ${unit}.`}${single ? ` ${t`Calcium steigt dabei um etwa ${fmt(b.ml / C.mlPerUnit('ca', s), 0)} mg/l.`}` : ''}
      ${b.limited ? t`Mehr als +${fmt(b.maxStep)} ${unit} pro Tag ist zu viel, der Rest verteilt sich auf insgesamt ${b.daysNeeded} Tage.` : ''}</p>
      ${s.system === 'duo' && p !== 'mg' ? `<p class="small muted">${t`Eine Gabe nur einer Lösung verschiebt das Verhältnis KH zu Ca.`}</p>` : ''}
      <div><button class="btn soft" data-act="book" data-param="${single ? 'both' : p}" data-ml="${b.ml}" style="background:var(--surface)">${t`${fmt(b.ml)} ml als gegeben buchen`}</button></div></div>`;
  }
  return `<section class="card stack ${p}">
    <div class="row"><h2><i class="key"></i>${PARAM_NAMES[p]}</h2><span class="muted small">${ago(b.last.date)}</span></div>
    <p class="value">${val(p, b.last.value)} <small>${unit}</small></p>
    <div class="syringe" role="img" aria-label="${val(p, b.last.value)} ${unit}${t`, Wunschwert ${val(p, b.target)} ${unit}`}">
      <div class="barrel"><div class="fill" style="width:${pct(b.last.value)}%"></div></div><div class="marks"></div>
      <div class="goal" style="left:${pct(b.target)}%"></div>
      <div class="ends"><span>${lo}</span><span style="left:${Math.min(80, Math.max(20, pct(b.target)))}%">${t`Wunsch ${val(p, b.target)}`}</span><span>${hi}</span></div></div>
    ${b.pending > 0 ? `<p class="small muted">${t`Seither ${fmt(b.pending)} ml gegeben, geschätzt jetzt ${fmt(b.now, p === 'kh' ? 2 : 0)} ${unit}.`}</p>` : ''}
    ${action}
    ${c ? consumptionBlock(p, c, s) : `<p class="small muted">${s.system !== 'none' && C.doseOn(list, p, day) === null ? t`Für den Verbrauch fehlt die Pumpendosis. Trage 0 ein, wenn du nichts dosierst.` : `${t`Der Verbrauch erscheint nach der zweiten Messung.`}${changedNote(list)}`}</p>`}
  </section>`;
}

function consumptionBlock(p, c, s) {
  const { unit } = DOSED[p];
  const over = c.negative && s.base; // mit Kalkreaktor ist das kein Messfehler
  return `<p class="row"><span>${s.base ? t`Restbedarf` : t`Verbrauch`}</span><span>${s.system === 'none' ? `<b>${t`${fine(p, Math.max(0, -c.drift))} ${unit} pro Tag`}</b> <span class="muted small">±${fine(p, c.tol)}</span>`
    : `<b>${t`${fmt(c.need)} ml/Tag`}</b> <span class="muted small">±${fmt(c.err)}</span>`}</span></p>
    ${over && -c.total > c.err * c.days ? `<div class="note">${t`${D.BASE_NAMES[s.base]} liefert mehr, als dein Becken verbraucht. ${DOSED[p].name} steigt auch ohne Dosierung um ${fine(p, c.drift)} ${unit} pro Tag.`}</div>` : ''}
    ${c.negative && !over ? `<div class="note warn"><b>${t`Messung prüfen.`}</b> ${t`Der Wert stieg stärker, als die Zugaben erklären. Verbrauch auf 0 gesetzt.`}</div>` : ''}
    ${c.days < 3 && p !== 'mg' ? `<div class="note warn"><b>${t`Kurzes Intervall.`}</b> ${t`Nur ${c.days} ${c.days === 1 ? t`Tag` : t`Tage`} zwischen den Messungen, das Ergebnis ist sehr ungenau.`}</div>` : ''}
    ${store.entries.some((e) => e.type === 'n' && e.data.kind === 'ww' && e.date >= c.prev.date && e.date < c.last.date)
    ? `<div class="note">${t`Zwischen den Messungen gab es einen Wasserwechsel. Er ist nicht eingerechnet und kann den Verbrauch verfälschen.`}</div>` : ''}
    <details data-key="calc-${p}"><summary>${t`Rechenweg`}</summary><table class="calc">
      <tr><td>${t`${dateLong(c.prev.date)} bis ${dateLong(c.last.date)}`}</td><td>${c.days} ${c.days === 1 ? t`Tag` : t`Tage`}</td></tr>
      <tr><td>${t`Pumpe`}</td><td>${fmt(c.pump)} ml</td></tr>
      <tr><td>${t`+ Einzelgaben`}</td><td>${fmt(c.extra)} ml</td></tr>
      <tr><td>${t`− Änderung ${signed(c.change, 2)} ${unit} × ${fmt(c.mpe, 2)} ml`}</td><td>${signed(-c.change * c.mpe)} ml</td></tr>
      <tr><td><b>${t`Verbrauch gesamt`}</b></td><td><b>${fmt(c.total)} ml</b></td></tr></table></details>`;
}

function mismatchCard(m) {
  return `<section class="card stack"><h2>${t`Verbrauch KH und Ca`}</h2>${m.warn
    ? `<div class="note warn">${t`<b>${PARAMS[m.higher].name}-Verbrauch ist höher,</b> um ${fmt(m.diff)} ml/Tag. Das ist mehr als die Messgenauigkeit (±${fmt(m.noise)}). Mit gleicher Dosis driftet ein Wert langsam weg: Messungen gegenprüfen und beobachten.`}</div>${store.settings.system === 'duo' ? `<p class="small muted">${t`Bleibt der Unterschied, kannst du auf eigene Mengen je Lösung umstellen.`}</p><div><button class="btn soft" data-act="system" data-id="own-separate">${t`Einzeln dosieren`}</button></div>` : ''}`
    : `<p class="ok">${t`Passt zusammen, die gleiche Dosis ist stimmig.`}</p><p class="small muted">${t`Unterschied ${fmt(m.diff)} ml/Tag bei ±${fmt(m.noise)} ml Messgenauigkeit.`}</p>`}</section>`;
}

function balanceCard(b) {
  if (!b) return '';
  const max = Math.max(b.kh.total, b.ca.total);
  return `<section class="card stack"><div class="row"><h2>${t`Dosierte Mengen`}</h2><span class="muted small">${t`seit ${dateLong(b.start)}`}</span></div>
    ${['kh', 'ca'].map((p) => `<div class="${p}"><div class="row small"><span>${esc(brand(p))}</span><span><b>${fmt(b[p].total, 0)} ml</b>${b[p].extra ? ` <span class="muted">${t`davon ${fmt(b[p].extra, 0)} einzeln`}</span>` : ''}</span></div>
      <div class="bar" style="width:${(b[p].total / max) * 100}%"></div></div>`).join('')}
    ${b.warn ? `<div class="note warn"><b>${t`Ungleich dosiert.`}</b> ${t`Von ${esc(brand(b.less))} kamen ${fmt(Math.abs(b.diff), 0)} ml weniger ins Becken. Auf Dauer droht eine Ionenverschiebung.`}</div>`
    : `<p class="ok">${t`KH und Ca sind im Gleichgewicht`}</p>`}</section>`;
}

function amountsCard(b) {
  if (!b) return '';
  const max = Math.max(...b.list.map((x) => x.total));
  return `<section class="card stack"><div class="row"><h2>${t`Dosierte Mengen`}</h2><span class="muted small">${t`seit ${dateLong(b.start)}`}</span></div>
    ${b.list.map((x) => `<div class="${x.param}"><div class="row small"><span>${esc(brand(x.param))}</span><span><b>${fmt(x.total, 0)} ml</b>${x.extra ? ` <span class="muted">${t`davon ${fmt(x.extra, 0)} einzeln`}</span>` : ''}</span></div>
      <div class="bar" style="width:${(x.total / max) * 100}%"></div></div>`).join('')}</section>`;
}

const doseName = (p) => (p === 'both' ? 'KH + Ca' : DOSED[p].name);
const eventName = (e) => ({ ww: t`Wasserwechsel`, set: t`Versorgung umgestellt` })[e.data.kind];
const entryTitle = (e) => (e.type === 'i' ? icpTitle(e) : e.type === 'n' ? (eventName(e) ? `${eventName(e)}${e.data.text ? `: ${esc(e.data.text)}` : ''}` : esc(e.data.text))
  : e.type === 'm' ? t`${R.info(e.param).name} gemessen` : e.type === 'x' ? t`${doseName(e.param)}-Einzelgabe`
  : `${t`Pumpendosis`}${e.param === 'both' ? '' : ` ${DOSED[e.param].name}`}`);
const entryValue = (e) => (e.type === 'i' ? t`${e.value} Werte` : e.type === 'n' ? (e.data.kind === 'ww' ? t`${fmt(e.value)} l` : '')
  : e.type === 'm' ? `${val(e.param, e.value)} ${R.info(e.param).unit}` : e.type === 'x' ? `${fmt(e.value)} ml` : t`${fmt(e.value)} ml/Tag`);

function field(label, name, value = '', hint = '', mode = 'decimal') {
  return `<label class="field"><span>${label}${hint ? ` <em>${hint}</em>` : ''}</span>
    <input name="${name}" value="${esc(value)}" inputmode="${mode}" autocomplete="off"${mode === 'text' ? ' maxlength="60"' : ''}></label>`;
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
});
function calcOutput() {
  const f = $('#calc');
  if (f) $('#calc-out').innerHTML = tools.output(f);
}

// --- Abgleich ---------------------------------------------------------
function syncCard() {
  const s = store.sync;
  if (s?.url) {
    return `<section class="card stack"><h2>${t`Abgleich mit Google Sheet`}</h2>
      ${syncState().error ? `<div class="note warn"><b>${t`Abgleich fehlgeschlagen.`}</b> ${esc(syncState().error)}</div>` : `<p class="ok">${t`Verbunden`}</p>`}
      ${photoSyncNote()}
      <div class="btns"><button class="btn soft" data-act="sync">${t`Jetzt abgleichen`}</button>
      <button class="btn soft" data-act="takeover">${t`Alte Tabs übernehmen`}</button>
      <button class="btn soft" data-act="pair">${t`Weiteres Gerät koppeln`}</button></div>
      <div><button class="btn danger" data-act="disconnect">${t`Verbindung trennen`}</button></div></section>`;
  }
  return `<section class="card stack"><h2>${t`Abgleich mit Google Sheet`}</h2>
    <p>${t`Hält mehrere Geräte auf demselben Stand, auch mit Fotos, und übernimmt die Daten der alten App. Dafür läuft ein kleines Skript in deinem eigenen Sheet. Die Fotos liegen in deinem Google Drive.`}${tanks.list.length > 1 ? ` ${t`Jedes Aquarium braucht ein eigenes Sheet.`}` : ''}</p>
    <div><button class="btn soft" data-act="connect">${t`Einrichten`}</button></div></section>`;
}

function photoSyncNote() {
  const st = syncState();
  if (st.oldScript) {
    return `<div class="note"><b>${t`Fotos werden noch nicht abgeglichen.`}</b> ${t`Das Skript in deinem Sheet ist eine ältere Fassung.`}</div>
      <div><button class="btn soft" data-act="renew">${t`Skript erneuern`}</button></div>`;
  }
  return `<p class="muted small" id="photosync" role="status">${photoSyncText(st)}</p>
    ${st.photoError ? `<div class="note warn"><b>${t`Fotos nicht vollständig abgeglichen.`}</b> ${esc(st.photoError)}</div>` : ''}`;
}
const photoSyncText = (st) => (st.photosLeft ? t`Fotos werden übertragen, noch ${st.photosLeft}. Lass die App so lange offen.` : t`Fotos liegen in deinem Google Drive.`);

const syncTimers = new Map();
function queueSync(ms = 1500, s = store) {
  account.soon();
  clearTimeout(syncTimers.get(s));
  syncTimers.set(s, setTimeout(() => runSync(s), ms));
}
const tankOf = (s) => tanks.list.find((t) => t.store === s);
const linked = (s, conf) => s.sync?.url === conf.url && !!tankOf(s);
async function runSync(s = store) {
  const conf = s.sync;
  if (!conf?.url || demo) return;
  try { await photosReady; } catch { /* ohne Datenbank gleichen sich nur die Einträge ab */ }
  if (syncState(s).busy) { queueSync(1500, s); return; }
  syncStates.set(s, { ...syncState(s), busy: true });
  renderSync();
  try {
    const res = await Sync.call(conf, { action: 'sync', ...s.payload(), photos: photos.payload(tankOf(s)?.id), remind: Push.sheetOff() });
    // Inzwischen getrennt oder gelöscht: nichts mehr schreiben
    if (linked(s, conf)) {
      s.merge(res, 'sync');
      transferPhotos(s, conf, res.photos);
    }
    syncStates.set(s, { ...syncState(s), busy: false, error: '', at: new Date(), oldScript: !Array.isArray(res.photos) });
  } catch (err) {
    syncStates.set(s, { ...syncState(s), busy: false, error: err.message });
  }
  renderSync();
}
// Bilder laufen getrennt von den Einträgen, damit ein großer erster Abgleich nichts aufhält
const transfers = new Map(); // je Aquarium: true, wenn danach noch einmal abzugleichen ist
async function transferPhotos(s, conf, remote) {
  if (!Array.isArray(remote) || !photosOk) return;
  if (transfers.has(s)) { transfers.set(s, true); return; }
  transfers.set(s, false);
  const tank = tankOf(s).id;
  const set = (patch) => { syncStates.set(s, { ...syncState(s), ...patch }); if (s === store) renderSync(); };
  const before = JSON.stringify(photos.payload(tank));
  let photoError = '';
  try {
    const failed = await Sync.syncPhotos({ conf, remote, photos, tank, alive: () => linked(s, conf), onProgress: (photosLeft) => {
      set({ photosLeft });
      if (photosLeft && photosLeft % 10 === 0 && s === store) render(); // angekommene Fotos schon zeigen
    } });
    if (failed) {
      photoError = failed === 1 ? t`Ein Foto fehlt in deinem Google Drive. Öffne die App auf dem Gerät, auf dem du es aufgenommen hast.`
        : t`${failed} Fotos fehlen in deinem Google Drive. Öffne die App auf dem Gerät, auf dem du sie aufgenommen hast.`;
    }
  } catch (err) {
    photoError = err?.name === 'QuotaExceededError' ? t`Der Speicher des Geräts ist voll.` : err.message;
  }
  const again = transfers.get(s);
  transfers.delete(s);
  if (!linked(s, conf)) return;
  const had = syncState(s).photoError;
  set({ photosLeft: 0, photoError });
  if (s === store && (had !== photoError || JSON.stringify(photos.payload(tank)) !== before)) render();
  if (again && !photoError) queueSync(1500, s);
}
function renderSync() {
  const b = $('#sync');
  const st = syncState();
  b.hidden = !store.sync?.url;
  b.classList.toggle('err', !!(st.error || st.photoError) && !st.busy);
  const info = $('#photosync');
  if (info && info.textContent !== photoSyncText(st)) info.textContent = photoSyncText(st);
  const time = st.at?.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const text = st.photosLeft && !st.error ? t`Fotos: noch ${st.photosLeft}` : st.busy ? t`Gleicht ab …` : st.error ? t`Nicht abgeglichen` : st.photoError ? t`Fotos unvollständig`
    : time ? t`Abgeglichen ${time}` : t`Abgleichen`;
  // Am Handy zeigt die Kopfzeile nur „✓ 22:20“, damit der Beckenname Platz hat
  const done = time && text === t`Abgeglichen ${time}`;
  b.textContent = done ? time : text;
  b.classList.toggle('done', !!done);
  b.setAttribute('aria-label', text);
}

// --- Darstellung ------------------------------------------------------
function render() {
  // Offene Eingaben nicht durch einen Abgleich im Hintergrund verwerfen
  if (main.contains(document.activeElement) && document.activeElement.matches('input,select')) return;
  const open = [...main.querySelectorAll('details[open]')].map((d) => d.dataset.key);
  main.innerHTML = (view === 'today' ? account.notice() : '') + views[view]();
  main.querySelectorAll('details').forEach((d) => { d.open = open.includes(d.dataset.key); });
  document.querySelectorAll('.nav [data-view]').forEach((b) => (b.dataset.view === view
    ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const many = tanks.list.length > 1;
  $('#tankswitch').hidden = !many;
  $('#tankswitch').textContent = tankName();
  $('#tankswitch').setAttribute('aria-label', t`Aquarium wechseln, ausgewählt: ${tankName()}`);
  $('#title').textContent = { today: many ? t`Heute` : store.settings.name || 'AquaCalc', history: t`Verlauf`, calc: t`Rechner`, tank: t`Becken`, more: t`Setup` }[view];
  renderSync();
  $('#setup').toggleAttribute('data-on', view === 'more');
  loadPhotos(main);
  if (view === 'history') drawCharts();
  if (view === 'calc') calcOutput();
}
function drawCharts() {
  if (histTab !== 'values') return;
  const from = range ? C.addDays(C.today(), -range) : '';
  for (const p of ['kh', 'ca']) {
    const points = C.measurements(store.entries, p).filter((e) => e.date >= from);
    if (!points.length) continue;
    lineChart($(`[data-chart=${p}]`), {
      points, target: p === 'kh' ? store.settings.khTarget : store.settings.caTarget, minSpan: p === 'kh' ? 1 : 30,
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

/** Speichert und bietet Rückgängig an. */
function change(list, removeIds, msg) {
  const own = store; // Rückgängig gilt immer für dieses Aquarium
  const before = new Map(store.entries.map((e) => [e.id, e]));
  try { store.save(list, removeIds); } catch { toast(t`Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.`); return false; }
  const after = new Map(store.entries.map((e) => [e.id, e]));
  const restore = [...before.values()].filter((e) => after.get(e.id) !== e);
  const added = [...after.keys()].filter((id) => !before.has(id));
  toast(msg, () => own.save(restore, added));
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

const unitFor = (p) => R.meterFor(p, store.settings)?.unit ?? R.info(p).unit;
/** Gerät wählen, das in einer anderen Einheit anzeigt; darunter steht das umgerechnete Ergebnis. */
function meterPick(p) {
  const list = R.METERS[p];
  if (!list) return `<output class="calcline small" data-out="${p}"></output>`;
  return `<select class="meter" data-meter="${p}" aria-label="${t`Messgerät für ${R.info(p).name}`}">${options([['', t`Abgelesen in ${R.info(p).unit}`],
    ...list.map((m) => [m.id, `${m.name} (${m.unit})`])], R.meterFor(p, store.settings)?.id ?? '')}</select><output class="calcline small" data-out="${p}"></output>`;
}
function valueRow(p) {
  const last = C.measurements(store.entries, p).at(-1);
  return `<div class="vrow"><label for="v-${p}">${R.EXTRA[p].name}<span class="muted small">${last ? t`zuletzt ${val(p, last.value)}, ${ago(last.date)}` : t`noch nie gemessen`}</span></label>
    <span class="vin"><input id="v-${p}" name="${p}" inputmode="decimal" autocomplete="off"><span class="muted small">${unitFor(p).split(' ')[0].replace('z.', '')}</span></span>${meterPick(p)}</div>`;
}
const groups = (keys, draw) => R.EXTRA_GROUPS.map(([name, all]) => [name, all.filter((p) => keys.includes(p))])
  .filter(([, have]) => have.length).map(([name, have]) => draw(name, have)).join('');
/** Zeigt unter jedem Feld, was gespeichert wird. */
function showReadings() {
  const f = $('form', sheet);
  sheet.querySelectorAll('[data-out]').forEach((out) => {
    const p = out.dataset.out;
    const raw = f.elements[p].value.trim();
    const { shown, meter, value, stored } = R.reading(p, raw, store.settings);
    const unit = R.info(p).unit;
    const digits = R.info(p).digits + (p === 'kh' ? 1 : 0);
    if (!raw || (!meter && stored === value)) { out.textContent = ''; return; }
    if (!(value >= 0)) { out.textContent = t`Außerhalb des Messbereichs`; return; }
    out.innerHTML = [meter && `${fmt(shown, 4)} ${meter.how} = <b>${fmt(value, digits)} ${unit}</b> ${R.info(p).name}`,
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
  const last = (p) => input(C.measurements(list, p).at(-1)?.value);
  const extra = store.settings.active;
  const rest = R.EXTRA_KEYS.filter((p) => !extra.includes(p));
  const seg = segment('addtype', type, [['m', t`Messung`], ['x', t`Einzelgabe`], ['d', t`Pumpe`], ['n', t`Ereignis`], ['i', 'ICP']].filter(([v]) => v !== 'd' || s.system !== 'none'));
  const body = {
    m: () => `${seg}${dateField(date)}
      <div class="stack">${stepper('KH', 'kh', '', R.meterFor('kh', store.settings) ? 1 : 0.1, `${unitFor('kh')}${last('kh') ? t`, zuletzt ${last('kh')} dKH` : ''}`)}${meterPick('kh')}</div>
      ${stepper(t`Calcium`, 'ca', '', 5, `mg/l${last('ca') ? t`, zuletzt ${last('ca')}` : ''}`)}
      ${groups(extra, (name, keys) => `<fieldset class="values"><legend>${name}</legend>${keys.map(valueRow).join('')}</fieldset>`)}
      <details data-key="allvalues"><summary>${t`Weitere Werte (${rest.length})`}</summary>${groups(rest, (name, keys) => `<fieldset class="values"><legend>${name}</legend>${keys.map(valueRow).join('')}</fieldset>`)}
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
        const { value, stored, meter } = R.reading(p, raw, store.settings);
        if (meter && !(value >= 0)) return t`${R.info(p).name}: ${meter.name} zeigt Werte von ${fmt(meter.limits[0], 2)} bis ${fmt(meter.limits[1], 2)} an. Bitte Zahl und Gerät prüfen.`;
        if (!validValue(p, value)) return t`${R.info(p).name}: Das ist keine gültige Zahl.`;
        const odd = implausible(f, p, value);
        if (odd) return odd;
        items.push({ type: 'm', param: p, date: d, value: stored });
      }
      if (!items.length) return t`Bitte mindestens einen Messwert eingeben.`;
      return change(items, [], t`Messung gespeichert`) ? '' : t`Nicht gespeichert.`;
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
    ...(!keep && { khBrand: preset.khBrand, caBrand: preset.caBrand ?? old.caBrand, khFactor: preset.kh, caFactor: preset.ca, ...(preset.mg && { mgBrand: preset.mgBrand, mgFactor: preset.mg }) }) };
  const own = !preset || preset.own;
  openSheet(preset && !keep ? preset.name : t`Dosiersystem`, `
    <label class="field"><span>${t`Dosierung`}</span><select name="system">${options(Object.entries(D.SYSTEM_NAMES).filter(([k]) => (k === 'single') === (s.system === 'single') || k === 'none'), s.system)}</select></label>
    <label class="field"><span>${t`Läuft zusätzlich`}</span><select name="base">${options(Object.entries(D.BASE_NAMES), s.base)}</select></label>
    ${preset?.note ? `<p class="note small">${preset.note}</p>` : ''}
    ${solutionFields(s)}
    ${keep ? '' : `<p class="muted small">${t`Bedarf nach Angabe des Herstellers. Vergleiche ihn mit deiner Packung, Rezepturen ändern sich.`}</p>`}
    ${own && s.system !== 'single' ? `<details><summary>${t`Selbst angesetzt? Bedarf berechnen`}</summary><div class="stack">
      <p class="muted small">${t`Gramm reines Salz je Liter fertiger Lösung. Der Bedarf oben füllt sich von selbst aus.`}</p>
      ${['kh', 'ca', 'mg'].map((p) => field(R.SALTS[p][0].name, `g:${p}`, '', t`g je Liter`)).join('')}</div></details>` : ''}
    ${saveBtn}`, (f) => {
    const v = (k) => f.elements[k]?.value.trim();
    const next = { system: v('system'), base: v('base'), khBrand: v('khBrand'), caBrand: v('caBrand') || old.caBrand, mgBrand: v('mgBrand'),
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

// Ereignis: Wasserwechsel oder Notiz
const eventFields = (e) => `<label class="field"><span>${t`Art`}</span><select name="kind">${options([['ww', t`Wasserwechsel`], ['note', t`Notiz`], ...(store.settings.base || e?.data.kind === 'set' ? [['set', t`Kalkreaktor oder Kalkwasser umgestellt`]] : [])], e?.data.kind ?? 'ww')}</select></label>
  <div class="only-ww">${field(t`Menge`, 'liters', e?.value ? input(e.value) : '', t`Liter`)}</div>
  <label class="field"><span>${t`Notiz`}</span><textarea name="text" rows="3" maxlength="500">${esc(e?.data.text ?? '')}</textarea></label>`;
function readEvent(f, date) {
  const kind = f.elements.kind.value;
  const text = f.elements.text.value.trim();
  const liters = kind === 'ww' ? C.parseNumber(f.elements.liters.value) : 0;
  if (kind === 'ww' && !(liters > 0)) return t`Bitte die gewechselte Menge in Litern eingeben.`;
  if (kind === 'note' && !text) return t`Bitte eine Notiz eingeben.`;
  return { type: 'n', param: 'doc', date, value: liters, data: { kind, text } };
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
const LEVEL = { 1: t`einfach`, 2: t`mittel`, 3: t`anspruchsvoll` };
function speciesFacts(sp) {
  const rows = [[t`Pflege`, LEVEL[sp.care]], sp.kind && [t`Art`, sp.kind], sp.size && [t`Größe`, t`bis etwa ${sp.size} cm`],
    sp.min && [t`Becken`, t`ab ${sp.min} Liter`], sp.light && [t`Licht`, sp.light], sp.flow && [t`Strömung`, sp.flow]].filter(Boolean);
  return `<p>${esc(sp.text)}</p><table class="calc">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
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
  out.innerHTML = list.map((s) => `<li><button type="button" data-act="species" data-id="${s.id}"><span>${s.name}<span class="muted small"><i>${s.la}</i></span></span></button></li>`).join('')
    || `<li class="muted">${t`Nicht im Katalog. Du kannst das Tier trotzdem frei eintragen.`}</li>`;
}
function openSpecies(id) {
  const sp = S.speciesById(id);
  openSheet(sp.name, `<p class="muted"><i>${sp.la}</i></p>${speciesNotes(sp)}${speciesFacts(sp)}
    <button type="button" class="btn" data-act="animal" data-art="${id}">${t`Ins Becken eintragen`}</button>
    <button type="button" class="btn soft" data-act="catalog">${t`Zurück zum Katalog`}</button>`);
}

function openAnimal(id, art) {
  const e = store.entries.find((x) => x.id === id);
  const pick = !e && S.speciesById(art);
  const d = e?.data ?? (pick ? { name: pick.name, group: pick.group } : {});
  const sp = e ? S.speciesById(d.art) : null;
  openSheet(e ? esc(d.name) : t`Tier eintragen`, `${sp ? `${speciesNotes(sp, id, e.value)}<details><summary>${t`Pflege`}</summary><p class="muted"><i>${sp.la}</i></p>${speciesFacts(sp)}</details>` : ''}
    ${e ? `${photoGrid(photos.of(id))}<div class="btns"><button type="button" class="btn soft" data-act="addphoto" data-owner="${esc(id)}">${t`Foto hinzufügen`}</button>
      ${photos.of(id).length > 1 ? `<button type="button" class="btn soft" data-act="compare" data-owner="${esc(id)}">${t`Vergleichen`}</button>` : ''}</div>` : ''}
    ${field(t`Name oder Art`, 'name', d.name ?? '', '', 'text').replace('<input', '<input list="species"')}
    <datalist id="species">${S.SPECIES.map((s) => `<option value="${s.name}">${s.la}</option>`).join('')}</datalist>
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
    return change([{ ...(e && { id }), type: 'a', param: 'doc', date, value,
      data: { name, art: S.matchSpecies(name)?.id ?? (name === d.name ? d.art : ''), group: f.elements.group.value, note: f.elements.note.value, gone } }], [], t`Tier gespeichert`) ? '' : FAIL;
  });
}

/** Aufnahmetag aus dem Foto, sonst heute. */
async function photoDate(file) {
  const day = takenOn(await file.slice(0, 131072).arrayBuffer());
  return day && day <= C.today() ? day : C.today();
}
// Gewählte Fotos verkleinern und speichern
function pickPhotos(owner) {
  const i = document.createElement('input');
  const tank = tanks.active;
  i.type = 'file'; i.accept = 'image/*'; i.multiple = true;
  i.onchange = async () => {
    toast(i.files.length > 1 ? t`Fotos werden gespeichert …` : t`Foto wird gespeichert …`);
    let n = 0;
    let failed = '';
    for (const file of i.files) {
      try { await photos.add(await shrink(file), { owner, tank, date: await photoDate(file) }); n++; } catch (err) {
        failed = err?.name === 'QuotaExceededError' ? t`Der Speicher des Geräts ist voll.` : t`„${file.name}“ ließ sich nicht speichern.`;
      }
    }
    if (n) { navigator.storage?.persist?.(); const t = tanks.list.find((x) => x.id === tank); if (t) queueSync(1500, t.store); }
    toast(failed || (n > 1 ? t`${n} Fotos gespeichert` : t`Foto gespeichert`));
    render();
    // Offenes Tier aktualisieren, ohne Eingaben zu verwerfen
    const grid = owner !== 'tank' && sheet.open && $(`[data-act=addphoto][data-owner="${owner}"]`, sheet) && $('.photos', sheet);
    if (grid) { grid.outerHTML = photoGrid(photos.of(owner)); loadPhotos(sheet); }
  };
  i.click();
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
    photos.update(id, { date, owner: f.elements.owner.value, text: f.elements.text.value.trim() }).then(() => { render(); queueSync(); toast(t`Foto gespeichert`); }, () => toast(FAIL));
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
  const cell = (k) => field(I.ELEMENTS[k].name, k, r.values[k] === undefined ? '' : fmt(r.values[k], 4), I.ELEMENTS[k].unit);
  const next = () => { openIcpCheck(queue[0], undefined, queue.slice(1), total); return ' '; };
  openSheet(id ? t`Analyse ändern` : r.manual ? t`ICP-Werte eintragen` : total > 1 ? t`Bericht ${total - queue.length} von ${total}` : t`Werte prüfen`, `${id || r.manual ? '' : `<p>${total > 1 ? `${esc(r.file)}: ` : ''}${t`<b>${found.length} Werte erkannt.</b> Bitte mit dem Bericht vergleichen, auch die Einheiten. 0 heißt nicht nachweisbar.`}</p>`}
    <div class="pair"><label class="field"><span>${t`Probenahme`}</span><input type="date" name="date" value="${r.date ?? ''}" max="${C.today()}"></label>${field(t`Labor`, 'lab', r.lab, '', 'text')}</div>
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

function openEdit(id) {
  const e = store.entries.find((x) => x.id === id);
  if (!e) return;
  if (e.type === 'i') { openIcp(id); return; }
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

function openConnect() {
  const key = store.sync?.key ?? Sync.newKey();
  if (!store.sync) store.setSync({ url: '', key });
  openSheet(t`Google Sheet verbinden`, `<ol class="steps">
      <li>${t`Dein bisheriges Sheet am Computer öffnen, dann <b>Erweiterungen → Apps Script</b>.`}</li>
      <li>${t`Den vorhandenen Code durch dieses Skript ersetzen und speichern.`}<br>
        <button type="button" class="btn soft" data-act="copyscript" style="margin-top:8px">${t`Skript kopieren`}</button></li>
      <li>${t`<b>Bereitstellen → Neue Bereitstellung → Web-App</b>. Ausführen als <b>Ich</b>, Zugriff <b>Jeder</b>.`}</li>
      <li>${t`Google-Zugriff bestätigen und die Web-App-URL hier einfügen.`}</li></ol>
    ${DRIVE_NOTE}
    <p class="muted small">${t`Das Skript enthält einen geheimen Schlüssel. Ohne ihn kommt niemand an die Daten, auch wenn die Adresse bekannt ist.`}</p>
    ${field(t`Web-App-URL oder Kopplungscode`, 'url', '', '', 'url')}<button class="btn">${t`Verbinden`}</button>`, (f) => {
    const text = f.elements.url.value.trim();
    const conf = Sync.readPairingCode(text) ?? (Sync.isScriptUrl(text) ? { url: text, key } : null);
    if (!conf) return t`Die Adresse muss mit https://script.google.com/ beginnen und auf /exec enden.`;
    const other = tanks.list.find((t) => t.store !== store && t.store.sync?.url === conf.url);
    if (other) return t`Dieses Sheet gehört schon zu „${tankName(other.store)}“. Jedes Aquarium braucht ein eigenes, sonst vermischen sich die Werte.`;
    connect(conf, f);
    return t`Verbindung wird geprüft …`;
  });
}
const DRIVE_NOTE = `<div class="note">${t`<b>Zugriff auf Google Drive.</b> Google fragt nach Zugriff auf dein ganzes Drive, kleiner lässt er sich hier nicht einstellen. Das Skript legt nur einen Ordner für deine Fotos an und nutzt nur Dateien, die es selbst erstellt hat. Warnt Google vor einer nicht überprüften App: Das ist dein eigenes Skript. Über <b>Erweitert</b> geht es weiter.`}</div>`;
function openRenew() {
  openSheet(t`Skript erneuern`, `<p>${t`Danach gleichen sich auch die Fotos ab. Deine Daten und die Adresse bleiben, andere Geräte musst du nicht neu verbinden.`}</p>
    <ol class="steps">
      <li>${t`Dein Sheet am Computer öffnen, dann <b>Erweiterungen → Apps Script</b>.`}</li>
      <li>${t`Den ganzen Code durch dieses Skript ersetzen und speichern.`}<br>
        <button type="button" class="btn soft" data-act="copyscript" style="margin-top:8px">${t`Skript kopieren`}</button></li>
      <li>${t`Oben die Funktion <b>einrichten</b> wählen, auf <b>Ausführen</b> tippen und den Zugriff bestätigen.`}</li>
      <li>${t`<b>Bereitstellen → Bereitstellungen verwalten</b>, dort auf den Stift tippen, bei Version <b>Neue Version</b> wählen und bereitstellen.`}</li></ol>
    <div class="note">${t`Nicht <b>Neue Bereitstellung</b> wählen, die bekommt eine andere Adresse. Diese App spricht mit der Adresse, die auf <b>…${esc(scriptTail(store.sync.url))}</b> endet.`}</div>
    <details><summary>${t`Ich habe schon eine neue Bereitstellung`}</summary>${field(t`Adresse der neuen Web-App`, 'url', '', t`endet auf /exec`, 'url')}
      <p class="muted small">${t`Weitere Geräte musst du danach neu koppeln.`}</p></details>
    ${DRIVE_NOTE}<button class="btn">${t`Fertig, jetzt prüfen`}</button>`, (f) => {
    const s = store;
    const url = f.elements.url.value.trim();
    if (url && !Sync.isScriptUrl(url)) return t`Die Adresse muss mit https://script.google.com/ beginnen und auf /exec enden.`;
    if (url && tanks.list.some((t) => t.store !== s && t.store.sync?.url === url)) return t`Diese Adresse gehört schon zu einem anderen Aquarium.`;
    checkScript(s, { ...s.sync, ...(url && { url }) }, f);
    return t`Wird geprüft …`;
  });
}
const scriptTail = (url) => url.replace(/\/exec$/, '').slice(-6);
/** Fragt das Skript selbst. Ein laufender Abgleich kann noch die Antwort der alten Fassung tragen. */
async function checkScript(s, conf, f) {
  const btn = $('form > .btn:not([type=button])', sheet);
  btn.disabled = true;
  let error = '';
  try {
    const res = await Sync.call(conf, { action: 'sync', entries: [] });
    if (!(res.version >= 2)) error = t`Unter der Adresse, die auf …${scriptTail(conf.url)} endet, antwortet noch die ältere Fassung. Prüfe unter „Bereitstellungen verwalten“, ob genau diese Adresse die neue Version hat.`;
    else if (tankOf(s)) {
      if (conf.url !== s.sync?.url) s.setSync(conf);
      syncStates.set(s, { ...syncState(s), error: '', oldScript: false });
      queueSync(100, s);
    }
  } catch (err) { error = err.message; }
  if (sheet.contains(f)) {
    if (error) { $('.error', f).textContent = error; btn.disabled = false; return; }
    sheet.close();
  }
  render();
  toast(error || t`Das neue Skript läuft.`);
}
async function connect(conf, form) {
  const own = store;
  try {
    const legacy = await Sync.call(conf, { action: 'legacy' });
    if (store !== own) return; // inzwischen das Aquarium gewechselt
    if (!own.entries.length) {
      // Neues Gerät: Einstellungen aus dem Sheet gelten vor den eben erst eingetippten
      const remote = await Sync.call(conf, { action: 'sync', entries: [] });
      if (store !== own) return;
      if (remote.settings) own.saveSettings({ ...remote.settings, name: remote.settings.name || own.settings.name });
    }
    own.setSync(conf);
    if (sheet.contains(form)) sheet.close();
    await runSync();
    render();
    const hasOld = legacy.kh?.length > 1 || legacy.ca?.length > 1;
    if (!store.entries.length && hasOld) takeOver(legacy);
    else toast(t`Verbunden`);
  } catch (err) {
    if (sheet.contains(form)) $('.error', form).textContent = err.message;
    else toast(err.message);
  }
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
async function startTakeover() {
  if (store.sync?.url) {
    toast(t`Alte Tabs werden gelesen …`);
    const own = store;
    try { const old = await Sync.call(own.sync, { action: 'legacy' }); if (store === own) takeOver(old); } catch (err) { toast(err.message); }
    return;
  }
  openSheet(t`Daten einlesen`, `<p>${t`<b>Sicherung oder CSV-Dateien.</b> Eine Sicherung aus AquaCalc oder die CSV-Dateien der alten Fassung (KH und Ca zusammen auswählen).`}</p>
    <button type="button" class="btn" data-act="import">${t`Datei auswählen`}</button>
    <p>${t`<b>Oder mit Google Sheet verbinden.</b> Einmal einrichten, danach gleicht sich alles automatisch ab.`}</p>
    <button type="button" class="btn soft" data-act="connect">${t`Verbinden`}</button>`);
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
async function downloadBackup() {
  let pics = [];
  if (photos.count) {
    toast(t`Sicherung wird erstellt …`);
    try { pics = await photos.export(); } catch { toast(t`Die Fotos ließen sich nicht lesen. Es wurde keine Sicherung erstellt.`); return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([tanks.backup(pics)], { type: 'application/json' }));
  a.download = `aquacalc-${C.today()}.json`;
  a.click();
  if (pics.length) toast(pics.length === 1 ? t`Sicherung mit einem Foto erstellt` : t`Sicherung mit ${pics.length} Fotos erstellt`);
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch {
    openSheet(t`Zum Kopieren`, `<textarea rows="10" readonly aria-label="${t`Text`}">${esc(text)}</textarea><button class="btn">${t`Fertig`}</button>`);
    $('textarea', sheet).select();
  }
}

// --- Ereignisse -------------------------------------------------------
const actions = {
  lang: (d) => switchLang(d.v),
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
  icp: (d) => openIcp(d.id),
  icpnew: openIcpImport,
  icpfile: pickIcp,
  icpmanual: () => openIcpCheck({ manual: true, date: C.today(), lab: '', values: {} }),
  icpskip: () => {}, // siehe openIcpCheck
  icptrend: (d) => openIcpTrend(d.k),
  icpall: (d) => { icpAll = d.v === '1'; render(); },
  histtab: (d) => { histTab = d.v; render(); },
  logkind: (d) => { logKind = d.v; render(); },
  icpedit: (d) => { const e = store.entries.find((x) => x.id === d.id); if (e) openIcpCheck({ date: e.date, ...e.data }, e.id); },
  addphoto: (d) => pickPhotos(d.owner),
  morephotos: () => { photoLimit += 24; render(); },
  photo: (d) => { const p = photos.items.find((x) => x.id === d.id); if (p) viewer.open(sheet.open ? photos.of(p.owner) : photos.items, d.id); },
  compare: (d) => viewer.compare(photos.of(d.owner)),
  askphoto: (d) => openSheet(t`Foto löschen?`, `<p>${account.driveOn || (store.sync?.url && !syncState().oldScript) ? t`Das Foto wird auf allen verbundenen Geräten gelöscht. In deinem Google Drive liegt es danach noch 30 Tage im Papierkorb.` : t`Das Foto wird von diesem Gerät entfernt. Das lässt sich nicht rückgängig machen.`}</p><button class="btn danger">${t`Foto löschen`}</button>`, () => {
    photos.remove(d.id).then(() => { render(); queueSync(); toast(t`Foto gelöscht`); }, () => toast(t`Das Foto ließ sich nicht löschen.`));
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
  book: (d) => change([{ type: 'x', param: d.param, date: C.today(), value: Number(d.ml) }], [], t`${fmt(Number(d.ml))} ml gebucht`),
  sync: () => runSync().then(render),
  tanks: () => openSheet(t`Aquarien`, `${tankRows()}${newTankBtn}`),
  tankopen: (d) => openTank(d.id),
  tankedit: (d) => openTankForm(d.id),
  tankdelete: (d) => askDeleteTank(d.id),
  connect: openConnect,
  renew: openRenew,
  remind: openRemind,
  remindoff: remindOff,
  copyscript: () => copy(syncScript(store.sync.key), t`Skript kopiert`),
  pair: () => copy(Sync.pairingCode(store.sync), t`Kopplungscode kopiert. Am anderen Gerät unter Setup → Einrichten einfügen.`),
  disconnect: () => openSheet(t`Verbindung trennen?`, `<p>${t`Die Daten bleiben auf diesem Gerät, im Sheet und in deinem Google Drive erhalten.`}</p><button class="btn">${t`Trennen`}</button>`, () => { forgetRemind(store); store.setSync(null); syncStates.delete(store); }),
  takeover: startTakeover,
  import: pickFiles,
  backup: downloadBackup,
  reset: () => openSheet(t`Alles löschen?`, `<p>${tanks.list.length > 1 ? t`Alle ${tanks.list.length} Aquarien mit Einträgen, Fotos, Einstellungen und Verbindungen werden von diesem Gerät entfernt.` : t`Einträge, Fotos, Einstellungen und Verbindung werden von diesem Gerät entfernt.`} ${t`Das lässt sich nicht rückgängig machen.`}${tanks.list.some((t) => t.store.sync?.url) ? ` ${t`Google Sheets und Google Drive bleiben unverändert.`}` : ''}${account.signedIn ? ` ${t`Dein Profil bleibt mit allen gesicherten Aquarien bestehen, du wirst hier nur abgemeldet.`}` : ''}</p>
    <button type="button" class="btn soft" data-act="backup">${t`Vorher sichern`}</button><button class="btn danger">${t`Endgültig löschen`}</button>`, () => { tanks.list.forEach((t) => forgetRemind(t.store)); Push.disable(); account.signOut(); tanks.clear(); showTank(); photos.clear().catch(() => toast(t`Die Fotos ließen sich nicht löschen.`)).finally(render); go('today'); }),
};
function effect() {
  showReadings();
  reactorOutput();
  const out = $('#effect', sheet);
  if (!out) return;
  const both = addState.param === 'both';
  const p = both ? 'kh' : addState.param;
  const ml = C.parseNumber($('form', sheet).elements.ml.value);
  const lifts = (q) => `${DOSED[q].name} ${t`um etwa`} ${fmt(ml / C.mlPerUnit(q, store.settings), q === 'kh' ? 2 : 1)} ${DOSED[q].unit}`;
  const lifted = both ? `${lifts('kh')}, ${lifts('ca')}` : lifts(p);
  out.textContent = ml > 0 ? t`Hebt ${lifted}. Zählt als nach der Messung des Tages gegeben.`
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
  if (b.dataset.view) go(b.dataset.view); else actions[b.dataset.act](b.dataset, b);
});
document.addEventListener('input', (ev) => {
  if (ev.target.closest('#calc')) calcOutput();
  if (/^g:/.test(ev.target.name)) ownFactor(ev.target);
  if (ev.target.closest('#sheet')) effect();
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
  for (const [name, value] of kept) if (name !== p) $('form', sheet).elements[name].value = value;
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
  $('.error', f).textContent = ok ? '' : t`${R.EXTRA[p].name}: „von“ muss kleiner sein als „bis“. Der alte Bereich gilt weiter.`;
  if (ok) saveSetup({ ranges: { ...store.settings.ranges, [p]: [lo, hi] } });
}

const watched = new WeakSet();
function watch(s) {
  if (watched.has(s)) return;
  watched.add(s);
  s.subscribe((source) => {
    // Im Setup nicht neu zeichnen, solange dort getippt wird
    if (s === store && !(view === 'more' && source === 'local')) render();
    // Was über das Profil kommt, soll auch ins Google Sheet, und umgekehrt
    if (source === 'local' || source === 'cloud') queueSync(1500, s);
    else account.soon();
    Push.soon();
  });
}
tanks.list.forEach((t) => watch(t.store));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (!sheet.open) render(); queueSync(100); account.refresh(); if (!account.signedIn) Push.soon(); } else { account.flush(); Push.flush(); }
});
addEventListener('online', () => { queueSync(100); account.refresh(); if (!account.signedIn) Push.soon(); });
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
  queueSync(100);
}
