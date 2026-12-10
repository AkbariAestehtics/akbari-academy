# akbari Academy – So organisieren wir die Inhalte

Stand: 01.12.2026

## Grundsatz: zwei Orte, klar getrennt

| Was | Wo | Warum |
|---|---|---|
| **Fertige Schulungsvideos, Quiz, Fortschritt der Mitarbeitenden** | **Nur in der Academy** auf dem Hetzner-Server (`academy.akbari-aesthetics.de`) | Eine einzige Quelle. Personenbezogene Lerndaten gehören auf den eigenen Server in Deutschland, nicht in die iCloud. |
| **Planung, Drehbücher/Skripte, Quiz-Entwürfe, Sprachmemos für KI-Videos** | KI_Wissensbasis: `Gemeinsam/02_Projekte/Akbari_Academy/Inhalte/` | Hier arbeiten Lars, Claude und das Team an den Texten, bevor gedreht wird. |
| **Rohvideos** | Nicht aufheben (nach dem Upload löschen) | Die Academy wandelt das Video um und speichert es. Doppelte große Dateien in der iCloud kosten nur Platz. |

## Ordner in der KI_Wissensbasis

```
Gemeinsam/02_Projekte/Akbari_Academy/
├── akbari-Academy_Briefing.md
├── akbari-Academy_Prototyp.html
├── akbari-academy-coolify.zip        ← Installationspaket für Dalila
├── ORGANISATION.md                   ← diese Datei
└── Inhalte/
    ├── 00_Kursplan.md                ← Übersicht: Bereich · Kurs · Lektion · Status · Verantwortlich
    ├── 01_Onboarding/
    │   └── Willkommen_Skript.md
    ├── 02_Empfang/
    ├── 03_Patientenverwaltung/
    ├── 04_Buchhaltung/
    └── 05_OP/
```

**Dateinamen:** `<Kurs>_<Lektionsnummer>_<Thema>_Skript.md`, z. B. `Telefon_01_Erstes-Telefonat_Skript.md`.
Jede Skriptdatei enthält: Ziel der Lektion, Text (60–120 Sekunden), 3–5 Quizfragen mit richtiger Antwort.

## Ablauf für eine neue Lektion

1. **Thema festlegen** – in `00_Kursplan.md` eintragen (Bereich, Kurs, wer dreht).
2. **Skript + Quiz** – Claude schreibt aus Stichpunkten oder einem Sprachmemo ein kurzes Skript und 3–5 Quizfragen in den passenden Ordner.
3. **Drehen** – mit dem Handy, ruhiger Hintergrund, keine Patientinnen, keine Patientendaten im Bild.
4. **Hochladen** – direkt in der Academy über „Hochladen“ (Bereich und Kurs wählen). Die Umwandlung läuft automatisch.
5. **Freigeben** – Administrator: Verwaltung → Inhalte → Lektion bearbeiten → Quizfragen aus dem Skript einfügen → „freigegeben“.
6. **Kursplan aktualisieren** – Status „online“.

## Wer macht was (Vorschlag – bitte bestätigen)

| Aufgabe | Wer |
|---|---|
| Administrator (Inhalte, Freigaben) | Lars, ggf. Almedina |
| Personalleitung (Einladen, Nachweise) | noch festzulegen |
| Fachliche Inhalte OP / Medizin | Azarm Akbari, Dr. med. Alexander Touma |
| Technik, Server, Backups | Dalila |
| Skripte, Quiz, KI-Erklärvideos | Claude (nach Vorgabe), Freigabe durch Administrator |

## Server

- Hetzner-Server mit Coolify, Standort Deutschland, eigener Container „akbari-academy“.
- Daten im Volume `/data` (Datenbank + Videos), Sicherung alle 6 Stunden auf dem Server
  und nächtlich auf eine Hetzner Storage Box (richtet Dalila ein).
- Speicherbedarf grob 10–20 MB pro Videominute. Für den Start reichen 20–40 GB.

## Erste Schulungen (Vorschlag)

1. Willkommen – Azarm Akbari und Dr. med. Alexander Touma (Onboarding, Pflicht)
2. Datenschutz und Schweigepflicht im Praxisalltag (Onboarding, Pflicht)
3. Das erste Telefonat: so klingt akbari (Empfang)
4. Beratungstermin richtig anlegen – vom Lead zur Patientennummer (Empfang / Patientenverwaltung)
5. Rechnungsablage: DATEV › Jahr › Monat (Buchhaltung)
