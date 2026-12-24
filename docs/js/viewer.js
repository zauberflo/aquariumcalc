// Fotos in voller Größe: zoomen, blättern und zwei Aufnahmen vergleichen.
import { daysBetween } from './calc.js';
import { lang, locale, t } from './i18n.js';

/** Abstand zweier Tage in Worten, z. B. „5 Monate“. */
export function span(a, b) {
  const days = Math.abs(daysBetween(a, b));
  if (days === 0) return t`am selben Tag`;
  if (days === 1) return t`1 Tag`;
  if (days < 60) return t`${days} Tage`;
  const months = Math.round(days / 30.44);
  if (months < 24) return t`${months} Monate`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `${t`${years} Jahre`}${rest ? ` ${t`und ${rest} ${rest === 1 ? t`Monat` : t`Monate`}`}` : ''}`;
}

/** Erste und letzte Aufnahme einer Reihe (neueste zuerst), wenn sie an verschiedenen Tagen entstanden. */
export function growthPair(series) {
  const first = series.at(-1);
  return first && first.date !== series[0].date ? [first, series[0]] : null;
}

const shortDate = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const MAX_ZOOM = 8;
export const home = () => ({ x: 0, y: 0, s: 1 });

/**
 * Zoomt um den Punkt (px, py). Alle Maße sind Anteile der Bildfläche, gemessen von ihrer Mitte.
 * So bleibt ein Ausschnitt gleich, auch wenn die Fläche größer oder kleiner wird.
 */
export function zoomAt(t, factor, px, py) {
  const s = Math.min(MAX_ZOOM, Math.max(1, t.s * factor));
  const f = s / t.s;
  return { s, x: px - (px - t.x) * f, y: py - (py - t.y) * f };
}
/** Hält das Bild in der Fläche. free = zusätzlicher Spielraum, um zwei Bilder zur Deckung zu bringen. */
export function limit(t, free = 0) {
  const max = (t.s - 1) / 2 + free;
  const clip = (v) => Math.min(max, Math.max(-max, v)) || 0;
  return { s: t.s, x: clip(t.x), y: clip(t.y) };
}

/**
 * photos: Fotospeicher · title(photo): Überschrift · date(iso): Datum in Worten · esc: HTML maskieren
 * onEdit(id): Datum, Kommentar oder Zuordnung ändern
 */
export function createViewer({ photos, title, date, esc, onEdit }) {
  const box = document.createElement('dialog');
  box.className = 'viewer';
  box.setAttribute('aria-label', t`Foto`);
  document.body.append(box);
  const $ = (sel) => box.querySelector(sel);

  let series = []; // neueste zuerst, wie im Fotospeicher
  let shown = 0;
  let pair = null; // [früher, später] beim Vergleichen
  let mode = 'side';
  let views = [home(), home()];

  // Beim Blättern durch alle Fotos: verglichen wird nur dasselbe Tier oder das Becken
  const sameOwner = (p) => series.filter((x) => x.owner === p.owner);
  const paint = () => box.querySelectorAll('img[data-slot]').forEach((img) => {
    const t = views[img.dataset.slot];
    img.style.transform = `translate(${t.x * 100}%, ${t.y * 100}%) scale(${t.s})`;
  });
  const picture = (p, slot) => `<img data-slot="${slot}" data-id="${esc(p.id)}" draggable="false" alt="${t`Foto vom ${date(p.date)}`}${p.text ? `: ${esc(p.text)}` : ''}">`;
  const load = () => box.querySelectorAll('img[data-id]').forEach(async (img) => {
    try {
      const url = await photos.url(img.dataset.id);
      if (url) img.src = url; else throw 0;
    } catch { img.closest('.pane')?.setAttribute('data-error', t`Das Foto ließ sich nicht laden.`); }
  });
  const head = (p) => `<header><h2>${esc(title(p))}</h2><button type="button" data-v="close" aria-label="${t`Schließen`}">✕</button></header>`;

  function drawOne() {
    const p = series[shown];
    box.innerHTML = `${head(p)}<div class="pane" data-pane="0">${picture(p, 0)}</div>
      <footer><p><b>${date(p.date)}</b>${p.text ? `<br>${esc(p.text)}` : ''}</p>
      <div class="bar-btns">
        <button type="button" data-v="older" aria-label="${t`Älteres Foto`}" ${shown < series.length - 1 ? '' : 'disabled'}>‹</button>
        ${sameOwner(p).length > 1 ? `<button type="button" data-v="compare">${t`Vergleichen`}</button>` : ''}
        <button type="button" data-v="edit">${t`Bearbeiten`}</button>
        <button type="button" data-v="newer" aria-label="${t`Neueres Foto`}" ${shown > 0 ? '' : 'disabled'}>›</button>
      </div></footer>`;
    load(); paint();
  }

  const choose = (slot) => `<label><span>${slot ? t`Später` : t`Früher`}</span><select data-pick="${slot}">${series.map((p, i) =>
    `<option value="${i}" ${series[i] === pair[slot] ? 'selected' : ''}>${lang === 'de' ? p.date.split('-').map(Number).reverse().join('.') : shortDate.format(new Date(p.date))}${p.text ? `, ${esc(p.text.slice(0, 24))}` : ''}</option>`).join('')}</select></label>`;
  function drawPair() {
    const [a, b] = pair;
    const gap = span(a.date, b.date);
    box.innerHTML = `${head(b)}
      <div class="panes ${mode}">${mode === 'side'
    ? `<div class="pane" data-pane="0">${picture(a, 0)}</div><div class="pane" data-pane="1">${picture(b, 1)}</div>`
    : `<div class="pane" data-pane="wipe">${picture(a, 0)}<div class="over">${picture(b, 1)}</div><i class="edge"></i></div>`}</div>
      <footer>${mode === 'wipe' ? `<input type="range" min="0" max="100" value="50" data-wipe aria-label="${t`Grenze zwischen früher und später`}">` : ''}
      <p>${a.date === b.date ? t`Beide Fotos sind vom selben Tag.` : t`Dazwischen: <b>${gap}</b>.`} ${mode === 'side' ? t`Ziehe beide Bilder auf denselben Ausschnitt.` : t`Links früher, rechts später.`}</p>
      <div class="picks">${choose(0)}${choose(1)}</div>
      <div class="bar-btns"><button type="button" data-v="side" aria-pressed="${mode === 'side'}">${t`Nebeneinander`}</button>
        <button type="button" data-v="wipe" aria-pressed="${mode === 'wipe'}">${t`Schieber`}</button>
        <button type="button" data-v="single">${t`Einzeln`}</button></div></footer>`;
    load(); paint(); wipe(50);
  }
  function wipe(percent) {
    const over = $('.over');
    if (!over) return;
    over.style.clipPath = `inset(0 0 0 ${percent}%)`;
    $('.edge').style.left = `${percent}%`;
    $('[data-wipe]').value = percent;
  }
  const draw = () => (pair ? drawPair() : drawOne());
  const step = (n) => {
    if (pair || !series[shown + n]) return;
    shown += n; views[0] = home(); draw();
  };
  function compare(a, b) {
    pair = a.date <= b.date ? [a, b] : [b, a];
    views = [home(), home()]; mode = 'side';
    draw();
  }

  const actions = {
    close: () => box.close(),
    older: () => step(1),
    newer: () => step(-1),
    edit: () => { const { id } = series[shown]; box.close(); onEdit(id); },
    // Vom neuesten Foto aus mit dem ältesten vergleichen, sonst mit dem neuesten
    compare: () => {
      const p = series[shown];
      series = sameOwner(p);
      compare(p, p === series[0] ? series.at(-1) : series[0]);
    },
    side: () => { mode = 'side'; draw(); },
    wipe: () => { mode = 'wipe'; draw(); },
    single: () => { shown = series.indexOf(pair[1]); pair = null; views = [home(), home()]; draw(); },
  };
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-v]');
    if (!b) return;
    const name = b.dataset.v;
    actions[name]();
    if (box.open) $(`[data-v=${name}]:not([disabled])`)?.focus(); // nach dem Neuzeichnen
  });
  box.addEventListener('change', (ev) => {
    const slot = ev.target.dataset.pick;
    if (slot === undefined) return;
    pair[slot] = series[ev.target.value];
    views[slot] = home();
    if (pair[0].date > pair[1].date) { pair.reverse(); views.reverse(); }
    draw();
  });
  box.addEventListener('input', (ev) => { if ('wipe' in ev.target.dataset) wipe(Number(ev.target.value)); });
  box.addEventListener('keydown', (ev) => {
    if (ev.target.matches('input, select') || pair) return;
    if (ev.key === 'ArrowLeft') step(1);
    if (ev.key === 'ArrowRight') step(-1);
  });
  box.addEventListener('close', () => { box.innerHTML = ''; pair = null; });

  // --- Gesten: ein Finger schiebt, zwei Finger zoomen, Doppeltipp vergrößert ---
  const fingers = new Map();
  let swipe = null;
  let tap = null;
  const local = (pane, x, y) => {
    const r = pane.getBoundingClientRect();
    return [(x - r.left) / r.width - 0.5, (y - r.top) / r.height - 0.5];
  };
  const set = (slot, t) => { views[slot] = limit(t, pair ? 0.5 : 0); paint(); };
  const center = () => { const l = [...fingers.values()]; return [l.reduce((s, f) => s + f.x, 0) / l.length, l.reduce((s, f) => s + f.y, 0) / l.length]; };
  const spread = () => { const [a, b] = [...fingers.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };

  box.addEventListener('pointerdown', (ev) => {
    const pane = ev.target.closest('.pane');
    if (!pane || (ev.pointerType === 'mouse' && ev.button)) return;
    const first = [...fingers.values()][0];
    if (first && first.pane !== pane) return;
    pane.setPointerCapture(ev.pointerId);
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, pane });
    swipe = fingers.size === 1 ? { x: ev.clientX, y: ev.clientY, moved: false } : null;
    if (pane.dataset.pane === 'wipe') wipe(Math.round(Math.min(100, Math.max(0, (local(pane, ev.clientX, 0)[0] + 0.5) * 100))));
  });
  box.addEventListener('pointermove', (ev) => {
    const f = fingers.get(ev.pointerId);
    if (!f) return;
    const { pane } = f;
    if (pane.dataset.pane === 'wipe') { wipe(Math.round(Math.min(100, Math.max(0, (local(pane, ev.clientX, 0)[0] + 0.5) * 100)))); return; }
    const slot = pane.dataset.pane;
    const [ox, oy] = local(pane, ...center());
    const before = spread();
    f.x = ev.clientX; f.y = ev.clientY;
    if (swipe && Math.hypot(f.x - swipe.x, f.y - swipe.y) > 8) swipe.moved = true;
    const [nx, ny] = local(pane, ...center());
    let t = { ...views[slot], x: views[slot].x + nx - ox, y: views[slot].y + ny - oy };
    if (before > 0) t = zoomAt(t, spread() / before, nx, ny);
    set(slot, t);
  });
  const up = (ev) => {
    const f = fingers.get(ev.pointerId);
    if (!f) return;
    fingers.delete(ev.pointerId);
    if (ev.type === 'pointercancel' || !swipe || f.pane.dataset.pane === 'wipe') { swipe = null; return; }
    const dx = ev.clientX - swipe.x;
    const dy = ev.clientY - swipe.y;
    const { moved } = swipe;
    swipe = null;
    const slot = f.pane.dataset.pane;
    if (moved) {
      tap = null;
      if (!pair && views[0].s === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx > 0 ? 1 : -1);
      return;
    }
    if (tap && tap.pane === f.pane && ev.timeStamp - tap.at < 320) {
      tap = null;
      set(slot, views[slot].s > 1 ? home() : zoomAt(views[slot], 3, ...local(f.pane, ev.clientX, ev.clientY)));
    } else tap = { pane: f.pane, at: ev.timeStamp };
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', (ev) => {
    const pane = ev.target.closest('.pane');
    if (!pane || pane.dataset.pane === 'wipe') return;
    ev.preventDefault();
    const slot = pane.dataset.pane;
    set(slot, zoomAt(views[slot], Math.exp(-ev.deltaY / 300), ...local(pane, ev.clientX, ev.clientY)));
  }, { passive: false });

  const show = () => { fingers.clear(); views = [home(), home()]; draw(); if (!box.open) box.showModal(); };
  return {
    /** list: Reihe, in der geblättert wird, neueste zuerst. */
    open(list, id) {
      const i = list.findIndex((p) => p.id === id);
      if (i < 0) return;
      series = list; shown = i; pair = null; show();
    },
    compare(list) {
      if (list.length < 2) return;
      series = list; pair = [list.at(-1), list[0]]; mode = 'side'; show();
    },
  };
}
