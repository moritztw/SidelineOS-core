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
- `storage:team-rw` / `storage:club-rw` — speicherort-agnostischer `ctx.storage`-Scope
- `notifications:send` — Versand über `ctx.notifications.send(...)`
- `notifications:channel` — Bereitstellung externer Zustellkanäle (`deliverNotification`)
- `share:public-links` — öffentliche Routen unter `/api/v2/public/plugins/<id>/*` und `/share/<token>`
- `theme:presets` — Bereitstellung von `--sl-*` Theme-Presets
- `ui:account-panel`, `ui:club-panel`, `ui:system-panel` — Einbindung eigener `settingsPanels`

### Privilegierte Capabilities (erfordern explizite Sysadmin-Freigabe)
- `storage:provider` — registriert einen `StorageProviderAdapter` am Core-`StorageBroker`
- `core:org-manage` — typisierte Club-, Team-, Mitglieder- & Einladungs-API (`ctx.coreAdmin.org`)
- `core:users-manage` — Benutzerverwaltung (`ctx.coreAdmin.users`)
- `core:plugins-manage` — Plugin-Verwaltung & Scope-Freigaben (`ctx.coreAdmin.plugins`)
- `core:storage-quota-manage` — Club-Quotas & Verbrauchsabgleich (`ctx.coreAdmin.storageQuota`)
- `core:storage-nodes-manage` — Multi-Node-Zuweisung (`ctx.coreAdmin.storageNodes`)
- `dev:git-install` — Git-Build-Pipeline (nur wirksam bei `ALLOW_DEV_PLUGINS=true`)

---

## 4. Backend- & Frontend-Einstiegspunkte

- **Backend (`src/server.ts`):** Exportiert `definiereBackendPlugin({ manifest, migrations, storageProvider, notificationChannels, deliverNotification, handleRequest, handlePublicRequest })`.
- **Frontend (`src/client.tsx`):** Exportiert `definierePlugin({ manifest, HauptAnsicht, SettingsPanel, OeffentlicheAnsicht })`.
- **Gateway-Routen:**
  - Team-Scope: `/api/v2/plugins/<id>/teams/<teamId>/*` (inkl. automatischer `CLUB_ADMIN -> TEAM_ADMIN`-Kaskade & `409`-Archiv-Schreibsperre)
  - Club-Scope: `/api/v2/plugins/<id>/clubs/<clubId>/*`
  - System-Scope: `/api/v2/plugins/<id>/system/*` (erfordert `istSysadmin`)
  - Öffentlich: `/api/v2/public/plugins/<id>/*`
