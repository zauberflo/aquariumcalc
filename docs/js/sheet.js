// Abschied vom Google Sheet: Bis Dezember 2026 glichen sich Geräte über ein Apps Script im eigenen Sheet ab.
// Ein noch verbundenes Gerät holt hier ein letztes Mal alles ab. Hochgeladen wird nichts mehr.
import { t } from './i18n.js';

// Das Skript kennt nur feste Spalten. Texte (Tiere, Aufgaben, Notizen) stehen deshalb als JSON in „param“.
function unpack(e) {
  if (typeof e?.param !== 'string' || !e.param.startsWith('{')) return e;
  try { return { ...e, param: 'doc', data: JSON.parse(e.param) }; } catch { return e; }
}

/** Fehler mit `code` kommen vom Skript selbst, ohne `code` war es nicht erreichbar. */
export async function call({ url, key }, body, fetchFn = fetch) {
  let res;
  try {
    // text/plain vermeidet den CORS-Preflight, den Apps Script nicht beantwortet
    res = await fetchFn(url, {
      method: 'POST', redirect: 'follow', credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key }),
      signal: AbortSignal.timeout(90000),
    });
    res = await res.json();
  } catch { throw new Error(t`Das Google Sheet ist nicht erreichbar.`); }
  if (!res.ok) throw Object.assign(new Error(t`Das Google Sheet lehnt den Zugriff ab.`), { code: String(res.error) });
  return res;
}

/** Meldet Mitteilungen ab, die eine frühere Fassung des Skripts an dieses Gerät schickt. id: Kennung dort oder leer. */
export async function stopReminders(conf, id, fetchFn) {
  if (!id) return;
  try { await call(conf, { action: 'remind', remind: { id, off: true } }, fetchFn); } catch (e) {
    if (!e.code) throw e; // Fassungen ohne Mitteilungen kennen den Aufruf nicht, dort ist nichts abzumelden
  }
}

/**
 * Holt Einträge, Einstellungen und fehlende Fotos und meldet die Mitteilungen ab. Wirft, wenn etwas davon später
 * noch einmal versucht werden sollte. alive() ist falsch, sobald das Aquarium getrennt oder gelöscht wurde.
 */
export async function fetchLast({ conf, store, photos, tank, alive, remindId, fetchFn }) {
  const res = await call(conf, { action: 'sync', entries: [] }, fetchFn);
  if (!alive()) return;
  store.merge({ settings: res.settings, entries: (res.entries ?? []).map(unpack) }, 'sync');
  const list = Array.isArray(res.photos) ? res.photos : []; // die erste Fassung des Skripts kannte keine Fotos
  await photos.merge(list, tank);
  const byId = new Map(list.map((p) => [p?.id, p]));
  const queue = photos.missing(list, tank);
  const pull = async () => {
    for (let id; alive() && (id = queue.shift());) {
      try {
        const { jpeg } = await call(conf, { action: 'photoget', id }, fetchFn);
        if (alive()) await photos.receive(byId.get(id), jpeg, tank);
      } catch (e) {
        if (!['gone', 'missing'].includes(e.code)) { queue.length = 0; throw e; } // im Google Drive von Hand gelöscht: weiter
      }
    }
  };
  const bad = (await Promise.allSettled([pull(), pull(), pull()])).find((r) => r.status === 'rejected');
  if (bad) throw bad.reason;
  if (alive()) await stopReminders(conf, remindId, fetchFn);
}
