---
title: "Entwicklung & SDK v3.0"
description: "Architektur, lokales Setup, @sidelineos/plugin-sdk v3.0 Referenz, Gateway-Vertrag, UI-Richtlinien und Docs-as-Code-Standard."
section: entwicklung
order: 10
pluginId: "core"
category: "core"
audience:
  - developer
---

# Entwicklung & `@sidelineos/plugin-sdk` v3.0

Diese Referenz beschreibt die Architektur von **SidelineOS Core (`v0.3.0`)** und den verbindlichen Vertrag für alle offiziellen und Community-Plugins auf Basis von **`@sidelineos/plugin-sdk` v3.0**.

---

## 1. Lokales Entwickler-Setup

```bash
npm install
cp .env.example .env
npm run seed:dev   # Optional: lokale Testdaten (Spaces & Nutzer)
npm run dev        # Express + Vite Middleware auf http://localhost:3000
```

### Qualitätssicherung & Builds

```bash
npm run lint       # TypeScript-Typprüfung (tsc --noEmit)
npm test           # Unit- & Integrations-Tests (node:test mit PGlite)
npm run build      # Frontend-Produktions-Build (Vite)
npm run build:sdk  # @sidelineos/plugin-sdk v3.0 bauen (packages/plugin-sdk/)
```

---

## 2. Micro-Kernel-Architektur

SidelineOS Core trennt strikt zwischen dem sportart- und fachneutralen Kern und austauschbaren Plugins:

- **Datenbank-Isolation:** Der Core verwaltet das Schema `core.*` (`users`, `sessions`, `spaces`, `space_memberships`, `invitations`, `scope_modules`, `resource_grants`, `notifications`, `installed_plugins`, `system_settings`, `analytics_*`). Jedes Plugin mit `db:plugin-schema` erhält exklusiv ein eigenes isoliertes Schema **`plugin_<slug>`** (`search_path` erzwungen, kein direkter SQL-Zugriff auf `core.*`).
- **Gateway `/api/v3/`:**
  - `/api/v3/plugins/:pluginId/me/*` – Persönlicher Scope (`activeScope.type = 'user'`, inkl. `ctx.memberSpaces`)
  - `/api/v3/plugins/:pluginId/spaces/:spaceId/*` – Space-Scope (`activeScope.type = 'space'`), prüft Mitgliedschaft, Modul-Freischaltung (inkl. Vorfahren-Space-Aktivierung) und erzwingt Schreibschutz bei `ARCHIVED` (`409 SPACE_ARCHIVED`) sowie `LOCKED` (`423 SPACE_LOCKED`)
  - `/api/v3/plugins/:pluginId/system/*` – Sysadmin-Scope
  - `/api/v3/public/plugins/:pluginId/*` – Öffentliche Share- & Profilrouten (`public:routes` / `share:public-links`)
  - `/api/v3/guest/plugins/:pluginId/:token/*` – Ablenkungsfreie Token-Gastzugriffe (`guestRoute.enabled: true`)
- **Zero Hardcoded Plugin IDs im Core:** Der Core importiert oder referenziert keinerlei fachliche Plugin-IDs. Sidebar-Sektionen, Starter-Vorlagen (`/api/v3/spaces/starter-templates`), Widgets, Entity-Slots und globale Suche werden vollständig dynamisch aus Plugin-Manifesten und SDK-Hooks aufgelöst.

---

## 3. Plugin-Manifest (`@sidelineos/plugin-sdk` v3.0)

Jedes Plugin exportiert ein typisiertes Manifest (`sdkVersion: '3.0'`, `minCoreVersion: '0.3.0'`):

```ts
import type { PluginManifest } from '@sidelineos/plugin-sdk';

export const manifest: PluginManifest = {
  id: 'mein-modul',
  name: 'Mein Modul',
  kurzbeschreibung: 'Prägnante Beschreibung ohne Plugin-Jargon.',
  version: '1.0.0',
  sdkVersion: '3.0',
  minCoreVersion: '0.3.0',
  catalogCategory: 'organisation', // core | dev | tactics | creation | organisation | community | data
  icon: 'calendar',
  permissions: [
    'db:plugin-schema',
    'storage:space-rw',
    'grants:manage',
    'metrics:emit',
    'ui:home-widget',
  ],
  navigation: {
    surface: 'app', // app | headless | system
    scopes: ['user', 'space'], // user | space | global
    section: 'organisation', // Pflicht für surface === 'app'
    order: 20,
    layout: 'standard', // standard | wide (klappt Desktop-Sidebar optional ein)
    sidebarGroups: [
      {
        id: 'main',
        label: 'Ansichten',
        items: [
          { id: 'overview', label: 'Übersicht', routeSegment: '' },
          { id: 'archive', label: 'Archiv', routeSegment: 'archive', requiredRoles: ['STAFF', 'SPACE_ADMIN'] },
        ],
      },
    ],
  },
};
```

### Verbindliche Dual-Taxonomie

- **`catalogCategory`** (Store, zentraler Katalog `moritztw/SidelineOS`, Dokumentation): `core` | `dev` | `tactics` | `creation` | `organisation` | `community` | `data`.
- **`navigation.section`** (Endnutzer-Sidebar Zone 2B, Pflicht für `surface: 'app'`): `overview` | `organisation` | `tactics` | `creation` | `members` | `community` | `tools`.
- Maximal **3 `sidebarGroups`** pro Plugin (vom Manifest-Validator strikt erzwungen).

---

## 4. Zentrale Backend- & Frontend-Hooks (SDK v3.0)

### Backend (`definiereBackendPlugin`)

| Scope / Hook | Voraussetzung | Zweck |
| :--- | :--- | :--- |
| `ctx.db` | `db:plugin-schema` | Parametrisierte Queries im eigenen Schema `plugin_<slug>` |
| `ctx.storage` | `storage:user-rw` / `storage:space-rw` | Presigned Uploads/Downloads inkl. Space-Pool-Quota & Legacy-Pfad-Auflösung |
| `ctx.grants` | `grants:manage` | `grant`, `revoke`, `listForResource`, `listAccessibleForCurrentUser`, `canCurrentUserAccess` (`user:`, `space:`, `space-role:`) |
| `ctx.metrics` | `metrics:emit` | `increment(metricKey, amount?)` für DSGVO-konforme Tages-Rollups |
| `ctx.notifications` | `notifications:send` | In-App-Benachrichtigungen + externe `notifications:channel`-Plugins |
| `ctx.space`, `ctx.memberSpaces`, `ctx.effectiveRole`, `ctx.userTags`, `ctx.isReadOnly` | Immer im Kontext | Aktiver Space, alle eigenen Spaces (für `/me`-Aggregation), effektive Rolle & Lesemodus |
| `searchEntities(query, ctx)` | Optionaler Hook | Globale `⌘K`-Suche (paralleler Fan-Out, 800 ms Timeout, max. 10 Treffer) |
| `listThemePresets(ctx)` | `theme:presets` | Dynamische Theme-Presets aus der Plugin-DB (1.500 ms Timeout, Fallback auf `manifest.themes`) |
| `handleGuestRequest(req, ctx)` | `guestRoute.enabled` | Token-basierte Gast-API unter `/api/v3/guest/plugins/:id/:token/*` |

### Frontend (`SidelinePlugin`)

- **`HauptAnsicht`:** Rendert in Zone 3 (`ctx.activeView`, `ctx.navigateToView`, `ctx.navigateToUri`, `ctx.renderEntitySlots`).
- **`HomeWidget` (`ui:home-widget`):** Einbettung auf der Startseite (`/`, `/spaces/:spaceId`) – isoliert über ErrorBoundary.
- **`EntitySlot` (`ui:entity-slot`):** Klinkt sich generisch in Detailseiten anderer Plugins ein (z. B. `targetEntityType: 'event'` in `SidelineOS-calendar`).
- **`GuestAnsicht` (`guestRoute.enabled`):** Rendert in der ablenkungsfreien Gast-Shell (`/guest/:pluginId/:token/*`).
- **`SettingsPanel` (`ui:account-panel` / `ui:space-panel` / `ui:system-panel`):** Integriert sich nahtlos in die 3-teiligen Einstellungen.

---

## 5. UI- & Navigations-Richtlinien für Plugins

1. **Kein Plugin-Jargon in Endnutzer-Ansichten:** Nutzer arbeiten mit „Bereichen“ und fachlichen Begriffen (z. B. *Kalender*, *Playbooks*, *Videoanalyse*), nicht mit „Plugins“ oder „Erweiterungen“.
2. **Theme Engine 2.0 nutzen:** Verwende ausschließlich die semantischen Core-Klassen (`.sl-panel`, `.sl-card`, `.sl-input`, `.sl-btn-primary`, `.sl-btn-secondary`, `.sl-table`) und Tailwind-Utilities (`bg-sl-*`, `text-sl-*`, `border-sl-*`) – keine hartcodierten Farben oder globale CSS-Resets.
3. **Lesemodus respektieren:** Blende Schreibaktionen aus oder deaktiviere sie sauber, sobald `ctx.isReadOnly === true` (`ARCHIVED`, `LOCKED`, `GUEST`).
4. **Breite Arbeitsflächen:** Nutze `navigation.layout: 'wide'` (oder `defaultSidebarCollapsed: true`) für Videoplayer, Playbook-Canvas oder Tabellen-Editoren.

---

## 6. Weiterführende Entwickler-Dokumentation & Handshakes

- **[Theme Engine 2.0 – Entwickler-Referenz](04-entwicklung/theme-engine.md)**
- **[SDK-Migrationsleitfaden (v2.0 → v3.0)](04-entwicklung/sdk-v3-migration.md)**
- **Verbindliche Architektur- & AI-Handshakes** (im Core-Repository unter `docs/handshakes/`):
  - `docs/handshakes/new-plugin-sdk-v3-handshake.md` – Gesamt-Handshake & Abnahme-Checkliste für **neue SDK-v3.0-Plugins**
  - `docs/handshakes/entity-embed-system-handshake.md` – Verbindlicher Vertrag für das **2-Säulen-Entity-, Preset- & Embed-System** (Anhänge, Home-Pins, Bezugskontext, `stage`-Bühne & Dataset-Export)
  - `docs/handshakes/sdk-v3-specification.md` – Vollständige SDK-v3.0- & DB-Spezifikation
  - `docs/handshakes/sdk-v3-migration-handshake.md` – Checkliste & Copy-Paste-Prompt für Plugin-Migrationen
  - `docs/handshakes/sdk-v3-storage-ecosystem-handshake.md` – Storage-Ökosystem, Multi-Pool & 2-Ebenen-Migration
  - `docs/handshakes/calendar-entity-slots-handshake.md` – Architektur-Vertrag für `SidelineOS-calendar` & `ui:entity-slot`
  - `docs/handshakes/docs-as-code-standard.md` – 4-Sektionen-Doku-Standard & `.github/workflows/sync-docs.yml`
