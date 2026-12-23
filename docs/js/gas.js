// Google-Apps-Script, das im eigenen Google Sheet läuft und die Geräte abgleicht.
// Die App setzt den Schlüssel ein; Nutzer kopieren den fertigen Text.
export const syncScript = (key) => String.raw`// AquaCalc – Abgleich über dieses Google Sheet.
// Legt die Tabs "App_Eintraege" und "App_Setup" an. Vorhandene Tabs werden nur gelesen.
var KEY = '${key}';
var HEAD = ['id', 'type', 'param', 'date', 'value', 'updatedAt', 'deleted'];

function doGet() {
  return out({ ok: true, app: 'aquacalc' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.key !== KEY) return out({ ok: false, error: 'key' });
    if (req.action === 'legacy') return out({ ok: true, kh: table('KH'), ca: table('CA'), setup: table('Setup') });
    if (req.action !== 'sync') return out({ ok: false, error: 'action' });
    lock.waitLock(20000);
    var entries = mergeEntries(req.entries || []);
    var settings = mergeSettings(req.settings);
    SpreadsheetApp.flush();
    return out({ ok: true, entries: entries, settings: settings });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function book() { return SpreadsheetApp.getActiveSpreadsheet(); }

function iso(v) {
  return Object.prototype.toString.call(v) === '[object Date]'
    ? Utilities.formatDate(v, book().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : v;
}

function table(name) {
  var sh = book().getSheetByName(name);
  if (!sh || !sh.getLastRow()) return [];
  return sh.getDataRange().getValues().map(function (r) { return r.map(iso); });
}

function mergeEntries(incoming) {
  var sh = book().getSheetByName('App_Eintraege') || book().insertSheet('App_Eintraege');
  var map = {}, order = [], changed = !sh.getLastRow();
  table('App_Eintraege').slice(1).forEach(function (r) {
    if (!r[0]) return;
    if (!map[r[0]]) order.push(r[0]);
    map[r[0]] = { id: String(r[0]), type: r[1], param: r[2], date: r[3], value: Number(r[4]),
      updatedAt: Number(r[5]) || 1, deleted: r[6] === true || r[6] === 'TRUE' };
  });
  incoming.forEach(function (e) {
    var old = map[e.id];
    if (old && old.updatedAt >= e.updatedAt) return;
    if (!old) order.push(e.id);
    map[e.id] = e;
    changed = true;
  });
  var list = order.map(function (id) { return map[id]; });
  if (changed) {
    var rows = [HEAD].concat(list.map(function (e) {
      return [e.id, e.type, e.param, e.date, e.value, e.updatedAt, e.deleted === true];
    }));
    if (sh.getMaxRows() < rows.length) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows());
    sh.getRange(1, 1, rows.length, 4).setNumberFormat('@');
    sh.getRange(1, 1, rows.length, HEAD.length).setValues(rows);
  }
  return list;
}

function mergeSettings(incoming) {
  var sh = book().getSheetByName('App_Setup') || book().insertSheet('App_Setup');
  var raw = sh.getRange(1, 1).getValue();
  var current = raw ? JSON.parse(raw) : null;
  if (incoming && (!current || incoming.updatedAt > current.updatedAt)) {
    current = incoming;
    sh.getRange(1, 1).setNumberFormat('@').setValue(JSON.stringify(current));
  }
  return current;
}
`;
