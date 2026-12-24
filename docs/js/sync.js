// Abgleich mit dem Apps Script im eigenen Google Sheet.
import { t } from './i18n.js';
const URL_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
const CODE = 'AC1.';

export const newKey = () => (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '');
export const isScriptUrl = (s) => URL_RE.test(s);
export const pairingCode = ({ url, key }) => CODE + btoa(JSON.stringify({ url, key }));

export function readPairingCode(text) {
  if (!text.startsWith(CODE)) return null;
  try {
    const { url, key } = JSON.parse(atob(text.slice(CODE.length)));
    return isScriptUrl(url) && /^[0-9a-f]{64}$/.test(key) ? { url, key } : null;
  } catch { return null; }
}

// Das Skript im Sheet kennt nur feste Spalten. Texte (Tiere, Aufgaben, Notizen) reisen deshalb als
// JSON in der Spalte „param“ – so muss ein bereits eingerichtetes Skript nicht erneuert werden.
const pack = ({ data, ...e }) => (data ? { ...e, param: JSON.stringify(data) } : e);
function unpack(e) {
  if (typeof e?.param !== 'string' || !e.param.startsWith('{')) return e;
  try { return { ...e, param: 'doc', data: JSON.parse(e.param) }; } catch { return e; }
}

export const ERRORS = {
  key: t`Der Schlüssel passt nicht. Skript erneut kopieren und neu bereitstellen.`,
  drive: t`Das Skript darf noch nicht auf dein Google Drive zugreifen, oder der Speicher dort ist voll. Im Apps Script einmal „einrichten“ ausführen, in älteren Fassungen heißt es „fotosErlauben“.`,
  remind: t`Das Skript darf noch keine Mitteilungen verschicken. Im Apps Script einmal „einrichten“ ausführen und den Zugriff bestätigen.`,
  push: t`Der Mitteilungsdienst hat abgelehnt. Schalte die Mitteilungen aus und wieder ein.`,
  action: t`Im Sheet läuft noch eine ältere Fassung des Skripts.`,
};

export async function call({ url, key }, body, fetchFn = fetch, timeout = 45000) {
  let res;
  if (body.entries) body = { ...body, entries: body.entries.map(pack) };
  try {
    // text/plain vermeidet den CORS-Preflight, den Apps Script nicht beantwortet
    res = await fetchFn(url, {
      method: 'POST', redirect: 'follow', credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error(t`Google Sheet nicht erreichbar. Internet und Freigabe „Jeder“ prüfen.`);
  }
  let data;
  try { data = await res.json(); } catch {
    throw new Error(t`Das Skript antwortet nicht wie erwartet. Bereitstellung als Web-App prüfen.`);
  }
  if (!data.ok) {
    throw Object.assign(new Error(ERRORS[data.error] ?? `${t`Fehler im Skript:`} ` + data.error), { code: data.error });
  }
  if (Array.isArray(data.entries)) data.entries = data.entries.map(unpack);
  return data;
}

/**
 * Überträgt fehlende Bilder in beide Richtungen. remote ist die Fotoliste aus der Antwort auf „sync“.
 * Jedes Bild reist einzeln: Nach einem Abbruch geht es beim nächsten Abgleich mit dem Rest weiter.
 * alive() ist falsch, sobald das Aquarium getrennt oder gelöscht wurde. Liefert die Zahl fehlgeschlagener Bilder.
 */
export async function syncPhotos({ conf, remote, photos, tank, alive, onProgress = () => {}, fetchFn = fetch }) {
  await photos.merge(remote, tank);
  const { up, down } = photos.missing(remote, tank);
  let left = up.length + down.length;
  let failed = 0;
  onProgress(left);
  const send = (body) => call(conf, body, fetchFn, 120000);
  const run = async (queue, job) => {
    for (let id; alive() && (id = queue.shift());) {
      try { await job(id); } catch (err) {
        // Inzwischen anderswo gelöscht oder einzeln nicht lesbar: mit den übrigen weitermachen
        if (err.code === 'missing') failed++;
        else if (err.code !== 'gone') { up.length = down.length = 0; throw err; }
      }
      onProgress(--left);
    }
  };
  await run(up, async (id) => {
    const jpeg = await photos.jpeg(id);
    if (jpeg && alive()) await send({ action: 'photoput', id, jpeg });
  });
  const byId = new Map(remote.map((p) => [p?.id, p]));
  const pull = async (id) => {
    const { jpeg } = await send({ action: 'photoget', id });
    if (alive()) await photos.receive(byId.get(id), jpeg, tank);
  };
  const results = await Promise.allSettled([run(down, pull), run(down, pull), run(down, pull)]);
  const bad = results.find((r) => r.status === 'rejected');
  if (bad) throw bad.reason;
  return failed;
}
