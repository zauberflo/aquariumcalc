// Verschlüsselung der gesicherten Aquarien. Aus dem Schlüssel des Profils entstehen die Kennung des
// Datensatzes und der Schlüssel für AES-GCM. Firebase sieht nur Kennung, Zeitstempel und Verschlüsseltes.
const enc = new TextEncoder();
const dec = new TextDecoder();

export const isSecret = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{22}$/.test(s);
export const newSecret = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 22);

export const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** Gepackt als Bytes; das erste Byte nennt das Format (z = gepackt, j = JSON). */
async function pack(value) {
  const bytes = enc.encode(JSON.stringify(value));
  const zip = typeof CompressionStream !== 'undefined';
  const body = zip ? await pipe(bytes, new CompressionStream('deflate-raw')) : bytes;
  const out = new Uint8Array(body.length + 1);
  out[0] = (zip ? 'z' : 'j').charCodeAt(0);
  out.set(body, 1);
  return out;
}
async function unpack(bytes) {
  const body = bytes.slice(1);
  return JSON.parse(dec.decode(bytes[0] === 'z'.charCodeAt(0) ? await pipe(body, new DecompressionStream('deflate-raw')) : body));
}

export async function openBox(secret) {
  const digest = (label) => crypto.subtle.digest('SHA-256', enc.encode(`aquacalc:vault-${label}:${secret}`));
  const room = Array.from(new Uint8Array(await digest('room')), (b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', await digest('key'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    room,
    // Der Name des Datensatzes ist mit gesichert: Inhalte lassen sich nicht vertauschen.
    async seal(name, value) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, key, await pack(value));
      const out = new Uint8Array(12 + body.byteLength);
      out.set(iv);
      out.set(new Uint8Array(body), 12);
      return out;
    },
    unseal: async (name, bytes) => unpack(new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(name) }, key, bytes.slice(12)))),
  };
}
