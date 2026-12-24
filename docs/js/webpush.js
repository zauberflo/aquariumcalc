// Mitteilungen im Voraus: welche wann kommt, und verschlüsselt für genau ein Gerät (RFC 8291, aes128gcm).
import { addDays, daysBetween } from './calc.js';

const MAX = 60; // Mitteilungen im Voraus, dieselbe Grenze steht in push-service/worker.js
const AHEAD = 400; // Tage
const GRACE = 10 * 6e4; // eben erst fällige mitgeben, der Dienst lässt schon verschickte weg

// Ein Gerät schreibt auch für die anderen des Profils, deshalb gilt hier deren Sprache und nicht t`…`
const TEXT = {
  de: { many: (n) => `${n} Aufgaben fällig`, since: (d) => (d < 1 ? 'Heute fällig' : d === 1 ? 'Seit gestern fällig' : `Seit ${d} Tagen fällig`), test: 'Mitteilungen kommen auf diesem Gerät an.' },
  en: { many: (n) => `${n} tasks due`, since: (d) => (d < 1 ? 'Due today' : d === 1 ? 'Due since yesterday' : `Due for ${d} days`), test: 'Notifications work on this device.' },
};
const words = (lang) => TEXT[lang] ?? TEXT.en;

/** Zeitpunkt, zu dem es am Tag `day` in der Zeitzone `tz` `hour` Uhr ist */
export function instant(day, hour, tz) {
  const want = Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00Z`);
  const f = new Intl.DateTimeFormat('sv', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' });
  const shift = (at) => Date.parse(`${f.format(at).replace(' ', 'T')}Z`) - at;
  return want - shift(want - shift(want)); // zweimal, damit es auch am Tag der Zeitumstellung stimmt
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
function message(due, day, { lang }, base) {
  const w = words(lang);
  const names = [...new Set(due.map((x) => x.uid))];
  const link = new URL(base);
  link.search = new URLSearchParams({ aquarium: due[0].uid });
  const navigate = link.href;
  if (due.length === 1) return { title: due[0].text, body: `${w.since(daysBetween(due[0].date, day))}${due[0].name && ` · ${due[0].name}`}`, navigate };
  const list = (uid) => due.filter((x) => x.uid === uid).map((x) => x.text).join(', ');
  const body = names.length === 1 ? `${cut(list(names[0]), 200)}${due[0].name && ` · ${due[0].name}`}`
    : cut(names.map((uid) => `${due.find((x) => x.uid === uid).name || 'AquaCalc'}: ${list(uid)}`).join(' · '), 300);
  return { title: w.many(due.length), body, navigate };
}

/**
 * Eine Mitteilung je Tag, solange etwas fällig ist, als [[Zeitpunkt, Mitteilung], …].
 * tasks: [{uid, name, text, date}] aller Aquarien; device: {hour, tz, lang}; base: Adresse der App.
 */
export function forecast(tasks, device, base, now = Date.now()) {
  const sorted = [...tasks].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.text < b.text ? -1 : a.text > b.text ? 1 : a.uid < b.uid ? -1 : 1));
  if (!sorted.length) return [];
  const today = new Intl.DateTimeFormat('sv', { timeZone: device.tz }).format(now);
  const out = [];
  for (let i = Math.max(0, daysBetween(today, sorted[0].date)); i <= AHEAD && out.length < MAX; i++) {
    const day = addDays(today, i);
    const at = instant(day, device.hour, device.tz);
    if (at >= now - GRACE) out.push([at, message(sorted.filter((x) => x.date <= day), day, device, base)]);
  }
  return out;
}
export const testMessage = ({ lang }, base) => ({ title: 'AquaCalc', body: words(lang).test, navigate: base });

// --- Verschlüsselung ---
const enc = new TextEncoder();
export const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const unb64url = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

/** Verschlüsselt mehrere Mitteilungen für ein Gerät. Jede hat ein eigenes Salz und damit eigene Schlüssel. */
export async function encryptor({ p256dh, auth }, pair = null) {
  pair ??= await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const theirs = unb64url(p256dh);
  const own = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, ECDH, false, []) }, pair.privateKey, 256);
  const hkdf = async (secret, salt, info, length) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info },
    await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), length * 8));
  const ikm = await hkdf(shared, unb64url(auth), join(enc.encode('WebPush: info\0'), theirs, own), 32);
  return async (text, salt = crypto.getRandomValues(new Uint8Array(16))) => {
    const key = await crypto.subtle.importKey('raw', await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
    const iv = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12);
    const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), [2]));
    return b64url(join(salt, [0, 0, 16, 0, own.length], own, new Uint8Array(body)));
  };
}
/** Dieses Format zeigt iOS ab 18.4 auch ohne Service Worker an. */
export const wrap = (note, lang) => JSON.stringify({ web_push: 8030, notification: { ...note, lang } });
