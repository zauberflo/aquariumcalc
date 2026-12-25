// Verlaufsdiagramm: eine Linie, Wunschwert als Referenz, Ablesen per Finger, Maus oder Pfeiltasten.
import { daysBetween } from './calc.js';
import { t } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs, text) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
};

function ticks(lo, hi) {
  const raw = (hi - lo) / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(v + 0); // + 0 macht aus −0 eine 0
  return out;
}

export function lineChart(box, { points, target, band, minSpan, color, label, fmt, fmtDate }) {
  const W = Math.max(260, box.clientWidth);
  const H = 190;
  const L = 38; const R = 14; const T = 22; const B = 26;
  const vals = [...points.map((p) => p.value), ...(target === undefined ? band : [target])]; // mit Wunschwert bestimmt nicht der Bereich die Achse
  let lo = Math.min(...vals); let hi = Math.max(...vals);
  const pad = Math.max((hi - lo) * 0.15, (minSpan - (hi - lo)) / 2);
  lo = Math.max(0, lo - pad); hi += pad;
  const span = daysBetween(points[0].date, points.at(-1).date) || 1;
  const x = (d) => L + (points.length === 1 ? 0.5 : daysBetween(points[0].date, d) / span) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, tabindex: 0, role: 'img',
    'aria-label': t`${label}: ${points.length} Messungen, zuletzt ${fmt(points.at(-1).value)}. Pfeiltasten zum Ablesen, Liste im Logbuch.` });
  const [bLo, bHi] = (band ?? [0, 0]).map((v) => Math.min(hi, Math.max(lo, v)));
  if (bHi > bLo) svg.append(el('rect', { x: L, width: W - L - R, y: y(bHi), height: y(bLo) - y(bHi), class: 'band' }));
  for (const t of ticks(lo, hi)) {
    svg.append(el('line', { x1: L, x2: W - R, y1: y(t), y2: y(t), class: 'grid' }),
      el('text', { x: L - 6, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, fmt(t)));
  }
  svg.append(el('text', { x: x(points[0].date), y: H - 6, class: 'tick', 'text-anchor': points.length === 1 ? 'middle' : 'start' }, fmtDate(points[0].date)));
  if (points.length > 1) svg.append(el('text', { x: W - R, y: H - 6, class: 'tick', 'text-anchor': 'end' }, fmtDate(points.at(-1).date)));
  if (target !== undefined) svg.append(el('line', { x1: L, x2: W - R, y1: y(target), y2: y(target), class: 'target' }));

  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  svg.append(el('path', { d: path, class: 'line', stroke: color }));
  if (points.length <= 24) for (const p of points) svg.append(el('circle', { cx: x(p.date), cy: y(p.value), r: 4, fill: color, class: 'dot' }));

  const cross = el('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' });
  const mark = el('circle', { r: 6, fill: color, class: 'dot', visibility: 'hidden' });
  svg.append(cross, mark);
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.hidden = true;
  const strong = document.createElement('b');
  const small = document.createElement('span');
  tip.append(strong, small);

  let active = -1;
  const show = (i) => {
    active = i;
    const p = points[i]; const px = x(p.date);
    for (const [k, v] of [['x1', px], ['x2', px], ['visibility', 'visible']]) cross.setAttribute(k, v);
    for (const [k, v] of [['cx', px], ['cy', y(p.value)], ['visibility', 'visible']]) mark.setAttribute(k, v);
    strong.textContent = `${fmt(p.value)} ${label.split(' in ')[1] ?? ''}`; small.textContent = fmtDate(p.date);
    tip.hidden = false;
    tip.style.left = `${Math.min(W - tip.offsetWidth, Math.max(0, px - tip.offsetWidth / 2))}px`;
  };
  const hide = () => { tip.hidden = true; active = -1; cross.setAttribute('visibility', 'hidden'); mark.setAttribute('visibility', 'hidden'); };
  const move = (ev) => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p.date) - px) < Math.abs(x(points[best].date) - px)) best = i; });
    show(best);
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (ev) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (!d) return;
    ev.preventDefault();
    show(active < 0 ? points.length - 1 : Math.min(points.length - 1, Math.max(0, active + d)));
  });
  box.replaceChildren(svg, tip);
}
