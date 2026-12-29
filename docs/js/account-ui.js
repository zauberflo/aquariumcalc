// Oberfläche für Profil und Google Drive: Karten im Setup, Hinweise auf der Startseite und die Blätter dazu.
import { createAccount, explain, isExpired } from './account.js';
import { createCloud, createServer } from './cloud.js';
import { newSecret } from './crypt.js';
import { createDrive } from './drive.js';
import * as config from './firebase-config.js';
import { lang, locale, t } from './i18n.js';

export const privacyPage = lang === 'en' ? 'privacy.html' : 'datenschutz.html';

/**
 * app: { openSheet, toast, esc, render, sheet, tanks, photos, photosReady, applied(), removed(id), synced() }
 * Fehlt die Einrichtung (firebase-config.js), bleiben alle Karten leer und alle Aufrufe ohne Wirkung.
 */
export function createAccountUi(app, { firebaseConfig = config.firebaseConfig, driveClientId = config.driveClientId } = {}) {
  const { openSheet, toast, esc, render, sheet, tanks, photos } = app;
  const $ = (sel) => sheet.querySelector(sel);

  const server = firebaseConfig && createServer(firebaseConfig);
  const account = server && createAccount(firebaseConfig, server);
  const cloud = server && createCloud({ server, tanks, hooks: {
    changed: () => { app.applied(); driveSoon(); },
    removed: app.removed,
    status: () => { const p = $('#acc-state'); if (p) p.textContent = vaultText(); render(); app.synced(); },
    closed: () => { app.synced(); toast(t`Dein Profil wurde gelöscht. Deine Aquarien bleiben auf diesem Gerät.`); render(); },
  } });
  const drive = driveClientId ? createDrive({ clientId: driveClientId }) : null;

  // --- Profil -----------------------------------------------------------
  const when = (ms) => new Date(ms).toLocaleString(locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  function vaultText() {
    const v = cloud.state.vault;
    if (!v) return '';
    const last = v.at ? t`Zuletzt abgeglichen ${when(v.at)}.` : t`Noch nichts gesichert.`;
    const why = { offline: t`AquaCalc wartet auf Internet.`, denied: t`Der Speicher lehnt die Sicherung gerade ab.`,
      big: t`Ein Aquarium ist zu groß für das Profil. Sichere es als Datei.`, error: t`Es hat zuletzt nicht geklappt. AquaCalc versucht es weiter.` }[cloud.trouble()];
    return why ? `${last} ${why}` : last;
  }
  const waitText = () => (cloud.state.wait.refresh
    ? t`Bestätige deine E-Mail-Adresse ${cloud.state.wait.mail}. Tippe dazu auf den Link in der E-Mail, die du bekommen hast.`
    : t`Melde dich einmal neu an, damit AquaCalc prüfen kann, ob ${cloud.state.wait.mail} bestätigt ist.`);

  function accountCard() {
    if (!cloud) return '';
    const { wait, vault } = cloud.state;
    const head = `<section class="card stack"><h2>${t`Profil`}</h2>`;
    if (wait) {
      return `${head}<div class="note warn"><b>${t`Dein Profil sichert noch nicht.`}</b> ${esc(waitText())}</div>
        <div><button class="btn soft" data-act="acc">${wait.refresh ? t`Bestätigen` : t`Anmelden`}</button></div></section>`;
    }
    if (vault) {
      return `${head}<p class="ok">${t`Angemeldet als ${esc(vault.mail)}`}</p>
        <p class="muted small" id="acc-card">${esc(vaultText())}</p>
        <div class="btns"><button class="btn soft" data-act="accsync">${t`Jetzt abgleichen`}</button>
        <button class="btn soft" data-act="acc">${t`Profil verwalten`}</button></div></section>`;
    }
    return `${head}<p>${t`Mit einem Profil sind deine Aquarien auf allen deinen Geräten und gehen nicht verloren, wenn ein Handy weg ist. Ohne Profil bleibt alles auf diesem Gerät.`}</p>
      <div class="btns"><button class="btn" data-act="accnew">${t`Profil anlegen`}</button>
      <button class="btn soft" data-act="acclogin">${t`Anmelden`}</button></div></section>`;
  }

  /** Führt etwas im Netz aus und sperrt so lange den Knopf. Fehler stehen im Blatt. */
  async function working(btn, label, run) {
    if (btn.disabled) return;
    const before = btn.textContent;
    btn.disabled = true; btn.textContent = label;
    showError('');
    try { await run(); } catch (e) {
      console.warn(e);
      if (btn.isConnected) showError(explain(e));
    }
    if (btn.isConnected) { btn.disabled = false; btn.textContent = before; }
  }
  const showError = (text) => { const p = $('.error'); if (p) p.textContent = text; };
  /** Blatt mit Formular, das erst nach einer Antwort aus dem Netz schließt. */
  function form(title, body, submit) {
    openSheet(title, body);
    const f = $('form');
    f.onsubmit = (ev) => { ev.preventDefault(); submit?.(f); };
    return f;
  }

  function openAccount() {
    if (cloud.state.wait) { waitSheet(); return; }
    const v = cloud.state.vault;
    if (!v) { registerSheet(); return; }
    form(t`Dein Profil`, `<p>${t`Angemeldet als ${esc(v.mail)}`}</p><p class="muted small" id="acc-state" role="status">${esc(vaultText())}</p>
      <p class="muted small">${t`Löschst du ein Aquarium, verschwindet es auf allen Geräten mit diesem Profil.`}</p>
      <button type="button" class="btn soft" id="acc-reset">${t`Passwort ändern`}</button>
      <button type="button" class="btn soft" id="acc-off">${t`Abmelden`}</button>
      <button type="button" class="btn danger" id="acc-delete">${t`Profil löschen …`}</button>
      <p class="small"><a href="${privacyPage}">${t`Datenschutz`}</a></p>`);
    $('#acc-reset').onclick = (e) => working(e.currentTarget, t`Wird gesendet …`, async () => {
      await account.resetPassword(v.mail);
      toast(t`Wir haben dir eine E-Mail geschickt. Dort legst du ein neues Passwort fest.`);
    });
    $('#acc-off').onclick = () => {
      form(t`Abmelden`, `<p>${t`Deine Aquarien bleiben auf diesem Gerät, werden hier aber nicht mehr gesichert. Mit deiner E-Mail-Adresse und deinem Passwort kannst du dich jederzeit wieder anmelden.`}</p>
        <button class="btn">${t`Abmelden`}</button>`, () => { cloud.stop(); sheet.close(); render(); toast(t`Abgemeldet`); });
    };
    $('#acc-delete').onclick = () => deleteSheet(v.mail);
  }

  /** Wechselt in das bestätigte Profil. */
  async function enter(secret, mail) {
    await cloud.start(secret, mail);
    render();
    if (cloud.trouble()) { toast(`${t`Angemeldet.`} ${vaultText()}`); return; }
    const n = tanks.list.filter((x) => cloud.state.vault?.base[x.uid]).length;
    toast(n === 0 ? t`Angemeldet. Was du einträgst, wird ab jetzt gesichert.` : n === 1 ? t`Angemeldet. Dein Aquarium ist gesichert.` : t`Angemeldet. Deine ${n} Aquarien sind gesichert.`);
  }

  let checking = null;
  /** Fragt nach, ob die Adresse inzwischen bestätigt ist, und fängt dann an zu sichern. */
  function checkWait() {
    const w = cloud?.state.wait;
    if (!w?.refresh) return Promise.resolve(false);
    return (checking ??= (async () => {
      try {
        const secret = await account.confirmed(w.refresh, newSecret());
        if (!secret || cloud.state.wait?.mail !== w.mail) return false;
        if (sheet.open && $('#wait-state')) sheet.close();
        await enter(secret, w.mail);
        return true;
      } catch (e) {
        if (isExpired(e) && cloud.state.wait?.refresh === w.refresh) { cloud.state.wait.refresh = ''; cloud.save(); render(); }
        throw e;
      }
    })().finally(() => { checking = null; }));
  }

  /** Das Profil gibt es, aber die Adresse ist noch nicht bestätigt. */
  function waitSheet() {
    const { mail, refresh } = cloud.state.wait;
    form(t`E-Mail-Adresse bestätigen`, `<p id="wait-state">${esc(waitText())}</p>
      ${refresh ? `<p class="muted small">${t`Danach fängt AquaCalc von selbst an zu sichern. Keine E-Mail da? Schau im Spam-Ordner nach und prüfe, ob die Adresse stimmt.`}</p>
        <button type="button" class="btn" id="wait-check">${t`Ich habe bestätigt`}</button>
        <button type="button" class="btn soft" id="wait-resend">${t`E-Mail noch einmal schicken`}</button>`
    : `<button type="button" class="btn" data-act="acclogin">${t`Anmelden`}</button>`}
      <button type="button" class="btn soft" id="wait-off">${t`Abmelden`}</button>
      <button type="button" class="btn danger" id="wait-delete">${t`Adresse falsch? Profil löschen …`}</button>`);
    if (refresh) {
      const again = (e) => { if (isExpired(e) && $('#wait-state')) { cloud.state.wait.refresh = ''; cloud.save(); waitSheet(); } throw e; };
      $('#wait-check').onclick = (e) => working(e.currentTarget, t`Wird geprüft …`, async () => {
        if (!await checkWait().catch(again) && $('#wait-state')) showError(t`Noch nicht bestätigt. Öffne die E-Mail und tippe dort auf den Link.`);
      });
      $('#wait-resend').onclick = (e) => working(e.currentTarget, t`Wird gesendet …`, async () => {
        await account.resendMail(refresh).catch(again);
        toast(t`E-Mail an ${mail} geschickt. Schau auch im Spam-Ordner nach.`);
      });
    }
    $('#wait-off').onclick = () => { cloud.stop(); sheet.close(); render(); toast(t`Abgemeldet`); };
    $('#wait-delete').onclick = () => deleteSheet(mail);
  }

  function deleteSheet(mail) {
    form(t`Profil löschen`, `<p>${t`Dein Profil und alle damit gesicherten Aquarien werden gelöscht. Das lässt sich nicht rückgängig machen.`}</p>
      <p class="muted small">${t`Auf diesem Gerät bleiben deine Aquarien erhalten. Fotos in deinem Google Drive bleiben dort.`}</p>
      <input type="email" autocomplete="username" value="${esc(mail)}" hidden>
      <label class="field"><span>${t`Dein Passwort`}</span><input name="password" type="password" autocomplete="current-password"></label>
      <button class="btn danger" id="do-delete">${t`Endgültig löschen`}</button>`, (f) => {
      const password = f.elements.password.value;
      if (!password) { f.elements.password.focus(); showError(t`Gib zur Sicherheit dein Passwort ein.`); return; }
      working($('#do-delete'), t`Wird gelöscht …`, async () => {
        // Zuerst hier ausschalten, sonst legt ein laufender Durchgang gleich wieder etwas ab.
        const { wait, vault } = cloud.state;
        cloud.stop();
        try { await account.remove(mail, password); } catch (e) { Object.assign(cloud.state, { wait, vault }); cloud.save(); throw e; }
        if (sheet.open) sheet.close();
        render();
        toast(t`Profil gelöscht`);
      });
    });
  }

  const mailField = (value = '') => `<label class="field"><span>${t`E-Mail-Adresse`}</span><input name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(value)}"></label>`;
  function readLogin(f, fresh) {
    const email = f.elements.email.value.trim();
    const password = f.elements.password.value;
    if (!/^\S+@\S+\.\S+$/.test(email)) { f.elements.email.focus(); showError(t`Gib deine E-Mail-Adresse ein.`); return null; }
    if (!password || (fresh && password.length < 8)) { f.elements.password.focus(); showError(fresh ? t`Das Passwort braucht mindestens 8 Zeichen.` : t`Gib dein Passwort ein.`); return null; }
    return { email, password };
  }
  const waitFor = (mail, refresh) => { cloud.state.wait = { mail, refresh }; cloud.save(); render(); };

  function registerSheet() {
    const f = form(t`Profil anlegen`, `<p>${t`Du bekommst eine E-Mail mit einem Link. Sobald du ihn angetippt hast, sichert AquaCalc deine Aquarien von selbst.`}</p>
      ${mailField()}
      <label class="field"><span>${t`Passwort (mindestens 8 Zeichen)`}</span><input name="password" type="password" autocomplete="new-password"></label>
      <p class="muted small">${t`Damit du auch nach „Passwort vergessen“ an deine Aquarien kommst, liegt der Schlüssel dazu beim Profil. Der Betreiber von AquaCalc könnte die gesicherten Daten also technisch lesen.`} <a href="${privacyPage}" target="_blank" rel="noopener">${t`Datenschutz`}</a></p>
      <button class="btn" id="go">${t`Profil anlegen`}</button>
      <button type="button" class="btn soft" data-act="acclogin">${t`Ich habe schon ein Profil`}</button>`, () => {
      const v = readLogin(f, true);
      if (!v) return;
      working($('#go'), t`Wird angelegt …`, async () => {
        waitFor(v.email, await account.register(v.email, v.password));
        if (f.isConnected) waitSheet();
      });
    });
    f.elements.email.focus();
  }

  function loginSheet() {
    const mail = cloud.state.wait?.mail ?? '';
    const f = form(t`Anmelden`, `<p>${t`Deine gesicherten Aquarien kommen auf dieses Gerät. Was hier schon ist, bleibt und wird mitgesichert.`}</p>
      ${mailField(mail)}
      <label class="field"><span>${t`Passwort`}</span><input name="password" type="password" autocomplete="current-password"></label>
      <button class="btn" id="go">${t`Anmelden`}</button>
      <button type="button" class="btn soft" id="reset">${t`Passwort vergessen?`}</button>
      <button type="button" class="btn soft" data-act="accnew">${t`Neues Profil anlegen`}</button>`, () => {
      const v = readLogin(f);
      if (!v) return;
      working($('#go'), t`Wird angemeldet …`, async () => {
        const { secret, refresh } = await account.login(v.email, v.password, newSecret());
        if (refresh) { waitFor(v.email, refresh); if (f.isConnected) waitSheet(); return; }
        if (sheet.open) sheet.close();
        await enter(secret, v.email);
      });
    });
    $('#reset').onclick = (e) => {
      const email = f.elements.email.value.trim();
      if (!email) { f.elements.email.focus(); showError(t`Gib zuerst oben deine E-Mail-Adresse ein.`); return; }
      working(e.currentTarget, t`Wird gesendet …`, async () => {
        await account.resetPassword(email);
        toast(t`Gibt es zu dieser Adresse ein Profil, bekommst du gleich eine E-Mail. Schau auch im Spam-Ordner nach.`);
      });
    };
    f.elements[mail ? 'password' : 'email'].focus();
  }

  // --- Fotos in Google Drive ---------------------------------------------
  let left = 0; // noch zu übertragende Fotos im laufenden Abgleich
  let driveError = '';
  let driveBusy = null;
  let driveAgain = false;
  let driveTimer;
  const allPhotos = () => tanks.list.flatMap((x) => photos.payload(x.id));
  const redirect = () => location.origin + location.pathname.replace(/index\.html$/, '');

  function driveText() {
    if (left) return left === 1 ? t`Noch 1 Foto zu übertragen. Lass die App so lange offen.` : t`Noch ${left} Fotos zu übertragen. Lass die App so lange offen.`;
    if (driveBusy) return t`Gleicht Fotos ab …`;
    const n = drive.pending(allPhotos());
    if (n) return n === 1 ? t`1 Foto ist noch nicht in deinem Google Drive.` : t`${n} Fotos sind noch nicht in deinem Google Drive.`;
    return t`Alle Fotos dieses Geräts sind in deinem Google Drive.`;
  }
  function driveCard() {
    if (!drive) return '';
    const head = `<section class="card stack"><h2>${t`Fotos in deinem Google Drive`}</h2>`;
    if (!drive.connected) {
      return `${head}<p>${t`Mit deinem eigenen Google Drive sind deine Fotos gesichert und auf deinen anderen Geräten zu sehen. AquaCalc sieht dort nur die Fotos, die es selbst ablegt.`}</p>
        ${cloud && !cloud.state.vault ? `<p class="muted small">${t`Für mehrere Geräte brauchst du dazu dein Profil, damit die Fotos zum richtigen Aquarium kommen.`}</p>` : ''}
        <div><button class="btn soft" data-act="driveconnect">${t`Mit Google Drive verbinden`}</button></div></section>`;
    }
    return `${head}<p class="ok">${drive.mail ? t`Verbunden mit ${esc(drive.mail)}` : t`Verbunden`}</p>
      <p class="muted small" id="drive-state" role="status">${esc(driveText())}</p>
      ${driveError ? `<div class="note warn"><b>${t`Fotos nicht vollständig abgeglichen.`}</b> ${esc(driveError)}</div>` : ''}
      ${drive.ready ? '' : `<p class="muted small">${t`Google gibt den Zugang immer nur für eine Stunde frei. Danach holt ihn ein Tipp wieder, meist ohne neue Anmeldung.`}</p>`}
      <div class="btns"><button class="btn soft" data-act="drivesync">${t`Fotos abgleichen`}</button></div>
      <div><button class="btn danger" data-act="driveoff">${t`Google Drive trennen`}</button></div></section>`;
  }
  const driveStatus = () => { const p = document.querySelector('#drive-state'); if (p) p.textContent = driveText(); };

  function driveSync() {
    if (!drive?.ready) return Promise.resolve();
    if (driveBusy) { driveAgain = true; return driveBusy; }
    driveError = '';
    driveBusy = (async () => {
      let shown = 0;
      try {
        await app.photosReady;
        const failed = await drive.sync({ tanks: tanks.list, photos, retag: !!cloud?.state.vault, onProgress(n) {
          left = n;
          driveStatus();
          if (n && ++shown % 10 === 0) render(); // angekommene Fotos schon zeigen
        } });
        if (failed) driveError = failed === 1 ? t`Ein Foto ließ sich nicht lesen.` : t`${failed} Fotos ließen sich nicht lesen.`;
      } catch (e) {
        console.warn(e);
        driveError = e?.name === 'QuotaExceededError' ? t`Der Speicher des Geräts ist voll.` : {
          expired: '', // die Karte zeigt ohnehin, dass ein Tipp nötig ist
          full: t`Dein Google Drive ist voll.`,
          offline: t`Google Drive ist gerade nicht erreichbar. AquaCalc versucht es später weiter.`,
        }[e.code] ?? t`Google Drive lehnt den Zugriff ab. Trenne die Verbindung und verbinde dich neu.`;
      }
    })().finally(() => {
      driveBusy = null; left = 0;
      render();
      if (driveAgain) { driveAgain = false; driveSoon(); }
    });
    driveStatus();
    return driveBusy;
  }
  function driveSoon() {
    clearTimeout(driveTimer);
    if (drive?.ready) driveTimer = setTimeout(driveSync, 1500);
  }
  function driveLogin() {
    try { location.assign(drive.loginUrl(redirect())); } catch { toast(t`Speichern fehlgeschlagen: Der Speicher des Browsers ist voll oder gesperrt.`); }
  }
  /** Rückkehr von der Anmeldung bei Google */
  function driveReturn() {
    const result = drive?.finish(location.hash) ?? '';
    if (!result) return;
    history.replaceState(null, '', location.pathname + location.search); // der Zugang soll nicht in der Adresse stehen
    if (result === 'ok') toast(t`Google Drive ist verbunden`);
    else toast({ cancelled: t`Nicht verbunden. Du hast die Anmeldung bei Google abgebrochen.`,
      scope: t`Nicht verbunden. Setze bei Google das Häkchen für den Zugriff auf Google Drive.`,
      invalid: t`Die Anmeldung passt nicht zu dieser App. Verbinde dich bitte noch einmal.` }[result]);
  }

  // --- Anbindung ----------------------------------------------------------
  return {
    cards: () => accountCard() + driveCard(),
    /** Eine Zeile für das Setup; `off`, wenn etwas zu tun ist */
    summary() {
      if (cloud?.state.wait) return { text: t`Dein Profil sichert noch nicht.`, off: true };
      if (cloud?.trouble()) return { text: vaultText(), off: true };
      if (driveError) return { text: t`Fotos nicht vollständig abgeglichen.`, off: true };
      const vault = cloud?.state.vault;
      return { text: [vault ? t`Angemeldet als ${vault.mail}` : t`Nicht angemeldet`, ...(drive?.connected ? [t`Google Drive verbunden`] : [])].join(' · '), off: false };
    },
    /** Hinweise auf der Startseite, solange etwas zu tun ist */
    notice() {
      let out = '';
      if (cloud?.state.wait) {
        out += `<section class="note warn wide stack"><p><b>${t`Dein Profil sichert noch nicht.`}</b> ${esc(waitText())}</p><div><button class="btn" data-act="acc">${cloud.state.wait.refresh ? t`Bestätigen` : t`Anmelden`}</button></div></section>`;
      }
      if (drive?.connected && !drive.ready && drive.pending(allPhotos())) {
        out += `<section class="note wide stack"><p>${esc(driveText())}</p><div><button class="btn" data-act="drivesync">${t`Jetzt übertragen`}</button></div></section>`;
      }
      return out;
    },
    /** Knopf im Willkommen auf einem neuen Gerät */
    welcome: () => (cloud && !cloud.state.vault && !cloud.state.wait ? `<button class="btn soft" data-act="acclogin">${t`Ich habe schon ein Profil`}</button>` : ''),
    actions: {
      acc: openAccount, accnew: registerSheet, acclogin: loginSheet,
      accsync: () => cloud.sync(true).then(() => toast(vaultText())),
      driveconnect: driveLogin,
      drivesync: () => { if (drive.ready) driveSync(); else driveLogin(); },
      driveoff: () => openSheet(t`Google Drive trennen?`, `<p>${t`Die Fotos bleiben auf diesem Gerät und in deinem Google Drive. Neue Fotos werden nicht mehr übertragen.`}</p>
        <p class="muted small">${t`Den Zugriff selbst entziehst du AquaCalc in deinem Google-Konto unter Sicherheit.`}</p><button class="btn">${t`Trennen`}</button>`, () => { drive.disconnect(); driveError = ''; render(); }),
    },
    get driveOn() { return !!drive?.connected; },
    /** Schlüssel des Profils oder null */
    get secret() { return cloud?.state.vault?.secret ?? null; },
    /** Ohne Profil ist dieses Gerät immer auf dem Stand. */
    get current() { return !cloud?.state.vault || cloud.current; },
    get signedIn() { return !!cloud?.state.vault; },
    /** Nach jeder Änderung an Einträgen, Einstellungen oder Fotos */
    soon() { cloud?.soon(); driveSoon(); },
    /** Vor dem Löschen eines Aquariums */
    forget: (uid) => cloud?.forget(uid),
    /** Alles auf diesem Gerät löschen: zuerst abmelden, damit Profil und Google Drive bleiben. */
    signOut() { cloud?.stop(); drive?.disconnect(); },
    /** Beim Öffnen und bei jeder Rückkehr zur App */
    refresh() {
      if (cloud?.state.wait) checkWait().catch((e) => console.warn(e));
      cloud?.sync(true);
      driveSoon();
    },
    flush: () => cloud?.flush(),
    start() { driveReturn(); this.refresh(); },
  };
}
