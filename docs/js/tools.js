// Rechner-Seite: Formular und Ergebnis je Rechner. Speichert nichts.
import * as C from './calc.js';
import * as R from './reef.js';
import { t } from './i18n.js';

export const TOOLS = [['raise', t`Anheben`], ['salt', t`Salz`], ['nutrient', t`Nährstoffe`], ['units', t`Einheiten`]];

/** ui: { field, segment, fmt, input, esc } aus app.js; ctx: { settings, last(param), temp() = aktuelle Wassertemperatur } */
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
  const istSoll = (p) => `<div class="pair">${field(t`Ist-Wert`, 'ist', plain(ctx.last(p)), R.info(p).unit)}${field(t`Soll-Wert`, 'soll', plain(goalOf(p)), R.info(p).unit)}</div>`;
  const plain = (n) => (n === undefined ? '' : fmt(n, 3)); // Phosphat braucht drei Stellen
  const volume = () => field(t`Wasservolumen`, 'vol', input(ctx.settings().volume), t`Liter netto`);

  /** Eigene Lösung aus dem Setup. Eine Komplettlösung hebt nicht nur Calcium, sie steht deshalb nur bei KH. */
  const ownName = (p, s) => (p === 'kh' ? s.khBrand : p === 'ca' ? (s.system === 'single' ? null : s.caBrand) : s.mgFactor > 0 ? s.mgBrand || t`Eigene Mg-Lösung` : null);

  const forms = {
    raise() {
      const s = ctx.settings();
      const p = st.raise;
      const own = ownName(p, s);
      return `<h2>${t`Wert anheben`}</h2>${segment('toolopt', p, [['kh', 'KH'], ['ca', t`Calcium`], ['mg', t`Magnesium`]])}
        ${istSoll(p)}${volume()}
        ${select(t`Mittel`, 'salt', [...(own ? [['own', own]] : []), ...R.SALTS[p].map((x) => [x.id, x.name])])}`;
    },
    salt() {
      const s = ctx.settings();
      const per = field(t`Salzbedarf laut Packung`, 'per', input(s.saltPer), t`g je Liter für 35 PSU`);
      const head = `<h2>${t`Salz und Wasserwechsel`}</h2>${segment('toolopt', st.salt, [['change', t`Wasserwechsel`], ['adjust', t`Salinität anpassen`]])}`;
      if (st.salt === 'change') {
        return `${head}${field(t`Menge`, 'liters', input(Math.round(s.volume / 10)), t`Liter`)}
          <div class="pair">${field(t`Becken jetzt`, 'ist', plain(ctx.last('sal') ?? 35), 'PSU')}${field(t`Becken danach`, 'soll', '35', 'PSU')}</div>${per}`;
      }
      return `${head}${istSoll('sal')}${volume()}${per}`;
    },
    nutrient() {
      const p = st.nutrient;
      return `<h2>${t`Nährstoffe einstellen`}</h2>${segment('toolopt', p, [['no3', t`Nitrat`], ['po4', t`Phosphat`]])}
        ${istSoll(p)}${volume()}${select(t`Salz zum Anheben`, 'salt', R.SALTS[p].map((x) => [x.id, x.name]))}`;
    },
    units() {
      const u = st.units;
      const sal = { psu: ['PSU', '35'], sg: [t`relative Dichte 25 °C/25 °C`, fmt(1.0264, 4)], cond: [t`mS/cm bei 25 °C`, '53'],
        ...Object.fromEntries(Object.entries(R.SPINDLES).map(([k, x]) => [k, [x.unit, fmt(R.spindleReading(k, 35, 25), x.digits)]])) }[u];
      const options = [['psu', t`Salinität (PSU)`], ['sg', t`Relative Dichte (Refraktometer)`], ...Object.keys(R.SPINDLES).map((k) => [k, R.spindleLabel(k)]), ['cond', t`Leitfähigkeit`],
        ...Object.entries(R.UNITS).map(([k, v]) => [k, `${v.name} (${v.from})`])];
      return `<h2>${t`Einheiten umrechnen`}</h2><label class="field"><span>${t`Ausgangswert`}</span><select name="unit" data-toolunit>${options
        .map(([v, l]) => `<option value="${v}"${v === u ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        ${field(t`Wert`, 'value', sal ? sal[1] : '', sal ? sal[0] : R.UNITS[u].from)}
        ${sal ? field(t`Wassertemperatur`, 'temp', plain(ctx.temp()), t`°C, nur für die Spindel`) : ''}`;
    },
  };

  const need = `<p class="muted">${t`Bitte alle Felder mit gültigen Zahlen ausfüllen.`}</p>`;
  const spread = (days, each, limit) => `<p>${days === 1 ? t`Kann an einem Tag gegeben werden.` : `${t`Auf <b>${days} Tage</b> verteilen, je ${each}.`} ${limit}`}</p>`;

  const results = {
    raise({ ist, soll, vol, salt }) {
      const p = st.raise;
      const { name, unit } = R.info(p);
      if (!(ist > 0 && soll > 0 && vol > 0)) return need;
      if (soll <= ist) return `<p class="ok">${t`Keine Zugabe nötig`}</p><p class="muted small">${t`${name} liegt bereits am oder über dem Soll-Wert.`}</p>`;
      const limit = t`So steigt ${name} um höchstens ${fmt(R.MAX_STEP[p])} ${unit} pro Tag.`;
      const s = ctx.settings();
      if (salt === 'own') {
        const per = C.mlPerUnit(p, { ...s, volume: vol });
        const ml = (soll - ist) * per;
        const days = Math.ceil((soll - ist) / R.MAX_STEP[p] - 1e-9);
        return `<h2>${esc(ownName(p, s))}</h2><p class="value">${fmt(ml)} <small>${t`ml insgesamt`}</small></p>
          ${spread(days, `${fmt(ml / days)} ml`, limit)}
          <p class="muted small">${t`Zusätzlich zur laufenden Pumpendosis.`}${p === 'mg' || s.system !== 'duo' ? '' : ` ${t`Eine Gabe nur einer Lösung verschiebt das Verhältnis KH zu Ca.`}`}</p>`;
      }
      const r = R.raise(p, salt, ist, soll, vol);
      return `<h2>${r.salt.name}</h2><p class="value">${grams(r.grams)}</p>${spread(r.days, `${fmt(r.grams / r.days, 1)} g`, limit)}
        <p class="muted small">${t`Gilt für reines Salz. In Osmosewasser lösen und langsam in starke Strömung geben, KH und Calcium nie gleichzeitig.`}</p>`;
    },
    salt({ ist, soll, vol, liters, per }) {
      if (!(soll > 0 && per > 0)) return need;
      if (st.salt === 'change') {
        if (!(liters > 0 && ist > 0)) return need;
        const s = ctx.settings();
        const share = liters / s.volume;
        if (share > 1) return `<p class="muted">${t`Die Menge ist größer als dein Becken.`}</p>`;
        const psu = R.changeWater(liters, s.volume, ist, soll);
        if (psu === null) return `<p>${t`Mit ${fmt(liters)} Litern lässt sich die Salinität nicht auf ${fmt(soll)} PSU bringen. Nimm mehr Wasser oder verteile es auf mehrere Wechsel.`}</p>`;
        const fresh = { kh: s.saltKh, ca: s.saltCa, mg: s.saltMg };
        const minerals = Object.keys(fresh).filter((p) => fresh[p] > 0 && ctx.last(p) > 0)
          .map((p) => `<tr><td>${R.info(p).name}</td><td>${show(p, ctx.last(p))} → ${show(p, R.mixed(ctx.last(p), (fresh[p] * psu) / 35, share))} ${R.info(p).unit}</td></tr>`).join('');
        const rows = ['no3', 'po4'].filter((p) => ctx.last(p) > 0)
          .map((p) => `<tr><td>${R.info(p).name}</td><td>${show(p, ctx.last(p))} → ${show(p, ctx.last(p) * (1 - share))} ${R.info(p).unit}</td></tr>`).join('');
        return `<h2>${t`Benötigtes Salz`}</h2><p class="value">${grams(R.saltFor(liters, psu, per))}</p>
          <p>${t`Für ${fmt(liters)} Liter mit ${fmt(psu)} PSU, das sind ${fmt(share * 100)} % deines Beckens. Vor dem Einfüllen nachmessen.`}</p>
          ${Math.abs(soll - ist) > 1 ? `<div class="note warn">${t`Das ändert die Salinität um mehr als 1 PSU auf einmal. Besser auf mehrere Tage verteilen.`}</div>` : ''}
          ${rows || minerals ? `<table class="calc">${minerals}${rows}</table><p class="muted small">${t`Geschätzt aus den letzten Messungen. Nitrat und Phosphat im neuen Wasser sind mit 0 angenommen.`}</p>` : ''}
          ${minerals ? '' : `<p class="muted small">${t`Trage im Setup KH, Calcium und Magnesium deiner Salzmischung ein, dann siehst du auch deren Änderung.`}</p>`}`;
      }
      if (!(ist > 0 && vol > 0)) return need;
      if (ist === soll) return `<p class="ok">${t`Salinität passt`}</p>`;
      const r = R.adjustSalinity(ist, soll, vol, per);
      const limit = t`So ändert sich die Salinität um höchstens 1 PSU pro Tag.`;
      return r.up ? `<h2>${t`Salz zugeben`}</h2><p class="value">${grams(r.grams)}</p>${spread(r.days, `${fmt(r.grams / r.days, 0)} g`, limit)}
          <p class="muted small">${t`Vorher in Beckenwasser auflösen, nie trocken ins Becken geben.`}</p>`
        : `<h2>${t`Beckenwasser gegen Osmosewasser tauschen`}</h2><p class="value">${fmt(r.liters)} <small>${t`Liter`}</small></p>${spread(r.days, t`etwa ${fmt(r.liters / r.days)} Liter`, limit)}`;
    },
    nutrient({ ist, soll, vol, salt }) {
      const p = st.nutrient;
      const { name, unit } = R.info(p);
      if (!(ist >= 0 && soll >= 0 && vol > 0)) return need;
      if (ist === soll) return `<p class="ok">${t`${name} passt`}</p>`;
      if (soll > ist) {
        const r = R.raise(p, salt, ist, soll, vol);
        return `<h2>${t`${name} anheben`}</h2><p class="value">${fmt(r.ml)} <small>${t`ml Stammlösung`}</small></p>
          <p>${t`Stammlösung: <b>${r.salt.stock} g ${r.salt.name}</b> in Osmosewasser lösen und auf 1 Liter auffüllen. Insgesamt sind das ${fmt(r.grams, 2)} g Salz.`}</p>
          ${spread(r.days, `${fmt(r.ml / r.days)} ml`, t`So steigt ${name} um höchstens ${fmt(R.MAX_STEP[p], 2)} ${unit} pro Tag.`)}
          <p class="muted small">${t`Ohne den laufenden Verbrauch gerechnet. Nach einigen Tagen nachmessen.`}</p>`;
      }
      const d = R.dilute(ist, soll);
      if (!d) return `<p class="muted">${t`Auf 0 lässt sich der Wert mit Wasserwechseln nicht senken. Bitte einen Soll-Wert über 0 eingeben.`}</p>`;
      return `<h2>${t`${name} senken`}</h2>${d.once <= 0.25
        ? `<p class="value">${fmt(d.once * vol, 0)} <small>${t`Liter Wasserwechsel`}</small></p><p>${t`Das sind ${fmt(d.once * 100, 0)} % des Beckens.`}</p>`
        : `<p class="value">${d.times} × ${fmt(d.share * vol, 0)} <small>${t`Liter Wasserwechsel`}</small></p><p>${t`Je 20 % des Beckens, zum Beispiel wöchentlich. Auf einmal wäre es zu viel.`}</p>`}
        <p class="muted small">${t`Ohne laufenden Eintrag durch Futter gerechnet.`}${p === 'po4' ? ` ${t`Gestein und Sand geben Phosphat nach, der Wert sinkt deshalb meist langsamer.`}` : ''}</p>`;
    },
    units({ value, temp }) {
      const u = st.units;
      if (Number.isNaN(value)) return `<p class="muted">${t`Bitte einen Wert eingeben.`}</p>`;
      let rows;
      let spindles = [];
      if (R.UNITS[u]) rows = R.UNITS[u].out.map(([l, fn, d]) => [l, fmt(fn(value), d)]);
      else {
        const warm = temp >= R.SPINDLE_TEMP[0] && temp <= R.SPINDLE_TEMP[1];
        if (R.SPINDLES[u] && !warm) return `<p class="muted">${t`Bitte die Wassertemperatur eingeben, ${R.SPINDLE_TEMP[0]} bis ${R.SPINDLE_TEMP[1]} °C.`}</p>`;
        const r = R.salinity(u, value, temp);
        if (!r) return `<p class="muted">${t`Der Wert liegt außerhalb des üblichen Bereichs für Meerwasser. Bitte Einheit und Zahl prüfen.`}</p>`;
        rows = [['psu', t`Salinität`, `${fmt(r.psu)} PSU`], ['sg', t`Relative Dichte 25 °C/25 °C`, fmt(r.sg, 4)],
          ['cond', t`Leitfähigkeit bei 25 °C`, `${fmt(r.cond)} mS/cm`]]
          .filter(([k]) => k !== u).map(([, l, v]) => [l, v]);
        if (warm) spindles = Object.entries(R.SPINDLES).filter(([k]) => k !== u).map(([k, x]) => [x.unit, fmt(r[k], x.digits)]);
      }
      const table = (list) => `<table class="calc">${list.map(([l, v]) => `<tr><td>${l}</td><td><b>${v}</b></td></tr>`).join('')}</table>`;
      return `<h2>${t`Ergebnis`}</h2>${table(rows)}${spindles.length ? `<h3>${t`So zeigen es Spindeln bei ${fmt(temp)} °C`}</h3>${table(spindles)}` : ''}`;
    },
  };

  return {
    html: () => `<div class="seg seg4 wide" role="group" aria-label="${t`Rechner`}">${TOOLS.map(([v, l]) => `<button data-act="tool" data-v="${v}" aria-pressed="${st.tool === v}">${l}</button>`).join('')}</div>
      <form class="card stack ${st.tool === 'raise' ? st.raise : ''}" id="calc">${forms[st.tool]()}</form>
      <section class="card stack" id="calc-out" aria-live="polite"></section>`,
    output(form) {
      const v = {};
      for (const el of form.elements) if (el.name) v[el.name] = el.tagName === 'SELECT' ? el.value : C.parseNumber(el.value);
      // „1,026“ als Dichte: siehe reading() in reef.js
      if (st.tool === 'units' && (st.units === 'sg' || (R.SPINDLES[st.units] && st.units !== 'densk')) && v.value > 100) v.value = C.parseNumber(form.elements.value.value, 'de');
      return results[st.tool](v);
    },
    setTool(t) { st.tool = t; },
    setOption(o) { st[st.tool] = o; },
  };
}
