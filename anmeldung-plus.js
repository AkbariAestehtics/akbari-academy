'use strict';
/*
 * Bequemere Anmeldung für akbari-Anwendungen
 * 1. Passkeys (Face ID / Touch ID / Windows Hello) nach WebAuthn: ersetzen Passwort und Code in einem Schritt.
 *    Gelten als vollwertige Zwei-Faktor-Anmeldung (Besitz des Geräts + biometrische Freigabe), phishing-sicher.
 * 2. „Diesem Gerät vertrauen“: nach Passwort + Code wird das Gerät für TRUST_DAYS Tage gemerkt; dort reicht
 *    danach das Passwort. Nur als Prüfsumme gespeichert, jederzeit widerrufbar, endet bei Passwortwechsel.
 *
 * setup({ app, db, rpName, cookiePrefix, trustDays, publicUrl, currentUser, loginUser, audit })
 *   currentUser(req)            -> vollständig angemeldeter Benutzer oder null
 *   loginUser(req, res, userId) -> legt eine vollständig angemeldete Sitzung an (Passwort + 2. Faktor erfüllt)
 *   audit(who, action, detail, ip)
 */
const crypto = require('crypto');
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} = require('@simplewebauthn/server');

const sha = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const b64u = buf => Buffer.from(buf).toString('base64url');
const fromB64u = s => new Uint8Array(Buffer.from(s, 'base64url'));
const cookieOf = (req, name) => {
  if (req.cookies) return req.cookies[name];
  const m = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : undefined;
};
function deviceName(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh|Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Gerät';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) && !/Chromium/.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

module.exports = function setup(o) {
  const { app, db, rpName, cookiePrefix = 'akb', trustDays = 30, currentUser, loginUser, audit } = o;
  const TRUST_COOKIE = cookiePrefix + '_trust', CH_COOKIE = cookiePrefix + '_pkc';
  db.exec(`CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, public_key TEXT NOT NULL, counter INTEGER DEFAULT 0,
      transports TEXT DEFAULT '[]', name TEXT DEFAULT '', created_at TEXT, last_used TEXT);
    CREATE TABLE IF NOT EXISTS trusted_devices(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT DEFAULT '', created_at TEXT, last_used TEXT, expires INTEGER NOT NULL);`);
  const q = (s, ...a) => db.prepare(s).get(...a), qa = (s, ...a) => db.prepare(s).all(...a), run = (s, ...a) => db.prepare(s).run(...a);
  const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 19);

  function origin(req) {
    if (o.publicUrl) { const u = new URL(o.publicUrl); return { origin: u.origin, rpID: u.hostname }; }
    const host = req.get('host') || 'localhost'; return { origin: `${req.protocol}://${host}`, rpID: host.split(':')[0] };
  }
  const secure = req => req.secure;
  // Herausforderungen (5 Minuten) im Speicher, zugeordnet über ein kurzlebiges Cookie
  const challenges = new Map();
  function putChallenge(req, res, data) {
    const id = crypto.randomBytes(18).toString('base64url');
    challenges.set(id, { ...data, exp: Date.now() + 5 * 60e3 });
    for (const [k, v] of challenges) if (v.exp < Date.now()) challenges.delete(k);
    res.cookie(CH_COOKIE, id, { httpOnly: true, sameSite: 'strict', secure: secure(req), maxAge: 5 * 60e3 });
  }
  function takeChallenge(req, res) {
    const id = cookieOf(req, CH_COOKIE); const c = id && challenges.get(id);
    if (id) challenges.delete(id); res.clearCookie(CH_COOKIE);
    return c && c.exp > Date.now() ? c : null;
  }
  const ip = req => req.ip;
  const label = u => u.username || (u.name && u.email ? `${u.name} <${u.email}>` : u.email || u.name || String(u.id));

  /* ---------- Gerät vertrauen ---------- */
  function trustedUserId(req) {
    const t = cookieOf(req, TRUST_COOKIE); if (!t || !trustDays) return null;
    const r = q('SELECT * FROM trusted_devices WHERE token = ? AND expires > ?', sha(t), Date.now());
    return r ? r.user_id : null;
  }
  // Prüft, ob dieses Gerät für den Benutzer gemerkt ist (dann reicht das Passwort)
  function isTrusted(req, userId) {
    const t = cookieOf(req, TRUST_COOKIE); if (!t || !trustDays) return false;
    const r = q('SELECT * FROM trusted_devices WHERE token = ? AND user_id = ? AND expires > ?', sha(t), userId, Date.now());
    if (r) run('UPDATE trusted_devices SET last_used = ? WHERE token = ?', now(), r.token);
    return !!r;
  }
  function trustDevice(req, res, user) {
    if (!trustDays) return false;
    const t = crypto.randomBytes(32).toString('base64url'), exp = Date.now() + trustDays * 864e5;
    run('INSERT INTO trusted_devices(token, user_id, name, created_at, last_used, expires) VALUES (?,?,?,?,?,?)', sha(t), user.id, deviceName(req.get('user-agent')), now(), now(), exp);
    res.cookie(TRUST_COOKIE, t, { httpOnly: true, sameSite: 'strict', secure: secure(req), maxAge: trustDays * 864e5 });
    audit(label(user), 'geraet_vertraut', `${deviceName(req.get('user-agent'))}, ${trustDays} Tage`, ip(req));
    return true;
  }
  // Bei Passwortwechsel, gesperrtem Zugang oder Zurücksetzen: alle gemerkten Geräte (optional auch Passkeys) löschen
  function revokeAll(userId, withPasskeys = false) {
    run('DELETE FROM trusted_devices WHERE user_id = ?', userId);
    if (withPasskeys) run('DELETE FROM passkeys WHERE user_id = ?', userId);
  }

  /* ---------- Passkey einrichten (angemeldet) ---------- */
  app.post('/api/passkey/register/options', async (req, res) => {
    const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
    const { rpID } = origin(req);
    const mine = qa('SELECT id, transports FROM passkeys WHERE user_id = ?', u.id);
    const opts = await generateRegistrationOptions({
      rpName, rpID, userName: u.username || u.email, userDisplayName: u.name || u.username || u.email,
      userID: new TextEncoder().encode(`${cookiePrefix}-${u.id}`), attestationType: 'none',
      excludeCredentials: mine.map(p => ({ id: p.id, transports: JSON.parse(p.transports || '[]') })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
    });
    putChallenge(req, res, { kind: 'reg', userId: u.id, challenge: opts.challenge });
    res.json(opts);
  });
  app.post('/api/passkey/register/verify', async (req, res) => {
    const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
    const c = takeChallenge(req, res);
    if (!c || c.kind !== 'reg' || c.userId !== u.id) return res.status(400).json({ error: 'Zeit abgelaufen. Bitte noch einmal versuchen.' });
    const { origin: expectedOrigin, rpID } = origin(req);
    let v;
    try { v = await verifyRegistrationResponse({ response: req.body.response, expectedChallenge: c.challenge, expectedOrigin, expectedRPID: rpID, requireUserVerification: true }); }
    catch (e) { return res.status(400).json({ error: 'Einrichtung fehlgeschlagen: ' + e.message }); }
    if (!v.verified) return res.status(400).json({ error: 'Einrichtung nicht bestätigt.' });
    const cr = v.registrationInfo.credential;
    const name = String(req.body.name || deviceName(req.get('user-agent'))).slice(0, 80);
    run('INSERT INTO passkeys(id, user_id, public_key, counter, transports, name, created_at) VALUES (?,?,?,?,?,?,?)',
      cr.id, u.id, b64u(cr.publicKey), cr.counter || 0, JSON.stringify(cr.transports || req.body.response?.response?.transports || []), name, now());
    audit(label(u), 'passkey_neu', name, ip(req));
    res.json({ ok: true });
  });

  /* ---------- Mit Passkey anmelden (ohne Passwort und Code) ---------- */
  app.post('/api/passkey/login/options', async (req, res) => {
    const { rpID } = origin(req);
    const opts = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: [] });
    putChallenge(req, res, { kind: 'auth', challenge: opts.challenge });
    res.json(opts);
  });
  app.post('/api/passkey/login/verify', async (req, res) => {
    const c = takeChallenge(req, res);
    if (!c || c.kind !== 'auth') return res.status(400).json({ error: 'Zeit abgelaufen. Bitte noch einmal versuchen.' });
    const credId = String(req.body.response?.id || '');
    const pk = q('SELECT * FROM passkeys WHERE id = ?', credId);
    if (!pk) { audit('(unbekannt)', 'passkey_fehler', 'Passkey nicht bekannt (gelöscht oder von einer anderen Seite)', ip(req)); return res.status(400).json({ error: 'Dieser Passkey ist hier nicht (mehr) eingerichtet. Bitte mit Passwort anmelden.' }); }
    const u = q('SELECT * FROM users WHERE id = ? AND active = 1', pk.user_id);
    if (!u) return res.status(403).json({ error: 'Zugang gesperrt.' });
    if (u.lock_until > Date.now()) return res.status(429).json({ error: 'Zu viele Fehlversuche. Das Konto ist vorübergehend gesperrt.' });
    const { origin: expectedOrigin, rpID } = origin(req);
    let v;
    try {
      v = await verifyAuthenticationResponse({ response: req.body.response, expectedChallenge: c.challenge, expectedOrigin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: pk.id, publicKey: fromB64u(pk.public_key), counter: pk.counter || 0, transports: JSON.parse(pk.transports || '[]') } });
    } catch (e) { audit(label(u), 'passkey_fehler', e.message, ip(req)); return res.status(400).json({ error: 'Anmeldung mit Passkey fehlgeschlagen.' }); }
    if (!v.verified) { audit(label(u), 'passkey_fehler', 'nicht bestätigt', ip(req)); return res.status(400).json({ error: 'Anmeldung mit Passkey fehlgeschlagen.' }); }
    run('UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?', v.authenticationInfo.newCounter || 0, now(), pk.id);
    audit(label(u), 'login_passkey', pk.name, ip(req));
    const out = await loginUser(req, res, u.id);
    res.json(out || { ok: true });
  });

  /* ---------- Eigene Passkeys und Geräte verwalten ---------- */
  app.get('/api/zugang', (req, res) => {
    const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
    const t = cookieOf(req, TRUST_COOKIE), cur = t ? sha(t) : '';
    res.json({ trustDays,
      passkeys: qa('SELECT id, name, created_at, last_used FROM passkeys WHERE user_id = ? ORDER BY created_at', u.id),
      geraete: qa('SELECT token, name, created_at, last_used, expires FROM trusted_devices WHERE user_id = ? AND expires > ? ORDER BY created_at', u.id, Date.now())
        .map(g => ({ id: g.token.slice(0, 16), name: g.name, created_at: g.created_at, last_used: g.last_used, bis: new Date(g.expires).toISOString(), dieses: g.token === cur })) });
  });
  app.delete('/api/zugang/passkey/:id', (req, res) => {
    const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
    const p = q('SELECT * FROM passkeys WHERE id = ? AND user_id = ?', req.params.id, u.id); if (!p) return res.status(404).json({ error: 'Nicht gefunden.' });
    run('DELETE FROM passkeys WHERE id = ?', p.id); audit(label(u), 'passkey_geloescht', p.name, ip(req)); res.json({ ok: true });
  });
  app.delete('/api/zugang/geraet/:id', (req, res) => {
    const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
    const g = qa('SELECT * FROM trusted_devices WHERE user_id = ?', u.id).find(x => x.token.slice(0, 16) === req.params.id);
    if (!g) return res.status(404).json({ error: 'Nicht gefunden.' });
    run('DELETE FROM trusted_devices WHERE token = ?', g.token); audit(label(u), 'geraet_entfernt', g.name, ip(req)); res.json({ ok: true });
  });
  app.post('/api/zugang/geraet', (req, res) => { // dieses Gerät nachträglich merken (nur angemeldet)
    const u = currentUser(req); if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
    if (trustedUserId(req) === u.id) return res.json({ ok: true });
    res.json({ ok: trustDevice(req, res, u) });
  });

  return { isTrusted, trustDevice, revokeAll, passkeyCount: userId => q('SELECT COUNT(*) n FROM passkeys WHERE user_id = ?', userId).n };
};
