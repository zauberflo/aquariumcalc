import * as C from './calc.js';
import { createStore, cleanSettings } from './store.js';
import { convertLegacy, detectTable, parseCsv } from './legacy.js';
import { syncScript } from './gas.js';
import * as Sync from './sync.js';
import { lineChart } from './chart.js';

const { PARAMS } = C;
const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const sheet = $('#sheet');

// --- Formatierung -----------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n, digits = 1, min = 0) =>
  new Intl.NumberFormat('de-AT', { maximumFractionDigits: digits, minimumFractionDigits: min, useGrouping: false }).format(n);
const signed = (n, d = 1) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n), d);
const val = (p, n) => fmt(n, p === 'kh' ? 2 : 0, p === 'kh' ? 1 : 0);
const input = (n) => (n === undefined || n === null ? '' : fmt(n, 2));
const utc = (iso) => new Date(iso + 'T00:00:00Z');
const dfmt = (opt) => (iso) => new Intl.DateTimeFormat('de-AT', { timeZone: 'UTC', ...opt }).format(utc(iso));
const dateShort = dfmt({ day: 'numeric', month: 'numeric' });
const dateLong = dfmt({ day: 'numeric', month: 'long' });
const monthName = dfmt({ month: 'long', year: 'numeric' });
function ago(iso) {
  const d = C.daysBetween(iso, C.today());
  return d === 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`;
}

// --- Zustand ----------------------------------------------------------
const demo = globalThis.AQUACALC_DEMO || new URLSearchParams(location.search).has('demo');
const store = createStore(demo ? { initial: demoData() } : {});
let view = 'today';
let range = 90;
let syncState = { busy: false, error: '', at: null };
const brand = (p) => (p === 'kh' ? store.settings.khBrand : store.settings.caBrand);

function demoData() {
  const t = C.today();
  const entries = [];
  const add = (type, param, back, value) => {
    const date = C.addDays(t, -back);
    entries.push({ id: `${type}:${param}:${date}`, type, param, date, value, updatedAt: 1 });
  };
  add('d', 'both', 63, 11); add('d', 'both', 28, 12);
  [7.6, 7.5, 7.3, 7.4, 7.2, 7.5, 7.6, 7.5, 7.3].forEach((v, i) => add('m', 'kh', 63 - i * 7.75 | 0, v));
  [424, 420, 416, 412, 415, 421, 424, 420, 412].forEach((v, i) => add('m', 'ca', 63 - i * 7.75 | 0, v));
  add('x', 'kh', 32, 15); add('x', 'ca', 32, 20);
  return { settings: cleanSettings({ updatedAt: 1 }), entries };
}

// --- Ansichten --------------------------------------------------------
const views = {
  today() {
    const s = store.settings;
    const list = store.entries;
    const t = C.today();
    if (!list.length) return welcome();
    const rec = C.recommend(list, s, t);
    const warnings = C.setupWarnings(s);
    return `
      ${warnings.length ? `<div class="note warn wide"><b>Setup prüfen.</b> ${warnings.map(esc).join(' ')}</div>` : ''}
      ${rec ? hero(rec) : heroEmpty(list, t)}
      ${['kh', 'ca'].map((p) => paramCard(p, list, s, t)).join('')}
      ${rec?.mismatch ? mismatchCard(rec.mismatch) : ''}
      ${balanceCard(C.balance(list, t))}`;
  },

  history() {
    const from = range ? C.addDays(C.today(), -range) : '';
    const list = store.entries.filter((e) => e.date >= from);
    const order = { m: 0, x: 1, d: 2 };
    const sorted = list.toSorted((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1
      : order[a.type] - order[b.type] || (a.param > b.param ? -1 : 1)));
    let month = '';
    const log = sorted.map((e) => {
      const m = monthName(e.date);
      const head = m === month ? '' : `<li><h3>${esc(month = m)}</h3></li>`;
      return `${head}<li><button data-act="edit" data-id="${esc(e.id)}"><span class="muted num">${dateShort(e.date)}</span>
        <span class="${e.param}"><i class="key ${e.param}"></i>${entryTitle(e)}</span><b>${entryValue(e)}</b></button></li>`;
    }).join('');
    return `
      <div class="seg wide" role="group" aria-label="Zeitraum">${[[30, '30 Tage'], [90, '90 Tage'], [0, 'Alles']]
    .map(([n, l]) => `<button data-act="range" data-n="${n}" aria-pressed="${range === n}">${l}</button>`).join('')}</div>
      ${['kh', 'ca'].map((p) => `<section class="card ${p}"><div class="row"><h2><i class="key"></i>${PARAMS[p].name} in ${PARAMS[p].unit}</h2>
        <span class="muted small"><i class="dash"></i>Wunsch ${val(p, p === 'kh' ? store.settings.khTarget : store.settings.caTarget)}</span></div>
        <div class="chart" data-chart="${p}"><p class="muted">Keine Messungen in diesem Zeitraum.</p></div></section>`).join('')}
      <section class="card wide"><h2>Logbuch</h2>
        ${log ? `<ul class="log">${log}</ul>` : '<p class="muted">Keine Einträge in diesem Zeitraum.</p>'}</section>`;
  },

  calc() {
    const s = store.settings;
    const last = C.measurements(store.entries, calcParam).at(-1)?.value;
    const target = calcParam === 'kh' ? s.khTarget : s.caTarget;
    return `
      <form class="card stack ${calcParam}" id="calc">
        <h2>Wert anheben</h2>
        ${segment('calcparam', calcParam, [['kh', 'KH'], ['ca', 'Calcium']])}
        <div class="pair">${field('Ist-Wert', 'ist', input(last), PARAMS[calcParam].unit)}${field('Soll-Wert', 'soll', input(target), PARAMS[calcParam].unit)}</div>
        ${field('Wasservolumen', 'vol', input(s.volume), 'Liter netto')}
      </form>
      <section class="card stack" id="calc-out" aria-live="polite"></section>`;
  },

  more() {
    const s = store.settings;
    return `
      <form class="card stack" data-settings>
        <h2>Becken</h2>
        ${field('Volumen', 'volume', input(s.volume), 'Liter netto')}
        <div class="pair">${field('Wunsch-KH', 'khTarget', input(s.khTarget), 'dKH')}${field('Wunsch-Calcium', 'caTarget', input(s.caTarget), 'mg/l')}</div>
        <label class="field"><span>Gemeinsame Dosis richtet sich nach</span><select name="strategy">
          ${[['mean', 'Mittelwert aus KH und Ca'], ['kh', 'KH-Verbrauch'], ['ca', 'Ca-Verbrauch']]
    .map(([v, l]) => `<option value="${v}"${s.strategy === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <p class="error" role="alert"></p>
      </form>
      <form class="card stack" data-settings>
        <h2>Lösungen</h2>
        ${field('KH-Lösung', 'khBrand', s.khBrand, '', 'text')}
        ${field('Bedarf für +1 dKH', 'khFactor', input(s.khFactor), 'ml je 100 Liter')}
        ${field('Ca-Lösung', 'caBrand', s.caBrand, '', 'text')}
        ${field('Bedarf für +10 mg/l Calcium', 'caFactor', input(s.caFactor), 'ml je 100 Liter')}
        <p class="error" role="alert"></p>
      </form>
      ${syncCard()}
      <section class="card stack"><h2>Daten</h2>
        <p class="muted small">Alles liegt in diesem Browser. Ohne Abgleich ist eine Sicherung ab und zu sinnvoll.</p>
        <div class="btns"><button class="btn soft" data-act="backup">Sicherung speichern</button>
        <button class="btn soft" data-act="import">Datei einlesen</button></div>
        <p class="muted small">Einlesen geht mit einer Sicherung oder mit CSV-Dateien der alten App (KH, Ca, Setup).</p>
        <div><button class="btn danger" data-act="reset">Alle Daten auf diesem Gerät löschen</button></div>
      </section>`;
  },
};

function welcome() {
  return `<section class="card stack wide"><h2>Willkommen bei AquaCalc</h2>
    <p>Aus zwei Messungen von KH und Calcium berechnet die App, wie viel dein Becken verbraucht und wie viel du täglich dosieren solltest.</p>
    <div class="btns"><button class="btn" data-act="add" data-type="d">Pumpendosis eintragen</button>
    <button class="btn soft" data-act="takeover">Daten der alten App übernehmen</button></div>
    <p class="muted small">Eingestellt sind ${fmt(store.settings.volume)} Liter und ${esc(store.settings.khBrand)} / ${esc(store.settings.caBrand)}. Das änderst du im Setup.</p></section>`;
}

function heroEmpty(list, t) {
  if (C.doseOn(list, 'kh', t) === null) {
    return `<section class="hero wide"><h2>Pumpendosis fehlt</h2><p>Ohne die laufende Tagesdosis lässt sich kein Verbrauch berechnen.</p>
      <button class="btn" data-act="add" data-type="d">Pumpendosis eintragen</button></section>`;
  }
  return `<section class="hero wide"><h2>Noch keine Empfehlung</h2>
    <p>Dafür braucht es zwei Messungen von KH oder Calcium an verschiedenen Tagen, am besten mit mindestens 3 Tagen Abstand.</p>
    <button class="btn" data-act="add">Messung eintragen</button></section>`;
}

function hero(r) {
  const cur = r.current.kh === r.current.ca ? `${fmt(r.current.kh)} ml` : `KH ${fmt(r.current.kh)} ml, Ca ${fmt(r.current.ca)} ml`;
  const drift = r.have.map((p) => {
    const d = r.drift[p];
    const stable = Math.abs(d) < (p === 'kh' ? 0.005 : 0.05);
    return `<li><span>${PARAMS[p].name} mit dieser Dosis</span><b>${stable ? 'stabil' : `${signed(d, p === 'kh' ? 2 : 1)} ${PARAMS[p].unit} pro Tag`}</b></li>`;
  }).join('');
  return `<section class="hero wide">
    <h2>${r.changed ? 'Empfohlene Tagesdosis' : 'Tagesdosis passt'}</h2>
    <p class="big">${fmt(r.dose, 1, 1)} <small>ml je Lösung</small></p>
    <p>${r.changed ? `Aktuell ${cur} (${signed(r.delta)} ml).` : 'Pumpe läuft bereits mit dieser Dosis.'}
      ${r.changed && r.withinNoise ? ` Der Unterschied liegt innerhalb der Messgenauigkeit von ±${fmt(r.err)} ml.` : ''}
      ${r.have.length === 1 ? ` Beruht vorerst nur auf ${PARAMS[r.have[0]].name}.` : ''}</p>
    <ul>${drift}</ul>
    ${r.changed ? `<button class="btn" data-act="activate" data-dose="${r.dose}">Ab heute mit ${fmt(r.dose, 1, 1)} ml dosieren</button>` : ''}
  </section>`;
}

function paramCard(p, list, s, t) {
  const b = C.boost(list, p, s, t);
  const { name, unit, range: [lo, hi] } = PARAMS[p];
  if (!b) {
    return `<section class="card stack ${p}"><h2><i class="key"></i>${p === 'kh' ? 'Karbonathärte' : 'Calcium'}</h2>
      <p class="muted">Noch nicht gemessen.</p><div><button class="btn soft" data-act="add">Messung eintragen</button></div></section>`;
  }
  const c = C.consumption(list, p, s);
  const pct = (v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
  let action;
  if (b.missing <= 1e-9 || (b.ml === 0 && !b.dayLimitReached)) action = '<p class="ok">Wunschwert erreicht</p>';
  else if (b.dayLimitReached) {
    action = `<div class="note">Für heute reicht es: höchstens +${fmt(b.maxStep)} ${unit} pro Tag. Morgen geht es weiter.</div>`;
  } else {
    action = `<div class="note stack"><p><b>Einmalgabe ${fmt(b.ml)} ml</b> hebt ${name} um ${fmt(b.ml / C.mlPerUnit(p, s), p === 'kh' ? 2 : 0)} ${unit}.
      ${b.limited ? `Mehr als +${fmt(b.maxStep)} ${unit} pro Tag ist zu viel, der Rest verteilt sich auf insgesamt ${b.daysNeeded} Tage.` : ''}</p>
      <p class="small muted">Eine Gabe nur einer Lösung verschiebt das Verhältnis KH zu Ca.</p>
      <div><button class="btn soft" data-act="book" data-param="${p}" data-ml="${b.ml}" style="background:var(--surface)">${fmt(b.ml)} ml als gegeben buchen</button></div></div>`;
  }
  return `<section class="card stack ${p}">
    <div class="row"><h2><i class="key"></i>${p === 'kh' ? 'Karbonathärte' : 'Calcium'}</h2><span class="muted small">${ago(b.last.date)}</span></div>
    <p class="value">${val(p, b.last.value)} <small>${unit}</small></p>
    <div class="syringe" role="img" aria-label="${val(p, b.last.value)} ${unit}, Wunschwert ${val(p, b.target)} ${unit}">
      <div class="barrel"><div class="fill" style="width:${pct(b.last.value)}%"></div></div><div class="marks"></div>
      <div class="goal" style="left:${pct(b.target)}%"></div>
      <div class="ends"><span>${lo}</span><span style="left:${Math.min(80, Math.max(20, pct(b.target)))}%">Wunsch ${val(p, b.target)}</span><span>${hi}</span></div></div>
    ${b.pending > 0 ? `<p class="small muted">Seither ${fmt(b.pending)} ml gegeben, geschätzt jetzt ${fmt(b.now, p === 'kh' ? 2 : 0)} ${unit}.</p>` : ''}
    ${action}
    ${c ? consumptionBlock(p, c) : '<p class="small muted">Der Verbrauch erscheint nach der zweiten Messung.</p>'}
  </section>`;
}

function consumptionBlock(p, c) {
  const { unit } = PARAMS[p];
  return `<p class="row"><span>Verbrauch</span><span><b>${fmt(c.need)} ml/Tag</b> <span class="muted small">±${fmt(c.err)}</span></span></p>
    ${c.negative ? '<div class="note warn"><b>Messung prüfen.</b> Der Wert stieg stärker, als die Zugaben erklären. Verbrauch auf 0 gesetzt.</div>' : ''}
    ${c.days < 3 ? `<div class="note warn"><b>Kurzes Intervall.</b> Nur ${c.days} ${c.days === 1 ? 'Tag' : 'Tage'} zwischen den Messungen, das Ergebnis ist sehr ungenau.</div>` : ''}
    <details data-key="calc-${p}"><summary>Rechenweg</summary><table class="calc">
      <tr><td>${dateLong(c.prev.date)} bis ${dateLong(c.last.date)}</td><td>${c.days} ${c.days === 1 ? 'Tag' : 'Tage'}</td></tr>
      <tr><td>Pumpe</td><td>${fmt(c.pump)} ml</td></tr>
      <tr><td>+ Einzelgaben</td><td>${fmt(c.extra)} ml</td></tr>
      <tr><td>− Änderung ${signed(c.change, 2)} ${unit} × ${fmt(c.mpe, 2)} ml</td><td>${signed(-c.change * c.mpe)} ml</td></tr>
      <tr><td><b>Verbrauch gesamt</b></td><td><b>${fmt(c.total)} ml</b></td></tr></table></details>`;
}

function mismatchCard(m) {
  return `<section class="card stack"><h2>Verbrauch KH und Ca</h2>${m.warn
    ? `<div class="note warn"><b>${PARAMS[m.higher].name}-Verbrauch ist höher,</b> um ${fmt(m.diff)} ml/Tag. Das ist mehr als die Messgenauigkeit (±${fmt(m.noise)}). Mit gleicher Dosis driftet ein Wert langsam weg: Messungen gegenprüfen und beobachten.</div>`
    : `<p class="ok">Passt zusammen, die gleiche Dosis ist stimmig.</p><p class="small muted">Unterschied ${fmt(m.diff)} ml/Tag bei ±${fmt(m.noise)} ml Messgenauigkeit.</p>`}</section>`;
}

function balanceCard(b) {
  if (!b) return '';
  const max = Math.max(b.kh.total, b.ca.total);
  return `<section class="card stack"><div class="row"><h2>Dosierte Mengen</h2><span class="muted small">seit ${dateLong(b.start)}</span></div>
    ${['kh', 'ca'].map((p) => `<div class="${p}"><div class="row small"><span>${esc(brand(p))}</span><span><b>${fmt(b[p].total, 0)} ml</b>${b[p].extra ? ` <span class="muted">davon ${fmt(b[p].extra, 0)} einzeln</span>` : ''}</span></div>
      <div class="bar" style="width:${(b[p].total / max) * 100}%"></div></div>`).join('')}
    ${b.warn ? `<div class="note warn"><b>Ungleich dosiert.</b> Von ${esc(brand(b.less))} kamen ${fmt(Math.abs(b.diff), 0)} ml weniger ins Becken. Auf Dauer droht eine Ionenverschiebung.</div>`
    : '<p class="ok">KH und Ca sind im Gleichgewicht</p>'}</section>`;
}

const entryTitle = (e) => (e.type === 'm' ? `${PARAMS[e.param].name} gemessen` : e.type === 'x' ? `${PARAMS[e.param].name}-Einzelgabe`
  : `Pumpendosis${e.param === 'both' ? '' : ` ${PARAMS[e.param].name}`}`);
const entryValue = (e) => (e.type === 'm' ? `${val(e.param, e.value)} ${PARAMS[e.param].unit}` : e.type === 'x' ? `${fmt(e.value)} ml` : `${fmt(e.value)} ml/Tag`);

function field(label, name, value = '', hint = '', mode = 'decimal') {
  return `<label class="field"><span>${label}${hint ? ` <em>${hint}</em>` : ''}</span>
    <input name="${name}" value="${esc(value)}" inputmode="${mode}" autocomplete="off"${mode === 'text' ? ' maxlength="60"' : ''}></label>`;
}
const segment = (act, active, items) => `<div class="seg" role="group">${items
  .map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${v === active}">${l}</button>`).join('')}</div>`;

// --- Rechner ----------------------------------------------------------
let calcParam = 'kh';
function calcOutput() {
  const f = $('#calc');
  if (!f) return;
  const [ist, soll, vol] = ['ist', 'soll', 'vol'].map((n) => C.parseNumber(f.elements[n].value));
  const p = calcParam;
  const { name, unit, maxStep } = PARAMS[p];
  const out = $('#calc-out');
  if (![ist, soll, vol].every((n) => n > 0)) { out.innerHTML = '<p class="muted">Ist-Wert, Soll-Wert und Volumen eingeben.</p>'; return; }
  if (soll <= ist) { out.innerHTML = `<p class="ok">Keine Zugabe nötig</p><p class="muted small">${name} liegt bereits am oder über dem Soll-Wert.</p>`; return; }
  const ml = (soll - ist) * C.mlPerUnit(p, { ...store.settings, volume: vol });
  const days = Math.ceil((soll - ist) / maxStep - 1e-9);
  out.innerHTML = `<h2>${esc(brand(p))}</h2><p class="value">${fmt(ml)} <small>ml insgesamt</small></p>
    <p>${days === 1 ? 'Kann an einem Tag gegeben werden.' : `Auf <b>${days} Tage</b> verteilen, je ${fmt(ml / days)} ml. So steigt ${name} um höchstens ${fmt(maxStep)} ${unit} pro Tag.`}</p>
    <p class="muted small">Zusätzlich zur laufenden Pumpendosis. Eine Gabe nur einer Lösung verschiebt das Verhältnis KH zu Ca.</p>`;
}

// --- Abgleich ---------------------------------------------------------
function syncCard() {
  const s = store.sync;
  if (s?.url) {
    return `<section class="card stack"><h2>Abgleich mit Google Sheet</h2>
      ${syncState.error ? `<div class="note warn"><b>Abgleich fehlgeschlagen.</b> ${esc(syncState.error)}</div>` : '<p class="ok">Verbunden</p>'}
      <div class="btns"><button class="btn soft" data-act="sync">Jetzt abgleichen</button>
      <button class="btn soft" data-act="takeover">Alte Tabs übernehmen</button>
      <button class="btn soft" data-act="pair">Weiteres Gerät koppeln</button></div>
      <div><button class="btn danger" data-act="disconnect">Verbindung trennen</button></div></section>`;
  }
  return `<section class="card stack"><h2>Abgleich mit Google Sheet</h2>
    <p>Hält mehrere Geräte auf demselben Stand und übernimmt die Daten der alten App. Dafür läuft ein kleines Skript in deinem eigenen Sheet.</p>
    <div><button class="btn soft" data-act="connect">Einrichten</button></div></section>`;
}

let syncTimer;
const queueSync = (ms = 1500) => { clearTimeout(syncTimer); syncTimer = setTimeout(runSync, ms); };
async function runSync() {
  const conf = store.sync;
  if (!conf?.url || demo) return;
  if (syncState.busy) { queueSync(); return; }
  syncState = { ...syncState, busy: true };
  renderSync();
  try {
    const res = await Sync.call(conf, { action: 'sync', ...store.payload() });
    if (store.sync?.url === conf.url) store.merge(res, 'sync');
    syncState = { busy: false, error: '', at: new Date() };
  } catch (err) {
    syncState = { ...syncState, busy: false, error: err.message };
  }
  renderSync();
}
function renderSync() {
  const b = $('#sync');
  b.hidden = !store.sync?.url;
  b.classList.toggle('err', !!syncState.error && !syncState.busy);
  b.textContent = syncState.busy ? 'Gleicht ab …' : syncState.error ? 'Nicht abgeglichen'
    : syncState.at ? `Abgeglichen ${syncState.at.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}` : 'Abgleichen';
}

// --- Darstellung ------------------------------------------------------
function render() {
  // Offene Eingaben nicht durch einen Abgleich im Hintergrund verwerfen
  if (main.contains(document.activeElement) && document.activeElement.matches('input,select')) return;
  const open = [...main.querySelectorAll('details[open]')].map((d) => d.dataset.key);
  main.innerHTML = views[view]();
  main.querySelectorAll('details').forEach((d) => { d.open = open.includes(d.dataset.key); });
  document.querySelectorAll('.nav [data-view]').forEach((b) => (b.dataset.view === view
    ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('#title').textContent = { today: demo ? 'AquaCalc Demo' : 'AquaCalc', history: 'Verlauf', calc: 'Rechner', more: 'Setup' }[view];
  renderSync();
  if (view === 'history') drawCharts();
  if (view === 'calc') calcOutput();
}
function drawCharts() {
  const from = range ? C.addDays(C.today(), -range) : '';
  for (const p of ['kh', 'ca']) {
    const points = C.measurements(store.entries, p).filter((e) => e.date >= from);
    if (!points.length) continue;
    lineChart($(`[data-chart=${p}]`), {
      points, target: p === 'kh' ? store.settings.khTarget : store.settings.caTarget, minSpan: p === 'kh' ? 1 : 30,
      color: `var(--${p})`, label: `${PARAMS[p].name} in ${PARAMS[p].unit}`, fmt: (n) => val(p, n), fmtDate: dateShort,
    });
  }
}
function go(v) {
  document.activeElement?.blur?.();
  view = v; render(); scrollTo(0, 0);
}

let toastTimer;
function hideToast() {
  const t = $('#toast');
  if (!t.hidden) t.hidePopover?.();
  t.hidden = true;
}
function toast(msg, undo) {
  const t = $('#toast');
  t.textContent = msg;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Rückgängig';
    b.onclick = () => { hideToast(); undo(); };
    t.append(b);
  } else t.append(' ');
  hideToast();
  t.hidden = false;
  t.showPopover?.(); // legt die Meldung über ein offenes Eingabeblatt
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? 7000 : 4000);
}

/** Speichert und bietet Rückgängig an. */
function change(list, removeIds, msg) {
  const before = new Map(store.entries.map((e) => [e.id, e]));
  try { store.save(list, removeIds); } catch { toast('Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.'); return false; }
  const after = new Map(store.entries.map((e) => [e.id, e]));
  const restore = [...before.values()].filter((e) => after.get(e.id) !== e);
  const added = [...after.keys()].filter((id) => !before.has(id));
  toast(msg, () => store.save(restore, added));
  return true;
}

// --- Eingabeblatt -----------------------------------------------------
function openSheet(title, body, submit) {
  sheet.innerHTML = `<form method="dialog" novalidate><div class="row"><h2 id="sheet-title">${title}</h2>
    <button type="button" class="close" data-act="close" aria-label="Schließen">✕</button></div>${body}
    <p class="error" role="alert"></p></form>`;
  const form = $('form', sheet);
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const err = submit?.(form);
    if (err) $('.error', form).textContent = err;
    else sheet.close();
  };
  if (!sheet.open) sheet.showModal();
}
const stepper = (label, name, value, step, hint) => `<div class="field"><label for="f-${name}">${label} <em>${hint}</em></label>
  <div class="step"><button type="button" data-act="step" data-n="${-step}" aria-label="weniger">−</button>
  <input id="f-${name}" name="${name}" value="${esc(value)}" inputmode="decimal" autocomplete="off">
  <button type="button" data-act="step" data-n="${step}" aria-label="mehr">+</button></div></div>`;
const dateField = (d) => `<label class="field"><span>Datum</span><input type="date" name="date" value="${d}" max="${C.today()}"></label>`;
const saveBtn = '<button class="btn">Speichern</button>';

function readDate(f) {
  const d = f.elements.date.value;
  return C.isIsoDate(d) && d <= C.today() ? d : null;
}
const LIMITS = { kh: [3, 20], ca: [200, 700] };
/** Tippfehler wie 75 statt 7,5 abfangen: beim ersten Mal nachfragen, beim zweiten speichern. */
function implausible(f, p, v) {
  if (v >= LIMITS[p][0] && v <= LIMITS[p][1]) return '';
  const key = `${p}${v}`;
  if (f.dataset.confirmed === key) return '';
  f.dataset.confirmed = key;
  return `${PARAMS[p].name} ${fmt(v, 2)} ${PARAMS[p].unit} ist ungewöhnlich. Zum Speichern noch einmal tippen.`;
}

let addState = { type: 'm', param: 'kh' };
function openAdd(type = 'm') {
  addState.type = type;
  drawAdd(C.today());
}
function drawAdd(date) {
  const { type, param } = addState;
  const list = store.entries;
  const last = (p) => input(C.measurements(list, p).at(-1)?.value);
  const seg = segment('addtype', type, [['m', 'Messung'], ['x', 'Einzelgabe'], ['d', 'Pumpe']]);
  const body = {
    m: () => `${seg}${dateField(date)}
      ${stepper('KH', 'kh', '', 0.1, `dKH${last('kh') ? `, zuletzt ${last('kh')}` : ''}`)}
      ${stepper('Calcium', 'ca', '', 5, `mg/l${last('ca') ? `, zuletzt ${last('ca')}` : ''}`)}
      <p class="muted small">Was du nicht gemessen hast, bleibt leer. Ein zweiter Wert am selben Tag ersetzt den ersten.</p>${saveBtn}`,
    x: () => `${seg}${dateField(date)}${segment('addparam', param, [['kh', 'KH-Lösung'], ['ca', 'Ca-Lösung']])}
      ${stepper('Menge', 'ml', '', 5, 'ml')}<p class="muted small" id="effect">Zählt als nach der Messung des Tages gegeben.</p>${saveBtn}`,
    d: () => `${seg}${dateField(date)}
      ${stepper('Pumpendosis je Lösung', 'ml', input(C.doseOn(list, 'kh', date) ?? undefined), 0.5, 'ml/Tag')}
      <p class="muted small">Gilt ab diesem Tag für KH und Ca gemeinsam.</p>${saveBtn}`,
  }[type]();
  openSheet('Eintragen', body, (f) => {
    const d = readDate(f);
    if (!d) return 'Bitte ein gültiges Datum bis heute wählen.';
    if (type === 'm') {
      const items = [];
      for (const p of ['kh', 'ca']) {
        const raw = f.elements[p].value.trim();
        if (!raw) continue;
        const value = C.parseNumber(raw);
        if (!(value > 0)) return `Der ${PARAMS[p].name}-Wert ist keine gültige Zahl.`;
        const odd = implausible(f, p, value);
        if (odd) return odd;
        items.push({ type: 'm', param: p, date: d, value });
      }
      if (!items.length) return 'Bitte mindestens einen Messwert eingeben.';
      return change(items, [], 'Messung gespeichert') ? '' : 'Nicht gespeichert.';
    }
    const value = C.parseNumber(f.elements.ml.value);
    if (!(type === 'd' ? value >= 0 : value > 0)) return 'Bitte eine gültige Menge eingeben.';
    return change(type === 'd' ? C.newDose(list, d, value) : [{ type, param, date: d, value }], [], type === 'd' ? 'Pumpendosis gespeichert' : 'Einzelgabe gespeichert') ? '' : 'Nicht gespeichert.';
  });
}

function openEdit(id) {
  const e = store.entries.find((x) => x.id === id);
  if (!e) return;
  const unit = e.type === 'm' ? PARAMS[e.param].unit : e.type === 'x' ? 'ml' : 'ml/Tag';
  const step = e.type === 'm' ? PARAMS[e.param].step : e.type === 'x' ? 5 : 0.5;
  openSheet(entryTitle(e), `${dateField(e.date)}${stepper('Wert', 'value', input(e.value), step, unit)}${saveBtn}
    <button type="button" class="btn danger" data-act="delete" data-id="${esc(id)}">Eintrag löschen</button>`, (f) => {
    const date = readDate(f);
    if (!date) return 'Bitte ein gültiges Datum bis heute wählen.';
    const value = C.parseNumber(f.elements.value.value);
    if (!(e.type === 'd' ? value >= 0 : value > 0)) return 'Bitte eine gültige Zahl eingeben.';
    const odd = e.type === 'm' && implausible(f, e.param, value);
    if (odd) return odd;
    const next = { type: e.type, param: e.param, date, value };
    if (e.type === 'x' || date === e.date) next.id = id;
    return change([next], next.id ? [] : [id], 'Änderung gespeichert') ? '' : 'Nicht gespeichert.';
  });
}

function openConnect() {
  const key = store.sync?.key ?? Sync.newKey();
  if (!store.sync) store.setSync({ url: '', key });
  openSheet('Google Sheet verbinden', `<ol class="steps">
      <li>Dein bisheriges Sheet am Computer öffnen, dann <b>Erweiterungen → Apps Script</b>.</li>
      <li>Den vorhandenen Code durch dieses Skript ersetzen und speichern.<br>
        <button type="button" class="btn soft" data-act="copyscript" style="margin-top:8px">Skript kopieren</button></li>
      <li><b>Bereitstellen → Neue Bereitstellung → Web-App</b>. Ausführen als <b>Ich</b>, Zugriff <b>Jeder</b>.</li>
      <li>Google-Zugriff bestätigen und die Web-App-URL hier einfügen.</li></ol>
    <p class="muted small">Das Skript enthält einen geheimen Schlüssel. Ohne ihn kommt niemand an die Daten, auch wenn die Adresse bekannt ist.</p>
    ${field('Web-App-URL oder Kopplungscode', 'url', '', '', 'url')}<button class="btn">Verbinden</button>`, (f) => {
    const text = f.elements.url.value.trim();
    const conf = Sync.readPairingCode(text) ?? (Sync.isScriptUrl(text) ? { url: text, key } : null);
    if (!conf) return 'Die Adresse muss mit https://script.google.com/ beginnen und auf /exec enden.';
    connect(conf, f);
    return 'Verbindung wird geprüft …';
  });
}
async function connect(conf, form) {
  try {
    const legacy = await Sync.call(conf, { action: 'legacy' });
    store.setSync(conf);
    if (sheet.contains(form)) sheet.close();
    await runSync();
    render();
    const hasOld = legacy.kh?.length > 1 || legacy.ca?.length > 1;
    if (!store.entries.length && hasOld) takeOver(legacy);
    else toast('Verbunden');
  } catch (err) {
    if (sheet.contains(form)) $('.error', form).textContent = err.message;
    else toast(err.message);
  }
}

// --- Übernahme alter Daten, Sicherung ----------------------------------
function takeOver(tables) {
  const r = convertLegacy(tables, C.today());
  if (!r.entries.length && !r.settings) { toast('Keine alten Daten gefunden.'); return; }
  try {
    const n = store.merge({ entries: r.entries });
    // Eigene Einstellungen nicht überschreiben
    const useSettings = r.settings && store.settings.updatedAt === 0;
    if (useSettings) store.saveSettings(r.settings);
    go('today');
    openSheet('Daten übernommen', `<p><b>${n}</b> ${n === 1 ? 'Eintrag' : 'Einträge'} neu im Logbuch.</p>
      ${useSettings ? '<p>Die Einstellungen wurden mit übernommen.</p>' : ''}
      ${r.settings && !useSettings ? '<p>Deine Einstellungen in der App sind geblieben, wie sie waren.</p>' : ''}
      ${r.skipped ? `<div class="note warn"><b>${r.skipped} Zeilen ohne gültiges Datum</b> wurden ausgelassen.</div>` : ''}
      ${r.doseConflict ? `<div class="note warn"><b>Pumpendosis prüfen.</b> Im alten Setup standen KH ${fmt(r.doseConflict[0])} und Ca ${fmt(r.doseConflict[1])} ml. Übernommen wurde der KH-Wert.</div>` : ''}
      <button class="btn">Fertig</button>`);
  } catch { toast('Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.'); }
}
async function startTakeover() {
  if (store.sync?.url) {
    toast('Alte Tabs werden gelesen …');
    try { takeOver(await Sync.call(store.sync, { action: 'legacy' })); } catch (err) { toast(err.message); }
    return;
  }
  openSheet('Alte Daten übernehmen', `<p><b>Mit Google Sheet verbinden.</b> Einmal einrichten, danach gleicht sich alles automatisch ab.</p>
    <button type="button" class="btn" data-act="connect">Verbinden</button>
    <p><b>Oder CSV-Dateien einlesen.</b> In der alten App unter „Diagnose &amp; Backup“ KH und Ca herunterladen, dann beide zusammen auswählen.</p>
    <button type="button" class="btn soft" data-act="import">CSV auswählen</button>`);
}
function pickFiles() {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = true; i.accept = '.json,.csv,application/json,text/csv';
  i.onchange = async () => {
    const tables = {};
    const unknown = [];
    let merged = null;
    for (const f of i.files) {
      const text = await f.text();
      if (text.trimStart().startsWith('{')) {
        try {
          const d = JSON.parse(text);
          if (d.app !== 'aquacalc' || !Array.isArray(d.entries)) throw 0;
          merged = (merged ?? 0) + store.merge(d);
        } catch { unknown.push(f.name); }
      } else {
        const rows = parseCsv(text);
        const kind = detectTable(rows, f.name);
        if (kind) tables[kind] = rows; else unknown.push(f.name);
      }
    }
    if (sheet.open) sheet.close();
    if (Object.keys(tables).length) takeOver(tables);
    else if (merged !== null) { go('today'); toast(`Sicherung eingelesen, ${merged} Einträge geändert.`); }
    if (unknown.length) toast(`Nicht erkannt: ${unknown.join(', ')}`);
  };
  i.click();
}
function downloadBackup() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([store.backup()], { type: 'application/json' }));
  a.download = `aquacalc-${C.today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch {
    openSheet('Zum Kopieren', `<textarea rows="10" readonly aria-label="Text">${esc(text)}</textarea><button class="btn">Fertig</button>`);
    $('textarea', sheet).select();
  }
}

// --- Ereignisse -------------------------------------------------------
const actions = {
  add: (d) => openAdd(d.type),
  addtype: (d) => { const date = readDate($('form', sheet)) ?? C.today(); addState.type = d.v; drawAdd(date); },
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
    i.value = input(Math.max(0, Number(((Number.isNaN(cur) ? start : cur) + n).toFixed(2))));
    effect();
  },
  edit: (d) => openEdit(d.id),
  delete: (d) => { sheet.close(); change([], [d.id], 'Eintrag gelöscht'); },
  close: () => sheet.close(),
  range: (d) => { range = Number(d.n); render(); },
  calcparam: (d) => { calcParam = d.v; render(); },
  activate: (d) => change(C.newDose(store.entries, C.today(), Number(d.dose)), [], `Dosis ${fmt(Number(d.dose))} ml gilt ab heute. Pumpe umstellen!`),
  book: (d) => change([{ type: 'x', param: d.param, date: C.today(), value: Number(d.ml) }], [], `${fmt(Number(d.ml))} ml gebucht`),
  sync: () => runSync().then(render),
  connect: openConnect,
  copyscript: () => copy(syncScript(store.sync.key), 'Skript kopiert'),
  pair: () => copy(Sync.pairingCode(store.sync), 'Kopplungscode kopiert. Am anderen Gerät unter Setup → Einrichten einfügen.'),
  disconnect: () => openSheet('Verbindung trennen?', '<p>Die Daten bleiben auf diesem Gerät und im Sheet erhalten.</p><button class="btn">Trennen</button>', () => { store.setSync(null); syncState = { busy: false, error: '', at: null }; }),
  takeover: startTakeover,
  import: pickFiles,
  backup: downloadBackup,
  reset: () => openSheet('Alles löschen?', `<p>Einträge, Einstellungen und Verbindung werden von diesem Gerät entfernt. Das lässt sich nicht rückgängig machen.${store.sync?.url ? ' Das Google Sheet bleibt unverändert.' : ''}</p>
    <button type="button" class="btn soft" data-act="backup">Vorher sichern</button><button class="btn danger">Endgültig löschen</button>`, () => { store.reset(); go('today'); }),
};
function effect() {
  const out = $('#effect', sheet);
  if (!out) return;
  const p = addState.param;
  const ml = C.parseNumber($('form', sheet).elements.ml.value);
  out.textContent = ml > 0 ? `Hebt ${PARAMS[p].name} um etwa ${fmt(ml / C.mlPerUnit(p, store.settings), p === 'kh' ? 2 : 1)} ${PARAMS[p].unit}. Zählt als nach der Messung des Tages gegeben.`
    : 'Zählt als nach der Messung des Tages gegeben.';
}

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act],[data-view]');
  if (!b) { if (ev.target === sheet) sheet.close(); return; }
  if (b.dataset.view) go(b.dataset.view); else actions[b.dataset.act](b.dataset, b);
});
document.addEventListener('input', (ev) => {
  if (ev.target.closest('#calc')) calcOutput();
  if (ev.target.closest('#sheet')) effect();
});
document.addEventListener('submit', (ev) => ev.preventDefault());
main.addEventListener('change', (ev) => {
  const f = ev.target.closest('[data-settings]');
  if (!f) return;
  const { name, value } = ev.target;
  const text = ['strategy', 'khBrand', 'caBrand'].includes(name);
  const v = text ? value.trim() : C.parseNumber(value);
  const err = $('.error', f);
  if (text ? !v : !(v > 0)) { err.textContent = 'Bitte einen gültigen Wert eingeben. Der alte Wert gilt weiter.'; return; }
  err.textContent = '';
  try { store.saveSettings({ [name]: v }); toast('Gespeichert'); } catch { toast('Speichern fehlgeschlagen.'); }
});

store.subscribe((source) => {
  // Im Setup nicht neu zeichnen, solange dort getippt wird
  if (!(view === 'more' && source === 'local')) render();
  if (source === 'local') queueSync();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (!sheet.open) render(); queueSync(100); }
});
addEventListener('online', () => queueSync(100));
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; if (view === 'history') drawCharts(); } });

render();
if (store.broken) toast('Die gespeicherten Daten waren unlesbar und wurden beiseitegelegt.');
if (!demo) {
  navigator.storage?.persist?.();
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  queueSync(100);
}
