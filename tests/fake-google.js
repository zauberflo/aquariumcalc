// Google Sheet und Drive als Attrappe: führt das echte Apps Script aus sheet-script.js aus.
import vm from 'node:vm';
import { syncScript } from './sheet-script.js';

export function fakeGoogle(key, { code = syncScript(key) } = {}) {
  const sheets = new Map();
  const files = new Map();
  const props = new Map();
  const state = { sheets, files, folders: 0, drive: true, calls: [] };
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    Utilities: { base64Decode: (s) => Buffer.from(s, 'base64'), base64Encode: (b) => b.toString('base64'), newBlob: (bytes, type, name) => ({ bytes, type, name }), formatDate: String },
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
  state.post = (contents) => { state.calls.push(JSON.parse(contents).action); return ctx.doPost({ postData: { contents } }).body; };
  state.fetch = async (_, { body }) => ({ json: async () => JSON.parse(state.post(body)) });
  return state;
}
