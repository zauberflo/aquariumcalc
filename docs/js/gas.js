// Google-Apps-Script, das im eigenen Google Sheet läuft und die Geräte abgleicht.
// Die App setzt den Schlüssel ein; Nutzer kopieren den fertigen Text.
export const syncScript = (key) => String.raw`// AquaCalc – Abgleich über dieses Google Sheet.
// Legt die Tabs "App_Eintraege", "App_Setup" und "App_Fotos" an. Vorhandene Tabs werden nur gelesen.
// Fotos liegen in einem eigenen Ordner in deinem Google Drive. Andere Dateien dort rührt das Skript nicht an.
var KEY = '${key}';
var HEAD = ['id', 'type', 'param', 'date', 'value', 'updatedAt', 'deleted'];
var PHOTO_HEAD = ['id', 'owner', 'date', 'text', 'added', 'updatedAt', 'deleted', 'file'];

// Nach dem Einfügen einmal ausführen: Google fragt dann nach der Freigabe für die Fotos.
function einrichten() {
  Logger.log('Fotos landen in: ' + folder().getUrl());
}

function doGet() {
  return out({ ok: true, app: 'aquacalc', version: 2 });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.key !== KEY) return out({ ok: false, error: 'key' });
    if (req.action === 'legacy') return out({ ok: true, kh: table('KH'), ca: table('CA'), setup: table('Setup') });
    if (req.action === 'photoget') return out(getPhoto(req.id));
    if (req.action === 'photoput') { lock.waitLock(60000); return out(putPhoto(req.id, req.jpeg)); }
    if (req.action !== 'sync') return out({ ok: false, error: 'action' });
    lock.waitLock(20000);
    var entries = mergeEntries(req.entries || []);
    var settings = mergeSettings(req.settings);
    var photos = mergePhotos(req.photos || []);
    SpreadsheetApp.flush();
    return out({ ok: true, version: 2, entries: entries, settings: settings, photos: photos });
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

// --- Fotos: Angaben im Tab "App_Fotos", Bilder als Dateien in Google Drive ---
function folder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('fotos');
  if (id) {
    try {
      var old = DriveApp.getFolderById(id);
      if (!old.isTrashed()) return old;
    } catch (err) { /* endgültig gelöscht: neu anlegen */ }
  }
  var dir = DriveApp.createFolder('AquaCalc Fotos (' + book().getName() + ')');
  props.setProperty('fotos', dir.getId());
  return dir;
}

function photoSheet() { return book().getSheetByName('App_Fotos') || book().insertSheet('App_Fotos'); }

function photoRows() {
  return table('App_Fotos').slice(1).map(function (r) {
    return { id: String(r[0]), owner: String(r[1]), date: String(r[2]), text: String(r[3]), added: Number(r[4]) || 0,
      updatedAt: Number(r[5]) || 1, deleted: r[6] === true || r[6] === 'TRUE', file: String(r[7] || '') };
  });
}

function mergePhotos(incoming) {
  var sh = photoSheet();
  var list = photoRows(), map = {}, changed = !sh.getLastRow();
  list.forEach(function (p) { map[p.id] = p; });
  incoming.forEach(function (n) {
    var p = map[n.id];
    if (p && p.updatedAt >= n.updatedAt) return;
    if (!p) { p = map[n.id] = { id: n.id, file: '' }; list.push(p); }
    p.owner = n.owner; p.date = n.date; p.text = n.text; p.added = n.added;
    p.updatedAt = n.updatedAt; p.deleted = n.deleted === true;
    changed = true;
  });
  list.forEach(function (p) {
    if (!p.deleted || !p.file) return;
    // In den Papierkorb, dort lässt sich das Bild 30 Tage lang zurückholen. Klappt es nicht, beim nächsten Mal erneut.
    try { DriveApp.getFileById(p.file).setTrashed(true); p.file = ''; changed = true; } catch (err) { Logger.log(err); }
  });
  if (changed) {
    var rows = [PHOTO_HEAD].concat(list.map(function (p) {
      return [p.id, p.owner, p.date, p.text, p.added, p.updatedAt, p.deleted, p.file];
    }));
    if (sh.getMaxRows() < rows.length) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows());
    sh.getRange(1, 1, rows.length, 4).setNumberFormat('@');
    sh.getRange(1, 8, rows.length, 1).setNumberFormat('@');
    sh.getRange(1, 1, rows.length, PHOTO_HEAD.length).setValues(rows);
  }
  return list.map(function (p) {
    return { id: p.id, owner: p.owner, date: p.date, text: p.text, added: p.added, updatedAt: p.updatedAt,
      deleted: p.deleted, file: p.file !== '' };
  });
}

function findPhoto(id) {
  var list = photoRows();
  for (var i = 0; i < list.length; i++) if (list[i].id === id) { list[i].row = i + 2; return list[i]; }
  return null;
}

function setFile(p, file) { photoSheet().getRange(p.row, 8).setValue(file); SpreadsheetApp.flush(); }

function putPhoto(id, jpeg) {
  var p = findPhoto(id);
  if (!p || p.deleted) return { ok: false, error: 'gone' };
  if (p.file) return { ok: true };
  var file;
  try {
    file = folder().createFile(Utilities.newBlob(Utilities.base64Decode(jpeg), 'image/jpeg', p.date + ' ' + id.slice(0, 8) + '.jpg'));
  } catch (err) { return { ok: false, error: 'drive', detail: String(err) }; }
  setFile(p, file.getId());
  return { ok: true };
}

function getPhoto(id) {
  var p = findPhoto(id);
  if (!p || p.deleted || !p.file) return { ok: false, error: 'gone' };
  try { DriveApp.getRootFolder(); } catch (err) { return { ok: false, error: 'drive', detail: String(err) }; }
  try {
    return { ok: true, jpeg: Utilities.base64Encode(DriveApp.getFileById(p.file).getBlob().getBytes()) };
  } catch (err) {
    setFile(p, ''); // Datei von Hand gelöscht: ein Gerät, das das Foto noch hat, lädt es neu hoch
    return { ok: false, error: 'missing' };
  }
}

// Frühere Fassungen verschickten Mitteilungen. Ihr Zeitplan ruft diese Funktion noch auf, er darf gelöscht werden.
function erinnern() {}
`;
