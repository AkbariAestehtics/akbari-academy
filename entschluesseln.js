'use strict';
/*
 * Verschlüsselte Sicherung wiederherstellen.
 * Aufruf (im Container oder auf jedem Rechner mit Node 20+):
 *   DATA_KEY='<Schlüssel>' node entschluesseln.js <datei.enc> [ziel]
 * Ohne Ziel wird die Endung .enc entfernt.
 */
const { decryptFile, keyFrom } = require('./sicherheit');

(async () => {
  const [src, dst] = process.argv.slice(2);
  if (!src || !process.env.DATA_KEY) {
    console.error("Aufruf: DATA_KEY='<Schlüssel>' node entschluesseln.js <datei.enc> [ziel]");
    process.exit(1);
  }
  const target = dst || src.replace(/\.enc$/, '') + (src.endsWith('.enc') ? '' : '.entschluesselt');
  await decryptFile(src, target, keyFrom(process.env.DATA_KEY));
  console.log('Entschlüsselt:', target);
})().catch(e => { console.error(e.message); process.exit(1); });
