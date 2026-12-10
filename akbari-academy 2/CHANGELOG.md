# akbari Academy – Änderungen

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
