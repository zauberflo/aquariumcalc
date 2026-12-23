// Google Sheet und Drive als Attrappe: führt das echte Apps Script aus gas.js aus.
import vm from 'node:vm';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { syncScript } from '../docs/js/gas.js';

export function fakeGoogle(key, { code = syncScript(key) } = {}) {
  const sheets = new Map();
  const files = new Map();
  const props = new Map();
  const triggers = [];
  // Wie bei Google: Bytes laufen von −128 bis 127, alles andere ist ein Fehler
  const raw = (a) => { for (const b of a) if (!Number.isInteger(b) || b < -128 || b > 127) throw new Error('kein Byte: ' + b); return Buffer.from(a); };
  const out = (buf) => [...new Int8Array(buf)];
  const state = { props, triggers, ctx: null, now: null, pushes: [], pushStatus: 201, sheets, files, folders: 0, drive: true, calls: [] };
  const cell = (rows, r, c) => rows[r - 1]?.[c - 1] ?? '';
  const makeSheet = () => {
    const rows = [];
    let max = 1000;
    return {
      rows,
      getLastRow: () => rows.length,
      getMaxRows: () => max,
      insertRowsAfter: (_, n) => { max += n; },
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      getRange: (r, c, h = 1, w = 1) => {
        if (r + h - 1 > max) throw new Error('außerhalb');
        const range = {
          setNumberFormat: () => range,
          getValue: () => cell(rows, r, c),
          setValue: (v) => range.setValues([[v]]),
          setValues: (vals) => {
            if (vals.length !== h || vals.some((x) => x.length !== w)) throw new Error('falsche Größe');
            vals.forEach((line, i) => { const row = (rows[r - 1 + i] ??= []); line.forEach((v, j) => { row[c - 1 + j] = v; }); });
            return range;
          },
        };
        return range;
      },
    };
  };
  const drive = () => { if (!state.drive) throw new Error('Keine Berechtigung'); };
  const file = (id) => ({ getId: () => id, setTrashed: (v) => { files.get(id).trashed = v; }, getBlob: () => ({ getBytes: () => files.get(id).bytes }) });
  const folder = { getId: () => 'dir', getUrl: () => 'https://drive.google.com/dir', isTrashed: () => false,
    createFile: (b) => { const id = `f${files.size + 1}`; files.set(id, { ...b, trashed: false }); return file(id); } };
  const text = (s) => ({ body: s, setMimeType() { return this; } });
  const ctx = vm.createContext({
    Logger: { log() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)),
      deleteProperty: (k) => props.delete(k), getProperties: () => Object.fromEntries(props) }) },
    ScriptApp: { getProjectTriggers: () => triggers.map((n) => ({ getHandlerFunction: () => n })),
      newTrigger: (n) => ({ timeBased: () => ({ everyHours: () => ({ create: () => triggers.push(n) }) }) }) },
    UrlFetchApp: { fetch: (url, opt) => { state.pushes.push({ url, ...opt, payload: raw(opt.payload) }); return { getResponseCode: () => state.pushStatus, getContentText: () => '' }; } },
    Utilities: { base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => b.toString('base64'), newBlob: (bytes, type, name) => ({ bytes, type, name, getBytes: () => out(Buffer.from(bytes)) }),
      formatDate: (d, tz, f) => { const s = new Date(state.now ?? d).toLocaleString('sv', { timeZone: tz }); return f === 'H' ? String(Number(s.slice(11, 13))) : s.slice(0, 10); },
      getUuid: randomUUID, DigestAlgorithm: { SHA_256: 1 }, computeDigest: (_, a) => out(createHash('sha256').update(raw(a)).digest()),
      computeHmacSha256Signature: (a, k) => out(createHmac('sha256', raw(k)).update(raw(a)).digest()),
      base64EncodeWebSafe: (a) => raw(a).toString('base64').replaceAll('+', '-').replaceAll('/', '_'),
      base64DecodeWebSafe: (s) => { if (s.length % 4) throw new Error('Länge'); return out(Buffer.from(s, 'base64url')); } },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getName: () => 'Riff', getSpreadsheetTimeZone: () => 'Europe/Vienna',
      getSheetByName: (n) => sheets.get(n) ?? null, insertSheet: (n) => { sheets.set(n, makeSheet()); return sheets.get(n); } }) },
    DriveApp: {
      getRootFolder: () => { drive(); return folder; },
      getFolderById: () => { drive(); return folder; },
      createFolder: () => { drive(); state.folders++; return folder; },
      getFileById: (id) => { drive(); if (!files.has(id)) throw new Error('nicht gefunden'); return file(id); },
    },
  });
  vm.runInContext(code, ctx);
  state.ctx = ctx;
  state.post = (contents) => { state.calls.push(JSON.parse(contents).action); return ctx.doPost({ postData: { contents } }).body; };
  state.fetch = async (_, { body }) => ({ json: async () => JSON.parse(state.post(body)) });
  return state;
}
