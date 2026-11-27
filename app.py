import streamlit as st
from streamlit_gsheets import GSheetsConnection
import pandas as pd
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import requests
from PIL import Image
from io import BytesIO

# =====================================================================
#  AquaCalc – Oceamo Duo
#  Grundsatz: KH- und Ca-Lösung werden in GLEICHER Menge (ml) dosiert,
#  sonst droht auf Dauer eine Ionenverschiebung.
#  Verbrauch = aus den letzten 2 Messtagen (inkl. Einzelgaben) berechnet.
# =====================================================================

TZ = ZoneInfo("Europe/Vienna")


def today():
    return datetime.now(TZ).date()


# --- LOGO (gecacht, mit Timeout) ---
GITHUB_LOGO_URL = "https://raw.githubusercontent.com/zauberflo/aquariumcalc/main/logo.png"


@st.cache_resource
def get_logo():
    try:
        r = requests.get(GITHUB_LOGO_URL, timeout=5)
        r.raise_for_status()
        return Image.open(BytesIO(r.content))
    except Exception:
        return "🐠"


st.set_page_config(page_title="AquaCalc Cloud 572", page_icon=get_logo(), layout="wide")

# --- GOOGLE SHEETS ---
conn = st.connection("gsheets", type=GSheetsConnection)
SHEET_URL = "https://docs.google.com/spreadsheets/d/16YwX5iHpHM-yaSPV8KI9ds_FbPPdggaTvzrDZJevNMI/edit"

# Sicherheitslimit Einmalgabe pro Tag
MAX_STEP_KH = 1.0     # dKH
MAX_STEP_CA = 30.0    # mg/l
# Typische Messungenauigkeit der Testkits (für die Genauigkeitsanzeige)
TOL_KH = 0.2          # dKH
TOL_CA = 10.0         # mg/l
# Ab dieser Abweichung (relativ) zwischen KH- und Ca-Verbrauch wird gewarnt
ABWEICHUNG_WARN = 0.15

COLS = ["Datum", "Wert", "Zugabe", "IntervallDosis"]
SETUP_KEYS = ["Volumen", "KH_Brand", "CA_Brand", "KH_Dosis", "CA_Dosis", "KH_Faktor", "CA_Faktor",
              "KH_Verbrauch", "CA_Verbrauch", "KH_Ziel", "CA_Ziel", "Strategie"]
TEXT_KEYS = ("KH_Brand", "CA_Brand", "Strategie")
STRATEGIEN = ["Mittelwert", "KH führt", "Ca führt"]


# ---------------------------------------------------------------------
#  Laden / Speichern
# ---------------------------------------------------------------------
def load_data(sheet_name):
    """Liefert (DataFrame, ok). Bei Fehler ok=False -> Speichern wird blockiert."""
    try:
        data = conn.read(spreadsheet=SHEET_URL, worksheet=sheet_name, ttl=30)
        return data.dropna(how="all"), True
    except Exception as e:
        st.warning(f"⚠️ Konnte Sheet '{sheet_name}' nicht laden: {e}")
        return pd.DataFrame(), False


def save_sheet(sheet_name, data, load_ok):
    """Schreibt nur, wenn das Sheet vorher sauber geladen wurde."""
    if not load_ok:
        st.error(f"❌ Speichern blockiert: Sheet '{sheet_name}' wurde nicht korrekt geladen. "
                 f"Seite neu laden und erneut versuchen.")
        st.stop()
    conn.update(spreadsheet=SHEET_URL, worksheet=sheet_name, data=data)
    st.cache_data.clear()


def parse_number(val):
    """'1.234,5' -> 1234.5 | '7,5' -> 7.5 | '7.5' -> 7.5 | 7.5 -> 7.5"""
    if isinstance(val, str):
        s = val.strip()
        if "," in s:
            s = s.replace(".", "").replace(",", ".")
        return float(s)
    return float(val)


def to_float_german(series):
    if series.dtype == object or pd.api.types.is_string_dtype(series):
        s = series.astype(str).str.strip()
        has_comma = s.str.contains(",", regex=False)
        s = s.where(~has_comma, s.str.replace(".", "", regex=False).str.replace(",", ".", regex=False))
        return pd.to_numeric(s, errors="coerce")
    return pd.to_numeric(series, errors="coerce")


def clean_dataframe(df):
    if df is None or df.empty:
        return pd.DataFrame({"Datum": pd.Series(dtype=str), "Wert": pd.Series(dtype=float),
                             "Zugabe": pd.Series(dtype=float), "IntervallDosis": pd.Series(dtype=float)})
    d = df.copy()
    d.columns = [str(c).strip() for c in d.columns]
    if "DataFrame" in d.columns:  # Altlast: falsch benannte Spalte
        d.rename(columns={"DataFrame": "Datum"}, inplace=True)
    if "Datum" not in d.columns:
        d["Datum"] = str(today())
    for c in ("Wert", "Zugabe", "IntervallDosis"):
        if c not in d.columns:
            d[c] = None

    date_col = d["Datum"].astype(str).str.strip()
    parsed = pd.to_datetime(date_col, format="%d.%m.%Y", errors="coerce")
    mask_nat = parsed.isna()
    if mask_nat.any():
        parsed[mask_nat] = pd.to_datetime(date_col[mask_nat], format="%Y-%m-%d", errors="coerce")
    d["Datum"] = parsed.dt.strftime("%Y-%m-%d").fillna(date_col)

    d["Wert"] = to_float_german(d["Wert"]).astype(float)
    d["Zugabe"] = to_float_german(d["Zugabe"]).fillna(0.0).astype(float)
    d["IntervallDosis"] = to_float_german(d["IntervallDosis"]).fillna(0.0).astype(float)
    return d[COLS].reset_index(drop=True)


# ---------------------------------------------------------------------
#  Setup lesen
# ---------------------------------------------------------------------
df_setup, setup_ok = load_data("Setup")

setup_values = {
    "Volumen": 572.0, "KH_Brand": "Oceamo Duo KH", "CA_Brand": "Oceamo Duo Ca",
    "KH_Dosis": 12.0, "CA_Dosis": 12.0, "KH_Faktor": 10.0, "CA_Faktor": 14.2,
    "KH_Verbrauch": 0.0, "CA_Verbrauch": 0.0, "KH_Ziel": 7.5, "CA_Ziel": 420.0,
    "Strategie": "Mittelwert",
}

if not df_setup.empty and "Parameter" in df_setup.columns and "Wert" in df_setup.columns:
    for _, row in df_setup.iterrows():
        p = str(row["Parameter"]).strip()
        if p in setup_values:
            if p in TEXT_KEYS:
                setup_values[p] = str(row["Wert"])
            else:
                try:
                    setup_values[p] = parse_number(row["Wert"])
                except (ValueError, TypeError):
                    pass  # Default behalten

if setup_values["Strategie"] not in STRATEGIEN:
    setup_values["Strategie"] = "Mittelwert"


def build_setup_df(v):
    return pd.DataFrame({
        "Parameter": SETUP_KEYS,
        "Wert": [str(v[k]) if k in TEXT_KEYS else float(v[k]) for k in SETUP_KEYS],
    })


# ---------------------------------------------------------------------
#  Sidebar
# ---------------------------------------------------------------------
with st.sidebar:
    st.header("⚙️ Aquarium Setup")
    vol = st.number_input("Beckenvolumen (Netto L)", value=float(setup_values["Volumen"]), min_value=1.0)

    st.divider()
    brand_kh = st.text_input("Marke KH-Lösung", value=setup_values["KH_Brand"])
    brand_ca = st.text_input("Marke Ca-Lösung", value=setup_values["CA_Brand"])

    st.divider()
    st.subheader("Gemeinsame Tagesdosis")
    dose_now = st.number_input("ml/Tag (KH = Ca)", value=float(setup_values["KH_Dosis"]),
                               min_value=0.0, format="%.1f",
                               help="Bei Oceamo Duo wird KH und Ca in gleicher Menge dosiert.")

    st.divider()
    st.subheader("Produkt-Parameter")
    kh_f = st.number_input(f"ml {brand_kh} für +1 dKH / 100 L", value=float(setup_values["KH_Faktor"]), min_value=0.1)
    ca_f = st.number_input(f"ml {brand_ca} für +10 mg/l Ca / 100 L", value=float(setup_values["CA_Faktor"]), min_value=0.1)

    st.divider()
    st.subheader("🎯 Wunschwerte")
    target_kh = st.number_input("Wunsch-KH (dKH)", value=float(setup_values["KH_Ziel"]), step=0.1, format="%.1f")
    target_ca = st.number_input("Wunsch-Calcium (mg/l)", value=float(setup_values["CA_Ziel"]), step=5.0, format="%.0f")

    st.divider()
    strategie = st.selectbox("Welcher Verbrauch bestimmt die gemeinsame Dosis?", STRATEGIEN,
                             index=STRATEGIEN.index(setup_values["Strategie"]),
                             help="Mittelwert = beide Parameter driften am wenigsten auseinander.")

    if st.button("💾 Setup speichern"):
        v = dict(setup_values)
        v.update({"Volumen": vol, "KH_Brand": brand_kh, "CA_Brand": brand_ca, "KH_Dosis": dose_now,
                  "CA_Dosis": dose_now, "KH_Faktor": kh_f, "CA_Faktor": ca_f, "KH_Ziel": target_kh,
                  "CA_Ziel": target_ca, "Strategie": strategie})
        save_sheet("Setup", build_setup_df(v), setup_ok)
        st.success("Setup gespeichert!")
        st.rerun()

# --- Setup-Plausibilität ---
warnungen = []
if not (50 <= vol <= 3000):
    warnungen.append(f"Beckenvolumen {vol:g} L wirkt unplausibel.")
if not (2 <= kh_f <= 40):
    warnungen.append(f"KH-Faktor {kh_f:g} wirkt unplausibel (typisch ca. 5–25).")
if not (2 <= ca_f <= 40):
    warnungen.append(f"Ca-Faktor {ca_f:g} wirkt unplausibel (typisch ca. 5–25).")
if abs(float(setup_values["KH_Dosis"]) - float(setup_values["CA_Dosis"])) > 0.05:
    warnungen.append(f"Im Setup-Sheet stehen unterschiedliche Dosen (KH {setup_values['KH_Dosis']:g} / "
                     f"Ca {setup_values['CA_Dosis']:g}). Die Sidebar zeigt die KH-Dosis. "
                     f"Bitte die richtige gemeinsame Dosis setzen und Setup speichern.")
if warnungen:
    st.error("⚠️ **Setup prüfen:**\n\n- " + "\n- ".join(warnungen))

# --- Messdaten laden ---
raw_kh, kh_ok = load_data("KH")
raw_ca, ca_ok = load_data("CA")
df_kh = clean_dataframe(raw_kh)
df_ca = clean_dataframe(raw_ca)

with st.sidebar.expander("🛠️ Diagnose & Backup"):
    st.caption("Setup roh aus dem Sheet:")
    st.dataframe(df_setup.astype(str) if not df_setup.empty else df_setup, use_container_width=True)
    st.download_button("⬇️ KH als CSV", df_kh.to_csv(index=False).encode("utf-8"), "KH_backup.csv", "text/csv")
    st.download_button("⬇️ Ca als CSV", df_ca.to_csv(index=False).encode("utf-8"), "CA_backup.csv", "text/csv")


# ---------------------------------------------------------------------
#  Rechenlogik
# ---------------------------------------------------------------------
def ml_per_unit(volume, factor, is_ca):
    """ml Lösung für +1 Einheit (1 dKH bzw. 1 mg/l) im ganzen Becken.
    KH: factor = ml für +1 dKH / 100 L.  Ca: factor = ml für +10 mg/l / 100 L -> pro 1 mg/l = factor/10."""
    return (volume / 100.0) * (factor / 10.0 if is_ca else factor)


def make_dose_lookup(df, fallback):
    """Pumpendosis pro Tag: gilt ab dem Eintrag, in dem IntervallDosis > 0 steht, bis zum nächsten.
    Ohne Eintrag davor -> fallback (aktuelle Dosis)."""
    d = df.copy()
    d["_dt"] = pd.to_datetime(d["Datum"].astype(str).str.strip(), format="%Y-%m-%d", errors="coerce")
    d["_ord"] = range(len(d))
    d = d[(d["IntervallDosis"] > 0) & d["_dt"].notna()].sort_values(["_dt", "_ord"])
    dates = [x.date() for x in d["_dt"]]
    doses = [float(x) for x in d["IntervallDosis"]]

    def dose_on(t):
        val = float(fallback)
        for dt_, ds in zip(dates, doses):
            if dt_ <= t:
                val = ds
            else:
                break
        return val

    return dose_on


def analyse(df, dose_on, volume, factor, target, is_ca):
    """Verbrauch aus den letzten zwei Messtagen.

    Bilanz:  Änderung = (Pumpe + Extra) / mpe - Verbrauch / mpe
             => Verbrauch (ml) = Pumpe + Extra - Änderung * mpe
    Pumpe  = Summe der Tagesdosen von Starttag bis Tag vor dem Endtag.
    Extra  = Einzelgaben ab Starttag (nach der Startmessung) bis vor dem Endtag.
    """
    t = df.copy()
    t["dt"] = pd.to_datetime(t["Datum"].astype(str).str.strip(), format="%Y-%m-%d", errors="coerce")
    meas = (t.dropna(subset=["Wert", "dt"]).sort_values("dt", kind="stable")
            .drop_duplicates(subset="dt", keep="last").reset_index(drop=True))
    if len(meas) < 2:
        return None
    prev, last = meas.iloc[-2], meas.iloc[-1]
    d0, d1 = prev["dt"].date(), last["dt"].date()
    tage = (d1 - d0).days
    if tage <= 0 or volume <= 0:
        return None

    mpe = ml_per_unit(volume, factor, is_ca)
    ml_extra = float(t.loc[(t["dt"] >= prev["dt"]) & (t["dt"] < last["dt"]), "Zugabe"].sum())
    pumpe = sum(dose_on(d0 + timedelta(days=i)) for i in range(tage))
    aenderung = float(last["Wert"]) - float(prev["Wert"])

    verbrauch_ml = pumpe + ml_extra - aenderung * mpe
    need = max(0.0, verbrauch_ml / tage)
    err = (TOL_CA if is_ca else TOL_KH) * mpe / tage      # Messunsicherheit in ml/Tag (1 Messfehler)

    # Einzelgaben ab Endmessung (gelten als NACH der Messung erfolgt) -> geschätzter Ist-Wert
    ml_pending = float(t.loc[t["dt"] >= last["dt"], "Zugabe"].sum())
    est_now = float(last["Wert"]) + ml_pending / mpe

    fehlend = target - est_now
    max_step = MAX_STEP_CA if is_ca else MAX_STEP_KH
    begrenzt, up = False, 0.0
    if fehlend > 0:
        if fehlend > max_step:
            fehlend, begrenzt = max_step, True
        up = round(fehlend * mpe, 1)

    return {"need": need, "raw_negativ": verbrauch_ml < 0, "tage": tage, "d0": prev["Datum"], "d1": last["Datum"],
            "v0": float(prev["Wert"]), "v1": float(last["Wert"]), "aenderung": aenderung, "pumpe": pumpe,
            "ml_extra": ml_extra, "mpe": mpe, "err": err, "ml_pending": ml_pending, "est_now": est_now,
            "up": up, "begrenzt": begrenzt, "max_step": max_step, "vol": volume, "factor": factor}


def dosed_total(df, dose_on, start, end):
    """Gesamtmenge ml (Pumpe von start bis vor end + alle Einzelgaben start..end)."""
    pump = sum(dose_on(start + timedelta(days=i)) for i in range(max((end - start).days, 0)))
    dts = pd.to_datetime(df["Datum"].astype(str).str.strip(), format="%Y-%m-%d", errors="coerce")
    extra = float(df.loc[(dts >= pd.Timestamp(start)) & (dts <= pd.Timestamp(end)), "Zugabe"].sum())
    return pump, extra


# ---------------------------------------------------------------------
#  Eingabe
# ---------------------------------------------------------------------
st.title("🌊 Zauberflos AquaCalc Cloud")
st.caption("Oceamo Duo: KH und Ca werden in gleicher Menge dosiert. Der Verbrauch wird aus den letzten zwei Messungen "
           "(inkl. Einzelgaben) berechnet.")


def add_entry(df, date_str, wert, extra, dosis, only_extra):
    """Pro Tag max. ein Messwert: eine vorhandene Messung wird aktualisiert statt dupliziert."""
    df = df.copy()
    day_rows = df.index[df["Datum"] == date_str]
    if only_extra:
        if len(day_rows) > 0:
            idx = day_rows[0]
            df.loc[idx, "Zugabe"] = float(df.loc[idx, "Zugabe"]) + float(extra)
            return df
        row = {"Datum": date_str, "Wert": None, "Zugabe": float(extra), "IntervallDosis": float(dosis)}
        return pd.concat([df, pd.DataFrame([row])], ignore_index=True)

    meas_rows = df.index[(df["Datum"] == date_str) & df["Wert"].notna()]
    if len(meas_rows) > 0:
        idx = meas_rows[0]
        df.loc[idx, "Wert"] = float(wert)
        df.loc[idx, "Zugabe"] = float(df.loc[idx, "Zugabe"]) + float(extra)
        df.loc[idx, "IntervallDosis"] = float(dosis)
        return df
    row = {"Datum": date_str, "Wert": float(wert), "Zugabe": float(extra), "IntervallDosis": float(dosis)}
    return pd.concat([df, pd.DataFrame([row])], ignore_index=True)


d_sel = st.date_input("📅 Datum der Messung / Zugabe", value=today(), max_value=today())
date_str = d_sel.isoformat()

c_in1, c_in2 = st.columns(2)
with c_in1:
    st.subheader(f"🧪 KH – {brand_kh}")
    only_extra_kh = st.checkbox("Nur Einzelgabe buchen (ohne neuen Messwert)", key="only_k")
    kh_val = st.number_input("Messwert (dKH)", format="%.2f", step=0.1, key="kin", disabled=only_extra_kh, value=7.5)
    kh_extra = st.number_input("Einzelgabe NACH der Messung (ml)", value=0.0, min_value=0.0, step=1.0, key="k_extra")
    if st.button("💾 KH speichern"):
        save_sheet("KH", add_entry(df_kh, date_str, kh_val, kh_extra, dose_now, only_extra_kh), kh_ok)
        st.success("KH-Eintrag gespeichert!")
        st.rerun()

with c_in2:
    st.subheader(f"🧪 Ca – {brand_ca}")
    only_extra_ca = st.checkbox("Nur Einzelgabe buchen (ohne neuen Messwert)", key="only_c")
    ca_val = st.number_input("Messwert (mg/l)", format="%.1f", step=0.5, key="cin", disabled=only_extra_ca, value=420.0)
    ca_extra = st.number_input("Einzelgabe NACH der Messung (ml)", value=0.0, min_value=0.0, step=5.0, key="c_extra")
    if st.button("💾 Ca speichern"):
        save_sheet("CA", add_entry(df_ca, date_str, ca_val, ca_extra, dose_now, only_extra_ca), ca_ok)
        st.success("Ca-Eintrag gespeichert!")
        st.rerun()

# ---------------------------------------------------------------------
#  Auswertung
# ---------------------------------------------------------------------
dose_on_kh = make_dose_lookup(df_kh, dose_now)
dose_on_ca = make_dose_lookup(df_ca, dose_now)
r_kh = analyse(df_kh, dose_on_kh, vol, kh_f, target_kh, is_ca=False)
r_ca = analyse(df_ca, dose_on_ca, vol, ca_f, target_ca, is_ca=True)

st.divider()
st.header("📌 Empfehlung: gemeinsame Tagesdosis")

if r_kh is None and r_ca is None:
    st.info("Für eine Empfehlung braucht es je Parameter mindestens zwei Messungen an verschiedenen Tagen.")
else:
    needs = {k: r["need"] for k, r in (("KH", r_kh), ("Ca", r_ca)) if r is not None}
    if len(needs) == 2:
        if strategie == "KH führt":
            basis = needs["KH"]
        elif strategie == "Ca führt":
            basis = needs["Ca"]
        else:
            basis = (needs["KH"] + needs["Ca"]) / 2.0
    else:
        basis = list(needs.values())[0]
        st.info(f"Nur {list(needs.keys())[0]} hat zwei Messungen – Empfehlung basiert vorerst nur darauf.")
    dose_new = round(basis, 1)

    m1, m2 = st.columns([1, 2])
    m1.metric("Neue Tagesdosis (KH = Ca)", f"{dose_new} ml/Tag", f"{round(dose_new - dose_now, 1):+} ml vs. aktuell {dose_now:g}")

    with m2:
        for name, r, unit in (("KH", r_kh, "dKH"), ("Ca", r_ca, "mg/l")):
            if r is not None:
                drift = (dose_new - r["need"]) / r["mpe"]
                if abs(drift) < 0.005 * (1 if unit == "dKH" else 10):
                    txt = "bleibt stabil"
                else:
                    txt = f"{'steigt' if drift > 0 else 'sinkt'} um ca. {abs(drift):.2f} {unit}/Tag"
                st.write(f"**{name}** (Verbrauch {r['need']:.1f} ml/Tag): Wert {txt}.")

        if len(needs) == 2:
            diff = abs(needs["KH"] - needs["Ca"])
            mean = (needs["KH"] + needs["Ca"]) / 2.0
            noise = r_kh["err"] + r_ca["err"]
            if mean > 0 and diff / mean > ABWEICHUNG_WARN and diff > noise:
                hoeher = "KH" if needs["KH"] > needs["Ca"] else "Ca"
                st.warning(f"⚖️ KH- und Ca-Verbrauch weichen um {diff:.1f} ml/Tag ab (**{hoeher}** höher), mehr als die "
                           f"Messungenauigkeit (± {noise:.0f} ml/Tag). Mit gleicher Dosis driftet ein Wert langsam weg. "
                           f"Messungen gegenprüfen und weiter beobachten.")
            else:
                st.success("⚖️ KH- und Ca-Verbrauch passen zusammen (im Rahmen der Messgenauigkeit) – gleiche Dosis ist stimmig.")

    if st.button("✅ Neue gemeinsame Tagesdosis dauerhaft aktivieren"):
        if not (kh_ok and ca_ok and setup_ok):
            st.error("❌ Ein Sheet wurde nicht sauber geladen – Aktivieren blockiert. Seite neu laden.")
            st.stop()
        mark = {"Datum": date_str, "Wert": None, "Zugabe": 0.0, "IntervallDosis": float(dose_new)}
        new_kh = pd.concat([df_kh, pd.DataFrame([mark])], ignore_index=True)
        new_ca = pd.concat([df_ca, pd.DataFrame([mark])], ignore_index=True)
        v = dict(setup_values)
        v.update({"Volumen": vol, "KH_Brand": brand_kh, "CA_Brand": brand_ca, "KH_Dosis": dose_new,
                  "CA_Dosis": dose_new, "KH_Faktor": kh_f, "CA_Faktor": ca_f, "KH_Ziel": target_kh,
                  "CA_Ziel": target_ca, "Strategie": strategie,
                  "KH_Verbrauch": round(needs.get("KH", setup_values["KH_Verbrauch"]), 1),
                  "CA_Verbrauch": round(needs.get("Ca", setup_values["CA_Verbrauch"]), 1)})
        save_sheet("KH", new_kh, kh_ok)
        save_sheet("CA", new_ca, ca_ok)
        save_sheet("Setup", build_setup_df(v), setup_ok)
        st.success(f"Dosis {dose_new} ml/Tag für KH und Ca gespeichert (Änderung ab {date_str} protokolliert).")
        st.rerun()

# --- Details je Parameter ---
res1, res2 = st.columns(2)


def render_param(col, r, name, brand, unit, target):
    with col:
        st.subheader(f"{name} – Auswertung")
        if r is None:
            st.info("Wartet auf mind. 2 Messungen an verschiedenen Tagen …")
            return
        st.metric(f"Verbrauch {brand}", f"{r['need']:.1f} ml/Tag", f"± {r['err']:.0f} ml/Tag Messgenauigkeit",
                  delta_color="off")
        st.info(f"💡 **Basis:** {r['d0']} ({r['v0']:g} {unit}) → {r['d1']} ({r['v1']:g} {unit}), {r['tage']} Tage; "
                f"Pumpe {r['pumpe']:g} ml, Einzelgaben {r['ml_extra']:g} ml.")
        if r["tage"] < 3:
            st.warning("Intervall unter 3 Tagen – Ergebnis ist durch Messfehler sehr ungenau.")
        if r["raw_negativ"]:
            st.warning("Der Wert stieg stärker, als die Zugaben erklären – Verbrauch auf 0 begrenzt. Messung prüfen.")
        if r["ml_pending"] > 0:
            st.caption(f"Seit der letzten Messung gebucht: {r['ml_pending']:g} ml → geschätzter Ist-Wert "
                       f"≈ {r['est_now']:.2f} {unit}.")
        if r["up"] > 0:
            txt = (f"🔺 **Einmalgabe:** ca. **{r['up']} ml** {brand}, um Richtung Wunschwert ({target:g} {unit}) zu kommen.")
            if r["begrenzt"]:
                txt += f" Limit +{r['max_step']:g} {unit} pro Tag – Rest auf mehrere Tage verteilen."
            txt += " Hinweis: Eine Einzelgabe nur einer Lösung verschiebt das KH/Ca-Mengenverhältnis (siehe Bilanz unten)."
            st.warning(txt)
        else:
            st.success("🎯 Wunschwert erreicht – keine Einmalgabe nötig.")
        with st.expander("🔍 Rechenweg"):
            st.write(
                f"- {r['vol']:g} L, Faktor {r['factor']:g} → **{r['mpe']:.2f} ml pro 1 {unit}** im Becken\n"
                f"- Pumpe: {r['pumpe']:g} ml in {r['tage']} Tagen\n"
                f"- Einzelgaben im Intervall: {r['ml_extra']:g} ml\n"
                f"- Wertänderung: {r['aenderung']:+g} {unit}\n"
                f"- Verbrauch = Pumpe + Einzelgaben − Änderung × {r['mpe']:.2f} = "
                f"**{r['pumpe'] + r['ml_extra'] - r['aenderung'] * r['mpe']:.0f} ml** → / {r['tage']} Tage"
            )


render_param(res1, r_kh, "KH", brand_kh, "dKH", target_kh)
render_param(res2, r_ca, "Ca", brand_ca, "mg/l", target_ca)

# --- Mengenbilanz (Ionenverschiebung im Blick) ---
st.divider()
st.header("⚖️ Mengenbilanz KH vs. Ca (letzte 30 Tage)")
try:
    dts_kh = pd.to_datetime(df_kh["Datum"], format="%Y-%m-%d", errors="coerce")
    dts_ca = pd.to_datetime(df_ca["Datum"], format="%Y-%m-%d", errors="coerce")
    if df_kh.empty or df_ca.empty or dts_kh.min() is pd.NaT or dts_ca.min() is pd.NaT:
        raise ValueError
    start = max(today() - timedelta(days=30), dts_kh.min().date(), dts_ca.min().date())
    p_kh, e_kh = dosed_total(df_kh, dose_on_kh, start, today())
    p_ca, e_ca = dosed_total(df_ca, dose_on_ca, start, today())
    tot_kh, tot_ca = p_kh + e_kh, p_ca + e_ca
    b1, b2, b3 = st.columns(3)
    b1.metric(f"{brand_kh}", f"{tot_kh:.0f} ml", f"davon Einzelgaben {e_kh:.0f} ml", delta_color="off")
    b2.metric(f"{brand_ca}", f"{tot_ca:.0f} ml", f"davon Einzelgaben {e_ca:.0f} ml", delta_color="off")
    b3.metric("Differenz (KH − Ca)", f"{tot_kh - tot_ca:+.0f} ml")
    st.caption(f"Zeitraum {start} bis heute (Pumpe bis gestern + alle Einzelgaben).")
    mean_tot = (tot_kh + tot_ca) / 2.0
    if mean_tot > 0 and abs(tot_kh - tot_ca) / mean_tot > 0.05:
        weniger = brand_ca if tot_ca < tot_kh else brand_kh
        st.warning(f"Es wurde deutlich unterschiedlich viel dosiert. Auf Dauer droht eine Ionenverschiebung. "
                   f"Von **{weniger}** wurden {abs(tot_kh - tot_ca):.0f} ml weniger zugegeben.")
    else:
        st.success("Dosiermengen von KH und Ca sind im Gleichgewicht.")
except Exception:
    st.caption("Bilanz erscheint, sobald beide Sheets Einträge haben.")

# ---------------------------------------------------------------------
#  Historie & Editor
# ---------------------------------------------------------------------
st.divider()


def history_block(col, df, brand, sheet, ok, key):
    with col:
        st.subheader(f"{brand} – Verlauf & Editor")
        if df.empty:
            st.caption("Noch keine Einträge.")
            return
        plot = df.copy()
        plot["Datum_dt"] = pd.to_datetime(plot["Datum"], errors="coerce")
        plot = plot.dropna(subset=["Wert", "Datum_dt"])
        if not plot.empty:
            st.line_chart(plot.set_index("Datum_dt")["Wert"])

        st.caption("Zeilen direkt bearbeiten, mit dem Papierkorb löschen oder unten neue anfügen. "
                   "Datum als JJJJ-MM-TT. **IntervallDosis** = Pumpendosis ml/Tag, gültig ab diesem Eintrag "
                   "(Zeilen ohne Messwert = reine Einzelgabe bzw. Dosisänderung).")
        ver = st.session_state.get(f"ed_ver_{key}", 0)
        edited = st.data_editor(
            df, num_rows="dynamic", use_container_width=True, key=f"ed_{key}_{ver}",
            column_config={
                "Datum": st.column_config.TextColumn("Datum"),
                "Wert": st.column_config.NumberColumn("Wert", format="%.2f"),
                "Zugabe": st.column_config.NumberColumn("Zugabe (ml)", format="%.1f"),
                "IntervallDosis": st.column_config.NumberColumn("IntervallDosis (ml/Tag)", format="%.1f"),
            },
        )
        if st.button(f"💾 Änderungen {key} speichern", key=f"save_ed_{key}"):
            e = edited.dropna(subset=["Datum"])
            e = e[e["Datum"].astype(str).str.strip() != ""]
            new_df = clean_dataframe(e)
            bad = pd.to_datetime(new_df["Datum"], format="%Y-%m-%d", errors="coerce").isna()
            if bad.any():
                st.error("Ungültiges Datum in: " + ", ".join(new_df.loc[bad, "Datum"].astype(str)) + " (Format JJJJ-MM-TT).")
            else:
                save_sheet(sheet, new_df, ok)
                st.session_state[f"ed_ver_{key}"] = ver + 1
                st.success("Gespeichert!")
                st.rerun()


with st.expander("📊 Historie & Verlauf", expanded=False):
    h1, h2 = st.columns(2)
    history_block(h1, df_kh, brand_kh, "KH", kh_ok, "KH")
    history_block(h2, df_ca, brand_ca, "CA", ca_ok, "CA")
