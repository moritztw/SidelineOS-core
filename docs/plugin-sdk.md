# `@sidelineos/plugin-sdk` v2.0 — Entwickler-Leitfaden

Dieses Dokument beschreibt den verbindlichen Vertrag für **SidelineOS-Plugins** gegen **SidelineOS-core v0.2.0** (`@sidelineos/plugin-sdk` v2.0).

Weiterführende Dokumente:
- [Verbindliche 4-Ebenen-Navigations-Richtlinien](./navigation-guidelines.md)
- [Migrationsleitfaden SDK v1.0 -> v2.0](./sdk-v2-migration.md)
- [Blueprints der 5 offiziellen System-Plugins](./plugins/README.md)

---

## 1. Paketstruktur eines Plugins (`.tar.gz`-Release)

```text
SidelineOS-<slug>/
├── LICENSE                 # GNU AGPLv3
├── plugin.json             # Pflicht-Manifest im Paket-Root (sdkVersion: "2.0")
├── package.json
├── dist/
│   ├── client.js           # Optional: Frontend-ESM-Bundle (definierePlugin)
│   ├── client.css          # Optional: Zusätzliches Stylesheet
│   └── server.mjs          # Optional: Backend-ESM-Bundle (definiereBackendPlugin)
└── src/
```

---

## 2. Manifest-Pflichtfelder (`plugin.json`)

```json
{
  "id": "beispiel-modul",
  "name": "Beispiel-Modul",
  "kurzbeschreibung": "Kurze Beschreibung für Hub und Admin.",
  "version": "1.0.0",
  "sdkVersion": "2.0",
  "minCoreVersion": "0.2.0",
  "icon": "layers",
  "permissions": ["db:plugin-schema", "storage:team-rw", "notifications:send"],
  "storagePrefix": "beispiel",
  "navigation": {
    "surface": "app",
    "scopes": ["team"],
    "sidebarGroups": [
      {
        "id": "haupt",
        "label": "Arbeitsbereich",
        "items": [
          { "id": "liste", "label": "Übersicht", "routeSegment": "liste" }
        ]
      }
    ]
  }
}
```

- `sdkVersion` muss exakt `"2.0"` sein.
- Maximal **3 `sidebarGroups`** pro Plugin.
- `surface`: `'app'` (Start-Hub), `'system'` (nur `settingsPanels` unter `/admin/*`), `'headless'` (z. B. Themes oder Hintergrundkanäle).

---

## 3. Berechtigungen & Privilegierte Capabilities

### Standard-Permissions (sofort nach Installation wirksam)
- `db:plugin-schema` — isoliertes PostgreSQL-Schema `plugin_<slug>`
- `storage:team-rw` / `storage:club-rw` / `storage:user-rw` — speicherort-agnostischer `ctx.storage`-Scope (inkl. persönlichem User-Storage-Pool unter `users/<userUuid>/<prefix>/...`, Default-Quota `0 MB` konfigurierbar)
- `notifications:send` — Versand über `ctx.notifications.send(...)`
- `notifications:channel` — Bereitstellung externer Zustellkanäle (`deliverNotification`)
- `share:public-links` — öffentliche Routen unter `/api/v2/public/plugins/<id>/*` und `/share/<token>`
- `theme:presets` — Bereitstellung von `--sl-*` Theme-Presets (statisch in `manifest.themes` sowie optional dynamisch via `listThemePresets`, max. 100 Presets, 1.500-ms-Timeout-Schutz)
- `ui:account-panel`, `ui:club-panel`, `ui:system-panel` — Einbindung eigener `settingsPanels`

### Privilegierte Capabilities (erfordern explizite Sysadmin-Freigabe)
- `public:routes` — öffentliche Lese-Routen für Gäste & optionale Frontend-Pfadpräfixe (z. B. `/u/` für Social-Plugins) inkl. `ctx.users.findByUsername` unter Wahrung von `profileVisibility` (`private` | `authenticated` | `public`)
- `storage:provider` — registriert einen `StorageProviderAdapter` am Core-`StorageBroker`
- `storage:driver` — registriert einen Multi-Driver-Adapter (`StorageDriverAdapter`) am Core-`StorageBroker`
- `core:org-manage` — typisierte Club-, Team-, Mitglieder- & Einladungs-API (`ctx.coreAdmin.org`)
- `core:users-manage` — Benutzerverwaltung (`ctx.coreAdmin.users`)
- `core:plugins-manage` — Plugin-Verwaltung & Scope-Freigaben (`ctx.coreAdmin.plugins`)
- `core:storage-quota-manage` — Club- & User-Quotas sowie Verbrauchsabgleich (`ctx.coreAdmin.storageQuota`)
- `core:storage-nodes-manage` — Multi-Node-Zuweisung (`ctx.coreAdmin.storageNodes`)
- `dev:git-install` — Git-Build-Pipeline (nur wirksam bei `ALLOW_DEV_PLUGINS=true`)

---

## 4. Multi-Scope, Extension-Points & `sideline://`-URIs

- **Multi-Scope (`navigation.scopes`):** Plugins können `user`, `club`, `team` und/oder `global` deklarieren. Im Backend und Frontend steht das additive Feld `activeScope` (`{ type: 'user' | 'club' | 'team', id: string }`) bereit.
- **Extension-Points im Manifest (`plugin.json`):**
  - `widgets` (Permission `ui:home-widget`): Kacheln auf dem Start-Hub (isoliert per ErrorBoundary, über `HomeWidget` gerendert).
  - `profileTabs` (Permission `ui:profile-tab`): Zusätzliche Profil-Tabs (vom jeweiligen Profil-/Social-Plugin über `registeredProfileTabs` gerendert).
  - `publicRoutes` (Capability `public:routes` mit Sysadmin-Freigabe): Öffentliche Frontend-Pfadpräfixe (z. B. `/u`), gerendert über `OeffentlicheRouteAnsicht` mit optionalem `viewer`.
- **Cross-Plugin-URIs (`sideline://<pluginSlug>/<entityType>/<id>`):** Über `entityRoutes` im Manifest mappt der Core generische URIs auf Plugin-Unterrouten (`navigateToUri`).

---

## 5. Backend- & Frontend-Einstiegspunkte

- **Backend (`src/server.ts`):** Exportiert `definiereBackendPlugin({ manifest, migrations, storageProvider, storageDriver, listThemePresets, notificationChannels, deliverNotification, handleRequest, handlePublicRequest })`.
- **Frontend (`src/client.tsx`):** Exportiert `definierePlugin({ manifest, HauptAnsicht, SettingsPanel, OeffentlicheAnsicht, HomeWidget, ProfileTab, OeffentlicheRouteAnsicht })`.
- **Gateway-Routen:**
  - User-Scope: `/api/v2/plugins/<id>/me/*` und `/api/v2/plugins/<id>/users/<userUuid>/*` (strikte Self-Isolation)
  - Team-Scope: `/api/v2/plugins/<id>/teams/<teamId>/*` (inkl. automatischer `CLUB_ADMIN -> TEAM_ADMIN`-Kaskade & `409`-Archiv-Schreibsperre)
  - Club-Scope: `/api/v2/plugins/<id>/clubs/<clubId>/*`
  - System-Scope: `/api/v2/plugins/<id>/system/*` (erfordert `istSysadmin`)
  - Öffentlich: `/api/v2/public/plugins/<id>/*` (erfordert `share:public-links` oder Sysadmin-freigegebenes `public:routes`; unauthentifizierte Requests sind read-only)

