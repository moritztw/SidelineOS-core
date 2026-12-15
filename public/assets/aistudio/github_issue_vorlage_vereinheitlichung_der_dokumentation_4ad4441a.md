## Problembeschreibung

Die Dokumentation über die verschiedenen SidelineOS-Repositories (`SidelineOS-Core`, `SidelineOS-mobile`, System-Plugins und Fach-Plugins) hinweg ist bisher nicht einheitlich strukturiert und nicht automatisiert an das zentrale Dach- und Katalog-Repository (`SidelineOS`) angebunden.

Im Einzelnen bestehen folgende Lücken:
* Die `README.md`-Dateien in den Repositories folgen keinem verbindlichen Schema, enthalten keine standardisierten Rückverweise auf den zentralen `SidelineOS`-Katalog und dokumentieren Abhängigkeiten sowie ein- und ausgehende Schnittstellen nicht einheitlich.
* Ausführliche Dokumentationen liegen nicht in einer standardisierten, nach Zielgruppen sortierten Ordnerstruktur vor.
* Änderungen an der Dokumentation eines einzelnen Repositories werden nicht automatisch in die zentrale GitHub-Pages-Dokumentation im Repository `SidelineOS` übertragen, wodurch Inhalte leicht auseinanderlaufen.

---

## Gewünschte Lösung

Jedes Einzel-Repository im SidelineOS-Ökosystem wird auf ein einheitliches „Docs-as-Code“-Schema umgestellt, das seine Dokumentation lokal pflegt („Single Source of Truth“) und bei Änderungen automatisch in das zentrale Katalog- und Doku-Repository `SidelineOS` synchronisiert.

### Konkrete Änderungen pro Repository

#### 1. `README.md` auf das einheitliche Katalog-Schema umstellen
Die `README.md` im Root des jeweiligen Repositories wird nach folgendem festen Aufbau vereinheitlicht:
* **Header & Navigation:** Projekt-Logo (`docs/assets/sidelineos-logo.svg`), Modul-Titel mit aktueller Version sowie direkte Verlinkung zurück zu **[SidelineOS](https://github.com/moritztw/SidelineOS)**).
* **Kurzbeschreibung:** 2–3 Sätze zum Zweck und Einsatzbereich des Moduls (Solo, Team, Verein).
* **Überblick & Zielgruppen:** Kurze Zusammenfassung getrennt nach *Nutzern & Coaches*, *Vereinen & Admins* sowie *Entwicklern*.
* **Abhängigkeiten & Schnittstellen:**
  * *System- & Plugin-Dependencies:* Benötigte `SidelineOS-Core`- und `@sidelineos/plugin-sdk`-Version, erforderliche System-Capabilities sowie Pflicht- und optionale Plugin-Abhängigkeiten.
  * *Eingehende Endpunkte:* Tabellarische Übersicht der vom Modul bereitgestellten HTTP-/Plugin-Routen (Methode/Pfad, Auth/Scope, Erklärung).
  * *Ausgehende Endpunkte & Core-Services:* Tabellarische Übersicht der vom Modul aktiv genutzten Core-Services (z. B. Storage-Broker, Notification-Dispatcher) oder Endpunkte anderer Plugins.
* **Installation & Schnellstart:** Kopierbarer Quickstart-Block für Admins und Entwickler.
* **Dokumentation:** Verlinktes Inhaltsverzeichnis auf die Dateien im lokalen Ordner `docs/` sowie auf die Online-Doku.
* **Hinweis & Lizenz:** Einheitlicher Hinweis auf die Nutzung von AI bei der Erstellung mit ausdrücklicher Erwähnung, dass der Code nicht vollständig von Menschen überprüft wird, abgeschlossen mit dem Hinweis auf die **AGPLv3**-Lizenz.

#### 2. Standardisierten Ordner `docs/` anlegen und befüllen
Im Ordner `docs/` werden die Dokumentationsseiten nummeriert und mit YAML-Frontmatter für die automatische Zuordnung in die vier Zielgruppen-Säulen der Dokumentations-Webseite (`katalog`, `praxis-handbuch`, `vereine-admins`, `entwickler`) angelegt:
* `docs/01-ueberblick.md` – Funktionsumfang, Einordnung und Zielgruppen
* `docs/02-nutzer-anleitung.md` – Praxis-Anleitung für Coaches, Spieler und Helfer *(sofern das Modul eine Endnutzer-Oberfläche besitzt)*
* `docs/03-admin-konfiguration.md` – Konfiguration, Rechte, Quotas und Verwaltung für Team- & Vereins-Admins
* `docs/04-installation-betrieb.md` – Self-Hosting, Umgebungsvariablen, Speicher- und Systemvoraussetzungen
* `docs/05-entwickler-referenz.md` – Datenbank-Schema (`plugin_<slug>`), detaillierte API-Payloads, SDK-Hooks und ggf. Mobile-Paket-Schnittstelle
* `docs/assets/` – Lokale Bilder, Diagramme und das SidelineOS-Logo (`sidelineos-logo.svg`)

Jede Markdown-Datei erhält einen einheitlichen Frontmatter-Kopf:
```yaml
---
title: <Seitentitel>
section: <katalog | praxis-handbuch | vereine-admins | entwickler>
plugin: <slug>
order: <1-5>
---
```

#### 3. GitHub Action für automatischen Doku-Sync einrichten (`.github/workflows/sync-docs.yml`)
* Es wird ein Workflow `.github/workflows/sync-docs.yml` hinzugefügt, der bei jedem Push auf `main` mit Änderungen im Pfad `docs/**` auslöst.
* Der Workflow kopiert den Inhalt von `docs/` automatisiert in das zentrale Repository `SidelineOS` unter `content/<slug>/`, sodass GitHub Pages die Gesamtdokumentation ohne manuelle Eingriffe neu baut und veröffentlicht.

---

## Geprüfte Alternativen

* **Zentrale Pflege aller Dokumentationen direkt im `SidelineOS`-Repo:** Verworfen, da Code-Änderungen (z. B. neue Endpunkte, ENV-Variablen oder SDK-Hooks) und die zugehörige Dokumentation dann in getrennten Repositories gepflegt werden müssten. Das widerspricht dem Workflow, Änderungen ausgehend vom Issue direkt im jeweiligen Fach-Repository umzusetzen, und erhöht das Risiko veralteter Dokumentationen.
* **Separates Katalog-Repo und separates Doku-Repo:** Verworfen, da zwei getrennte Einstiegspunkte unnötigen Verwaltungsaufwand erzeugen. Die Zusammenführung von GitHub-Katalog (`README.md`) und GitHub-Pages-Dokumentation im Dach-Repository `SidelineOS` hält die Architektur schlank.
* **Freie `README.md`-Struktur pro Repository:** Verworfen, da Admins und Entwickler bei einer wachsenden Anzahl an Plugins auf einen Blick erkennen müssen, welche SDK-Version, Capabilities und ein-/ausgehenden Endpunkte ein Modul nutzt.

---

## Sonstige Informationen

* **Akzeptanzkriterien für den Abschluss dieses Issues im jeweiligen Repo:**
  * [ ] `README.md` folgt vollständig dem neuen Schema inklusive Abhängigkeiten sowie ein- und ausgehenden Endpunkten.
  * [ ] Ordner `docs/` mit den zutreffenden nummerierten Seiten (`01` bis `05`), `docs/assets/sidelineos-logo.svg` und gültigem YAML-Frontmatter ist angelegt.
  * [ ] Workflow `.github/workflows/sync-docs.yml` ist eingerichtet und synchronisiert Änderungen unter `docs/**` erfolgreich nach `SidelineOS/content/<slug>/`.
  * [ ] Rückverlinkung zum Katalog-Repo `SidelineOS` und der entsprechende Eintrag im Katalog sind geprüft.
* **Voraussetzung im Dach-Repo `SidelineOS`:** Für den automatischen Push der GitHub Action muss im Repo oder auf Account-Ebene ein entsprechendes Secret (z. B. `DOCS_SYNC_TOKEN`) hinterlegt sein, das Schreibrechte auf `moritztw/SidelineOS` besitzt.
