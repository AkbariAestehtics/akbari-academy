# akbari Academy – Installation mit Coolify (Hetzner)

Für: Dalila · Stand: 01.12.2026 · Version 1.1 (MVP mit Zertifikaten)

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

Umgewandelte Videos brauchen grob **10–20 MB pro Minute**.
100 Lektionen à 3 Minuten ≈ 3–6 GB. Reicht der Server nicht, ein Hetzner Volume anhängen
und `/data` dorthin legen. Später optional Bunny Stream (EU) für Videos.

## 7. Updates

Neue Version ins Repository pushen → in Coolify „Redeploy“. Daten bleiben im Volume erhalten,
die Datenbank-Struktur wird beim Start automatisch angelegt bzw. ergänzt.

## 8. Rollen

| Rolle | Darf |
|---|---|
| Administrator | alles: Bereiche, Kurse, Lektionen, Quiz, Qualifikationen festlegen, Freigaben, alle Nutzer, Löschen |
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
