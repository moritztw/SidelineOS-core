---
title: "Überblick"
description: "Vision, Unified Space Model, Zwei-Zonen-Eigentümerschaft und das modulare Plugin-Ökosystem von SidelineOS Core v0.3.0."
section: ueberblick
order: 10
pluginId: "core"
category: "core"
audience:
  - user
  - admin
  - developer
---

# SidelineOS Core – Überblick

**SidelineOS-Core (`v0.3.0`)** ist der schlanke, sportart- und speicherort-agnostische **Micro-Kernel** des SidelineOS-Ökosystems. Er übernimmt Identität, Berechtigungen, Daten- und Speicher-Isolation, Benachrichtigungen, globale Suche sowie die modulare Benutzeroberfläche – während alle fachlichen Werkzeuge (Videoanalyse, Playbooks, Kalender, Anwesenheit, Statistiken, PDF-Vorlagen) als austauschbare Plugins laufen.

---

## 1. Das Unified Space Model

Anstelle starrer Vereins- und Team-Hierarchien basiert SidelineOS ab `v0.3.0` auf einem einzigen, flexiblen Grundbaustein: dem **Space**.

Ein Space kann je nach Bedarf ein ganzer Verein, eine Abteilung, ein Team, eine einzelne Positions-Unit, ein Trainingslager, eine Arbeitsgruppe oder ein zeitlich begrenztes Projekt sein:

- **7 Space-Typen (`kind`):** `club` (Verein), `department` (Abteilung), `team` (Team), `unit` (Unit), `event` (Event / Camp), `group` (Gruppe), `project` (Projekt).
- **Bis zu 4 Hierarchie-Ebenen (`depth` `0` bis `3`):**
  - *Solo / Eigenständiges Team:* `Herren 1 (Ebene 0)` – ganz ohne übergeordneten Verein.
  - *Klassischer Verein:* `SC Beispiel (0) → Football (1) → Herren 1 (2) → Offense (3)`.
  - *Camp / Event:* `Sommercamp 2026 (0) → Gruppe A (1)`.
- **Kontrollierte Admin-Vererbung:** Administratoren eines übergeordneten Spaces verwalten standardmäßig auch dessen Unter-Spaces (`inheritParentAdmins = true`), können aber für vertrauliche Teilbereiche (z. B. Trainerstab oder Vorstand) gezielt ausgeklammert werden (`inheritParentAdmins = false`).

---

## 2. Zwei-Zonen-Eigentümerschaft & Freigaben

SidelineOS trennt sauber zwischen **persönlichem Eigentum** und **Organisations-Eigentum**:

| Zone | Scope | Eigentümer | Typische Inhalte | Verhalten bei Vereinswechsel |
| :--- | :--- | :--- | :--- | :--- |
| **Mein Bereich** | `user` | Benutzerkonto (`user:<uuid>`) | Persönliche Playbooks, eigene Vorlagen, private Notizen, aggregierte Terminübersicht | **Bleiben erhalten** und wandern mit dem Coach/Spieler weiter. |
| **Spaces** | `space` | Verein / Team / Unit (`space:<id>`) | Spielvideos, Mannschafts-Playbooks, Anwesenheitslisten, Team-Kalender | **Bleiben im Space erhalten**, wenn einzelne Personen ausscheiden. |

### Lesende Freigaben ohne Duplizierung (Principal-Grants)

Inhalte aus „Mein Bereich“ oder einem Space lassen sich über das eingebaute Grant-System direkt für andere Personen (`user:<uuid>`), ganze Spaces (`space:<id>`) oder bestimmte Rollen innerhalb eines Spaces (`space-role:<id>:STAFF`) freigeben – ohne Kopien anlegen zu müssen. Verlässt eine Person einen Space, erlischt der über diesen Space gewährte Zugriff sofort automatisch.

---

## 3. Unsichtbare Modularität & Katalog-Kategorien

Für normale Nutzerinnen und Nutzer tritt SidelineOS als einheitliche Plattform auf – ohne technischen Plugin-Jargon in der Navigation. Technisch ordnet sich das Ökosystem in **7 Katalog-Kategorien** (`catalogCategory`) ein:

| Kategorie | Zweck | Beispiele im SidelineOS-Ökosystem |
| :--- | :--- | :--- |
| **`core`** | Basis-Infrastruktur & Systemverwaltung | `core`, `org-admin`, `storage`, `storage-s3`, `channel-smtp`, `plugin-store`, `themepack` |
| **`dev`** | Entwicklung & Vorlagen | `dev-git-tools`, `templateplugin` |
| **`tactics`** | Video-, Spiel- & Gegneranalyse | `video`, `tendency`, `stats` |
| **`creation`** | Erstellung von Trainings- & Spielunterlagen | `playbook`, `pdfme`, `timetable` |
| **`organisation`** | Planung, Termine & Anwesenheit | `calendar`, `attendance` |
| **`community`** | Austausch, Profile & Föderation | `social`, `fedify` |
| **`data`** | Kuratierte Inhalts- & Katalog-Pakete | `plugin-catalog`, `theme-catalog`, `pdfme-catalog`, `playbook-baseplays` |

---

## 4. Typische Einsatzszenarien

1. **Solo-Coach / Freiberuflicher Trainer:** Nutzt ausschließlich „Mein Bereich“ für eigene Playbooks, Drills und PDF-Unterlagen – und gibt ausgewählte Inhalte temporär lesend an ein Gast-Team frei.
2. **Eigenständiges Team oder Trainingsgruppe:** Legt einen einzelnen Space auf Ebene 0 an, aktiviert passende Arbeitsbereiche über den 2-Schritt-Assistenten und lädt Spieler per Einladungslink ein.
3. **Mehrspartenverein:** Baut eine klare Struktur über bis zu 4 Ebenen auf (`Verein → Abteilung → Team → Unit`), teilt sich einen gemeinsamen Speicherpool mit optionalen Unterkontingenten und archiviert abgeschlossene Saisons im Lesemodus.

---

## Nächste Schritte

- **Für Trainer & Spieler:** [02 – Nutzer Dokumentation](02-nutzer-dokumentation.md)
- **Für Admins & Betreiber:** [03 – Administration](03-administration.md)
- **Für Entwickler:** [04 – Entwicklung](04-entwicklung.md)
