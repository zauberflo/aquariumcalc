// Holt die Messwerte der Geräte vom Dienst in push-service/. Gemerkt werden sie nur, solange die App offen ist;
// dauerhaft bleiben die Tagesmittel als Messungen im Aquarium.
import { pushUrl } from './firebase-config.js';

const HOUR = 36e5;
const states = new Map(); // Schlüssel → {state: 'ok' | 'offline', at, hours}
export const available = !!pushUrl;
export const stateOf = (key) => states.get(key);
export const preset = (key, state) => states.set(key, state); // Demo

async function api(key, method, query = '') {
  const res = await fetch(`${pushUrl}/v1/values/${key}${query}`, { method, credentials: 'omit', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Object.assign(new Error(`Dienst: ${res.status}`), { code: res.status });
  return res.json();
}
export const register = (key) => api(key, 'PUT');
export const drop = (key) => { states.delete(key); return api(key, 'DELETE').catch((e) => console.warn(e)); };

/** Neuer Stand eines Geräts. mayCreate: Kennt der Dienst es nicht (mehr), neu anlegen, zum Beispiel nach „Rückgängig“. */
export async function pull(key, mayCreate) {
  const old = states.get(key);
  try {
    // Beim ersten Mal alles, danach nur die Stunden seit der letzten bekannten
    const from = old?.hours?.length ? Math.max(...old.hours.map((h) => h.hour)) : 0;
    let got;
    try { got = await api(key, 'GET', `?since=${from}`); } catch (e) {
      if (e.code !== 404 || !mayCreate) throw e;
      await register(key);
      got = { at: 0, hours: [] };
    }
    const hours = [...(old?.hours ?? []).filter((h) => h.hour < from), ...got.hours].filter((h) => h.hour > Date.now() / HOUR - 41 * 24);
    states.set(key, { state: 'ok', at: got.at, hours });
  } catch (e) { console.warn(e); states.set(key, { at: 0, hours: [], ...old, state: 'offline' }); }
  return states.get(key);
}
