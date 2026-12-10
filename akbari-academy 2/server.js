/*
 * akbari Academy – Mitarbeiter-Schulungsplattform der Praxisklinik akbari aesthetics
 * Ein Container: Node.js (Express) + SQLite (node:sqlite) + ffmpeg.
 * Alle Daten (Datenbank, Videos) liegen unter DATA_DIR (Standard /data) – dieses
 * Verzeichnis in Coolify als persistentes Volume einbinden und sichern.
 */
'use strict';
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const webpush = require('web-push');

// ---------- Konfiguration ----------
const CFG = {
  port: +(process.env.PORT || 3000),
  data: process.env.DATA_DIR || '/data',
  baseUrl: (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  watchThreshold: +(process.env.WATCH_THRESHOLD || 90),   // % gesehen = "angeschaut"
  passScore: +(process.env.PASS_SCORE || 80),             // % richtig = "bestanden"
  maxUploadMb: +(process.env.MAX_UPLOAD_MB || 2048),
  cookieSecure: (process.env.COOKIE_SECURE || 'true') === 'true',
  sessionDays: +(process.env.SESSION_DAYS || 30),
  transcode: (process.env.TRANSCODE || 'true') === 'true',
  // Video-Verkleinerung: kürzere Bildseite in Pixel (720 = HD, reicht fürs Handy), Qualität (CRF: kleiner = besser/größer)
  videoSize: +(process.env.VIDEO_MAX_SIZE || 720),
  videoCrf: +(process.env.VIDEO_CRF || 26),
  screenSize: +(process.env.SCREEN_MAX_SIZE || 1080),   // Bildschirmaufnahmen: Schrift soll lesbar bleiben
  screenCrf: +(process.env.SCREEN_CRF || 23),
  videoPreset: process.env.VIDEO_PRESET || 'medium',
  pushContact: process.env.PUSH_CONTACT || 'mailto:info@akbari-aesthetics.de',
};
const VID = path.join(CFG.data, 'videos');
const TMP = path.join(CFG.data, 'uploads');
for (const d of [CFG.data, VID, TMP]) fs.mkdirSync(d, { recursive: true });

// ---------- Datenbank ----------
const db = new DatabaseSync(path.join(CFG.data, 'academy.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE,
  pw_hash TEXT, role TEXT NOT NULL DEFAULT 'staff', active INTEGER NOT NULL DEFAULT 1, invite_token TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_seen TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS areas(id INTEGER PRIMARY KEY, name TEXT NOT NULL, for_all INTEGER NOT NULL DEFAULT 0, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS user_areas(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, area_id INTEGER REFERENCES areas(id) ON DELETE CASCADE, PRIMARY KEY(user_id,area_id));
CREATE TABLE IF NOT EXISTS courses(id INTEGER PRIMARY KEY, area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE, title TEXT NOT NULL,
  mandatory INTEGER NOT NULL DEFAULT 0, due_date TEXT, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS lessons(id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, title TEXT NOT NULL,
  description TEXT DEFAULT '', video TEXT, duration INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'ready', published INTEGER NOT NULL DEFAULT 0,
  sort INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, text TEXT NOT NULL,
  options TEXT NOT NULL, correct INTEGER NOT NULL, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS progress(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE,
  seen TEXT DEFAULT '', started_at TEXT, watched_at TEXT, passed_at TEXT, best_score INTEGER, updated_at TEXT, PRIMARY KEY(user_id,lesson_id));
CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY, user_id INTEGER, lesson_id INTEGER, score INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS qualifications(id INTEGER PRIMARY KEY, area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL, name TEXT NOT NULL, level INTEGER DEFAULT 1,
  description TEXT DEFAULT '', tasks TEXT DEFAULT '[]', prereq_id INTEGER REFERENCES qualifications(id) ON DELETE SET NULL, requires_signoff INTEGER DEFAULT 0,
  valid_months INTEGER DEFAULT 0, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS qual_courses(qual_id INTEGER REFERENCES qualifications(id) ON DELETE CASCADE, course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE, PRIMARY KEY(qual_id,course_id));
CREATE TABLE IF NOT EXISTS user_quals(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, qual_id INTEGER NOT NULL REFERENCES qualifications(id) ON DELETE CASCADE,
  earned_at TEXT NOT NULL, signed_by TEXT, cert_no TEXT, UNIQUE(user_id,qual_id));
`);
const all = (s, ...a) => db.prepare(s).all(...a);
// v1.3: Spalten und Tabellen ergänzen (bestehende Datenbanken werden beim Start erweitert)
for (const sql of ['ALTER TABLE lessons ADD COLUMN published_at TEXT', 'ALTER TABLE lessons ADD COLUMN notified INTEGER DEFAULT 0',
  'ALTER TABLE lessons ADD COLUMN orig_bytes INTEGER', 'ALTER TABLE lessons ADD COLUMN bytes INTEGER', "ALTER TABLE lessons ADD COLUMN quality TEXT DEFAULT 'camera'"]) {
  try { db.exec(sql); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
}
db.exec(`
CREATE TABLE IF NOT EXISTS lesson_opened(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE,
  opened_at TEXT, PRIMARY KEY(user_id,lesson_id));
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, sub TEXT NOT NULL, created_at TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
UPDATE lessons SET published_at=REPLACE(created_at,' ','T')||'.000Z', notified=1 WHERE published=1 AND published_at IS NULL;
`);
const one = (s, ...a) => db.prepare(s).get(...a);
const run = (s, ...a) => db.prepare(s).run(...a);
const now = () => new Date().toISOString();


// Beispiel-Struktur beim allerersten Start: Kurse und Qualifikationsstufen (alles in der Verwaltung änderbar)
function seedStructure() {
  const A = n => one('SELECT id FROM areas WHERE name=?', n).id;
  const C = {};
  const course = (area, title, mandatory = 0) => { C[title] = Number(run('INSERT INTO courses(area_id,title,mandatory,sort) VALUES(?,?,?,?)', A(area), title, mandatory, Object.keys(C).length).lastInsertRowid); };
  course('Allgemein / Onboarding', 'Willkommen in der Praxisklinik', 1);
  course('Allgemein / Onboarding', 'Datenschutz & Schweigepflicht', 1);
  ['Patientinnen begrüßen', 'Telefonanrufe annehmen', 'Patientinnen in T2Med anlegen', 'Termine vergeben und verschieben', 'Räume belegen',
   'Selbstzahlerrechnungen erstellen', 'Abrechnung', 'Aufträge einstellen'].forEach(c => course('Empfang', c));
  ['Hygiene im OP', 'OP-Tisch vorbereiten', 'Siebe und Instrumentenaufbereitung', 'OP vor- und nachbereiten', 'Aufgaben als Springer', 'Aufgaben als OP-Assistenz',
   'Eingriff: Oberlidstraffung', 'Eingriff: Facelift', 'Eingriff: Mommy Makeover'].forEach(c => course('OP', c));
  const Q = {};
  const qual = (area, name, level, tasks, courses, prereq, signoff = 0, valid = 0, desc = '') => {
    Q[name] = Number(run('INSERT INTO qualifications(area_id,name,level,description,tasks,prereq_id,requires_signoff,valid_months,sort) VALUES(?,?,?,?,?,?,?,?,?)',
      A(area), name, level, desc, JSON.stringify(tasks), prereq ? Q[prereq] : null, signoff, valid, Object.keys(Q).length).lastInsertRowid);
    courses.forEach(c => run('INSERT INTO qual_courses VALUES(?,?)', Q[name], C[c]));
  };
  qual('Allgemein / Onboarding', 'Grundqualifikation Praxisklinik', 1, ['Mitarbeit in der Praxisklinik', 'Umgang mit Patientendaten'],
    ['Willkommen in der Praxisklinik', 'Datenschutz & Schweigepflicht'], null, 0, 12, 'Pflicht für alle. Datenschutz wird jährlich aufgefrischt.');
  qual('Empfang', 'Empfang Stufe 1', 1, ['Patientinnen begrüßen', 'Telefonanrufe annehmen', 'Patientinnen in T2Med anlegen', 'Termine vergeben und verschieben', 'Räume belegen'],
    ['Patientinnen begrüßen', 'Telefonanrufe annehmen', 'Patientinnen in T2Med anlegen', 'Termine vergeben und verschieben', 'Räume belegen'], 'Grundqualifikation Praxisklinik');
  qual('Empfang', 'Empfang Stufe 2', 2, ['Selbstzahlerrechnungen selbstständig erstellen', 'Abrechnung durchführen', 'Aufträge einstellen'],
    ['Selbstzahlerrechnungen erstellen', 'Abrechnung', 'Aufträge einstellen'], 'Empfang Stufe 1', 1);
  qual('OP', 'OP Grundkurs', 1, ['Hygienische Aufbereitung', 'OP-Tisch vorbereiten', 'Siebe aufbereiten', 'OP vor- und nachbereiten'],
    ['Hygiene im OP', 'OP-Tisch vorbereiten', 'Siebe und Instrumentenaufbereitung', 'OP vor- und nachbereiten'], 'Grundqualifikation Praxisklinik', 1, 12, 'Mit praktischer Abnahme, jährliche Hygiene-Auffrischung.');
  qual('OP', 'OP Springer', 2, ['Einsatz als Springer im OP'], ['Aufgaben als Springer'], 'OP Grundkurs', 1);
  qual('OP', 'OP-Assistenz', 3, ['Einsatz als OP-Assistenz'], ['Aufgaben als OP-Assistenz'], 'OP Springer', 1);
  qual('OP', 'OP-Assistenz Oberlidstraffung', 4, ['Assistenz bei Oberlidstraffungen'], ['Eingriff: Oberlidstraffung'], 'OP-Assistenz', 1);
  qual('OP', 'OP-Assistenz Facelift', 4, ['Assistenz bei Facelifts'], ['Eingriff: Facelift'], 'OP-Assistenz', 1);
  qual('OP', 'OP-Assistenz Mommy Makeover', 4, ['Assistenz bei Mommy Makeover'], ['Eingriff: Mommy Makeover'], 'OP-Assistenz', 1);
}
// Erststart: Bereiche und Administrator anlegen
if (!one('SELECT COUNT(*) n FROM areas').n) {
  [['Allgemein / Onboarding', 1], ['Empfang', 0], ['Patientenverwaltung', 0], ['Buchhaltung', 0], ['OP', 0]]
    .forEach(([n, f], i) => run('INSERT INTO areas(name,for_all,sort) VALUES(?,?,?)', n, f, i));
  seedStructure();
}
if (!one("SELECT COUNT(*) n FROM users WHERE role='admin'").n) {
  const email = process.env.ADMIN_EMAIL, pw = process.env.ADMIN_PASSWORD;
  if (email && pw) {
    run("INSERT INTO users(name,email,pw_hash,role) VALUES(?,?,?, 'admin')", process.env.ADMIN_NAME || 'Administrator', email, bcrypt.hashSync(pw, 11));
    console.log('Administrator angelegt:', email);
  } else console.warn('ACHTUNG: Kein Administrator vorhanden. ADMIN_EMAIL und ADMIN_PASSWORD setzen und neu starten.');
}

// ---------- Hilfsfunktionen ----------
const token = () => crypto.randomBytes(24).toString('base64url');
const seenCount = s => (s.match(/1/g) || []).length;
const pct = (seen, dur) => dur > 0 ? Math.min(100, Math.round(seenCount(seen || '') / dur * 100)) : 0;
function lessonStatus(p, dur, hasQuiz) {
  if (!p) return 'offen';
  if (p.passed_at || (!hasQuiz && p.watched_at)) return 'bestanden';
  if (p.watched_at) return 'angeschaut';
  return seenCount(p.seen || '') > 0 ? 'begonnen' : 'offen';
}
const isStaff = u => u && ['admin', 'hr'].includes(u.role);
function userAreaIds(u) {
  if (isStaff(u)) return all('SELECT id FROM areas').map(r => r.id);
  return all('SELECT id FROM areas WHERE for_all=1 UNION SELECT area_id FROM user_areas WHERE user_id=?', u.id).map(r => r.id);
}
function canSeeLesson(u, l) {
  if (!l) return false;
  if (u.role === 'admin') return true;
  const c = one('SELECT area_id FROM courses WHERE id=?', l.course_id);
  if (!l.published && !(isStaff(u) || l.created_by === u.id)) return false;
  return userAreaIds(u).includes(c.area_id);
}

// ---------- Hintergrund: Video umwandeln und verkleinern ----------
// Wie bei WhatsApp: Das Original wird auf Handy-Qualität gebracht (H.264, 720p, max. 30 Bilder/s,
// begrenzte Datenrate) und danach gelöscht. Aus 200 MB werden so meist 15–30 MB.
function probe(file) {
  return new Promise(res => {
    const p = spawn('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
    let out = ''; p.stdout.on('data', d => out += d);
    p.on('close', () => { try { const j = JSON.parse(out); const v = (j.streams || []).find(x => x.codec_type === 'video') || {};
      const [n, d] = String(v.avg_frame_rate || v.r_frame_rate || '0/1').split('/').map(Number);
      res({ duration: Math.round(parseFloat(j.format?.duration) || 0), fps: d ? n / d : 0, transfer: v.color_transfer || '', hasAudio: (j.streams || []).some(x => x.codec_type === 'audio') });
    } catch { res({ duration: 0, fps: 0, transfer: '', hasAudio: true }); } });
    p.on('error', () => res({ duration: 0, fps: 0, transfer: '', hasAudio: true }));
  });
}
let HAS_ZSCALE = false;
try { const p = spawn('ffmpeg', ['-hide_banner', '-filters']); let o = ''; p.stdout.on('data', d => o += d); p.on('close', () => HAS_ZSCALE = /\bzscale\b/.test(o) && /\btonemap\b/.test(o)); p.on('error', () => {}); } catch {}
function encodeArgs(src, out, info, quality) {
  const S = quality === 'screen' ? CFG.screenSize : CFG.videoSize, crf = quality === 'screen' ? CFG.screenCrf : CFG.videoCrf;
  const maxrate = S <= 720 ? 2500 : S <= 1080 ? 5000 : 9000;
  const vf = [];
  // iPhone filmt standardmäßig in HDR – ohne Umrechnung wirken die Farben blass
  if (HAS_ZSCALE && /smpte2084|arib-std-b67/.test(info.transfer))
    vf.push('zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
  vf.push(`scale='if(gt(ih,iw),min(${S},iw),-2)':'if(gt(ih,iw),-2,min(${S},ih))'`);
  if (info.fps > 31) vf.push('fps=30');
  vf.push('format=yuv420p');
  return ['-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf.join(','),
    '-c:v', 'libx264', '-preset', CFG.videoPreset, '-crf', String(crf), '-maxrate', maxrate + 'k', '-bufsize', maxrate * 2 + 'k', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', '-map_metadata', '-1', out];
}
function ffmpeg(args) { return new Promise(res => { const p = spawn('ffmpeg', args, { stdio: 'ignore' }); p.on('close', c => res(c === 0)); p.on('error', () => res(false)); }); }
const size = f => { try { return fs.statSync(f).size; } catch { return 0; } };
// Warteschlange: immer nur ein Video gleichzeitig umwandeln, damit der Server nicht in die Knie geht
let queue = Promise.resolve();
const enqueue = job => (queue = queue.then(job).catch(e => console.error('Videojob:', e.message)));
function processVideo(lessonId, src, quality = 'camera') {
  return enqueue(async () => {
    const out = path.join(VID, `lesson-${lessonId}-${Date.now()}.mp4`);
    const orig = size(src);
    if (!one('SELECT id FROM lessons WHERE id=?', lessonId)) { fs.rm(src, () => {}); return; }
    let ok = false;
    if (CFG.transcode) { ok = await ffmpeg(encodeArgs(src, out, await probe(src), quality)); if (!ok) console.error('ffmpeg Fehler bei Lektion', lessonId); }
    if (ok) fs.rm(src, () => {}); else { fs.rm(out, () => {}); fs.renameSync(src, out); }
    const dur = (await probe(out)).duration;
    const old = one('SELECT video FROM lessons WHERE id=?', lessonId);
    if (!old) { fs.rm(out, () => {}); return; }
    run("UPDATE lessons SET video=?, duration=?, status='ready', orig_bytes=?, bytes=? WHERE id=?", path.basename(out), dur, orig, size(out), lessonId);
    if (old.video && old.video !== path.basename(out)) fs.rm(path.join(VID, old.video), () => {});
    announce(lessonId);
  });
}
// Bereits vorhandene Videos nachträglich verkleinern (nur ersetzen, wenn das Ergebnis kleiner ist)
function recompress(lessonId) {
  return enqueue(async () => {
    const l = one('SELECT * FROM lessons WHERE id=?', lessonId); if (!l?.video) return;
    const src = path.join(VID, l.video), out = path.join(VID, `lesson-${l.id}-${Date.now()}.mp4`), before = size(src);
    const ok = await ffmpeg(encodeArgs(src, out, await probe(src), l.quality || 'camera'));
    const now2 = one('SELECT video FROM lessons WHERE id=?', l.id);
    if (!ok || !now2 || now2.video !== l.video || size(out) >= before) { fs.rm(out, () => {}); if (now2) run('UPDATE lessons SET bytes=?, orig_bytes=COALESCE(orig_bytes,?) WHERE id=?', before, before, l.id); return; }
    run('UPDATE lessons SET video=?, bytes=?, orig_bytes=COALESCE(orig_bytes,?) WHERE id=?', path.basename(out), size(out), before, l.id);
    fs.rm(src, () => {});
  });
}

// ---------- Neue Inhalte: Zähler und Push-Benachrichtigung ----------
function vapid() {
  let k = one("SELECT value FROM settings WHERE key='vapid'");
  if (!k) { const g = webpush.generateVAPIDKeys(); run("INSERT INTO settings VALUES('vapid',?)", JSON.stringify(g)); k = { value: JSON.stringify(g) }; }
  return JSON.parse(k.value);
}
const VAPID = vapid();
webpush.setVapidDetails(CFG.pushContact, VAPID.publicKey, VAPID.privateKey);
// „Neu“ = freigegeben, fertig umgewandelt, im eigenen Bereich, erst nach dem eigenen Zugang erschienen, noch nicht geöffnet, nicht selbst hochgeladen
function newLessonIds(u) {
  const ids = userAreaIds(u); if (!ids.length) return [];
  return all(`SELECT l.id FROM lessons l JOIN courses c ON c.id=l.course_id
    LEFT JOIN lesson_opened o ON o.lesson_id=l.id AND o.user_id=?
    WHERE l.published=1 AND l.status='ready' AND o.lesson_id IS NULL AND COALESCE(l.created_by,0)!=?
      AND l.published_at >= REPLACE(?, ' ', 'T') AND c.area_id IN (${ids.map(() => '?').join(',')})`,
    u.id, u.id, String(u.created_at || '1970-01-01'), ...ids).map(r => r.id);
}
async function announce(lessonId) {
  const l = one(`SELECT l.*, c.title course, c.area_id, a.name area FROM lessons l JOIN courses c ON c.id=l.course_id JOIN areas a ON a.id=c.area_id WHERE l.id=?`, lessonId);
  if (!l || !l.published || l.status !== 'ready' || l.notified) return;
  run('UPDATE lessons SET notified=1 WHERE id=?', l.id);
  const users = all('SELECT * FROM users WHERE active=1 AND id!=? AND pw_hash IS NOT NULL', l.created_by || 0).filter(u => userAreaIds(u).includes(l.area_id));
  for (const u of users) {
    const subs = all('SELECT * FROM push_subs WHERE user_id=?', u.id); if (!subs.length) continue;
    const payload = JSON.stringify({ title: 'Neu in der akbari Academy', body: `${l.title} · ${l.area}`, url: `/#/lektion/${l.id}`, count: newLessonIds(u).length });
    for (const s of subs) {
      try { await webpush.sendNotification(JSON.parse(s.sub), payload, { TTL: 3 * 86400 }); }
      catch (e) { if ([404, 410].includes(e.statusCode)) run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); else console.error('Push fehlgeschlagen:', e.statusCode || e.message); }
    }
  }
}

// ---------- App ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'geolocation=()' });
  next();
});
app.get('/healthz', (req, res) => res.send('ok'));

// Session
function cookies(req) { return Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1))]; })); }
function setSession(res, uid) {
  const t = token(); const exp = Date.now() + CFG.sessionDays * 864e5;
  run('INSERT INTO sessions VALUES(?,?,?)', t, uid, exp);
  res.cookie('sid', t, { httpOnly: true, sameSite: 'lax', secure: CFG.cookieSecure, maxAge: CFG.sessionDays * 864e5 });
}
app.use((req, res, next) => {
  const t = cookies(req).sid;
  if (t) {
    const s = one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.active=1', t, Date.now());
    if (s) { req.user = s; req.sid = t; }
  }
  next();
});
const auth = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Bitte anmelden.' });
const staffOnly = (req, res, next) => isStaff(req.user) ? next() : res.status(403).json({ error: 'Keine Berechtigung.' });
const adminOnly = (req, res, next) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Nur für Administratoren.' });
const pub = u => ({ id: u.id, name: u.name, email: u.email, role: u.role });

// Login (mit einfacher Sperre gegen Durchprobieren)
const tries = new Map();
app.post('/api/login', (req, res) => {
  const key = req.ip; const t = tries.get(key) || { n: 0, until: 0 };
  if (t.until > Date.now()) return res.status(429).json({ error: 'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.' });
  const { email = '', password = '' } = req.body || {};
  const u = one('SELECT * FROM users WHERE email=? AND active=1', String(email).trim());
  if (!u || !u.pw_hash || !bcrypt.compareSync(String(password), u.pw_hash)) {
    t.n++; if (t.n >= 8) { t.until = Date.now() + 15 * 6e4; t.n = 0; } tries.set(key, t);
    return res.status(401).json({ error: 'E-Mail oder Passwort stimmt nicht.' });
  }
  tries.delete(key); setSession(res, u.id); res.json(pub(u));
});
app.post('/api/logout', (req, res) => { if (req.sid) run('DELETE FROM sessions WHERE token=?', req.sid); res.clearCookie('sid'); res.json({ ok: true }); });
app.get('/api/me', auth, (req, res) => { run('UPDATE users SET last_seen=? WHERE id=?', now(), req.user.id); res.json({ ...pub(req.user), settings: { watchThreshold: CFG.watchThreshold, passScore: CFG.passScore } }); });

// Einladung annehmen
app.get('/api/invite/:t', (req, res) => {
  const u = one('SELECT name,email FROM users WHERE invite_token=? AND active=1', req.params.t);
  u ? res.json(u) : res.status(404).json({ error: 'Dieser Einladungslink ist ungültig oder wurde schon benutzt.' });
});
app.post('/api/invite/:t', (req, res) => {
  const u = one('SELECT * FROM users WHERE invite_token=? AND active=1', req.params.t);
  if (!u) return res.status(404).json({ error: 'Dieser Einladungslink ist ungültig oder wurde schon benutzt.' });
  const pw = String(req.body?.password || '');
  if (pw.length < 10) return res.status(400).json({ error: 'Das Passwort muss mindestens 10 Zeichen haben.' });
  run('UPDATE users SET pw_hash=?, invite_token=NULL WHERE id=?', bcrypt.hashSync(pw, 11), u.id);
  run('DELETE FROM sessions WHERE user_id=?', u.id);
  setSession(res, u.id); res.json(pub(u));
});

// Startseite: Bereiche, Kurse, Lektionen mit Status
function catalog(u, areaFilter) {
  const ids = userAreaIds(u);
  const fresh = new Set(newLessonIds(u));
  const areas = all('SELECT * FROM areas ORDER BY sort,id').filter(a => ids.includes(a.id) && (!areaFilter || a.id === areaFilter));
  const prog = Object.fromEntries(all('SELECT * FROM progress WHERE user_id=?', u.id).map(p => [p.lesson_id, p]));
  const qc = Object.fromEntries(all('SELECT lesson_id, COUNT(*) n FROM questions GROUP BY lesson_id').map(r => [r.lesson_id, r.n]));
  return areas.map(a => {
    const courses = all('SELECT * FROM courses WHERE area_id=? ORDER BY sort,id', a.id).map(c => {
      const lessons = all('SELECT id,title,duration,status,published,created_by FROM lessons WHERE course_id=? ORDER BY sort,id', c.id)
        .filter(l => l.published)
        .map(l => { const p = prog[l.id]; return { id: l.id, title: l.title, duration: l.duration, ready: l.status === 'ready',
          seenPct: pct(p?.seen, l.duration), state: lessonStatus(p, l.duration, !!qc[l.id]), questions: qc[l.id] || 0, isNew: fresh.has(l.id) }; });
      const done = lessons.reduce((s, l) => s + ({ offen: 0, begonnen: .3, angeschaut: .8, bestanden: 1 }[l.state]), 0);
      return { id: c.id, title: c.title, mandatory: !!c.mandatory, due: c.due_date, lessons, newCount: lessons.filter(l => l.isNew).length, progress: lessons.length ? Math.round(done / lessons.length * 100) : 0 };
    }).filter(c => c.lessons.length || areaFilter);
    const ls = courses.flatMap(c => c.lessons);
    const done = ls.reduce((s, l) => s + ({ offen: 0, begonnen: .3, angeschaut: .8, bestanden: 1 }[l.state]), 0);
    return { id: a.id, name: a.name, forAll: !!a.for_all, courses, lessonCount: ls.length, newCount: ls.filter(l => l.isNew).length, progress: ls.length ? Math.round(done / ls.length * 100) : 0 };
  });
}
app.get('/api/home', auth, (req, res) => {
  const areas = catalog(req.user);
  const ls = areas.flatMap(a => a.courses.flatMap(c => c.lessons.map(l => ({ ...l, course: c.title, area: a.name }))));
  const cont = ls.find(l => l.state === 'begonnen') || ls.find(l => l.state === 'angeschaut') || ls.find(l => l.state === 'offen');
  const mandatory = areas.flatMap(a => a.courses.filter(c => c.mandatory && c.progress < 100).map(c => ({ id: c.id, title: c.title, due: c.due, area: a.id, progress: c.progress })));
  const total = ls.length ? Math.round(ls.reduce((s, l) => s + ({ offen: 0, begonnen: .3, angeschaut: .8, bestanden: 1 }[l.state]), 0) / ls.length * 100) : 0;
  const locked = isStaff(req.user) ? [] : all('SELECT id,name FROM areas ORDER BY sort').filter(a => !userAreaIds(req.user).includes(a.id));
  const fresh = ls.filter(l => l.isNew);
  res.json({ areas, continue: cont || null, mandatory, total, locked, newCount: fresh.length, newLessons: fresh.slice(0, 8) });
});
// Zähler für das Abzeichen (wird regelmäßig abgefragt)
app.get('/api/new', auth, (req, res) => res.json({ count: newLessonIds(req.user).length }));
app.post('/api/new/read-all', auth, (req, res) => {
  for (const id of newLessonIds(req.user)) run('INSERT OR IGNORE INTO lesson_opened VALUES(?,?,?)', req.user.id, id, now());
  res.json({ ok: true });
});
// Push-Benachrichtigungen an- und abmelden
app.get('/api/push/key', auth, (req, res) => res.json({ key: VAPID.publicKey, active: !!one('SELECT 1 x FROM push_subs WHERE user_id=?', req.user.id) }));
app.post('/api/push/subscribe', auth, (req, res) => {
  const s = req.body?.subscription;
  if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return res.status(400).json({ error: 'Ungültige Anmeldung.' });
  run('INSERT OR REPLACE INTO push_subs VALUES(?,?,?,?)', s.endpoint, req.user.id, JSON.stringify({ endpoint: s.endpoint, keys: s.keys }), now());
  res.json({ ok: true });
});
app.post('/api/push/unsubscribe', auth, (req, res) => { run('DELETE FROM push_subs WHERE user_id=? AND endpoint=?', req.user.id, String(req.body?.endpoint || '')); res.json({ ok: true }); });
app.post('/api/push/test', auth, async (req, res) => {
  const subs = all('SELECT * FROM push_subs WHERE user_id=?', req.user.id);
  if (!subs.length) return res.status(400).json({ error: 'Auf diesem Gerät sind Benachrichtigungen noch nicht eingeschaltet.' });
  let ok = 0; for (const s of subs) { try { await webpush.sendNotification(JSON.parse(s.sub), JSON.stringify({ title: 'akbari Academy', body: 'Benachrichtigungen sind eingeschaltet.', url: '/#/', count: newLessonIds(req.user).length })); ok++; }
    catch (e) { if ([404, 410].includes(e.statusCode)) run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); } }
  ok ? res.json({ ok: true }) : res.status(500).json({ error: 'Testnachricht konnte nicht gesendet werden.' });
});
app.get('/api/areas/:id', auth, (req, res) => {
  const a = catalog(req.user, +req.params.id)[0];
  a ? res.json(a) : res.status(404).json({ error: 'Bereich nicht gefunden.' });
});

// Lektion
app.get('/api/lessons/:id', auth, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id);
  if (!canSeeLesson(req.user, l)) return res.status(404).json({ error: 'Lektion nicht gefunden.' });
  const c = one('SELECT c.*, a.name area FROM courses c JOIN areas a ON a.id=c.area_id WHERE c.id=?', l.course_id);
  const p = one('SELECT * FROM progress WHERE user_id=? AND lesson_id=?', req.user.id, l.id);
  if (l.published && l.status === 'ready') run('INSERT OR IGNORE INTO lesson_opened VALUES(?,?,?)', req.user.id, l.id, now());
  const qs = all('SELECT id,text,options FROM questions WHERE lesson_id=? ORDER BY sort,id', l.id).map(q => ({ id: q.id, text: q.text, options: JSON.parse(q.options) }));
  const siblings = all('SELECT id,title FROM lessons WHERE course_id=? AND published=1 ORDER BY sort,id', l.course_id);
  res.json({ id: l.id, title: l.title, description: l.description, duration: l.duration, status: l.status, published: !!l.published,
    course: { id: c.id, title: c.title, area: c.area, areaId: c.area_id }, seen: p?.seen || '', seenPct: pct(p?.seen, l.duration),
    state: lessonStatus(p, l.duration, qs.length > 0), bestScore: p?.best_score ?? null, questions: qs, siblings,
    video: l.video ? `/media/${l.id}?v=${encodeURIComponent(l.video)}` : null });
});
app.post('/api/lessons/:id/progress', auth, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id);
  if (!canSeeLesson(req.user, l)) return res.status(404).json({ error: 'Lektion nicht gefunden.' });
  let dur = l.duration;
  const d = Math.round(+req.body?.duration || 0);
  if (!dur && d > 0 && d < 36000) { dur = d; run('UPDATE lessons SET duration=? WHERE id=?', d, l.id); }
  if (!dur) return res.json({ seenPct: 0 });
  const p = one('SELECT * FROM progress WHERE user_id=? AND lesson_id=?', req.user.id, l.id);
  const arr = (p?.seen || '').padEnd(dur, '0').slice(0, dur).split('');
  for (const s of (Array.isArray(req.body?.seconds) ? req.body.seconds : []).slice(0, 5000)) { const i = Math.floor(+s); if (i >= 0 && i < dur) arr[i] = '1'; }
  const seen = arr.join(''); const sp = pct(seen, dur);
  const watched = sp >= CFG.watchThreshold;
  if (p) run('UPDATE progress SET seen=?, watched_at=COALESCE(watched_at, ?), updated_at=? WHERE user_id=? AND lesson_id=?', seen, watched ? now() : null, now(), req.user.id, l.id);
  else run('INSERT INTO progress(user_id,lesson_id,seen,started_at,watched_at,updated_at) VALUES(?,?,?,?,?,?)', req.user.id, l.id, seen, now(), watched ? now() : null, now());
  const fresh = watched ? evaluate(req.user.id).fresh : [];
  res.json({ seenPct: sp, seen, watched, newQuals: fresh });
});
app.post('/api/lessons/:id/quiz', auth, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id);
  if (!canSeeLesson(req.user, l)) return res.status(404).json({ error: 'Lektion nicht gefunden.' });
  const p = one('SELECT * FROM progress WHERE user_id=? AND lesson_id=?', req.user.id, l.id);
  if (!p?.watched_at) return res.status(400).json({ error: `Das Quiz wird frei, wenn ${CFG.watchThreshold} % des Videos angesehen wurden.` });
  const qs = all('SELECT id,correct,options FROM questions WHERE lesson_id=? ORDER BY sort,id', l.id);
  if (!qs.length) return res.status(400).json({ error: 'Für diese Lektion gibt es kein Quiz.' });
  const ans = Array.isArray(req.body?.answers) ? req.body.answers : [];
  const result = qs.map((q, i) => ({ id: q.id, ok: +ans[i] === q.correct, correct: q.correct }));
  const score = Math.round(result.filter(r => r.ok).length / qs.length * 100);
  const passed = score >= CFG.passScore;
  run('INSERT INTO attempts(user_id,lesson_id,score) VALUES(?,?,?)', req.user.id, l.id, score);
  run('UPDATE progress SET best_score=MAX(COALESCE(best_score,0),?), passed_at=COALESCE(passed_at, ?), updated_at=? WHERE user_id=? AND lesson_id=?', score, passed ? now() : null, now(), req.user.id, l.id);
  const fresh = passed ? evaluate(req.user.id).fresh : [];
  res.json({ score, passed, result, passScore: CFG.passScore, newQuals: fresh });
});

// Video ausliefern (nur angemeldet, mit Range-Unterstützung)
app.get('/media/:id', auth, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id);
  if (!canSeeLesson(req.user, l) || !l.video) return res.sendStatus(404);
  res.sendFile(path.join(VID, l.video), { headers: { 'Cache-Control': 'private, max-age=86400' } });
});

// Upload vom Handy
const upload = multer({ dest: TMP, limits: { fileSize: CFG.maxUploadMb * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^video\//.test(f.mimetype) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.originalname)) });
app.post('/api/upload', auth, upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Bitte ein Video auswählen.' });
  const b = req.body || {};
  const title = String(b.title || '').trim().slice(0, 200) || 'Neues Schulungsvideo';
  let courseId = +b.course_id;
  if (!courseId && b.new_course && +b.area_id) {
    if (!isStaff(req.user)) { fs.rm(req.file.path, () => {}); return res.status(403).json({ error: 'Neue Kurse kann nur die Verwaltung anlegen.' }); }
    courseId = Number(run('INSERT INTO courses(area_id,title,sort) VALUES(?,?,99)', +b.area_id, String(b.new_course).slice(0, 200)).lastInsertRowid);
  }
  const c = one('SELECT * FROM courses WHERE id=?', courseId);
  if (!c || !userAreaIds(req.user).includes(c.area_id)) { fs.rm(req.file.path, () => {}); return res.status(400).json({ error: 'Bitte einen gültigen Kurs wählen.' }); }
  // Uploads von Mitarbeitern brauchen eine Freigabe; Administratoren entscheiden selbst
  const publish = req.user.role === 'admin' && b.publish === '1' ? 1 : 0;
  const quality = b.quality === 'screen' ? 'screen' : 'camera';
  const id = Number(run("INSERT INTO lessons(course_id,title,description,status,published,published_at,sort,created_by,quality) VALUES(?,?,?,'processing',?,?,99,?,?)",
    c.id, title, String(b.description || '').slice(0, 4000), publish, publish ? now() : null, req.user.id, quality).lastInsertRowid);
  const src = req.file.path + path.extname(req.file.originalname || '.mp4').toLowerCase();
  fs.renameSync(req.file.path, src);
  processVideo(id, src, quality);
  res.json({ id, published: !!publish, orig: req.file.size });
});
app.get('/api/upload/options', auth, (req, res) => {
  const ids = userAreaIds(req.user);
  res.json(all('SELECT * FROM areas ORDER BY sort,id').filter(a => ids.includes(a.id)).map(a => ({ id: a.id, name: a.name,
    courses: all('SELECT id,title FROM courses WHERE area_id=? ORDER BY sort,id', a.id) })));
});

// ---------- Verwaltung ----------
function overview(areaId) {
  const users = all("SELECT id,name,email,role,active,invite_token IS NOT NULL invited,last_seen FROM users ORDER BY name");
  const lessons = all('SELECT l.id,l.title,l.duration,l.course_id,c.title course,c.mandatory,c.area_id,a.name area,a.for_all FROM lessons l JOIN courses c ON c.id=l.course_id JOIN areas a ON a.id=c.area_id WHERE l.published=1 ORDER BY a.sort,c.sort,l.sort,l.id');
  const qc = Object.fromEntries(all('SELECT lesson_id, COUNT(*) n FROM questions GROUP BY lesson_id').map(r => [r.lesson_id, r.n]));
  const ua = all('SELECT * FROM user_areas');
  const prog = all('SELECT * FROM progress');
  const rows = users.filter(u => u.role !== 'admin').map(u => {
    const areas = u.role === 'staff' ? new Set([...lessons.filter(l => l.for_all).map(l => l.area_id), ...ua.filter(x => x.user_id === u.id).map(x => x.area_id)]) : new Set(lessons.map(l => l.area_id));
    const mine = lessons.filter(l => areas.has(l.area_id) && (!areaId || l.area_id === areaId));
    const items = mine.map(l => { const p = prog.find(x => x.user_id === u.id && x.lesson_id === l.id);
      return { lesson: l.id, title: l.title, course: l.course, area: l.area, mandatory: !!l.mandatory, state: lessonStatus(p, l.duration, !!qc[l.id]),
        seenPct: pct(p?.seen, l.duration), score: p?.best_score ?? null, passed: p?.passed_at || null, watched: p?.watched_at || null }; });
    const done = items.reduce((s, i) => s + ({ offen: 0, begonnen: .3, angeschaut: .8, bestanden: 1 }[i.state]), 0);
    return { ...u, areaNames: all('SELECT a.name FROM user_areas x JOIN areas a ON a.id=x.area_id WHERE x.user_id=?', u.id).map(r => r.name),
      progress: items.length ? Math.round(done / items.length * 100) : 0, items,
      mandatoryOpen: items.filter(i => i.mandatory && i.state !== 'bestanden').length };
  });
  return { rows, lessons: lessons.map(l => ({ id: l.id, title: l.title, course: l.course, area: l.area })),
    pending: one('SELECT COUNT(*) n FROM lessons WHERE published=0').n,
    passedMonth: one("SELECT COUNT(*) n FROM progress WHERE passed_at >= ?", new Date(Date.now() - 30 * 864e5).toISOString()).n };
}
app.get('/api/admin/overview', auth, staffOnly, (req, res) => res.json(overview(+req.query.area || 0)));
app.get('/api/admin/export.csv', auth, staffOnly, (req, res) => {
  const o = overview(+req.query.area || 0);
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Mitarbeiter', 'E-Mail', 'Bereich', 'Kurs', 'Lektion', 'Pflicht', 'Status', 'Gesehen %', 'Quiz %', 'Angeschaut am', 'Bestanden am'].map(esc).join(';')];
  for (const r of o.rows) for (const i of r.items) lines.push([r.name, r.email, i.area, i.course, i.title, i.mandatory ? 'ja' : 'nein', i.state, i.seenPct, i.score ?? '',
    i.watched ? i.watched.slice(0, 10) : '', i.passed ? i.passed.slice(0, 10) : ''].map(esc).join(';'));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="akbari-academy-nachweise-${new Date().toISOString().slice(0, 10)}.csv"` });
  res.send('﻿' + lines.join('\r\n'));
});
app.get('/api/admin/users', auth, staffOnly, (req, res) => {
  res.json({ users: all("SELECT id,name,email,role,active,invite_token,last_seen FROM users ORDER BY name").map(u => ({ ...u,
    invite: u.invite_token ? `${CFG.baseUrl}/#/einladung/${u.invite_token}` : null, invite_token: undefined,
    areas: all('SELECT area_id FROM user_areas WHERE user_id=?', u.id).map(r => r.area_id) })),
    areas: all('SELECT id,name,for_all FROM areas ORDER BY sort,id') });
});
function checkRole(req, role) { return ['staff', 'hr', 'admin'].includes(role) && (req.user.role === 'admin' || role === 'staff'); }
app.post('/api/admin/users', auth, staffOnly, (req, res) => {
  const { name = '', email = '', role = 'staff', areas = [] } = req.body || {};
  if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Bitte Name und gültige E-Mail angeben.' });
  if (!checkRole(req, role)) return res.status(403).json({ error: 'Diese Rolle kann nur ein Administrator vergeben.' });
  if (one('SELECT id FROM users WHERE email=?', email.trim())) return res.status(400).json({ error: 'Diese E-Mail ist schon angelegt.' });
  const t = token();
  const id = Number(run('INSERT INTO users(name,email,role,invite_token) VALUES(?,?,?,?)', name.trim(), email.trim(), role, t).lastInsertRowid);
  for (const a of areas) run('INSERT OR IGNORE INTO user_areas VALUES(?,?)', id, +a);
  res.json({ id, invite: `${CFG.baseUrl}/#/einladung/${t}` });
});
app.put('/api/admin/users/:id', auth, staffOnly, (req, res) => {
  const u = one('SELECT * FROM users WHERE id=?', +req.params.id); if (!u) return res.sendStatus(404);
  if (u.role !== 'staff' && req.user.role !== 'admin') return res.status(403).json({ error: 'Nur ein Administrator kann diese Person ändern.' });
  const b = req.body || {};
  if (b.role && !checkRole(req, b.role)) return res.status(403).json({ error: 'Diese Rolle kann nur ein Administrator vergeben.' });
  if (u.id === req.user.id && (b.role && b.role !== u.role || b.active === false)) return res.status(400).json({ error: 'Die eigene Rolle bzw. den eigenen Zugang bitte nicht ändern.' });
  run('UPDATE users SET name=COALESCE(?,name), role=COALESCE(?,role), active=COALESCE(?,active) WHERE id=?', b.name ?? null, b.role ?? null, b.active === undefined ? null : (b.active ? 1 : 0), u.id);
  if (b.active === false) run('DELETE FROM sessions WHERE user_id=?', u.id);
  if (Array.isArray(b.areas)) { run('DELETE FROM user_areas WHERE user_id=?', u.id); for (const a of b.areas) run('INSERT OR IGNORE INTO user_areas VALUES(?,?)', u.id, +a); }
  res.json({ ok: true });
});
app.post('/api/admin/users/:id/invite', auth, staffOnly, (req, res) => {
  const u = one('SELECT * FROM users WHERE id=?', +req.params.id); if (!u) return res.sendStatus(404);
  if (u.role !== 'staff' && req.user.role !== 'admin') return res.status(403).json({ error: 'Keine Berechtigung.' });
  const t = token(); run('UPDATE users SET invite_token=? WHERE id=?', t, u.id);
  res.json({ invite: `${CFG.baseUrl}/#/einladung/${t}` });
});
// Löschkonzept: ausgeschiedene Mitarbeiter samt Fortschritt entfernen
app.delete('/api/admin/users/:id', auth, adminOnly, (req, res) => {
  if (+req.params.id === req.user.id) return res.status(400).json({ error: 'Das eigene Konto kann nicht gelöscht werden.' });
  run('DELETE FROM attempts WHERE user_id=?', +req.params.id); run('DELETE FROM users WHERE id=?', +req.params.id); res.json({ ok: true });
});

// Inhalte verwalten (nur Administrator)
app.get('/api/admin/content', auth, adminOnly, (req, res) => {
  const qc = Object.fromEntries(all('SELECT lesson_id, COUNT(*) n FROM questions GROUP BY lesson_id').map(r => [r.lesson_id, r.n]));
  res.json(all('SELECT * FROM areas ORDER BY sort,id').map(a => ({ ...a, courses: all('SELECT * FROM courses WHERE area_id=? ORDER BY sort,id', a.id).map(c => ({ ...c,
    lessons: all('SELECT l.id,l.title,l.duration,l.status,l.published,l.sort,l.orig_bytes,l.bytes,u.name author FROM lessons l LEFT JOIN users u ON u.id=l.created_by WHERE course_id=? ORDER BY l.sort,l.id', c.id).map(l => ({ ...l, questions: qc[l.id] || 0 })) })) })));
});
app.get('/api/admin/videos/stats', auth, adminOnly, (req, res) => {
  const vids = all('SELECT id,video,bytes FROM lessons WHERE video IS NOT NULL');
  res.json({ old: vids.filter(v => v.bytes == null).length, total: vids.reduce((s, v) => s + (v.bytes ?? size(path.join(VID, v.video))), 0), count: vids.length });
});
app.post('/api/admin/videos/recompress', auth, adminOnly, (req, res) => {
  const ids = all("SELECT id FROM lessons WHERE video IS NOT NULL AND bytes IS NULL AND status='ready'").map(r => r.id);
  ids.forEach(id => recompress(id)); res.json({ queued: ids.length });
});
app.post('/api/admin/areas', auth, adminOnly, (req, res) => { const n = String(req.body?.name || '').trim(); if (!n) return res.status(400).json({ error: 'Name fehlt.' });
  res.json({ id: Number(run('INSERT INTO areas(name,for_all,sort) VALUES(?,?,99)', n, req.body.for_all ? 1 : 0).lastInsertRowid) }); });
app.put('/api/admin/areas/:id', auth, adminOnly, (req, res) => { run('UPDATE areas SET name=COALESCE(?,name), for_all=COALESCE(?,for_all), sort=COALESCE(?,sort) WHERE id=?', req.body.name ?? null, req.body.for_all === undefined ? null : (req.body.for_all ? 1 : 0), req.body.sort ?? null, +req.params.id); res.json({ ok: true }); });
app.delete('/api/admin/areas/:id', auth, adminOnly, (req, res) => {
  const a = one('SELECT * FROM areas WHERE id=?', +req.params.id); if (!a) return res.sendStatus(404);
  if (one('SELECT COUNT(*) n FROM courses WHERE area_id=?', a.id).n && req.query.all !== '1') return res.status(400).json({ error: 'Der Bereich enthält noch Kurse.' });
  removeContent('area', a.id); res.json({ ok: true }); });
app.post('/api/admin/courses', auth, adminOnly, (req, res) => { const b = req.body || {}; if (!String(b.title || '').trim() || !+b.area_id) return res.status(400).json({ error: 'Titel und Bereich angeben.' });
  res.json({ id: Number(run('INSERT INTO courses(area_id,title,mandatory,due_date,sort) VALUES(?,?,?,?,99)', +b.area_id, b.title.trim(), b.mandatory ? 1 : 0, b.due_date || null).lastInsertRowid) }); });
app.put('/api/admin/courses/:id', auth, adminOnly, (req, res) => { const b = req.body || {};
  run('UPDATE courses SET title=COALESCE(?,title), mandatory=COALESCE(?,mandatory), due_date=?, sort=COALESCE(?,sort), area_id=COALESCE(?,area_id) WHERE id=?', b.title ?? null, b.mandatory === undefined ? null : (b.mandatory ? 1 : 0), b.due_date || null, b.sort ?? null, b.area_id ?? null, +req.params.id); res.json({ ok: true }); });
app.delete('/api/admin/courses/:id', auth, adminOnly, (req, res) => {
  const c = one('SELECT * FROM courses WHERE id=?', +req.params.id); if (!c) return res.sendStatus(404);
  if (one('SELECT COUNT(*) n FROM lessons WHERE course_id=?', c.id).n && req.query.all !== '1') return res.status(400).json({ error: 'Der Kurs enthält noch Lektionen.' });
  removeContent('course', c.id); res.json({ ok: true }); });
app.get('/api/admin/lessons/:id', auth, adminOnly, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id); if (!l) return res.sendStatus(404);
  res.json({ ...l, questions: all('SELECT text,options,correct FROM questions WHERE lesson_id=? ORDER BY sort,id', l.id).map(q => ({ ...q, options: JSON.parse(q.options) })) });
});
app.put('/api/admin/lessons/:id', auth, adminOnly, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id); if (!l) return res.sendStatus(404);
  const b = req.body || {};
  run('UPDATE lessons SET title=COALESCE(?,title), description=COALESCE(?,description), published=COALESCE(?,published), sort=COALESCE(?,sort), course_id=COALESCE(?,course_id) WHERE id=?',
    b.title ?? null, b.description ?? null, b.published === undefined ? null : (b.published ? 1 : 0), b.sort ?? null, b.course_id ?? null, l.id);
  if (b.published && !l.published) { run('UPDATE lessons SET published_at=COALESCE(published_at,?) WHERE id=?', now(), l.id); announce(l.id); }
  if (Array.isArray(b.questions)) {
    const qs = b.questions.filter(q => String(q.text || '').trim() && Array.isArray(q.options) && q.options.filter(o => String(o).trim()).length >= 2);
    run('DELETE FROM questions WHERE lesson_id=?', l.id);
    qs.forEach((q, i) => { const opts = q.options.map(o => String(o).trim()).filter(Boolean);
      run('INSERT INTO questions(lesson_id,text,options,correct,sort) VALUES(?,?,?,?,?)', l.id, q.text.trim(), JSON.stringify(opts), Math.min(Math.max(+q.correct || 0, 0), opts.length - 1), i); });
  }
  res.json({ ok: true });
});
app.delete('/api/admin/lessons/:id', auth, adminOnly, (req, res) => {
  const l = one('SELECT * FROM lessons WHERE id=?', +req.params.id); if (!l) return res.sendStatus(404);
  removeContent('lesson', l.id); res.json({ ok: true });
});

// Löschen mit allem, was darunter liegt (Kurse, Lektionen, Videodateien, Quiz, Fortschritt)
function lessonIdsOf(kind, id) {
  if (kind === 'lesson') return all('SELECT id FROM lessons WHERE id=?', id).map(r => r.id);
  if (kind === 'course') return all('SELECT id FROM lessons WHERE course_id=?', id).map(r => r.id);
  return all('SELECT l.id FROM lessons l JOIN courses c ON c.id=l.course_id WHERE c.area_id=?', id).map(r => r.id);
}
const courseIdsOf = (kind, id) => kind === 'area' ? all('SELECT id FROM courses WHERE area_id=?', id).map(r => r.id) : kind === 'course' ? [id] : [];
const inList = ids => ids.length ? ids.map(() => '?').join(',') : 'NULL';
function contentImpact(kind, id) {
  const L = lessonIdsOf(kind, id), C = courseIdsOf(kind, id);
  const cnt = (sql, ids) => ids.length ? one(sql.replace('%', inList(ids)), ...ids).n : 0;
  const quals = C.length ? all(`SELECT DISTINCT q.name FROM qual_courses x JOIN qualifications q ON q.id=x.qual_id WHERE x.course_id IN (${inList(C)}) ORDER BY q.name`, ...C).map(r => r.name) : [];
  const areaQuals = kind === 'area' ? all('SELECT name FROM qualifications WHERE area_id=? ORDER BY name', id).map(r => r.name) : [];
  return { courses: kind === 'lesson' ? 0 : C.length, lessons: L.length,
    videos: cnt('SELECT COUNT(*) n FROM lessons WHERE video IS NOT NULL AND id IN (%)', L),
    processing: cnt("SELECT COUNT(*) n FROM lessons WHERE status='processing' AND id IN (%)", L),
    questions: cnt('SELECT COUNT(*) n FROM questions WHERE lesson_id IN (%)', L),
    learners: cnt('SELECT COUNT(DISTINCT user_id) n FROM progress WHERE lesson_id IN (%)', L),
    quals: [...new Set([...quals, ...areaQuals])] };
}
function removeContent(kind, id) {
  const L = lessonIdsOf(kind, id);
  const files = L.length ? all(`SELECT video FROM lessons WHERE video IS NOT NULL AND id IN (${inList(L)})`, ...L).map(r => r.video) : [];
  db.exec('BEGIN');
  try {
    if (L.length) run(`DELETE FROM attempts WHERE lesson_id IN (${inList(L)})`, ...L);
    // Fremdschlüssel löschen Fragen, Fortschritt und Kurs-Zuordnungen der Qualifikationen mit
    if (kind === 'lesson') run('DELETE FROM lessons WHERE id=?', id);
    else if (kind === 'course') run('DELETE FROM courses WHERE id=?', id);
    else run('DELETE FROM areas WHERE id=?', id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  for (const f of files) fs.rm(path.join(VID, path.basename(f)), () => {});
  // Videos, die gerade noch umgewandelt werden, räumt processVideo selbst weg (Lektion existiert nicht mehr)
}
app.get('/api/admin/:kind(areas|courses|lessons)/:id/impact', auth, adminOnly, (req, res) => {
  const kind = { areas: 'area', courses: 'course', lessons: 'lesson' }[req.params.kind];
  const t = { area: 'areas', course: 'courses', lesson: 'lessons' }[kind];
  const row = one(`SELECT * FROM ${t} WHERE id=?`, +req.params.id); if (!row) return res.sendStatus(404);
  res.json({ name: row.name || row.title, ...contentImpact(kind, row.id) });
});


// ---------- Zertifikate und Qualifikationen ----------
const addMonths = (iso, m) => { const d = new Date(iso); d.setMonth(d.getMonth() + m); return d.toISOString(); };
function lessonStates(uid) {
  const qc = Object.fromEntries(all('SELECT lesson_id, COUNT(*) n FROM questions GROUP BY lesson_id').map(r => [r.lesson_id, r.n]));
  const prog = Object.fromEntries(all('SELECT * FROM progress WHERE user_id=?', uid).map(p => [p.lesson_id, p]));
  const out = {};
  for (const l of all('SELECT id,course_id,duration FROM lessons WHERE published=1')) out[l.id] = { course: l.course_id, state: lessonStatus(prog[l.id], l.duration, !!qc[l.id]) };
  return out;
}
function courseStatus(ls, courseId) {
  const items = Object.values(ls).filter(x => x.course === courseId);
  if (!items.length) return { done: false, pct: 0, empty: true };
  const v = items.reduce((s, i) => s + ({ offen: 0, begonnen: .3, angeschaut: .8, bestanden: 1 }[i.state]), 0);
  return { done: items.every(i => i.state === 'bestanden'), pct: Math.round(v / items.length * 100), empty: false };
}
function qualDefs() {
  return all('SELECT q.*, a.name area FROM qualifications q LEFT JOIN areas a ON a.id=q.area_id ORDER BY a.sort, q.area_id, q.level, q.sort, q.id').map(q => ({ ...q,
    tasks: JSON.parse(q.tasks || '[]'), courses: all('SELECT c.id,c.title FROM qual_courses x JOIN courses c ON c.id=x.course_id WHERE x.qual_id=? ORDER BY c.sort,c.id', q.id) }));
}
// Bewertet alle Qualifikationen eines Mitarbeiters; stellt automatisch aus, wo keine Abnahme nötig ist
function evaluate(uid, defs = qualDefs()) {
  const ls = lessonStates(uid);
  const held = Object.fromEntries(all('SELECT * FROM user_quals WHERE user_id=?', uid).map(r => [r.qual_id, r]));
  const fresh = [];
  const valid = q => { const h = held[q.id]; return h && (!q.valid_months || addMonths(h.earned_at, q.valid_months) > now()); };
  const byId = Object.fromEntries(defs.map(q => [q.id, q]));
  for (let pass = 0; pass < 3; pass++) for (const q of defs) {
    if (held[q.id] || !q.courses.length) continue;
    if (q.prereq_id && !valid(byId[q.prereq_id] || { id: q.prereq_id })) continue;
    if (!q.courses.every(c => courseStatus(ls, c.id).done) || q.requires_signoff) continue;
    const id = Number(run('INSERT INTO user_quals(user_id,qual_id,earned_at) VALUES(?,?,?)', uid, q.id, now()).lastInsertRowid);
    run('UPDATE user_quals SET cert_no=? WHERE id=?', certNo(id), id);
    held[q.id] = one('SELECT * FROM user_quals WHERE id=?', id); fresh.push(q.name);
  }
  const list = defs.map(q => {
    const h = held[q.id]; const cs = q.courses.map(c => ({ ...c, ...courseStatus(ls, c.id) }));
    const pct = cs.length ? Math.round(cs.reduce((s, c) => s + c.pct, 0) / cs.length) : 0;
    const expires = h && q.valid_months ? addMonths(h.earned_at, q.valid_months) : null;
    let state;
    if (h) state = expires && expires < now() ? 'abgelaufen' : 'erreicht';
    else if (q.prereq_id && !valid(byId[q.prereq_id] || { id: q.prereq_id })) state = 'gesperrt';
    else if (cs.length && cs.every(c => c.done)) state = 'abnahme';
    else state = pct > 0 ? 'in Arbeit' : 'offen';
    return { id: q.id, name: q.name, level: q.level, area: q.area, area_id: q.area_id, tasks: q.tasks, description: q.description, requiresSignoff: !!q.requires_signoff,
      prereq: q.prereq_id ? byId[q.prereq_id]?.name : null, courses: cs, pct, state, earned: h?.earned_at || null, signedBy: h?.signed_by || null, certNo: h?.cert_no || null, expires };
  });
  return { list, fresh };
}
const certNo = id => `AA-${new Date().getFullYear()}-${String(id).padStart(5, '0')}`;
function certAccess(req) { const uid = +req.query.user || req.user.id; return uid === req.user.id || isStaff(req.user) ? uid : null; }

app.get('/api/quals/mine', auth, (req, res) => {
  const { list } = evaluate(req.user.id);
  const ids = userAreaIds(req.user);
  const lessons = all(`SELECT l.id,l.title,c.title course,a.name area,p.passed_at,p.watched_at,p.best_score FROM progress p JOIN lessons l ON l.id=p.lesson_id
    JOIN courses c ON c.id=l.course_id JOIN areas a ON a.id=c.area_id WHERE p.user_id=? AND l.published=1 ORDER BY COALESCE(p.passed_at,p.watched_at) DESC`, req.user.id)
    .filter(l => l.passed_at || (l.watched_at && !one('SELECT 1 x FROM questions WHERE lesson_id=?', l.id)));
  res.json({ quals: list.filter(q => q.earned || !q.area_id || ids.includes(q.area_id)), lessons });
});
app.get('/api/certs/lesson/:id', auth, (req, res) => {
  const uid = certAccess(req); if (!uid) return res.sendStatus(403);
  const r = one(`SELECT l.id,l.title,c.title course,a.name area,p.passed_at,p.watched_at,p.best_score,u.name FROM progress p JOIN lessons l ON l.id=p.lesson_id
    JOIN courses c ON c.id=l.course_id JOIN areas a ON a.id=c.area_id JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND l.id=?`, uid, +req.params.id);
  const ok = r && (r.passed_at || (r.watched_at && !one('SELECT 1 x FROM questions WHERE lesson_id=?', r.id)));
  if (!ok) return res.status(404).json({ error: 'Für diese Lektion gibt es noch kein Zertifikat.' });
  res.json({ type: 'lesson', name: r.name, title: r.title, course: r.course, area: r.area, date: r.passed_at || r.watched_at, score: r.best_score,
    no: `AA-L${String(r.id).padStart(4, '0')}-${String(uid).padStart(4, '0')}` });
});
app.get('/api/certs/qual/:id', auth, (req, res) => {
  const uid = certAccess(req); if (!uid) return res.sendStatus(403);
  const q = evaluate(uid).list.find(x => x.id === +req.params.id);
  if (!q || !q.earned) return res.status(404).json({ error: 'Diese Qualifikation ist noch nicht erreicht.' });
  res.json({ type: 'qual', ...q, qual: q.name, name: one('SELECT name FROM users WHERE id=?', uid).name, date: q.earned, no: q.certNo });
});

// Verwaltung: Qualifikationsmatrix, Abnahme, Definitionen
app.get('/api/admin/matrix', auth, staffOnly, (req, res) => {
  const defs = qualDefs();
  const users = all("SELECT id,name,role FROM users WHERE active=1 AND role!='admin' ORDER BY name");
  res.json({ quals: defs.map(q => ({ id: q.id, name: q.name, level: q.level, area: q.area, tasks: q.tasks, requiresSignoff: !!q.requires_signoff })),
    users: users.map(u => ({ ...u, quals: evaluate(u.id, defs).list.map(q => ({ id: q.id, state: q.state, pct: q.pct, earned: q.earned, expires: q.expires, signedBy: q.signedBy })) })) });
});
app.post('/api/admin/quals/:id/signoff', auth, staffOnly, (req, res) => {
  const uid = +req.body?.user_id; const q = evaluate(uid).list.find(x => x.id === +req.params.id);
  if (!q) return res.sendStatus(404);
  if (q.state !== 'abnahme') return res.status(400).json({ error: 'Abnahme erst möglich, wenn alle Kurse bestanden sind und die Voraussetzung erfüllt ist.' });
  const id = Number(run('INSERT INTO user_quals(user_id,qual_id,earned_at,signed_by) VALUES(?,?,?,?)', uid, q.id, now(), req.user.name).lastInsertRowid);
  run('UPDATE user_quals SET cert_no=? WHERE id=?', certNo(id), id); res.json({ ok: true });
});
app.post('/api/admin/quals/:id/revoke', auth, adminOnly, (req, res) => { run('DELETE FROM user_quals WHERE user_id=? AND qual_id=?', +req.body?.user_id, +req.params.id); res.json({ ok: true }); });
// Auffrischung: Qualifikation zurücksetzen, Lektionen der Pflichtkurse neu absolvieren
app.post('/api/admin/quals/:id/refresh', auth, staffOnly, (req, res) => {
  const uid = +req.body?.user_id; const qid = +req.params.id;
  run('DELETE FROM user_quals WHERE user_id=? AND qual_id=?', uid, qid);
  run('DELETE FROM progress WHERE user_id=? AND lesson_id IN (SELECT l.id FROM lessons l JOIN qual_courses x ON x.course_id=l.course_id WHERE x.qual_id=?)', uid, qid);
  res.json({ ok: true });
});
app.get('/api/admin/quals', auth, adminOnly, (req, res) => res.json({ quals: qualDefs(),
  courses: all('SELECT c.id,c.title,a.name area FROM courses c JOIN areas a ON a.id=c.area_id ORDER BY a.sort,c.sort,c.id'), areas: all('SELECT id,name FROM areas ORDER BY sort,id') }));
function saveQual(id, b) {
  const tasks = (Array.isArray(b.tasks) ? b.tasks : String(b.tasks || '').split('\n')).map(s => String(s).trim()).filter(Boolean);
  const vals = [b.area_id || null, String(b.name || '').trim(), +b.level || 1, String(b.description || ''), JSON.stringify(tasks), b.prereq_id && +b.prereq_id !== id ? +b.prereq_id : null, b.requires_signoff ? 1 : 0, +b.valid_months || 0];
  if (id) run('UPDATE qualifications SET area_id=?,name=?,level=?,description=?,tasks=?,prereq_id=?,requires_signoff=?,valid_months=? WHERE id=?', ...vals, id);
  else id = Number(run('INSERT INTO qualifications(area_id,name,level,description,tasks,prereq_id,requires_signoff,valid_months,sort) VALUES(?,?,?,?,?,?,?,?,99)', ...vals).lastInsertRowid);
  if (Array.isArray(b.course_ids)) { run('DELETE FROM qual_courses WHERE qual_id=?', id); for (const c of b.course_ids) run('INSERT OR IGNORE INTO qual_courses VALUES(?,?)', id, +c); }
  return id;
}
app.post('/api/admin/quals', auth, adminOnly, (req, res) => { if (!String(req.body?.name || '').trim()) return res.status(400).json({ error: 'Name fehlt.' }); res.json({ id: saveQual(0, req.body) }); });
app.put('/api/admin/quals/:id', auth, adminOnly, (req, res) => { if (!String(req.body?.name || '').trim()) return res.status(400).json({ error: 'Name fehlt.' }); saveQual(+req.params.id, req.body); res.json({ ok: true }); });
app.delete('/api/admin/quals/:id', auth, adminOnly, (req, res) => { run('UPDATE qualifications SET prereq_id=NULL WHERE prereq_id=?', +req.params.id); run('DELETE FROM qualifications WHERE id=?', +req.params.id); res.json({ ok: true }); });

// Statische Dateien (Web-App); Service Worker nie zwischenspeichern, damit Updates sofort greifen
app.get('/sw.js', (req, res) => res.set({ 'Cache-Control': 'no-cache', 'Content-Type': 'text/javascript' }).sendFile(path.join(__dirname, 'public', 'sw.js')));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: '1h' }));
app.use((err, req, res, next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `Das Video ist zu groß (max. ${CFG.maxUploadMb} MB).` });
  console.error(err); res.status(500).json({ error: 'Unerwarteter Fehler.' });
});
setInterval(() => run('DELETE FROM sessions WHERE expires<?', Date.now()), 36e5).unref();
// Tägliche Datenbank-Sicherung nach /data/backups (14 Tage), Videos liegen unter /data/videos
const BAK = path.join(CFG.data, 'backups'); fs.mkdirSync(BAK, { recursive: true });
function backup() {
  try {
    const f = path.join(BAK, `academy-${new Date().toISOString().slice(0, 10)}.db`);
    if (!fs.existsSync(f)) db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
    fs.readdirSync(BAK).filter(x => x.endsWith('.db')).sort().reverse().slice(14).forEach(x => fs.rmSync(path.join(BAK, x)));
  } catch (e) { console.error('Sicherung fehlgeschlagen:', e.message); }
}
backup(); setInterval(backup, 6 * 36e5).unref();
app.listen(CFG.port, () => console.log(`akbari Academy läuft auf Port ${CFG.port}`));
