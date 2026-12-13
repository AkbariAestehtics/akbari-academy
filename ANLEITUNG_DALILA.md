# akbari Academy – Installation mit Coolify (Hetzner)

Für: Dalila · Stand: 10.12.2026 · Version 1.3 (Neu-Zähler, Push, Videoverkleinerung; enthält 1.2)

## Was ist das?

Eine Web-App (PWA) zur Mitarbeiterschulung der Praxisklinik akbari aesthetics:
Login per Einladungslink, Bereiche → Kurse → Lektionen (Video + Quiz),
Video-Upload direkt vom Handy, Erfassung der tatsächlich gesehenen Sekunden,
Quiz mit Bestehensgrenze, Admin-Dashboard mit Export (CSV für Excel, PDF über die Druckfunktion),
Zertifikate nach jeder Lektion und Qualifikationsstufen mit Freigabe von Aufgaben (siehe `QUALIFIKATIONSSYSTEM.md`).

**Technik:** ein einziger Docker-Container
- Node.js 22 (Express) + SQLite (eingebaut in Node, keine eigene Datenbank nötig)
- ffmpeg wandelt hochgeladene Videos automatisch in H.264/MP4 um (spielt auf jedem Handy)
- Alle Daten (Datenbank, Videos, tägliche DB-Sicherungen) liegen unter `/data` → **muss ein persistentes Volume sein**
- Schrift (Montserrat) und Logos sind lokal eingebunden, keine Google-Fonts-Abfrage (DSGVO)

## 1. Code in ein privates Git-Repository legen

Coolify baut am einfachsten aus einem Git-Repository.

1. Privates Repository anlegen (z. B. GitHub `fyd/akbari-academy`).
2. Inhalt dieses ZIP-Ordners hochladen (ohne `node_modules`).

```bash
cd akbari-academy
git init && git add . && git commit -m "akbari Academy v1.0"
git remote add origin git@github.com:<ORGANISATION>/akbari-academy.git
git push -u origin main
```

## 2. Domain vorbereiten

- DNS: A-Record `academy.akbari-aesthetics.de` → IP des Hetzner-Servers.
- **Falls Cloudflare genutzt wird:** Proxy für diese Subdomain ausschalten (graue Wolke).
  Cloudflare lässt sonst nur Uploads bis 100 MB durch.

## 3. Ressource in Coolify anlegen

1. Projekt → **+ New Resource** → **Private Repository (with GitHub App)** → Repository wählen, Branch `main`.
2. **Build Pack: Dockerfile** (die Datei liegt im Hauptordner).
3. **Ports Exposes:** `3000`
4. **Domains:** `https://academy.akbari-aesthetics.de` (Coolify holt das SSL-Zertifikat automatisch).
5. **Persistent Storage** → + Add → Volume
   - Name: `akbari-academy-data`
   - Destination Path: `/data`
6. **Environment Variables** (siehe `.env.example`):

| Variable | Wert | Bedeutung |
|---|---|---|
| `BASE_URL` | `https://academy.akbari-aesthetics.de` | für die Einladungslinks |
| `ADMIN_NAME` | `Lars Olbrich` | erster Administrator |
| `ADMIN_EMAIL` | E-Mail von Lars | Login des ersten Administrators |
| `ADMIN_PASSWORD` | langes Passwort | nur beim ersten Start genutzt, danach egal |
| `WATCH_THRESHOLD` | `90` | ab wie viel % gesehen „angeschaut“ |
| `PASS_SCORE` | `80` | ab wie viel % richtig „bestanden“ |
| `MAX_UPLOAD_MB` | `2048` | maximale Videogröße |
| `COOKIE_SECURE` | `true` | nur bei Test ohne HTTPS auf `false` |

7. **Deploy**. Nach ca. 2–3 Minuten ist die App erreichbar. Im Log steht
   `Administrator angelegt: …` und `akbari Academy läuft auf Port 3000`.
8. Healthcheck: `https://academy.akbari-aesthetics.de/healthz` liefert `ok`.

*Alternative:* Build Pack **Docker Compose** mit der beiliegenden `docker-compose.yml` (Volume ist dort schon definiert).

## 4. Erster Test

1. Mit `ADMIN_EMAIL` / `ADMIN_PASSWORD` anmelden.
2. Verwaltung → Mitarbeiter → „+ Mitarbeiter einladen“ → Link kopieren und auf dem Handy öffnen.
3. Passwort festlegen, unter „Hochladen“ ein kurzes Handyvideo hochladen.
4. Als Admin: Verwaltung → Inhalte → Lektion bearbeiten → Quizfragen eintragen → „freigegeben“ → Speichern.
5. Als Mitarbeiter: Video ansehen (Vorspulen zählt nicht), ab 90 % Quiz machen.
6. Verwaltung → Fortschritt: Status prüfen, „Excel (CSV)“ und „PDF-Nachweis“ testen.

## 5. Datensicherung (wichtig)

- Die App legt **alle 6 Stunden** eine konsistente Kopie der Datenbank in `/data/backups` ab (14 Tage).
- Videos liegen in `/data/videos`.
- **Bitte zusätzlich** das Volume nächtlich außerhalb des Servers sichern, z. B. auf eine Hetzner Storage Box:

```bash
# Volume-Pfad herausfinden
docker volume inspect akbari-academy-data --format '{{ .Mountpoint }}'
# Cronjob auf dem Server (crontab -e), täglich 03:15 Uhr
15 3 * * * rsync -a --delete /var/lib/docker/volumes/akbari-academy-data/_data/ uXXXXX@uXXXXX.your-storagebox.de:akbari-academy/ -e 'ssh -p 23'
```

- Zusätzlich empfohlen: Hetzner-Server-Backups im Cloud-Panel aktivieren.

## 6. Speicherplatz

Umgewandelte Videos brauchen seit Version 1.3 grob **7–18 MB pro Minute** (720p).
100 Lektionen à 3 Minuten ≈ 2–5 GB. Reicht der Server nicht, ein Hetzner Volume anhängen
und `/data` dorthin legen. Später optional Bunny Stream (EU) für Videos.

## 7. Updates

Neue Version ins Repository pushen → in Coolify „Redeploy“. Daten bleiben im Volume erhalten,
die Datenbank-Struktur wird beim Start automatisch angelegt bzw. ergänzt.

### Update auf Version 1.5 (Sicherheit + Face ID, 10.12.2026) – enthält 1.4 und 1.3

Ausführlich mit Hetzner Storage Box: `Update-Anleitung_CRM-1.3.0_Academy-1.5.pdf`.
Neu gegenüber 1.4: Anmeldung mit Face ID (Passkey) und „Diesem Gerät vertrauen“ (`TRUST_DAYS`, Standard 30).
`BASE_URL` muss die echte Adresse der Academy sein, sonst funktionieren Passkeys nicht.

1. **Vorher:** Snapshot des Servers bei Hetzner, außerhalb der Sprechzeiten.
2. **Neuer Schlüssel:** `openssl rand -hex 32` erzeugen, in Coolify als `DATA_KEY` eintragen und **sofort im
   Passwort-Manager sichern**. Ohne ihn lassen sich verschlüsselte Sicherungen nicht wiederherstellen.
   Später nie ändern.
3. Optional sofort, sonst im zweiten Schritt: Storage Box einbinden und `OFFSITE_DIR=/offsite` setzen (siehe PDF).
4. Alle Dateien aus `akbari-academy-v1.5.zip` ins Repository übernehmen (ersetzen), pushen, „Redeploy“.
   Neu sind die Abhängigkeiten `otplib`, `qrcode` und `@simplewebauthn/server`, `multer` ist auf 2.x aktualisiert – `npm ci` installiert sie.
5. **Datenbank** wird beim Start automatisch ergänzt (nur neue Spalten/Tabellen). Alle Konten, Fortschritte,
   Zertifikate und Videos bleiben erhalten. **Alle müssen sich einmal neu anmelden.**
6. **Test:** Mit dem Admin-Konto anmelden → die App verlangt einmal die Zwei-Faktor-Einrichtung (QR-Code mit
   Authenticator-App scannen). Danach Verwaltung → Protokoll: „Sicherheit“ zeigt Verschlüsselung und Sicherungen.
   Eine Mitarbeiterin meldet sich weiter nur mit E-Mail und Passwort an.
7. Offene Einladungslinks gelten ab dem Update noch 7 Tage.

### Update auf Version 1.3 (10.12.2026) – enthält auch 1.2, nur dieses Paket einspielen

1. **Vorher sichern:** im Terminal des Containers `cp /data/academy.db /data/backups/vor-update-1.3.db`
   (die App sichert zusätzlich täglich selbst nach `/data/backups`).
2. Alle Dateien aus `akbari-academy-v1.3.zip` ins Repository übernehmen (ersetzen), pushen, in Coolify „Redeploy“.
   Neu ist die Abhängigkeit `web-push` – sie wird beim Bauen über `npm ci` automatisch installiert.
3. **Datenbank:** wird beim Start automatisch ergänzt (neue Spalten/Tabellen). Nichts von Hand zu tun.
4. **Optional, Umgebungsvariablen:** `PUSH_CONTACT=mailto:…` (Kontaktadresse für Push-Dienste, Standard
   info@akbari-aesthetics.de). Videoqualität siehe CHANGELOG – die Standardwerte passen.
5. **Wichtig für Push:** Die Academy muss über **HTTPS** erreichbar sein (ist sie über Coolify/Let's Encrypt).
   Die Datei `/sw.js` muss direkt erreichbar sein – Cloudflare o. ä. darf sie nicht umleiten oder lange cachen.
6. Test nach dem Update: am iPhone Academy über Safari → Teilen → „Zum Home-Bildschirm“ installieren, öffnen,
   auf der Startseite „Benachrichtigungen einschalten“ – es kommt sofort eine Testnachricht.
7. Danach in Verwaltung → Inhalte bei Bedarf „Jetzt verkleinern“ für die schon vorhandenen Videos.

Die Umwandlung braucht etwas Rechenzeit (grob: so lang wie das Video, bei 4K-Videos länger).
Videos werden nacheinander verarbeitet; bis dahin steht in der Lektion „wird umgewandelt“.

Was neu ist: siehe `CHANGELOG.md`.

## 7a. Sicherheit (ab 1.4)

- **Zwei-Faktor-Anmeldung** Pflicht für Administrator und Personalleitung (mit `TWOFA_ALL=true` für alle).
  Statt Code geht ab 1.5 auch **Face ID / Passkey**; „Diesem Gerät vertrauen“ spart den Code auf eigenen Geräten.
  Handy verloren: Ein Administrator erstellt unter Mitarbeiter einen **neuen Link** – damit werden Passwort und
  Zwei-Faktor neu eingerichtet.
- **Sperre:** 5 falsche Passwörter oder Codes → Konto 15 Minuten gesperrt.
- **Sitzungen:** Mitarbeiter 7 Tage (`SESSION_DAYS`), Administrator/Personalleitung 12 Stunden (`ADMIN_SESSION_HOURS`).
- **Einladungslinks** gelten 7 Tage (`INVITE_DAYS`).
- **Protokoll** (Verwaltung → Protokoll): Anmeldungen, Fehlversuche, Sperren, alle Änderungen in der Verwaltung,
  Uploads, Exporte, Sicherungen – mit Prüfkette gegen nachträgliche Änderungen.
- **Sicherungen:** täglich verschlüsselt nach `/data/backups` (14 Tage); mit `OFFSITE_DIR` zusätzlich Datenbank
  (30 Tage) und alle Videos verschlüsselt außer Haus. Wiederherstellen: `DATA_KEY=… node entschluesseln.js <datei.enc>`.

## 8. Rollen

| Rolle | Darf |
|---|---|
| Administrator | alles: Bereiche, Kurse, Lektionen, Quiz, Qualifikationen festlegen, Freigaben, alle Nutzer, Löschen (auch Bereiche/Kurse mit allem Inhalt, nach Warnhinweis) |
| Personalleitung | Mitarbeiter einladen/bearbeiten (Rolle „Mitarbeiter“), Fortschritt und Qualifikationsmatrix sehen, praktische Abnahmen bestätigen, Export |
| Mitarbeiter | eigene Bereiche, Videos, Quiz, Videos hochladen (sichtbar erst nach Freigabe) |

## 9. Noch nicht enthalten (Phase 3)

- Automatische Untertitel aus der Tonspur (Whisper über n8n)
- KI-Erklärvideos (Sprachmemo → Claude-Skript → Higgsfield-Video)
- Automatische Erinnerungs-E-Mails (SMTP) – Einladungen laufen bisher über kopierte Links

## 10. Datenschutz (vor dem Start klären)

- AV-Vertrag mit Hetzner abschließen (im Hetzner-Konto).
- Mitarbeitende schriftlich informieren: Die Plattform erfasst, welche Videos wie weit angesehen
  und welche Quiz bestanden wurden – Zweck: Schulungsnachweis. Falls ein Betriebsrat besteht, beteiligen.
- Keine Patientinnen und keine Patientendaten in Schulungsvideos.
- Ausgeschiedene Mitarbeiter: Verwaltung → Mitarbeiter → Bearbeiten → „löschen“ (entfernt auch den Fortschritt)
  oder nur „Zugang aktiv“ abwählen, solange Nachweise aufbewahrt werden müssen.
- Rechtliche Details mit Datenschutzbeauftragtem/Anwalt abstimmen.

## Lokal testen (optional)

```bash
npm install
DATA_DIR=./data COOKIE_SECURE=false ADMIN_EMAIL=admin@test.de ADMIN_PASSWORD=test1234567 npm start
# → http://localhost:3000
```
Benötigt Node.js 22.13 oder neuer und ffmpeg.
