'use strict';
/*
 * Verschlüsselung für akbari-Anwendungen (AES-256-GCM).
 * - seal()/unseal(): kurze Werte in der Datenbank (z. B. Zwei-Faktor-Schlüssel), Format "enc:<base64>"
 * - encryptFile()/decryptFile(): ganze Dateien (Sicherungen, Videos), Format: "AKBENC1" | IV (12) | Daten | Prüfwert (16)
 * Der Schlüssel kommt aus der Umgebungsvariable DATA_KEY (beliebig lang, wird per SHA-256 auf 32 Byte gebracht).
 * Ohne DATA_KEY bleibt alles wie bisher unverschlüsselt.
 */
const fs = require('fs');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

const MAGIC = Buffer.from('AKBENC1');
const keyFrom = k => (k ? crypto.createHash('sha256').update(String(k)).digest() : null);
const KEY = keyFrom(process.env.DATA_KEY);

function seal(s, key = KEY) {
  if (!key || s === null || s === undefined || s === '' || String(s).startsWith('enc:')) return s;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const e = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
  return 'enc:' + Buffer.concat([iv, c.getAuthTag(), e]).toString('base64');
}
function unseal(s, key = KEY) {
  if (!s || !String(s).startsWith('enc:')) return s;
  if (!key) throw new Error('DATA_KEY fehlt – verschlüsselter Wert kann nicht gelesen werden.');
  const b = Buffer.from(String(s).slice(4), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

async function encryptFile(src, dst, key = KEY) {
  if (!key) throw new Error('DATA_KEY fehlt.');
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const tmp = dst + '.teil';
  const out = fs.createWriteStream(tmp);
  out.write(Buffer.concat([MAGIC, iv]));
  await pipeline(fs.createReadStream(src), c, out, { end: false }).catch(async e => { out.destroy(); throw e; });
  await new Promise((res, rej) => out.end(c.getAuthTag(), e => (e ? rej(e) : res())));
  fs.renameSync(tmp, dst);
}

async function decryptFile(src, dst, key = KEY) {
  if (!key) throw new Error('DATA_KEY fehlt.');
  const size = fs.statSync(src).size, fd = fs.openSync(src, 'r');
  const head = Buffer.alloc(MAGIC.length + 12), tag = Buffer.alloc(16);
  fs.readSync(fd, head, 0, head.length, 0); fs.readSync(fd, tag, 0, 16, size - 16); fs.closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Keine verschlüsselte akbari-Sicherung.');
  const d = crypto.createDecipheriv('aes-256-gcm', key, head.subarray(MAGIC.length));
  d.setAuthTag(tag);
  const tmp = dst + '.teil';
  try {
    await pipeline(fs.createReadStream(src, { start: head.length, end: size - 17 }), d, fs.createWriteStream(tmp));
  } catch (e) { fs.rmSync(tmp, { force: true }); throw new Error('Entschlüsseln fehlgeschlagen (falscher Schlüssel oder Datei beschädigt).'); }
  fs.renameSync(tmp, dst);
}

module.exports = { KEY, keyFrom, seal, unseal, encryptFile, decryptFile };
