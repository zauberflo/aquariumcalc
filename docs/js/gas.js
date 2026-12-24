// Google-Apps-Script, das im eigenen Google Sheet läuft und die Geräte abgleicht.
// Die App setzt den Schlüssel ein; Nutzer kopieren den fertigen Text.
export const syncScript = (key) => String.raw`// AquaCalc – Abgleich über dieses Google Sheet.
// Legt die Tabs "App_Eintraege", "App_Setup" und "App_Fotos" an. Vorhandene Tabs werden nur gelesen.
// Fotos liegen in einem eigenen Ordner in deinem Google Drive. Andere Dateien dort rührt das Skript nicht an.
var KEY = '${key}';
var HEAD = ['id', 'type', 'param', 'date', 'value', 'updatedAt', 'deleted'];
var PHOTO_HEAD = ['id', 'owner', 'date', 'text', 'added', 'updatedAt', 'deleted', 'file'];

// Nach dem Einfügen einmal ausführen: Google fragt dann nach der Freigabe für Fotos und Mitteilungen.
function einrichten() {
  Logger.log('Fotos landen in: ' + folder().getUrl());
  ensureTrigger();
  Logger.log('Fällige Aufgaben werden stündlich geprüft.');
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
    if (req.action === 'remind') { lock.waitLock(20000); return out(remind(req.remind, req.test === true)); }
    if (req.action === 'photoput') { lock.waitLock(60000); return out(putPhoto(req.id, req.jpeg)); }
    if (req.action !== 'sync') return out({ ok: false, error: 'action' });
    lock.waitLock(20000);
    var entries = mergeEntries(req.entries || []);
    var settings = mergeSettings(req.settings);
    var photos = mergePhotos(req.photos || []);
    SpreadsheetApp.flush();
    var res = { ok: true, version: 2, entries: entries, settings: settings, photos: photos };
    if (req.remind) res.remind = remind(req.remind, false);
    return out(res);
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

// --- Mitteilungen: prüft stündlich die fälligen Aufgaben und meldet sie den angemeldeten Geräten (Web Push) ---
// Je Gerät gibt es bis zu drei Skripteigenschaften: push:ID (Anmeldung), sent:ID (Tag der letzten Prüfung), jwt:ID.
function props() { return PropertiesService.getScriptProperties(); }

function ensureTrigger() {
  var there = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'erinnern'; });
  if (!there) ScriptApp.newTrigger('erinnern').timeBased().everyHours(1).create();
}

function localTime(tz, format) { return Utilities.formatDate(new Date(), tz, format); }

function dropDevice(id) { ['push:', 'sent:', 'jwt:'].forEach(function (k) { props().deleteProperty(k + id); }); }

function remind(d, test) {
  try {
    if (!d || !/^[\w-]{8,64}$/.test(d.id)) return { ok: false, error: 'remind', detail: 'id' };
    if (d.off) { dropDevice(d.id); return { ok: true }; }
    var next = JSON.stringify({ id: d.id, endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, pub: d.pub, priv: d.priv,
      hour: d.hour, tz: d.tz, url: d.url, lang: d.lang });
    var raw = props().getProperty('push:' + d.id), old = raw ? JSON.parse(raw) : {};
    if (raw !== next || test) ensureTrigger();
    if (raw !== next) {
      props().setProperty('push:' + d.id, next);
      if (old.pub !== d.pub || old.endpoint !== d.endpoint) props().deleteProperty('jwt:' + d.id);
      // Uhrzeit neu gewählt: Liegt sie heute schon zurück, geht es morgen los
      if (old.hour !== d.hour || old.tz !== d.tz) {
        props().setProperty('sent:' + d.id, Number(localTime(d.tz, 'H')) >= d.hour ? localTime(d.tz, 'yyyy-MM-dd') : '');
      }
    }
    if (!test) return { ok: true };
    var status = push(d, { title: 'AquaCalc', body: d.lang === 'en' ? 'Notifications work on this device.' : 'Mitteilungen kommen auf diesem Gerät an.' });
    return status < 300 ? { ok: true } : { ok: false, error: 'push', detail: String(status) };
  } catch (err) { return { ok: false, error: 'remind', detail: String(err) }; }
}

// Läuft stündlich über den Trigger
function erinnern() {
  var lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    var all = props().getProperties(), tasks = null, name = '';
    Object.keys(all).forEach(function (k) {
      if (k.indexOf('push:') !== 0) return;
      try {
        var d = JSON.parse(all[k]), today = localTime(d.tz, 'yyyy-MM-dd');
        if (Number(localTime(d.tz, 'H')) < d.hour || all['sent:' + d.id] === today) return;
        if (!tasks) { tasks = readTasks(); name = tankName(); }
        var due = tasks.filter(function (t) { return t.date <= today; });
        if (due.length) {
          var status = push(d, message(due, today, name, d.lang === 'en'));
          if (status === 404 || status === 410) { dropDevice(d.id); return; }
          if (status >= 300) { Logger.log('Mitteilung abgelehnt: ' + status); return; } // nächste Stunde erneut
        }
        props().setProperty('sent:' + d.id, today);
      } catch (err) { Logger.log(err); }
    });
  } finally { lock.releaseLock(); }
}

function readTasks() {
  return table('App_Eintraege').slice(1).filter(function (r) {
    return r[1] === 'r' && r[6] !== true && r[6] !== 'TRUE';
  }).map(function (r) {
    var text = '';
    try { text = String(JSON.parse(r[2]).text || ''); } catch (err) { /* unlesbar: ohne Text melden */ }
    return { text: text, date: String(r[3]) };
  }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}

function tankName() {
  var sh = book().getSheetByName('App_Setup');
  try { return String(JSON.parse(sh.getRange(1, 1).getValue()).name || ''); } catch (err) { return ''; }
}

function message(due, today, name, en) {
  var texts = due.map(function (t) { return t.text || (en ? 'Task' : 'Aufgabe'); });
  var tail = name ? ' · ' + name : '';
  if (due.length > 1) {
    var list = texts.join(', ');
    return { title: due.length + (en ? ' tasks due' : ' Aufgaben fällig'), body: (list.length > 200 ? list.slice(0, 199) + '…' : list) + tail };
  }
  var days = Math.round((new Date(today + 'T00:00:00Z') - new Date(due[0].date + 'T00:00:00Z')) / 864e5);
  var since = en ? (days < 1 ? 'Due today' : days === 1 ? 'Due since yesterday' : days + ' days overdue')
    : (days < 1 ? 'Heute fällig' : days === 1 ? 'Seit gestern fällig' : 'Seit ' + days + ' Tagen fällig');
  return { title: texts[0], body: since + tail };
}

/** Verschickt eine Mitteilung und liefert den HTTP-Status. Das Format versteht iOS auch ohne Service Worker. */
function push(d, note) {
  var text = JSON.stringify({ web_push: 8030, notification: { title: note.title, body: note.body, lang: d.lang === 'en' ? 'en' : 'de', navigate: d.url } });
  var res = UrlFetchApp.fetch(d.endpoint, {
    method: 'post', contentType: 'application/octet-stream', muteHttpExceptions: true,
    headers: { TTL: '43200', Urgency: 'high', 'Content-Encoding': 'aes128gcm', Authorization: 'vapid t=' + jwt(d) + ', k=' + d.pub },
    payload: signed(encrypt(utf8(text), unb64(d.p256dh), unb64(d.auth), random(), random().slice(0, 16)))
  });
  var status = res.getResponseCode();
  if (status >= 300) Logger.log(status + ' ' + res.getContentText());
  return status;
}

// Apple möchte den Ausweis höchstens stündlich erneuert haben, deshalb wird er aufgehoben
function jwt(d) {
  var now = Math.floor(Date.now() / 1000), kept = props().getProperty('jwt:' + d.id);
  if (kept) { kept = JSON.parse(kept); if (kept.exp > now + 3600) return kept.token; }
  var exp = now + 43200;
  var body = b64(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.'
    + b64(utf8(JSON.stringify({ aud: d.endpoint.split('/').slice(0, 3).join('/'), exp: exp, sub: d.url.split('?')[0] })));
  var token = body + '.' + b64(sign(utf8(body), unb64(d.priv)));
  props().setProperty('jwt:' + d.id, JSON.stringify({ token: token, exp: exp }));
  return token;
}

// --- Bytes: hier immer 0 bis 255, die Google-Dienste rechnen mit −128 bis 127 ---
function signed(a) { return a.map(function (b) { return b > 127 ? b - 256 : b; }); }
function plain(a) { return Array.prototype.map.call(a, function (b) { return b & 255; }); }
function utf8(s) { return plain(Utilities.newBlob(s).getBytes()); }
function b64(a) { return Utilities.base64EncodeWebSafe(signed(a)).replace(/=+$/, ''); }
function unb64(s) { while (s.length % 4) s += '='; return plain(Utilities.base64DecodeWebSafe(s)); }
function sha256(a) { return plain(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, signed(a))); }
function hmac(key, a) { return plain(Utilities.computeHmacSha256Signature(signed(a), signed(key))); }
function random() { return sha256(utf8(Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid())); }
function big(a) { return BigInt('0x' + a.map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('')); }
function bytes(n, len) {
  var h = n.toString(16), a = [];
  while (h.length < 2 * len) h = '0' + h;
  for (var i = 0; i < 2 * len; i += 2) a.push(parseInt(h.substr(i, 2), 16));
  return a;
}

// --- Kurve P-256, Punkte in Jacobi-Koordinaten [x, y, z], z = 0 ist der Punkt im Unendlichen ---
var N0 = BigInt(0), N1 = BigInt(1), N2 = BigInt(2), N3 = BigInt(3);
var P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
var N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
var CB = BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
var G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), N1];
function mod(a, m) { a %= m; return a < N0 ? a + m : a; }
function inv(a, m) {
  var r0 = m, r1 = mod(a, m), t0 = N0, t1 = N1, q, x;
  while (r1 !== N0) { q = r0 / r1; x = r0 - q * r1; r0 = r1; r1 = x; x = t0 - q * t1; t0 = t1; t1 = x; }
  return mod(t0, m);
}
function dbl(p) {
  if (p[2] === N0) return p;
  var zz = mod(p[2] * p[2], P), yy = mod(p[1] * p[1], P), s = mod(N2 * N2 * p[0] * yy, P);
  var m = mod(N3 * (p[0] - zz) * (p[0] + zz), P), x = mod(m * m - N2 * s, P);
  return [x, mod(m * (s - x) - N2 * N2 * N2 * yy * yy, P), mod(N2 * p[1] * p[2], P)];
}
function add(p, q) {
  if (p[2] === N0) return q;
  if (q[2] === N0) return p;
  var z1 = mod(p[2] * p[2], P), z2 = mod(q[2] * q[2], P);
  var u1 = mod(p[0] * z2, P), h = mod(q[0] * z1 - u1, P);
  var s1 = mod(p[1] * z2 * q[2], P), r = mod(q[1] * z1 * p[2] - s1, P);
  if (h === N0) return r === N0 ? dbl(p) : [N1, N1, N0];
  var hh = mod(h * h, P), hhh = mod(h * hh, P), v = mod(u1 * hh, P), x = mod(r * r - hhh - N2 * v, P);
  return [x, mod(r * (v - x) - s1 * hhh, P), mod(p[2] * q[2] * h, P)];
}
/** k · p als [x, y] */
function mul(k, p) {
  var bits = k.toString(2), q = [N1, N1, N0];
  for (var i = 0; i < bits.length; i++) { q = dbl(q); if (bits[i] === '1') q = add(q, p); }
  var z = inv(q[2], P), zz = mod(z * z, P);
  return [mod(q[0] * zz, P), mod(q[1] * zz * z, P)];
}
function point(a) {
  var p = [big(a.slice(1, 33)), big(a.slice(33, 65)), N1];
  if (a.length !== 65 || a[0] !== 4 || mod(p[1] * p[1] - p[0] * p[0] * p[0] + N3 * p[0] - CB, P) !== N0) throw new Error('Schlüssel ungültig');
  return p;
}
function scalar(a) { return mod(big(a), N - N1) + N1; }
function sign(data, priv) {
  var e = big(sha256(data)), d = big(priv);
  for (;;) {
    var k = scalar(random()), r = mod(mul(k, G)[0], N), s = mod(inv(k, N) * (e + r * d), N);
    if (r !== N0 && s !== N0) return bytes(r, 32).concat(bytes(s, 32));
  }
}

/** Verschlüsselt für genau ein Gerät (RFC 8291, aes128gcm). secret und salt müssen jedes Mal neu sein. */
function encrypt(text, theirs, auth, secret, salt) {
  var k = big(secret) < N && big(secret) > N0 ? big(secret) : scalar(secret), own = mul(k, G);
  var pub = [4].concat(bytes(own[0], 32), bytes(own[1], 32));
  var shared = bytes(mul(k, point(theirs))[0], 32);
  var ikm = hmac(hmac(auth, shared), utf8('WebPush: info').concat([0], theirs, pub, [1]));
  var prk = hmac(salt, ikm);
  var key = hmac(prk, utf8('Content-Encoding: aes128gcm').concat([0, 1])).slice(0, 16);
  var nonce = hmac(prk, utf8('Content-Encoding: nonce').concat([0, 1])).slice(0, 12);
  return salt.concat([0, 0, 16, 0, 65], pub, gcm(key, nonce, text.concat([2])));
}

// --- AES-128-GCM ohne Zusatzdaten ---
var SBOX = (function () {
  var box = [99], p = 1, q = 1;
  do {
    p = (p ^ (p << 1) ^ (p & 128 ? 27 : 0)) & 255;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9;
    box[p] = (q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4)) & 255 ^ 99;
  } while (p !== 1);
  return box;
})();
function xt(b) { return ((b << 1) ^ (b & 128 ? 27 : 0)) & 255; }
function expand(key) {
  var w = key.slice(), rc = 1;
  for (var i = 16; i < 176; i++) {
    var t = w[i - 4];
    if (i % 16 < 4) { t = SBOX[w[i % 16 === 3 ? i - 7 : i - 3]]; if (i % 16 === 0) { t ^= rc; rc = xt(rc); } }
    w[i] = w[i - 16] ^ t;
  }
  return w;
}
function aes(w, block) {
  var s = block.map(function (b, i) { return b ^ w[i]; });
  for (var round = 1; round < 11; round++) {
    var t = [];
    for (var i = 0; i < 16; i++) t[i] = SBOX[s[(i + 4 * (i % 4)) % 16]];
    if (round < 10) {
      for (var c = 0; c < 16; c += 4) {
        var a = t.slice(c, c + 4), x = a[0] ^ a[1] ^ a[2] ^ a[3];
        for (var j = 0; j < 4; j++) t[c + j] = a[j] ^ x ^ xt(a[j] ^ a[(j + 1) % 4]);
      }
    }
    s = t.map(function (b, i) { return b ^ w[16 * round + i]; });
  }
  return s;
}
function gcm(key, nonce, text) {
  var w = expand(key), zero = bytes(N0, 16), H = big(aes(w, zero)), R = BigInt('0xe1') << BigInt(120), y = N0, res = [];
  function ghash(block) {
    var x = y ^ big(block), v = H, z = N0;
    for (var i = 127; i >= 0; i--) {
      if ((x >> BigInt(i)) & N1) z ^= v;
      v = v & N1 ? (v >> N1) ^ R : v >> N1;
    }
    y = z;
  }
  function stream(n) { return aes(w, nonce.concat(bytes(BigInt(n), 4))); }
  for (var i = 0; i < text.length; i += 16) {
    var pad = stream(2 + i / 16), part = text.slice(i, i + 16).map(function (b, j) { return b ^ pad[j]; });
    res = res.concat(part);
    ghash(part.concat(zero).slice(0, 16));
  }
  ghash(bytes(N0, 8).concat(bytes(BigInt(8 * text.length), 8)));
  var mask = stream(1);
  return res.concat(bytes(y, 16).map(function (b, j) { return b ^ mask[j]; }));
}
`;
