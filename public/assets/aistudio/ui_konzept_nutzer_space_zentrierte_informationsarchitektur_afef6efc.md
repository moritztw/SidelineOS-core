# UI-Konzept: Nutzer- & Space-zentrierte Informationsarchitektur für SidelineOS

Dieses Konzept beschreibt die visuelle und strukturelle Neuausrichtung der Benutzeroberfläche von SidelineOS. Das Ziel ist der Wandel von einer werkzeug- bzw. plugin-zentrierten Oberfläche hin zu einem **nahtlosen, raumorientierten Arbeitsplatz**, in dem Module unsichtbar in fachliche Aufgabenbereiche verschmelzen.

---

## 1. Leitprinzipien der Oberfläche

* **Raum vor Werkzeug (Space-First):** Der Nutzer wählt zuerst seinen Arbeitskontext (*„Mein Bereich“* oder einen *Space*), nicht das Tool.
* **Unsichtbare Modularität:** Begriffe wie „Plugin“ oder „Erweiterung“ existieren in der regulären Nutzer-UI nicht. Alle aktiven Funktionen präsentieren sich als einheitliche, fachliche Bereiche (Kalender, Taktik, Video, Mitglieder).
* **Skalierbare Hierarchie (bis zu 3 Subspace-Ebenen):** Egal ob ein Space ein Gesamtverein, eine Sparte, ein Team oder eine Position-Group ist – die Bedienlogik bleibt auf jeder Ebene identisch.
* **Einheitliche Struktur für Desktop und Mobil:** Jedes UI-Element hat eine klare Entsprechung zwischen großer Bildschirmansicht und Smartphone-Bedienung.

---

## 2. Globales Layout & Zonenmodell

Die bisherige doppelte Kopfleiste wird durch ein zweigeteiltes Layout ersetzt: eine **schlanke, einzeilige globale Kopfleiste** und eine **kontextabhängige Seitenleiste**.

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [Logo]  │  🔍 Schnellsuche / Sprung (⌘K)              🔔 Posteingang  [👤 Mo] │  <- ZONE 1: Globale Kopfleiste
├────────────────────────┬─────────────────────────────────────────────────────┤
│  ZONE 2A:              │  ZONE 3: ARBEITSFLÄCHE                              │
│  KONTEXT-SWITCHER      │                                                     │
│  ┌──────────────────┐  │  Breadcrumb (nur in Spaces/Subspaces):              │
│  │ 🏠 Mein Bereich  │  │  Hannover Stampeders  /  Herren Tackle  /  Offense  │
│  │ ▾ Space wählen   │  │                                                     │
│  └──────────────────┘  │  ─────────────────────────────────────────────────  │
│                        │                                                     │
│  ZONE 2B:              │  Seiten-Header (Titel + kontextbezogene Aktionen)   │
│  FACH-NAVIGATION       │  ─────────────────────────────────────────────────  │
│  • Übersicht (Hub)     │                                                     │
│  • Kalender & Termine  │  Inhaltsbereich                                     │
│  • Training & Taktik   │  (Hub-Widgets, Kalender-Ansicht, Video-Player,      │
│  • Video & Analyse     │   Play-Designer, Kaderliste oder Einstellungen)     │
│  • Mitglieder          │                                                     │
│                        │                                                     │
│  ────────────────────  │                                                     │
│  ZONE 2C:              │                                                     │
│  SUBSPACES             │                                                     │
│  ▸ Offense             │                                                     │
│  ▸ Defense             │                                                     │
│  + Subspace            │                                                     │
│                        │                                                     │
│  ────────────────────  │                                                     │
│  ZONE 2D:              │                                                     │
│  ⚙ Space-Einstellungen │                                                     │
└────────────────────────┴─────────────────────────────────────────────────────┘
```

### Zone 1: Globale Kopfleiste (Kontextunabhängig)

Enthält ausschließlich Elemente, die über alle Arbeitsräume hinweg gültig sind:

* **Logo (links):** Führt mit einem Klick direkt in *„Mein Bereich“* (persönlicher Start-Hub).
* **Schnellsuche & Quick-Jump (`⌘K`):** Zentrales Suchfeld für den sofortigen Wechsel zwischen Spaces/Subspaces sowie zum Auffinden von Terminen, Videos, Plays und Personen.
* **Posteingang / Benachrichtigungen (rechts):** Bündelt alle Erwähnungen, Einladungen, Terminänderungen und Aufgaben über sämtliche Spaces hinweg.
* **Profil-Menü `[👤 Avatar]` (ganz rechts):**
  * *Einstellungen* (öffnet den dreiteiligen Einstellungsbereich)
  * *Hilfe & Dokumentation*
  * *Abmelden*

### Zone 2: Kontext-Seitenleiste (Links)

Passt sich vollständig an den gerade aktiven Arbeitsraum an:

1. **Zone 2A – Kontext-Switcher (Oben fixiert):**
   * Zeigt den Namen und das Icon/Logo des aktiven Arbeitsraums (z. B. *„Mein Bereich“* oder *„Herren Tackle“*).
   * Ein Klick öffnet ein kompaktes **Auswahl-Popover**:
     * **Anker:** *🏠 Mein Bereich* (immer ganz oben).
     * **Favoriten / Zuletzt genutzt:** Schneller 1-Klick-Wechsel für den Alltag.
     * **Hierarchie-Baum:** Alle Spaces und aufklappbaren Subspaces (Ebene 1 bis 3) inklusive Filter-Suchfeld.
     * **Fußzeile im Popover:** Primäre Aktion **`+ Neuen Space erstellen`**.

2. **Zone 2B – Fachliche Themen-Navigation:**
   * **Im Modus „Mein Bereich“:**
     * *Übersicht* (Persönlicher Hub)
     * *Mein Kalender* (Aggregierter Kalender über alle Spaces + private Termine)
     * *Meine Entwürfe & Notizen* (Persönliche Playbooks, Video-Clips, Solo-Notizen)
     * *Meine Spaces* (Kartenübersicht aller Mitgliedschaften & Einladungen + Button *`+ Space erstellen`*)
   * **Im Modus „Space / Subspace“:**
     * *Übersicht* (Space-Hub)
     * *Kalender & Termine*
     * *Training & Taktik*
     * *Video & Analyse*
     * *Mitglieder & Rollen*
     *(Sichtbar sind jeweils nur die Themenbereiche, für die im aktiven Space Funktionen aktiviert sind.)*

3. **Zone 2C – Subspaces (Hierarchische Navigation):**
   * Zeigt die direkten Unter-Spaces des aktuellen Spaces als kompakte, eingerückte Liste (z. B. unter *Hannover Stampeders*: *Herren Tackle*, *U19*, *Cheerleading*).
   * Enthält am Ende ein dezentes **`+ Subspace`** für Space-Admins (bis Ebene 3).

4. **Zone 2D – Space-Einstellungen (Unten fixiert):**
   * Nur sichtbar für Admins des aktiven Spaces. Führt direkt in die Konfiguration dieses Spaces.

### Zone 3: Arbeitsfläche (Rechts)

* **Breadcrumb-Leiste (ganz oben):** Zeigt bei Verschachtelung den kompletten Pfad (`Verein / Team / Unit`), sodass ein Rücksprung in übergeordnete Spaces jederzeit mit einem Klick möglich ist.
* **Seiten-Header:** Klarer Seitentitel und kontextbezogene Primär-Aktion (z. B. *„+ Termin erstellen“*, *„+ Video hochladen“* oder *„Mitglied einladen“*).
* **Inhaltsbereich:** Der eigentliche Arbeitsbereich (Karten-Grid im Hub, Kalender, Player, Listen).

---

## 3. Die zentralen Ansichten im Detail

### A. Der Hub („Übersicht“ in Mein Bereich & Spaces)

Der Hub ist die Visitenkarte jedes Arbeitsraums. Statt einer Werkzeug-Liste zeigt er eine **Karten-Übersicht (Dashboard)** mit den aktuell relevanten Informationen:

* **Nächste Termine:** Die kommenden Trainings, Spiele oder Meetings mit direkter Zu-/Absage-Möglichkeit.
* **Aktuelle Aktivitäten & Medien:** Neu hochgeladene Videos, geteilte Spielzüge oder offene Aufgaben.
* **Kennzahlen & Status:** Kompakte Status-Karten (z. B. Anwesenheitsquote der letzten Woche, aktuelle Spiel-Tendenzen).

### B. Verzahnte Detail-Ansichten (Objekt-Zentrierung)

Inhalte werden entlang realer Ereignisse statt entlang von Modulgrenzen gebündelt:

* **Termin-Detailseite:** Zeigt Ort, Zeit und Beschreibung – und direkt darunter als integrierte Blöcke oder Tabs die **Anwesenheitsliste**, den verknüpften **Trainingsplan** und nach dem Termin die **Video-Aufzeichnung**.
* **Spiel- / Analyse-Ansicht:** Vereint das **Spielvideo**, die erfassten **Live-Tendenzen** und die **statistische Auswertung** auf einer gemeinsamen Oberfläche.

### C. Space-Erstellung (`/spaces/new`)

Erreichbar über drei Einstiegspunkte (*Kontext-Switcher*, *Mein Bereich → Meine Spaces* sowie *+ Subspace* in der Seitenleiste):

1. **Schritt 1 – Rahmen:** Name, Kurzbeschreibung, optionales Logo/Icon, Einordnung (*Top-Level-Space* oder *Subspace unter X*) und Sichtbarkeit.
2. **Schritt 2 – Arbeitsweise:** Auswahl einer passenden Starter-Vorlage (*Leerer Space*, *Team-Alltag*, *Gesamtverein*, *Trainingslager*) oder individuelle Auswahl der benötigten Themenbereiche.

---

## 4. Dreiteilige Einstellungs-Architektur (`/settings/*`)

Der Einstellungsbereich (erreichbar über das Profil-Menü oder über *„Space-Einstellungen“* in der Seitenleiste) trennt persönliche, organisatorische und technische Konfiguration sauber in einer eigenen Einstellungs-Navigation:

| Bereich | Sichtbarkeit | Unterpunkte |
| :--- | :--- | :--- |
| **1. Mein Account** | Alle Nutzer | • Profil & Darstellung<br>• Sicherheit & Passkeys<br>• Benachrichtigungen<br>• Föderation & Verknüpfungen |
| **2. Space-Einstellungen** | Nutzer mit Admin-Rolle in mindestens einem Space | *Oben: Space-Wähler (inkl. Subspaces)*<br>• Allgemein & Erscheinungsbild<br>• Subspaces & Struktur<br>• Mitglieder & Rollen<br>• Aktive Funktionen (Themenbereiche)<br>• Speicher & Kontingente<br>• Föderation & Spiegelung |
| **3. System** | Nur Instanz-Admins | • Instanz & Domains<br>• Module & Updates<br>• Speicher-Nodes |

---

## 5. Responsive Verhalten (Smartphone & Tablet)

Auf mobilen Endgeräten passt sich das Layout ohne Funktionsverlust an kleine Bildschirme an:

* **Obere Leiste:** Zeigt links den **Kontext-Switcher** (ein Tippen öffnet ein Bottom-Sheet zum Wechseln zwischen *Mein Bereich*, Spaces und Subspaces) und rechts **Suche**, **Benachrichtigungen** und **Profil**.
* **Untere Tab-Leiste (Bottom Navigation):** Zeigt die wichtigsten 4 Themenbereiche des aktiven Kontexts (z. B. *Übersicht*, *Kalender*, *Taktik*, *Video*) plus einen *„Mehr“*-Button für Subspaces, Mitglieder und Space-Einstellungen.