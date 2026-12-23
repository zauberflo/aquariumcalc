// Liest den Aufnahmetag aus einem JPEG, damit ältere Fotos nicht unter dem heutigen Tag landen.
import { isIsoDate } from './calc.js';

/** buffer: Anfang der Datei als ArrayBuffer. Liefert 'JJJJ-MM-TT' oder ''. */
export function takenOn(buffer) {
  try {
    const v = new DataView(buffer);
    if (v.getUint16(0) !== 0xffd8) return '';
    for (let at = 2; at + 10 < v.byteLength;) {
      const marker = v.getUint16(at);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return '';
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) return fromTiff(v, at + 10); // „Exif“
      at += 2 + v.getUint16(at + 2);
    }
  } catch { /* abgeschnitten oder beschädigt */ }
  return '';
}

function fromTiff(v, base) {
  const little = v.getUint16(base) === 0x4949;
  const u16 = (o) => v.getUint16(base + o, little);
  const u32 = (o) => v.getUint32(base + o, little);
  const find = (dir, tag) => {
    for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12;
    return 0;
  };
  const text = (entry) => {
    let s = '';
    for (let i = 0, o = u32(entry + 8); i < 10; i++) s += String.fromCharCode(v.getUint8(base + o + i));
    return s.replaceAll(':', '-');
  };
  const root = u32(4);
  const sub = find(root, 0x8769);
  // Aufnahme, sonst Digitalisierung. Das Änderungsdatum der Datei zählt nicht.
  for (const tag of sub ? [0x9003, 0x9004] : []) {
    const entry = find(u32(sub + 8), tag);
    if (entry && isIsoDate(text(entry))) return text(entry);
  }
  return '';
}
