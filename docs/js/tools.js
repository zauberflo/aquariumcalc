// Rechner-Seite: Formular und Ergebnis je Rechner. Speichert nichts.
import * as C from './calc.js';
import * as R from './reef.js';

export const TOOLS = [['raise', 'Anheben'], ['salt', 'Salz'], ['nutrient', 'Nährstoffe'], ['units', 'Einheiten']];

/** ui: { field, segment, fmt, input, esc } aus app.js; ctx: { settings, last(param) } */
export function createTools(ui, ctx) {
  const { field, segment, fmt, input, esc } = ui;
  const st = { tool: 'raise', raise: 'kh', salt: 'change', nutrient: 'no3', units: 'psu' };
  const digits = (p) => R.info(p).digits;
  const show = (p, n) => fmt(n, p === 'kh' ? 2 : digits(p));
  const grams = (g) => (g >= 1000 ? `${fmt(g / 1000, 2)} <small>kg</small>` : `${fmt(g, g < 10 ? 2 : 0)} <small>g</small>`);
  const select = (label, name, items) => `<label class="field"><span>${label}</span><select name="${name}">${items
    .map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>`;
  const goalOf = (p) => {
    const s = ctx.settings();
    if (p === 'kh') return s.khTarget;
    if (p === 'ca') return s.caTarget;
    const [lo, hi] = R.rangeOf(p, s);
    return Number(((lo + hi) / 2).toFixed(digits(p)));
  };
  const istSoll = (p) => `<div class="pair">${field('Ist-Wert', 'ist', plain(ctx.last(p)), R.info(p).unit)}${field('Soll-Wert', 'soll', plain(goalOf(p)), R.info(p).unit)}</div>`;
  const plain = (n) => (n === undefined ? '' : fmt(n, 3)); // Phosphat braucht drei Stellen
  const volume = () => field('Wasservolumen', 'vol', input(ctx.settings().volume), 'Liter netto');

  const forms = {
    raise() {
      const s = ctx.settings();
      const p = st.raise;
      const own = p === 'kh' ? s.khBrand : p === 'ca' ? s.caBrand : s.mgFactor > 0 ? 'Eigene Mg-Lösung' : null;
      return `<h2>Wert anheben</h2>${segment('toolopt', p, [['kh', 'KH'], ['ca', 'Calcium'], ['mg', 'Magnesium']])}
        ${istSoll(p)}${volume()}
        ${select('Mittel', 'salt', [...(own ? [['own', own]] : []), ...R.SALTS[p].map((x) => [x.id, x.name])])}`;
    },
    salt() {
      const s = ctx.settings();
      const per = field('Salzbedarf laut Packung', 'per', input(s.saltPer), 'g je Liter für 35 PSU');
      const head = `<h2>Salz und Wasserwechsel</h2>${segment('toolopt', st.salt, [['change', 'Wasserwechsel'], ['adjust', 'Salinität anpassen']])}`;
      if (st.salt === 'change') {
        return `${head}${field('Menge', 'liters', input(Math.round(s.volume / 10)), 'Liter')}
          <div class="pair">${field('Becken jetzt', 'ist', plain(ctx.last('sal') ?? 35), 'PSU')}${field('Becken danach', 'soll', '35', 'PSU')}</div>${per}`;
      }
      return `${head}${istSoll('sal')}${volume()}${per}`;
    },
    nutrient() {
      const p = st.nutrient;
      return `<h2>Nährstoffe einstellen</h2>${segment('toolopt', p, [['no3', 'Nitrat'], ['po4', 'Phosphat']])}
        ${istSoll(p)}${volume()}${select('Salz zum Anheben', 'salt', R.SALTS[p].map((x) => [x.id, x.name]))}`;
    },
    units() {
      const u = st.units;
      const sal = { psu: ['PSU', '35'], sg: ['relative Dichte 25 °C/25 °C', '1,0264'], dens: ['g/ml', '1,0233'], cond: ['mS/cm bei 25 °C', '53'] }[u];
      const options = [['psu', 'Salinität (PSU)'], ['sg', 'Relative Dichte (Refraktometer)'], ['dens', 'Dichte (Spindel)'], ['cond', 'Leitfähigkeit'],
        ...Object.entries(R.UNITS).map(([k, v]) => [k, `${v.name} (${v.from})`])];
      return `<h2>Einheiten umrechnen</h2><label class="field"><span>Ausgangswert</span><select name="unit" data-toolunit>${options
        .map(([v, l]) => `<option value="${v}"${v === u ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        ${field('Wert', 'value', sal ? sal[1] : '', sal ? sal[0] : R.UNITS[u].from)}
        ${sal ? field('Wassertemperatur', 'temp', '25', '°C, nur für die Dichte') : ''}`;
    },
  };

  const need = '<p class="muted">Bitte alle Felder mit gültigen Zahlen ausfüllen.</p>';
  const spread = (days, each, limit) => `<p>${days === 1 ? 'Kann an einem Tag gegeben werden.' : `Auf <b>${days} Tage</b> verteilen, je ${each}. ${limit}`}</p>`;

  const results = {
    raise({ ist, soll, vol, salt }) {
      const p = st.raise;
      const { name, unit } = R.info(p);
      if (!(ist > 0 && soll > 0 && vol > 0)) return need;
      if (soll <= ist) return `<p class="ok">Keine Zugabe nötig</p><p class="muted small">${name} liegt bereits am oder über dem Soll-Wert.</p>`;
      const limit = `So steigt ${name} um höchstens ${fmt(R.MAX_STEP[p])} ${unit} pro Tag.`;
      const s = ctx.settings();
      if (salt === 'own') {
        const per = p === 'mg' ? (vol / 100) * (s.mgFactor / 10) : C.mlPerUnit(p, { ...s, volume: vol });
        const ml = (soll - ist) * per;
        const days = Math.ceil((soll - ist) / R.MAX_STEP[p] - 1e-9);
        return `<h2>${esc(p === 'kh' ? s.khBrand : p === 'ca' ? s.caBrand : 'Eigene Mg-Lösung')}</h2><p class="value">${fmt(ml)} <small>ml insgesamt</small></p>
          ${spread(days, `${fmt(ml / days)} ml`, limit)}
          <p class="muted small">Zusätzlich zur laufenden Pumpendosis.${p === 'mg' ? '' : ' Eine Gabe nur einer Lösung verschiebt das Verhältnis KH zu Ca.'}</p>`;
      }
      const r = R.raise(p, salt, ist, soll, vol);
      return `<h2>${r.salt.name}</h2><p class="value">${grams(r.grams)}</p>${spread(r.days, `${fmt(r.grams / r.days, 1)} g`, limit)}
        <p class="muted small">Gilt für reines Salz. In Osmosewasser lösen und langsam in starke Strömung geben, KH und Calcium nie gleichzeitig.</p>`;
    },
    salt({ ist, soll, vol, liters, per }) {
      if (!(soll > 0 && per > 0)) return need;
      if (st.salt === 'change') {
        if (!(liters > 0 && ist > 0)) return need;
        const s = ctx.settings();
        const share = liters / s.volume;
        if (share > 1) return '<p class="muted">Die Menge ist größer als dein Becken.</p>';
        const psu = R.changeWater(liters, s.volume, ist, soll);
        if (psu === null) return `<p>Mit ${fmt(liters)} Litern lässt sich die Salinität nicht auf ${fmt(soll)} PSU bringen. Nimm mehr Wasser oder verteile es auf mehrere Wechsel.</p>`;
        const fresh = { kh: s.saltKh, ca: s.saltCa, mg: s.saltMg };
        const minerals = Object.keys(fresh).filter((p) => fresh[p] > 0 && ctx.last(p) > 0)
          .map((p) => `<tr><td>${R.info(p).name}</td><td>${show(p, ctx.last(p))} → ${show(p, R.mixed(ctx.last(p), (fresh[p] * psu) / 35, share))} ${R.info(p).unit}</td></tr>`).join('');
        const rows = ['no3', 'po4'].filter((p) => ctx.last(p) > 0)
          .map((p) => `<tr><td>${R.info(p).name}</td><td>${show(p, ctx.last(p))} → ${show(p, ctx.last(p) * (1 - share))} ${R.info(p).unit}</td></tr>`).join('');
        return `<h2>Benötigtes Salz</h2><p class="value">${grams(R.saltFor(liters, psu, per))}</p>
          <p>Für ${fmt(liters)} Liter mit ${fmt(psu)} PSU, das sind ${fmt(share * 100)} % deines Beckens. Vor dem Einfüllen nachmessen.</p>
          ${Math.abs(soll - ist) > 1 ? '<div class="note warn">Das ändert die Salinität um mehr als 1 PSU auf einmal. Besser auf mehrere Tage verteilen.</div>' : ''}
          ${rows || minerals ? `<table class="calc">${minerals}${rows}</table><p class="muted small">Geschätzt aus den letzten Messungen. Nitrat und Phosphat im neuen Wasser sind mit 0 angenommen.</p>` : ''}
          ${minerals ? '' : '<p class="muted small">Trage im Setup KH, Calcium und Magnesium deiner Salzmischung ein, dann siehst du auch deren Änderung.</p>'}`;
      }
      if (!(ist > 0 && vol > 0)) return need;
      if (ist === soll) return '<p class="ok">Salinität passt</p>';
      const r = R.adjustSalinity(ist, soll, vol, per);
      const limit = 'So ändert sich die Salinität um höchstens 1 PSU pro Tag.';
      return r.up ? `<h2>Salz zugeben</h2><p class="value">${grams(r.grams)}</p>${spread(r.days, `${fmt(r.grams / r.days, 0)} g`, limit)}
          <p class="muted small">Vorher in Beckenwasser auflösen, nie trocken ins Becken geben.</p>`
        : `<h2>Beckenwasser gegen Osmosewasser tauschen</h2><p class="value">${fmt(r.liters)} <small>Liter</small></p>${spread(r.days, `etwa ${fmt(r.liters / r.days)} Liter`, limit)}`;
    },
    nutrient({ ist, soll, vol, salt }) {
      const p = st.nutrient;
      const { name, unit } = R.info(p);
      if (!(ist >= 0 && soll >= 0 && vol > 0)) return need;
      if (ist === soll) return `<p class="ok">${name} passt</p>`;
      if (soll > ist) {
        const r = R.raise(p, salt, ist, soll, vol);
        return `<h2>${name} anheben</h2><p class="value">${fmt(r.ml)} <small>ml Stammlösung</small></p>
          <p>Stammlösung: <b>${r.salt.stock} g ${r.salt.name}</b> in Osmosewasser lösen und auf 1 Liter auffüllen. Insgesamt sind das ${fmt(r.grams, 2)} g Salz.</p>
          ${spread(r.days, `${fmt(r.ml / r.days)} ml`, `So steigt ${name} um höchstens ${fmt(R.MAX_STEP[p], 2)} ${unit} pro Tag.`)}
          <p class="muted small">Ohne den laufenden Verbrauch gerechnet. Nach einigen Tagen nachmessen.</p>`;
      }
      const d = R.dilute(ist, soll);
      if (!d) return '<p class="muted">Auf 0 lässt sich der Wert mit Wasserwechseln nicht senken. Bitte einen Soll-Wert über 0 eingeben.</p>';
      return `<h2>${name} senken</h2>${d.once <= 0.25
        ? `<p class="value">${fmt(d.once * vol, 0)} <small>Liter Wasserwechsel</small></p><p>Das sind ${fmt(d.once * 100, 0)} % des Beckens.</p>`
        : `<p class="value">${d.times} × ${fmt(d.share * vol, 0)} <small>Liter Wasserwechsel</small></p><p>Je 20 % des Beckens, zum Beispiel wöchentlich. Auf einmal wäre es zu viel.</p>`}
        <p class="muted small">Ohne laufenden Eintrag durch Futter gerechnet.${p === 'po4' ? ' Gestein und Sand geben Phosphat nach, der Wert sinkt deshalb meist langsamer.' : ''}</p>`;
    },
    units({ value, temp }) {
      const u = st.units;
      if (Number.isNaN(value)) return '<p class="muted">Bitte einen Wert eingeben.</p>';
      let rows;
      if (R.UNITS[u]) rows = R.UNITS[u].out.map(([l, fn, d]) => [l, fmt(fn(value), d)]);
      else {
        const r = temp >= 0 && temp <= 40 ? R.salinity(u, value, temp) : null;
        if (!r) return '<p class="muted">Der Wert liegt außerhalb des üblichen Bereichs für Meerwasser. Bitte Einheit und Zahl prüfen.</p>';
        rows = [['psu', 'Salinität', `${fmt(r.psu)} PSU`], ['sg', 'Relative Dichte 25 °C/25 °C', fmt(r.sg, 4)],
          ['dens', `Dichte bei ${fmt(temp)} °C`, `${fmt(r.dens, 4)} g/ml`], ['cond', 'Leitfähigkeit bei 25 °C', `${fmt(r.cond)} mS/cm`]]
          .filter(([k]) => k !== u).map(([, l, v]) => [l, v]);
      }
      return `<h2>Ergebnis</h2><table class="calc">${rows.map(([l, v]) => `<tr><td>${l}</td><td><b>${v}</b></td></tr>`).join('')}</table>`;
    },
  };

  return {
    html: () => `<div class="seg seg4 wide" role="group" aria-label="Rechner">${TOOLS.map(([v, l]) => `<button data-act="tool" data-v="${v}" aria-pressed="${st.tool === v}">${l}</button>`).join('')}</div>
      <form class="card stack ${st.tool === 'raise' ? st.raise : ''}" id="calc">${forms[st.tool]()}</form>
      <section class="card stack" id="calc-out" aria-live="polite"></section>`,
    output(form) {
      const v = {};
      for (const el of form.elements) if (el.name) v[el.name] = el.tagName === 'SELECT' ? el.value : C.parseNumber(el.value);
      return results[st.tool](v);
    },
    setTool(t) { st.tool = t; },
    setOption(o) { st[st.tool] = o; },
  };
}
