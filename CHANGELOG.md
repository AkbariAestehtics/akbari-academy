# akbari Academy – Änderungen

## Version 1.5 · 10.12.2026 – bequemere Anmeldung (enthält 1.4 und 1.3)

- **Anmeldung mit Face ID / Touch ID (Passkey)** für alle – ohne Passwort und Code. Knopf „Mit Face ID / Passkey
  anmelden“ auf der Anmeldeseite. Nach der Anmeldung mit Passwort bietet die Academy einmal an, einen Passkey
  einzurichten („Später“ blendet das auf diesem Gerät aus). Passkeys gelten als vollwertige Zwei-Faktor-Anmeldung,
  auch für Administrator und Personalleitung.
- **„Diesem Gerät vertrauen“** beim Code ankreuzen: dort reicht `TRUST_DAYS` Tage (Standard 30) das Passwort.
  `TRUST_DAYS=0` schaltet es ab. Ein neuer Einladungslink oder das Deaktivieren beendet gemerkte Geräte und Passkeys.
- **„Mein Zugang“** (Klick auf den eigenen Namen oben): eigene Passkeys und gemerkte Geräte ansehen und entfernen.
- Protokoll: `login_passkey`, `passkey_neu`, `passkey_geloescht`, `geraet_vertraut`, `geraet_entfernt`, `passkey_fehler`.
- Passkeys sind an die Adresse aus `BASE_URL` gebunden – sie muss stimmen (z. B. `https://academy.akbari-aesthetics.de`).

## Version 1.4 · 10.12.2026 – Sicherheits-Update (enthält alles aus 1.3)

- **Zwei-Faktor-Anmeldung** (Authenticator-App) Pflicht für Administrator und Personalleitung; optional für alle
  (`TWOFA_ALL=true`). Neuer Einladungslink setzt Passwort und Zwei-Faktor zurück (falls das Handy verloren geht).
- **Sperre gegen Durchprobieren:** 5 falsche Passwörter oder Codes → Konto 15 Minuten gesperrt; jeder Code gilt nur einmal.
- **Kürzere Sitzungen:** Mitarbeiter 7 statt 30 Tage, Administrator/Personalleitung 12 Stunden.
  Sitzungen werden nur noch als Prüfsumme gespeichert (nach dem Update einmal neu anmelden).
- **Einladungslinks laufen nach 7 Tagen ab** (bestehende offene Links: 7 Tage ab Update). Die Mitarbeiterliste zeigt
  das Ablaufdatum und den Zwei-Faktor-Status.
- **Protokoll mit Prüfkette** (Verwaltung → Protokoll): Anmeldungen, Fehlversuche, Sperren, jede Änderung in der
  Verwaltung, Uploads, Exporte, Sicherungen – mit IP-Adresse. „Protokoll auf Veränderungen prüfen“ erkennt
  nachträgliche Änderungen.
- **Content-Security-Policy** gegen eingeschleusten Code, HSTS; die letzten Inline-Skripte wurden entfernt.
- **Upload-Bibliothek multer 2.x** (1.x hatte bekannte Schwachstellen, über die sich der Server lahmlegen ließ).
- **Verschlüsselte Sicherungen** (`DATA_KEY`): Datenbank täglich verschlüsselt, ältere unverschlüsselte Sicherungen
  werden nachträglich verschlüsselt. **Außer Haus** (`OFFSITE_DIR`): Datenbank (30 Tage) und alle Videos verschlüsselt,
  z. B. auf einer Hetzner Storage Box. Wiederherstellen mit `entschluesseln.js`.

## Version 1.3 · 10.12.2026 (enthält alles aus 1.2)

**Neu: Zähler für neue Inhalte – wie bei WhatsApp**
- Kleines Zahlen-Abzeichen am Menüpunkt „Lernen“ (Handy unten, Desktop oben) mit der Anzahl neuer Lektionen.
- Startseite: Block „Neu für dich“ mit den neuen Lektionen, Abzeichen an jedem Bereich, „1 neu“ an Kursen,
  „Neu“ an Lektionen. Knopf „Alle als gesehen markieren“.
- Gezählt wird nur, was in den eigenen freigeschalteten Bereichen freigegeben wurde, nachdem man selbst
  Zugang bekommen hat, und was man noch nicht geöffnet hat. Eigene Uploads zählen nicht.
- Der Zähler aktualisiert sich jede Minute und beim Zurückkehren in die App. Als App auf dem Home-Bildschirm
  erscheint die Zahl (je nach Handy) auch am App-Symbol.

**Neu: Benachrichtigung aufs Handy (Push), freiwillig**
- Auf der Startseite: „Bei neuen Videos Bescheid bekommen? → Benachrichtigungen einschalten“.
- Sobald ein Video freigegeben UND fertig verkleinert ist, bekommen alle Mitarbeitenden mit Zugang zu diesem
  Bereich eine kurze Nachricht („Neu in der akbari Academy – Titel · Bereich“). Tippen öffnet die Lektion.
- iPhone: funktioniert ab iOS 16.4, und nur wenn die Academy über Safari → Teilen → „Zum Home-Bildschirm“
  installiert ist. Die App zeigt diesen Hinweis selbst an. Android/Desktop: direkt im Browser.
- Es wird keine E-Mail verschickt; die Schlüssel für Push erzeugt die App beim ersten Start selbst.

**Videos werden deutlich kleiner – ohne sichtbaren Qualitätsverlust auf dem Handy**
- Jedes Video wird nach dem Hochladen auf Handy-Qualität gebracht: 720p (HD), höchstens 30 Bilder/s,
  begrenzte Datenrate, Ton 96 kbit/s. Das Original wird danach gelöscht.
  Richtwert: ca. 7–18 MB pro Minute statt 60–400 MB pro Minute vom iPhone.
- iPhone-HDR-Videos (Standard beim iPhone) werden farbrichtig umgerechnet – vorher wirkten sie blass.
- Häkchen „Bildschirmaufnahme“ beim Hochladen: dann 1080p und höhere Qualität, damit kleine Schrift
  (z. B. T2Med) lesbar bleibt.
- Videos werden nacheinander umgewandelt, damit der Server bei mehreren Uploads nicht überlastet.
- Verwaltung → Inhalte zeigt den Speicherbedarf und je Lektion „Original → verkleinert“.
  Ältere Videos lassen sich dort mit „Jetzt verkleinern“ nachträglich verkleinern (ersetzt nur, wenn kleiner).
- Einstellbar über Umgebungsvariablen: VIDEO_MAX_SIZE (720), VIDEO_CRF (26), SCREEN_MAX_SIZE (1080),
  SCREEN_CRF (23), VIDEO_PRESET (medium).

## Version 1.2 · 10.12.2026

**Fehler behoben: Fenster ließen sich auf dem iPhone nicht mehr schließen**
- Ursache: Die Fenster (z. B. „+ Bereich“, „+ Kurs“, „+ Mitarbeiter einladen“, „+ Qualifikation“) füllen auf dem
  iPhone den ganzen Bildschirm. Das Schließen-× lag oben unter der Statusleiste/Dynamic Island und war nicht antippbar.
- Jetzt: Kopfzeile mit großem × bleibt immer sichtbar (auch beim Scrollen), unten in jedem Fenster ein Knopf
  „Abbrechen“, die Wisch-Zurück-Geste und die Esc-Taste schließen das Fenster, statt die Seite zu verlassen.
- Bearbeiten einer Lektion: neuer Knopf „Abbrechen – nicht speichern“.
- Quiz: Einzelne Antworten lassen sich wieder entfernen (× neben der Antwort, mindestens zwei bleiben).

**Neu: Inhalte mit allem, was darunter liegt, löschen – mit Warnhinweis**
- Bereich löschen → löscht alle Kurse, Lektionen, Videodateien auf dem Server, Quizfragen und den Lernfortschritt
  dazu. Kurs löschen → entsprechend alle Lektionen samt Videos. Lektion löschen → Video, Quiz, Fortschritt.
- Vor dem Löschen zeigt die App genau an, was betroffen ist (Anzahl Kurse, Lektionen, Videos, Quizfragen,
  Mitarbeitende mit Fortschritt, betroffene Qualifikationen). Erst nach dem Häkchen „Ich habe verstanden“
  wird der Knopf „Endgültig löschen“ aktiv. „Abbrechen – nichts löschen“ bricht ab.
- „Löschen“-Knöpfe direkt in Verwaltung → Inhalte (bei Bereich, Kurs und Lektion).
- Mitarbeiter und Qualifikationen löschen ebenfalls mit diesem Warnfenster.
- Qualifikationen bleiben beim Löschen von Kursen bestehen, bereits ausgestellte Qualifikations-Zertifikate auch.
- Löschen darf nur der Administrator.

## Version 1.1 · 01.12.2026
- Zertifikate und Qualifikationsstufen (siehe QUALIFIKATIONSSYSTEM.md).
