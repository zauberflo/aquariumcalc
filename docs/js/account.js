// Benutzerprofil über Firebase Authentication (REST). Es verwahrt nur den Schlüssel zur Sicherung (cloud.js).
// Das Gerät bleibt danach nicht angemeldet: Zum Sichern genügt der Schlüssel, für alles andere wird das
// Passwort neu gefragt.
import { CloudError } from './cloud.js';
import { isSecret } from './crypt.js';
import { lang, t } from './i18n.js';

const AGAIN = ['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_NOT_FOUND', 'INVALID_ID_TOKEN'];
const WRONG = ['INVALID_LOGIN_CREDENTIALS', 'EMAIL_NOT_FOUND', 'INVALID_PASSWORD'];
export function explain({ code }) {
  if (AGAIN.includes(code)) return t`Bitte melde dich noch einmal an.`;
  if (WRONG.includes(code)) return t`E-Mail-Adresse oder Passwort stimmt nicht.`;
  const weak = t`Das Passwort ist zu einfach. Nimm ein längeres.`;
  const off = t`Profile sind in AquaCalc noch nicht freigeschaltet.`;
  return {
    offline: t`Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.`,
    denied: t`Der Speicher lehnt den Zugriff gerade ab. Versuch es später noch einmal.`,
    EMAIL_EXISTS: t`Zu dieser E-Mail-Adresse gibt es schon ein Profil. Melde dich damit an.`,
    INVALID_EMAIL: t`Diese E-Mail-Adresse stimmt nicht.`,
    WEAK_PASSWORD: weak, PASSWORD_DOES_NOT_MEET_REQUIREMENTS: weak,
    USER_DISABLED: t`Dieses Profil ist gesperrt.`,
    TOO_MANY_ATTEMPTS_TRY_LATER: t`Zu viele Versuche. Warte ein paar Minuten.`,
    OPERATION_NOT_ALLOWED: off, CONFIGURATION_NOT_FOUND: off,
  }[code] ?? t`Das hat nicht geklappt. Versuch es später noch einmal.`;
}
/** Die Anmeldung gilt nicht mehr, etwa nach einem neuen Passwort: neu anmelden. */
export const isExpired = (e) => [...AGAIN, 'USER_DISABLED'].includes(e.code);

/** config.authEmulator: Port des Auth-Emulators, nur für Tests. */
export function createAccount({ apiKey, authEmulator }, server, fetchFn = (...a) => fetch(...a)) {
  const base = authEmulator ? `http://localhost:${authEmulator}/` : 'https://';
  // X-Firebase-Locale bestimmt die Sprache der E-Mails und der Seite hinter dem Link darin.
  async function post(path, body) {
    let res;
    try {
      res = await fetchFn(`${base}${path}?key=${apiKey}`, {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'Content-Type': 'application/json', 'X-Firebase-Locale': lang }, body: JSON.stringify(body),
      });
      if (res.ok) return await res.json();
    } catch (e) { throw new CloudError('offline', String(e)); }
    const { error } = await res.json().catch(() => ({}));
    // Manche Meldungen haben einen Zusatz: „WEAK_PASSWORD : Password should be …“
    throw new CloudError((error?.message ?? '').split(' ')[0] || 'error', error?.message);
  }
  const call = (method, body) => post(`identitytoolkit.googleapis.com/v1/accounts:${method}`, body);
  const signIn = (email, password) => call('signInWithPassword', { email, password, returnSecureToken: true });
  const profileOf = ({ localId }) => server.docPath(`profiles/${localId}`);

  async function readSecret(user) {
    try {
      const s = (await server.rest(profileOf(user), { token: user.idToken })).fields?.s?.stringValue;
      return isSecret(s) ? s : null;
    } catch (e) { if (e.code === 'missing') return null; throw e; }
  }
  /** Liefert den Schlüssel des Profils und legt beim ersten Mal `fresh` als solchen ab. */
  async function unlock(user, fresh) {
    let secret = await readSecret(user);
    if (!secret) {
      try {
        await server.rest(`${profileOf(user)}?currentDocument.exists=false`, { method: 'PATCH', token: user.idToken, body: { fields: { s: { stringValue: fresh } } } });
        secret = fresh;
      } catch (e) {
        // Ein zweites Gerät war im selben Moment schneller: dessen Schlüssel gilt.
        secret = await readSecret(user);
        if (!secret) throw e;
      }
    }
    await server.create(secret);
    return secret;
  }

  // Gesichert wird erst, wenn die Adresse bestätigt ist: Bei einem Tippfehler ginge
  // „Passwort vergessen“ sonst ins Leere oder an jemand Fremden.
  const sendMail = (idToken) => call('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken });
  const isConfirmed = async (idToken) => (await call('lookup', { idToken })).users?.[0]?.emailVerified === true;
  async function renew(refresh) {
    const r = await post('securetoken.googleapis.com/v1/token', { grant_type: 'refresh_token', refresh_token: refresh });
    return { idToken: r.id_token, localId: r.user_id };
  }

  return {
    /** Legt das Profil an und liefert, womit sich die Bestätigung später abfragen lässt. */
    async register(email, password) {
      const { idToken, refreshToken } = await call('signUp', { email, password, returnSecureToken: true });
      await sendMail(idToken).catch((e) => console.warn(e)); // lässt sich noch einmal anfordern
      return refreshToken;
    },
    /** `{ secret }`, oder `{ refresh }`, solange die Adresse nicht bestätigt ist. */
    async login(email, password, fresh) {
      const user = await signIn(email, password);
      return await isConfirmed(user.idToken) ? { secret: await unlock(user, fresh) } : { refresh: user.refreshToken };
    },
    /** Schlüssel des Profils, sobald die Adresse bestätigt ist, sonst `null`. */
    async confirmed(refresh, fresh) {
      const user = await renew(refresh);
      return await isConfirmed(user.idToken) ? unlock(user, fresh) : null;
    },
    resendMail: async (refresh) => sendMail((await renew(refresh)).idToken),
    /** Ob es die Adresse gibt, verrät Firebase nicht, und AquaCalc auch nicht. */
    async resetPassword(email) {
      try { await call('sendOobCode', { requestType: 'PASSWORD_RESET', email }); } catch (e) { if (e.code !== 'EMAIL_NOT_FOUND') throw e; }
    },
    /** Löscht Sicherung, Schlüssel und Profil. Bricht es ab, lässt es sich wiederholen. */
    async remove(email, password) {
      const user = await signIn(email, password);
      const secret = await readSecret(user);
      if (secret) {
        await server.destroy(secret);
        await server.rest(profileOf(user), { method: 'DELETE', token: user.idToken });
      }
      await call('delete', { idToken: user.idToken });
    },
  };
}
