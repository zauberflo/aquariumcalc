// Abgleich mit dem Apps Script im eigenen Google Sheet.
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

export async function call({ url, key }, body, fetchFn = fetch) {
  let res;
  if (body.entries) body = { ...body, entries: body.entries.map(pack) };
  try {
    // text/plain vermeidet den CORS-Preflight, den Apps Script nicht beantwortet
    res = await fetchFn(url, {
      method: 'POST', redirect: 'follow', credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, key }),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new Error('Google Sheet nicht erreichbar. Internet und Freigabe „Jeder“ prüfen.');
  }
  let data;
  try { data = await res.json(); } catch {
    throw new Error('Das Skript antwortet nicht wie erwartet. Bereitstellung als Web-App prüfen.');
  }
  if (!data.ok) {
    throw new Error(data.error === 'key'
      ? 'Der Schlüssel passt nicht. Skript erneut kopieren und neu bereitstellen.'
      : 'Fehler im Skript: ' + data.error);
  }
  if (Array.isArray(data.entries)) data.entries = data.entries.map(unpack);
  return data;
}
