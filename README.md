<p align="center">
  <img src="docs/assets/sidelineos-logo.svg" alt="SidelineOS Logo" width="220" />
</p>

# SidelineOS – Core (`v0.3.0`)

> Teil des **[SidelineOS-Ökosystems](https://github.com/moritztw/SidelineOS)** · Kategorie: **`core`** · SDK: **`v3.0`**

**SidelineOS-Core** ist die schlanke, sportart- und speicherort-agnostische **Micro-Kernel-Laufzeit** für selbstgehostete Sport- und Team-Plattformen. Mit **v0.3.0** (und `@sidelineos/plugin-sdk` **v3.0**) führt der Core das **Unified Space Model** (bis zu 4 Hierarchie-Ebenen von Solo-Coach bis Mehrspartenverein), lesende Principal-Freigaben, eine Space-zentrierte 3-Zonen-Oberfläche mit globaler Schnellsuche (`⌘K`) sowie streng DSGVO-konforme Nutzungsstatistiken ein.

---

## Zielgruppen

- **Trainer, Spieler & Solo-Nutzer:** Arbeiten direkt im persönlichen Bereich („Mein Bereich“) oder in beliebig strukturierten Spaces (Verein, Abteilung, Team, Unit, Camp, Gruppe) – eigene Playbooks und Vorlagen bleiben beim Vereinswechsel erhalten.
- **Space- & Vereins-Admins:** Verwalten Spaces, Unter-Spaces, Sichtbarkeit, Beitrittsregeln, Speicherpools und aktive Arbeitsbereiche ohne tiefes Technikwissen über dreiteilige Einstellungen.
- **System-Admins & Entwickler:** Betreiben einen minimalistischen Micro-Kernel mit isolierten `plugin_<slug>`-Datenbankschemas, Multi-Driver-Storage-Broker, Blue/Green-Plugin-Upgrades und dem typisierten `@sidelineos/plugin-sdk` v3.0.

---

## Abhängigkeiten & Schnittstellen

### Laufzeit- & System-Abhängigkeiten

| Abhängigkeit | Version / Typ | Pflicht | Beschreibung |
| :--- | :--- | :---: | :--- |
| **Node.js** | `>= 22.x` | Ja | Server-Laufzeit (Express + Vite-Build) |
| **PostgreSQL** | `>= 15` *(oder lokales PGlite)* | Ja | Single Source of Truth für `core.*` und `plugin_<slug>.*` |
| **`@sidelineos/plugin-sdk`** | `3.0` *(im Repo enthalten)* | Ja | Verbindlicher Plugin-Vertrag für Backend & Frontend |
| **`SidelineOS-org-admin`** | SDK `3.0` (System-Plugin) | Optional | Erweiterte Mitglieder-, Rollen-, Tag- und Einladungsverwaltung |
| **`SidelineOS-storage`** | SDK `3.0` (System-Plugin) | Optional | Multi-Node-Storage-Verwaltung, Quotas & BYO-Storage-UI |
| **`SidelineOS-plugin-store`** | SDK `3.0` (System-Plugin) | Optional | Katalog-Browser, Ein-Klick-Installation & Update-Prüfung |
| **`SidelineOS-channel-smtp`** | SDK `3.0` (System-Plugin) | Optional | E-Mail-Zustellung für Benachrichtigungen & Einladungen |

### Bereitgestellte Endpunkte & Erweiterungspunkte (Ausgehend)

| Typ | Pfad / Schnittstelle | Auth / Scope | Beschreibung |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /api/health` | Öffentlich | Systemzustand, Core-Version, SDK-Version, DB-Dialekt |
| **Auth & Konto** | `/api/v3/auth/*` | Public / Session | Ersteinrichtung, Login, Registrierung, Einladungen, Profil, Passwort-Reset |
| **Spaces** | `/api/v3/spaces/*` | Session / Space | Space-Liste, Starter-Vorlagen, Space-Anlage, Metadaten, Status, Mitglieder, Module |
| **Globale Suche** | `GET /api/v3/search` | Session | `⌘K`-Suche über zugängliche Spaces + paralleler Plugin-Fan-Out (800 ms Timeout) |
| **Benachrichtigungen** | `/api/v3/notifications/*` | Session | In-App-Posteingang, Lesestatus, Sammel-Quittierung |
| **Plugin-Gateway (`user`)** | `/api/v3/plugins/:id/me/*` | Session (`user`) | Persönliche Plugin-API inkl. `ctx.memberSpaces` für Raum-Aggregation |
| **Plugin-Gateway (`space`)** | `/api/v3/plugins/:id/spaces/:spaceId/*` | Space-Mitglied | Space-API inkl. Rollenprüfung, `409 ARCHIVED` & `423 LOCKED` Schreibschutz |
| **Plugin-Gateway (`system`)** | `/api/v3/plugins/:id/system/*` | Sysadmin | System-Admin-API privilegierter Plugins |
| **Public & Gast** | `/api/v3/public/plugins/:id/*`, `/api/v3/guest/plugins/:id/:token/*` | Öffentlich / Token | Öffentliche Profil-/Share-Routen sowie ablenkungsfreie Token-Gastzugriffe |
| **Notfall-System-Admin** | `/api/v3/admin/system/*` | Sysadmin | Plugin-Archive (`.tar.gz`), Upgrade/Rollback, Wartung, Self-Update, Theme, Analytics |

### Unterstützte Plugin-Hooks & Core-Services (Eingehend)

| Capability / Hook | Typ | Zweck |
| :--- | :--- | :--- |
| `db:plugin-schema` | Standard | Isoliertes PostgreSQL-Schema `plugin_<slug>` inkl. Migrations-Runner |
| `storage:user-rw`, `storage:space-rw` | Standard | Presigned-Upload/Download im persönlichen oder Space-Speicherpool |
| `grants:manage` | Standard | Lesende (oder erweiterte) Freigaben über `user:`, `space:` und `space-role:` |
| `metrics:emit` | Standard | DSGVO-konforme Tageszähler mit Crypto-Shredding & k-Anonymität (`k >= 5`) |
| `notifications:send`, `notifications:channel` | Standard | In-App-Benachrichtigungen & externe Zustellkanäle (z. B. SMTP) |
| `ui:home-widget`, `ui:entity-slot`, `ui:profile-tab` | Standard | Startseiten-Widgets, Entitäts-Einbettung (z. B. Event-Detail) & Profil-Tabs |
| `searchEntities`, `listThemePresets` | Backend-Hook | Globale `⌘K`-Suche (800 ms Timeout) & dynamische Theme-Presets (1.500 ms) |
| `storage:provider`, `storage:driver`, `core:*` | Privilegiert | System-Capabilities (erfordern explizite Freigabe durch Sysadmin) |

---

## Schnellstart (Lokal)

```bash
# 1. Abhängigkeiten installieren
npm install

# 2. Umgebungsvariablen anlegen
cp .env.example .env

# 3. Optional: Lokale Dev-Testdaten (Spaces & Benutzer) anlegen
npm run seed:dev

# 4. Entwicklungsserver starten (Port 3000)
npm run dev
```

### Qualitätssicherung & Build

```bash
npm run lint       # TypeScript-Prüfung (tsc --noEmit)
npm test           # Unit- & Integrations-Tests (node:test)
npm run build      # Frontend-Produktions-Build (Vite)
npm run build:sdk  # @sidelineos/plugin-sdk v3.0 kompilieren
```

---

## Dokumentation

Die vollständige Dokumentation liegt direkt in diesem Repository unter [`docs/`](docs/) (und wird automatisch mit dem zentralen [SidelineOS-Doku-Portal](https://github.com/moritztw/SidelineOS) synchronisiert):

1. **[01 – Überblick](docs/01-ueberblick.md)** – Architektur-Leitbild, Unified Space Model, Katalog-Kategorien und Ökosystem
2. **[02 – Nutzer Dokumentation](docs/02-nutzer-dokumentation.md)** – Praxis-Handbuch für Trainer, Spieler und Solo-Nutzer
3. **[03 – Administration](docs/03-administration.md)** – Self-Hosting, Rechte, Speicherpools, Datenschutz/DSGVO & Upgrades *(inkl. [Proxmox-LXC-Leitfaden](docs/03-administration/proxmox-lxc.md))*
4. **[04 – Entwicklung](docs/04-entwicklung.md)** – SDK v3.0 Referenz, Datenbank- & Gateway-Architektur, [Theme Engine 2.0](docs/04-entwicklung/theme-engine.md) & [SDK-Migration v2 → v3](docs/04-entwicklung/sdk-v3-migration.md)

Für Plugin-Entwicklung und KI-gestützte Sessions stehen zusätzlich die verbindlichen Übergabedokumente unter [`docs/handshakes/`](docs/handshakes/) bereit (inkl. [`SidelineOS-calendar` & Entity-Slots](docs/handshakes/calendar-entity-slots-handshake.md)).

---

## Transparenzhinweis zur Entwicklung

Dieses Repository wurde maßgeblich mit Unterstützung von KI-Werkzeugen entworfen und entwickelt. Der Quellcode wurde bisher nicht vollständig manuell Zeile für Zeile durch Menschen auditiert. Bitte prüfe sicherheitskritische Konfigurationen vor dem produktiven Einsatz und melde Fehler oder Sicherheitslücken gerne als GitHub Issue.

---

## Lizenz

Veröffentlicht unter der **GNU Affero General Public License v3.0 (AGPL-3.0)** – siehe [`LICENSE`](LICENSE).
