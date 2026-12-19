# AI- & Entwickler-Handshake: Neues SidelineOS-Plugin (SDK v3.0)

> **Zweck dieses Dokuments:** Verbindliche Gesamt-Spezifikation und Copy-Paste-Handshake für die Erstellung **jedes neuen SidelineOS-Plugins** gegen **`SidelineOS-core` `v0.3.0`** und **`@sidelineos/plugin-sdk` `v3.0`**.  
> **Stand:** SDK `3.0` / Core `0.3.0` / API `/api/v3/*`  
> **Einsatz:** Dieses Dokument kann direkt als Startkontext an einen Entwickler oder einen KI-Coding-Agenten im neuen Plugin-Repository übergeben werden.

---

## 0. Verbindliche Architektur-Grundsätze (Nicht verhandelbar)

1. **Zero Hardcoded Plugin Dependencies:** Ein Plugin darf niemals direkt andere Plugins importieren oder deren interne Datenbank-Tabellen abfragen. Plugin-übergreifende Zusammenarbeit erfolgt ausschließlich über generische SDK-Primitive:
   - `sideline://<pluginSlug>/<entityType>/<id>`-URIs (`ctx.navigateToUri`, `manifest.entityRoutes`)
   - **Entity-, Preset- & Embed-System (Säule 1):** `manifest.entities[]`, `EntityEmbed`, `listPickableEntities`, `resolveEntities`, `ctx.openEntityPicker`, `ctx.renderEntity`, `ctx.renderEntityAttachments` (vollständiger Vertrag siehe `docs/handshakes/entity-embed-system-handshake.md`)
   - **Kontext-Funktions-Slots (Säule 2):** `ui:entity-slot` (`manifest.entitySlots`, `EntitySlot`, `ctx.renderEntitySlots`)
   - `grants:manage` (`ctx.grants`)
2. **Strikt isolierte Datenbank:** Kein direkter SQL-Zugriff auf `core.*` oder fremde `plugin_*`-Schemas. Jedes Plugin mit `db:plugin-schema` arbeitet ausschließlich in seinem eigenen, vom Core isolierten Schema `plugin_<slug>` (`search_path` wird pro Query erzwungen).
3. **ImportMap-Vertrag im Frontend:** Die 6 Core-Shared-Pakete (`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `lucide-react`, `@sidelineos/plugin-sdk`) **müssen** beim Client-Build als `external` markiert werden. Das Einbetten von React bricht React-Hooks und verstößt gegen den SDK-v3.0-Vertrag.
4. **Endnutzer-Sprache ohne Plugin-Jargon:** In Endnutzer-Oberflächen (App-Ansichten, Widgets, Fehlermeldungen) werden fachliche Begriffe (z. B. *Kalender*, *Playbooks*, *Videoanalyse*, *Bereiche*) verwendet – niemals interne Wörter wie *Plugin*, *Erweiterung* oder *Core-Gateway*.
5. **Keine Browser-Dialoge:** Niemals `window.alert()`, `window.confirm()`, `window.prompt()` oder `window.open()` verwenden (bricht in iFrames & Desktop-WebViews). Immer eigene Inline-Banner, Dialoge oder Bestätigungszustände rendern.
6. **Read-Only & Mandanten-Sicherheit:** Sobald `ctx.isReadOnly === true` (`ARCHIVED`, `LOCKED` oder `GUEST`), müssen im Frontend alle Schreibaktionen ausgeblendet/deaktiviert werden; im Backend blockiert das Gateway schreibende Methoden automatisch (`409 SPACE_ARCHIVED`, `423 SPACE_LOCKED`), dennoch darf das Plugin Schreiboperationen niemals über Nebenwege umgehen.

---

## 1. Repository- & Paketstruktur

Jedes neue Plugin lebt in einem eigenen Repository (`SidelineOS-<id>`) mit folgender Soll-Struktur:

```text
SidelineOS-<id>/
├── plugin.json                      # Verbindliches Manifest (auch im Release-Tarball an oberster Stelle!)
├── package.json                     # ESM ("type": "module"), Build-Skripte für client + server
├── tsconfig.json
├── README.md                        # Nach Docs-as-Code-Standard (Kapitel 11)
├── src/
│   ├── manifest.ts                  # Typisierte Quelle für plugin.json (Single Source of Truth)
│   ├── client/
│   │   ├── index.tsx                # Exportiert default via definierePlugin(...)
│   │   └── ...                      # HauptAnsicht, SettingsPanel, HomeWidget, EntitySlot, etc.
│   └── server/
│       ├── index.ts                 # Exportiert backendPlugin / default via definiereBackendPlugin(...)
│       ├── migrations.ts            # Vorwärtskompatible SQL-Migrationen (plugin_<slug>)
│       └── ...
├── dist/                            # Build-Artefakte (für .tar.gz-Release)
│   ├── client.js                    # Pflicht, wenn Frontend vorhanden (ESM)
│   ├── client.css                   # Optional (wird vom Core automatisch als <link> injiziert)
│   └── server.js                    # Pflicht, wenn Backend vorhanden (ESM)
├── docs/                            # Pflicht nach Docs-as-Code-Standard (genau 4 Sektionen)
│   ├── assets/
│   │   └── sidelineos-logo.svg
│   ├── 01-ueberblick.md
│   ├── 02-nutzer-dokumentation.md
│   ├── 03-administration.md
│   └── 04-entwicklung.md
└── .github/
    └── workflows/
        ├── release.yml              # Baut dist/ und erzeugt USTAR .tar.gz (plugin.json + dist/)
        └── sync-docs.yml            # Synchronisiert docs/ an das zentrale Doku-Repo
```

### Minimale `package.json`-Anforderungen

- `"type": "module"` (ESM ist Pflicht für `dist/client.js` und `dist/server.js`).
- `"peerDependencies"` bzw. `"devDependencies"` enthält `"@sidelineos/plugin-sdk": "^3.0.0"`, `"react": "^19.0.0"`, `"react-dom": "^19.0.0"`, `"lucide-react": "^0.500.0"`.
- Ein deterministischer Build (`npm run build`), der `dist/client.js` (optional `dist/client.css`) und `dist/server.js` sowie eine konsistente `plugin.json` erzeugt.

---

## 2. Vollständige `plugin.json`-Spezifikation (Manifest-Vertrag)

Der Core-Installer (`archiveInstaller.ts`) validiert jede `plugin.json` strikt. Verstöße führen sofort zum Abbruch der Installation bzw. des Upgrades.

### 2.1 Pflichtfelder (Top-Level)

| Feld | Typ | Validierungsregel / Wertebereich | Beschreibung |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Regex: `/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/` (3–50 Zeichen, Kleinbuchstaben, Ziffern, Bindestrich) | Eindeutiger Slug (z. B. `calendar`, `video-analysis`). Darf nach Erstveröffentlichung **nie** geändert werden. |
| `name` | `string` | Nicht-leerer String | Anzeigename im Store, Katalog und in der Sidebar. |
| `kurzbeschreibung` | `string` | Nicht-leerer String | Prägnante 1–2-Satz-Beschreibung ohne Plugin-Jargon. |
| `version` | `string` | Regex: `/^[a-zA-Z0-9._+-]{1,48}$/`, kein `..` (empfohlen SemVer, z. B. `1.0.0`) | Paketversion. |
| `sdkVersion` | `'3.0'` | **Muss exakt `"3.0"` sein** | Vertrags-Version gegen `@sidelineos/plugin-sdk`. |
| `minCoreVersion` | `string` | Mindestens `"0.3.0"` | Minimale kompatible Core-Version. |
| `catalogCategory` | `PluginCatalogCategory` | Exakt einer der 7 Werte (siehe Abschnitt 3.1) | Einordnung im Plugin-Store, Katalog und in der Doku. |
| `icon` | `PluginIconName` | Exakt einer der 21 erlaubten Icon-Namen (siehe 2.3) | Primäres Icon für Navigation, Store und Karten. |
| `permissions` | `PluginPermission[]` | Array aus gültigen Permissions (siehe Kapitel 4) | Vollständige Deklaration aller benötigten Rechte. |
| `navigation` | `PluginNavigationManifest` | Objekt gemäß Abschnitt 3.2 | Definiert Surface, Scopes, Sidebar-Sektion und Panels. |

### 2.2 Optionale Felder & harte Limits

| Feld | Typ | Limit / Regel | Zweck |
| :--- | :--- | :--- | :--- |
| `storagePrefix` | `string` | Kein `..`, kein `\\`, kein führender `/` (Standard: `plugins/<id>`) | Relativer Schlüssel-Präfix im Storage-Broker. |
| `repositoryUrl` | `string` | Gültige `https://`-URL | Verweis auf das Quellcode-Repository. |
| `author` | `string` | String | Autor / Organisation. |
| `themes` | `PluginThemePreset[]` | Erfordert Permission `theme:presets` | Statische Theme-Engine-2.0-Presets (oder Fallback zu `listThemePresets`). |
| `widgets` | `PluginHomeWidgetDef[]` | **Max. 6 Widgets**; erfordert `ui:home-widget` | Startseiten-Widgets für `'user'` und/oder `'space'`. Felder: `id`, `title`, `description?`, `scopes: ('user' \| 'space')[]`, `size?: 'sm' \| 'md' \| 'lg'`, `order?`, `routeSegment?`. |
| `profileTabs` | `PluginProfileTabDef[]` | **Max. 6 Tabs**; erfordert `ui:profile-tab` | Zusätzliche Tabs auf Nutzerprofilen. Felder: `id`, `label`, `routeSegment`, `order?`, `requiresPublicProfile?`. |
| `entitySlots` | `PluginEntitySlotDef[]` | **Max. 8 Slots**; erfordert `ui:entity-slot` | Generische Erweiterungspunkte in Detailansichten anderer Module. Felder: `id`, `targetEntityType` (z. B. `'event'`, `'play'`, `'video'`), `label`, `labelEn?`, `order?`, `placement?: 'tab' \| 'card'`. |
| `entityRoutes` | `PluginEntityRouteDef[]` | Array von `{ entityType, routeTemplate }` | Routing-Vorlagen für `sideline://<pluginSlug>/<entityType>/<id>` (z. B. `routeTemplate: 'events/:id'`). |
| `publicRoutes` | `PluginPublicRouteDef[]` | **Max. 6 Routen**; erfordert `public:routes` (privilegiert!). `pathPrefix` Regex: `/^\/[a-z0-9][a-z0-9/_-]{0,60}$/i`. **Reservierte Präfixe verboten:** `/api`, `/admin`, `/settings`, `/login`, `/register`, `/invite`, `/share`, `/modul`. | Öffentliche Seiten ohne Login (z. B. `/u`, `/club-site`). Felder: `id`, `pathPrefix`, `label`, `description?`. |
| `guestRoute` | `{ enabled: boolean; label?: string }` | Optional | Schaltet ablenkungsfreie Token-Gastansichten (`/guest/:pluginId/:token/*`) und `/api/v3/guest/plugins/:pluginId/:token/*` frei. |

### 2.3 Erlaubte `PluginIconName`-Werte (21)

```ts
'film' | 'book-open' | 'clipboard-check' | 'layers' | 'puzzle' | 'users'
| 'hard-drive' | 'mail' | 'store' | 'git-branch' | 'shield' | 'calendar'
| 'bar-chart-3' | 'activity' | 'share-2' | 'clock' | 'file-text' | 'globe'
| 'building-2' | 'folder-tree' | 'sparkles'
```

### 2.4 Vollständiges `plugin.json`-Beispiel

```json
{
  "id": "calendar",
  "name": "Kalender",
  "kurzbeschreibung": "Termine, Trainings, Spieltage und persönliche Übersicht für alle Bereiche.",
  "version": "1.0.0",
  "sdkVersion": "3.0",
  "minCoreVersion": "0.3.0",
  "catalogCategory": "organisation",
  "icon": "calendar",
  "author": "SidelineOS",
  "repositoryUrl": "https://github.com/moritztw/SidelineOS-calendar",
  "storagePrefix": "plugins/calendar",
  "permissions": [
    "db:plugin-schema",
    "storage:space-rw",
    "notifications:send",
    "grants:manage",
    "metrics:emit",
    "ui:home-widget",
    "ui:space-panel"
  ],
  "navigation": {
    "surface": "app",
    "scopes": ["user", "space"],
    "section": "organisation",
    "order": 10,
    "layout": "standard",
    "defaultSidebarCollapsed": false,
    "sidebarGroups": [
      {
        "id": "views",
        "label": "Ansichten",
        "items": [
          { "id": "month", "label": "Kalender", "routeSegment": "" },
          { "id": "upcoming", "label": "Nächste Termine", "routeSegment": "upcoming" },
          { "id": "series", "label": "Terminserien", "routeSegment": "series", "requiredRoles": ["STAFF", "SPACE_ADMIN"] }
        ]
      }
    ],
    "settingsPanels": [
      {
        "id": "calendar-settings",
        "target": "space",
        "group": "module",
        "label": "Kalender",
        "labelEn": "Calendar",
        "routeSegment": "calendar",
        "requiredRoles": ["SPACE_ADMIN"]
      }
    ]
  },
  "widgets": [
    {
      "id": "next-events",
      "title": "Anstehende Termine",
      "scopes": ["user", "space"],
      "size": "md",
      "order": 10,
      "routeSegment": "upcoming"
    }
  ],
  "entityRoutes": [
    { "entityType": "event", "routeTemplate": "events/:id" }
  ],
  "guestRoute": {
    "enabled": true,
    "label": "Termin-Einladung"
  }
}
```

---

## 3. Duale Taxonomie & Navigations-Matrix

### 3.1 `catalogCategory` (Pflicht – Store, Katalog, Doku)

| Wert | Einsatzbereich / typische Plugins |
| :--- | :--- |
| `core` | Fundamentale Plattform- und Infrastruktur-Module (`plugin-store`, `org-admin`, `storage`, `storage-<xy>`, `channel-<xy>`, `themepack`) |
| `dev` | Entwickler- & Wartungswerkzeuge (`dev-git-tools`, `templateplugin`) |
| `tactics` | Sportliche Analyse & Daten (`video`, `tendency`, `stats`) |
| `creation` | Inhaltserstellung & Planung (`playbook`, `drill`, `pdfme`, `runbook`/`timetable`) |
| `organisation` | Termin-, Kader- & Betriebsplanung (`calendar`, `attendance`) |
| `community` | Austausch, Profile & Föderation (`social`, `fedify`) |
| `data` | Daten-, Vorlagen- & Katalog-Pakete (`plugin-catalog`, `theme-catalog`, `pdfme-catalog`, `playbook-baseplays`) |

### 3.2 `navigation`-Objekt & `surface`/`scopes`-Regeln

```ts
export interface PluginNavigationManifest {
  surface: 'app' | 'headless' | 'system';
  scopes: ('user' | 'space' | 'global')[];           // Mind. 1 Eintrag Pflicht!
  section?: 'overview' | 'organisation' | 'tactics' | 'creation' | 'members' | 'community' | 'tools';
  order?: number;
  sidebarGroups?: PluginSidebarGroup[];              // MAX. 3 Gruppen (strikte Validierung!)
  settingsPanels?: PluginSettingsPanelDef[];
  defaultSidebarCollapsed?: boolean;
  layout?: 'standard' | 'wide';                      // 'wide' nutzt volle Breite & klappt Sidebar standardmäßig ein
}
```

| `surface` | Bedeutung | `section` | Typische `scopes` | Sichtbar in Zone-2B-Sidebar? |
| :--- | :--- | :--- | :--- | :--- |
| `'app'` | Fachliches Endnutzer-Modul mit eigener Arbeitsfläche (`HauptAnsicht`) | **PFLICHT** (einer der 7 Werte) | `['space']` oder `['user', 'space']` | Ja, in der gewählten `section` |
| `'headless'` | Hintergrund-, Provider-, Slot-, Widget- oder Theme-Modul ohne eigene App-Ansicht | Optional / weglassen | `['space']`, `['user', 'space']` oder `['global']` | Nein (wirkt über `settingsPanels`, `widgets`, `entitySlots`, `themes`, Storage/Channel) |
| `'system'` | Plattform-/Administrations-Modul (z. B. Plugin-Store, Org-Admin, Git-Tools) | Optional / weglassen | `['global']` oder `['space', 'global']` | Nein (erscheint in Einstellungen unter `system` / `space` / `account`) |

- **`sidebarGroups` (Max. 3 Gruppen):** Jede Gruppe hat `{ id, label, items: [{ id, label, routeSegment, requiredRoles?, badgeKey? }] }`. Ein leeres `routeSegment: ''` entspricht der Plugin-Startansicht.
- **`settingsPanels`:** `{ id, target: 'account' | 'space' | 'system', group, label, labelEn?, routeSegment, requiredRoles? }`.
  - Benötigt zwingend die passende UI-Permission: `ui:account-panel` (`target: 'account'`), `ui:space-panel` (`target: 'space'`) oder `ui:system-panel` (`target: 'system'`).
  - **Sonderregel `org-admin`:** Wenn ein aktives Plugin mit `core:org-manage` mindestens ein `target: 'space'`-Panel registriert, blendet der Core seinen generischen Fallback-Tab (*Allgemein & Bereiche*) automatisch aus.

---

## 4. Vollständige Permissions- & Capabilities-Matrix

Das Gateway prüft jede Permission **serverseitig**. Ein fehlender Eintrag im Manifest führt zu `403 FORBIDDEN`.

### 4.1 Standard-Permissions (15 – automatisch beim Aktivieren gewährt)

| Permission | Freigeschaltete Fähigkeit |
| :--- | :--- |
| `db:plugin-schema` | Isoliertes PostgreSQL-Schema `plugin_<slug>` + `ctx.db` + `migrations` |
| `storage:user-rw` | Datei-Uploads/-Downloads im persönlichen Scope (`activeScope.type === 'user'`) |
| `storage:space-rw` | Datei-Uploads/-Downloads im Space-Scope (`activeScope.type === 'space'`) |
| `notifications:send` | Auslösen von Benachrichtigungen über `ctx.notifications` |
| `notifications:channel` | Bereitstellung eines externen Zustellkanals via `deliverNotification` (z. B. E-Mail, Matrix, Push) |
| `share:public-links` | Erstellen/Verwalten öffentlicher Share-Links (`/share/:pluginId/:token`) |
| `grants:manage` | Feingranulare Freigaben via `ctx.grants` (`user:`, `space:`, `space-role:`) |
| `metrics:emit` | Schreiben anonymer Tages-Zähler via `ctx.metrics.increment` |
| `theme:presets` | Registrieren von Theme-Engine-2.0-Presets (`manifest.themes` und/oder `listThemePresets`) |
| `ui:home-widget` | Rendern von Startseiten-Widgets (`manifest.widgets`, `HomeWidget`) |
| `ui:profile-tab` | Rendern von Profil-Tabs (`manifest.profileTabs`, `ProfileTab`) |
| `ui:entity-slot` | Einklinken in Detailseiten fremder Entitäten (`manifest.entitySlots`, `EntitySlot`) |
| `ui:account-panel` | Einstellungs-Panel unter *Mein Account* (`target: 'account'`) |
| `ui:space-panel` | Einstellungs-Panel unter *Space-Einstellungen* (`target: 'space'`) |
| `ui:system-panel` | Einstellungs-Panel unter *System* (`target: 'system'`) |

### 4.2 Privilegierte Capabilities (11 – explizite Sysadmin-Freigabe erforderlich!)

> **Upgrade-Diff-Regel:** Bei einem Plugin-Upgrade bleiben bereits freigegebene privilegierte Capabilities in `approvedCapabilities` erhalten. **Neu** hinzugekommene privilegierte Permissions landen automatisch in `pendingCapabilities` und greifen erst, nachdem ein System-Administrator sie explizit freigegeben hat. Plugins **müssen** den Zustand „Capability noch nicht freigegeben“ sauber abfangen (kein Crash, klarer Hinweis im Admin-Panel).

| Capability | Zweck |
| :--- | :--- |
| `storage:provider` | Stellt den zentralen Storage-Provider-Adapter (`storageProvider`) für Core & Plugins bereit (z. B. `SidelineOS-storage`). |
| `storage:driver` | Stellt einen Storage-Backend-Treiber (`storageDriver`, z. B. S3/R2/WebDAV/Nextcloud) bereit. |
| `core:org-manage` | Verwaltet Spaces, Hierarchien (max. 4 Ebenen, `depth` 0–3), Mitglieder, Tags und Einladungen. |
| `core:users-manage` | Verwaltet globale Nutzerkonten (System-Ebene). |
| `core:plugins-manage` | Installiert, aktualisiert, aktiviert und konfiguriert Plugins (z. B. `SidelineOS-plugin-store`). |
| `core:storage-quota-manage` | Verwaltet Speicher-Quotas pro Space und Nutzer. |
| `core:storage-nodes-manage` | Verwaltet Storage-Nodes / BYO-Buckets und System-Speicherpools. |
| `core:analytics-read` | Liest aggregierte, k-anonyme Plattform-Metriken (`k >= 5`). |
| `core:space-lock` | Sperrt und entsperrt Spaces (`LOCKED` / `423`). |
| `public:routes` | Registriert unauthentifizierte öffentliche Routen (`manifest.publicRoutes`, `handlePublicRequest`). |
| `dev:git-install` | Installiert Plugins direkt aus Git-Branches/Commits (Entwickler-Werkzeuge). |

---

## 5. Backend-Vertrag (`dist/server.js`)

### 5.1 Entry-Point & Export-Konvention

- **Gesuchte Datei im Archiv:** `dist/server.js` (Alternativen: `dist/server.mjs`, Fallback `dist/index.js`).
- **Erwarteter Export:** `export const backendPlugin = definiereBackendPlugin({ ... })` oder `export default definiereBackendPlugin({ ... })`.
- **Validierung durch `PluginRuntimeLoader`:**
  - `manifest.id` muss exakt der installierten `pluginId` entsprechen.
  - Mindestens ein Hook oder Fähigkeit muss vorhanden sein: `handleRequest`, `handlePublicRequest`, `handleGuestRequest`, `searchEntities`, `deliverNotification`, `listThemePresets`, `storageProvider`, `storageDriver` oder nicht-leere `migrations`.

### 5.2 Gateway-Routen & Request-Vertrag

Der Core routet alle Plugin-API-Anfragen unter `/api/v3/` und ruft `handleRequest(req, ctx)` auf:

| Gateway-Pfad | `ctx.activeScope.type` | Vorbedingungen durch Core |
| :--- | :--- | :--- |
| `/api/v3/plugins/:pluginId/me/*` | `'user'` | Eingeloggter Nutzer; Plugin für persönlichen Scope zugelassen |
| `/api/v3/plugins/:pluginId/spaces/:spaceId/*` | `'space'` | Mitglied im Space; Modul im Space (oder einem Vorfahren-Space) aktiv; bei `ARCHIVED` → `409` und `LOCKED` → `423` für mutierende Methoden |
| `/api/v3/plugins/:pluginId/system/*` | `'global'` | Nutzer hat `isSystemAdmin === true` |
| `/api/v3/public/plugins/:pluginId/*` | Öffentlich (`handlePublicRequest`) | `public:routes` (freigegeben) oder `share:public-links` |
| `/api/v3/guest/plugins/:pluginId/:token/*` | Gast (`handleGuestRequest`) | `manifest.guestRoute?.enabled === true` |

**Wichtig:** `req.path` ist bereits relativ zum Scope-Präfix (z. B. `'/events'` statt `'/api/v3/plugins/calendar/spaces/abc/events'`). Rückgabewert ist `{ status: number, body?: unknown, headers?: Record<string, string> }`.

### 5.3 Datenbank-Migrationen (`db:plugin-schema`)

- Schema-Name wird vom Core deterministisch aus `manifest.id` gebildet: `plugin_<slug>` (`-` wird zu `_`).
- Migrationen werden als Array `migrations: Array<{ name: string; sql: string }>` übergeben und bei Aktivierung/Upgrade idempotent in Reihenfolge ausgeführt.
- **Pflichtregel für Blue/Green-Upgrades & Rollbacks:** Migrationen müssen **streng vorwärtskompatibel (Expand-and-Contract)** sein! Keine destruktiven `DROP COLUMN`/`DROP TABLE` in Releases, die noch ein Rollback auf die Vorgängerversion erlauben müssen.
- Alle Queries über `ctx.db.query(sql, params)` müssen **parametrisiert** sein (`$1`, `$2`, ... – niemals String-Konkatenation).
- **Mandanten-Trennung in Tabellen:** Jede Entitätstabelle sollte `scope_type TEXT NOT NULL` (`'user' | 'space'`), `scope_id TEXT NOT NULL` (bei `'user'` die `userId`, bei `'space'` die `spaceId`) und ggf. `created_by TEXT` führen und **jede** Query nach dem aktuellen Scope filtern.

### 5.4 Verfügbare Kontext-Dienste (`PluginBackendKontext`)

| Eigenschaft / Dienst | Beschreibung |
| :--- | :--- |
| `ctx.user` | `{ id, username, displayName, email, isSystemAdmin, locale }` |
| `ctx.activeScope` | `{ type: 'user' \| 'space' \| 'global', spaceId?: string, userId?: string }` |
| `ctx.space` | Aktiver Space (`id`, `name`, `slug`, `kind`, `depth` 0–3, `parentId`, `status: 'ACTIVE' \| 'ARCHIVED' \| 'LOCKED'`, `accentColor`, …) oder `null` |
| `ctx.memberSpaces` | Alle Spaces, in denen der aktuelle Nutzer Mitglied ist (inkl. Rolle) – essenziell für `/me`-Aggregationen (z. B. persönlicher Gesamt-Kalender). |
| `ctx.effectiveRole` | `'SPACE_ADMIN' \| 'STAFF' \| 'MEMBER' \| 'GUEST' \| null` (inkl. vererbter Admin-Rechte aus Eltern-Spaces). |
| `ctx.userTags` | Dem Nutzer im aktuellen Space zugewiesene Tags (z. B. Positionen, Gruppen). |
| `ctx.isReadOnly` / `ctx.lockInfo` | `true`, wenn Space `ARCHIVED`/`LOCKED` oder Rolle `GUEST`. |
| `ctx.db` | Isolierter PostgreSQL-Client im Schema `plugin_<slug>` (`query`, `transaction`). |
| `ctx.storage` | Multi-Pool-Storage-Client (siehe Kapitel 6). |
| `ctx.grants` | `grant`, `revoke`, `listForResource`, `listAccessibleForCurrentUser`, `canCurrentUserAccess` (`user:<id>`, `space:<id>`, `space-role:<spaceId>:<role>`). |
| `ctx.metrics` | `increment(metricKey, amount?)` – DSGVO-konforme, tagesaggregierte Zähler (keine personenbezogenen Aktivitätsprofile speichern!). |
| `ctx.notifications` | `send({ recipientUserIds, title, body?, linkUri?, category? })` – In-App + konfigurierte externe Channel-Plugins. |
| `ctx.core` | Privilegierte Core-Operationen (nur mit freigegebener `core:*`-Capability, z. B. Org-, User-, Plugin-, Quota- oder Lock-Verwaltung). |

### 5.5 Optionale Server-Hooks & harte Timeouts

| Hook | Voraussetzung | Grenzen & Vertrag |
| :--- | :--- | :--- |
| `searchEntities(query, ctx)` | Optional | Wird parallel von der globalen `⌘K`-Suche aufgerufen. **Harter Timeout: 800 ms**, **max. 10 Treffer**. Jeder Treffer liefert `{ id, entityType, title, subtitle?, uri: 'sideline://<pluginId>/<entityType>/<id>', spaceId? }`. |
| `listThemePresets(ctx)` | `theme:presets` | Dynamische Theme-Presets aus der Plugin-DB. **Harter Timeout: 1.500 ms**, bei Fehler/Timeout Fallback auf `manifest.themes`. |
| `deliverNotification(payload, ctx)` | `notifications:channel` | Stellt einen externen Zustellkanal (E-Mail, Webhook, Matrix etc.) bereit. |
| `handlePublicRequest(req, ctx)` | `public:routes` oder `share:public-links` | Verarbeitet unauthentifizierte Anfragen. **Keine sensiblen Nutzerdaten (wie E-Mails) leaken!** |
| `handleGuestRequest(req, ctx)` | `guestRoute.enabled: true` | Token-basierte Gast-API (z. B. Zu-/Absage per Einladungslink). Token kryptografisch stark (`>= 128 Bit`) und serverseitig validieren. |
| `storageProvider` / `storageDriver` | `storage:provider` / `storage:driver` | Siehe `docs/handshakes/sdk-v3-storage-ecosystem-handshake.md`. |

---

## 6. Storage-Vertrag (Multi-Pool & 2-Ebenen-Migration)

Plugins speichern **keine** großen Binärdateien in PostgreSQL und binden **niemals** eigene S3/WebDAV-Clients direkt ein. Alle Dateizugriffe laufen über `ctx.storage` (Backend) oder die Gateway-Hilfsrouten `/_storage/*` (Frontend).

### 6.1 Backend (`ctx.storage`) & Gateway-Routen

| Operation | `ctx.storage`-Methode | Gateway-Route (relativ zu `me` / `spaces/:spaceId`) |
| :--- | :--- | :--- |
| Upload-URL signieren | `getSignedUploadUrl({ objectKey, contentType, sizeBytes?, targetNodeId?, entityUri?, expiresInSeconds? })` | `POST /_storage/presign-upload` |
| Download-URL signieren | `getSignedDownloadUrl({ objectKey, expiresInSeconds? })` | `POST /_storage/presign-download` |
| Objekt löschen | `deleteObject(objectKey)` | `DELETE /_storage/objects?key=...` |
| Multipart-Upload (große Dateien, z. B. Video) | `createMultipartUpload`, `getSignedMultipartPartUrl`, `completeMultipartUpload`, `abortMultipartUpload` | `POST /_storage/multipart/*` |
| Verfügbare Speicherpools im Scope auflisten | `listAvailablePools()` | `GET /_storage/pools` |
| Speicherorte bestimmter Objekte abfragen | `getObjectLocations(objectKeys[])` | `POST /_storage/locations` |
| **Ebene 1:** Speicher-Migration innerhalb eines Scopes (z. B. System → BYO) | `migrateObjects({ targetNodeId, objectKeys?, deleteSource? })` | `POST /_storage/migrate` |
| **Ebene 2:** Scope-zu-Scope-Kopie (z. B. Mein Bereich ↔ Space) | `copyObjectsToScope({ targetScopeType, targetScopeId?, targetNodeId?, items: [{ sourceObjectKey, targetObjectKey, entityUri? }] })` | `POST /_storage/copy-to-scope` |

### 6.2 Verbindliche Storage-Regeln für Plugins

1. **`sizeBytes` & `entityUri` mitgeben:** Bei Uploads möglichst immer `sizeBytes` (für atomare Quota-Prüfung vor dem Upload) und `entityUri` (`sideline://<pluginId>/<entityType>/<id>`) übergeben, damit der Storage-Katalog Objekte im Speicher-Manager eindeutig zuordnen kann.
2. **Mehrere Pools pro Scope unterstützen:** Wenn ein Scope neben dem Standard-Pool weitere BYO-Speicherpools hat (`listAvailablePools()`), darf das Plugin einen optionalen Zielpool (`targetNodeId`) im Upload-Dialog anbieten. Ohne `targetNodeId` wählt der Core automatisch den Standard-Pool des Scopes.
3. **Schlüssel-Konvention:** `objectKey` ist immer relativ zum Plugin-Scope (ohne `..`, ohne führenden `/`), z. B. `attachments/<entityId>/<uuid>.pdf`. Der Core kapselt den vollständigen mandantensicheren Pfad.

---

## 7. Frontend-Vertrag (`dist/client.js` & `dist/client.css`)

### 7.1 Entry-Point & Export-Konvention

- **Gesuchte JS-Datei:** `dist/client.js` (Alternativen: `dist/client.mjs`, Fallback `dist/index.js`).
- **Optionale CSS-Datei:** `dist/client.css` (Alternativen: `dist/style.css`, `dist/index.css`) – wird vom Core dynamisch als `<link rel="stylesheet" data-sideline-plugin-css="<id>">` geladen und beim Entladen wieder entfernt.
- **Erwarteter Export:** `export default definierePlugin({ manifest, ... })` (alternativ benannter Export `plugin` oder `frontendPlugin`).
- **Gültigkeitsprüfung (`istGueltigesFrontendPlugin`):** `manifest.id` muss gesetzt sein und mindestens eine React-Komponente (`HauptAnsicht`, `SettingsPanel`, `OeffentlicheAnsicht`, `OeffentlicheRouteAnsicht`, `GuestAnsicht`, `HomeWidget`, `ProfileTab`, `EntitySlot`) oder mindestens ein gültiges Theme in `manifest.themes` enthalten.

### 7.2 Alle 8 Frontend-Komponenten-Hooks

| Komponente | Manifest-Voraussetzung | Typische Props / Kontext |
| :--- | :--- | :--- |
| `HauptAnsicht` | `navigation.surface === 'app'` | `{ ctx: PluginFrontendKontext }` – nutzt `ctx.activeView`, `ctx.viewSubPath`, `ctx.navigateToView`, `ctx.navigateToUri`, `ctx.renderEntitySlots`, `ctx.apiFetch`, `ctx.isReadOnly`. |
| `SettingsPanel` | `navigation.settingsPanels` + `ui:account-panel` / `ui:space-panel` / `ui:system-panel` | `{ panelId, target, routeSegment, ctx }` – rendert im Einstellungs-Shell-`<main>`. |
| `HomeWidget` | `manifest.widgets` + `ui:home-widget` | `{ widgetId, scope, ctx }` – wird in eigener ErrorBoundary auf der Startseite gerendert. |
| `EntitySlot` | `manifest.entitySlots` + `ui:entity-slot` | `{ slotId, entityType, entityUri, entityId, entityTitle?, spaceId?, ctx }` – klinkt sich in fremde Detailseiten ein. |
| `ProfileTab` | `manifest.profileTabs` + `ui:profile-tab` | `{ tabId, profileUserId, username, ctx }` – Erweiterung der Nutzerprofilseite. |
| `OeffentlicheRouteAnsicht` | `manifest.publicRoutes` + `public:routes` | `{ routeId, pathPrefix, subPath, apiBaseUrl }` – öffentliche Seiten ohne Login. |
| `GuestAnsicht` | `manifest.guestRoute.enabled` | `{ token, subPath, apiBaseUrl }` – ablenkungsfreie Gast-Shell (`/guest/:pluginId/:token/*`). |
| `OeffentlicheAnsicht` | `share:public-links` | `{ shareToken, apiBaseUrl }` – schreibgeschützte Ansicht für `/share/:pluginId/:token`. |

### 7.3 Pflicht-Externalisierung (ImportMap-Vertrag)

Der Core stellt im `<script type="importmap">` exakt diese **6 ESM-Singletons** unter `/api/v3/plugins/runtime/_shared/*.js` bereit:

1. `react`
2. `react/jsx-runtime`
3. `react-dom`
4. `react-dom/client`
5. `lucide-react`
6. `@sidelineos/plugin-sdk`

**Verbindliche Build-Konfiguration (Beispiel Vite Library Mode):**

```ts
// vite.config.ts (für Client-Bundle dist/client.js)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const CORE_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  '@sidelineos/plugin-sdk',
];

export default defineConfig({
  plugins: [react()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'src/client/index.tsx',
      formats: ['es'],
      fileName: () => 'client.js',
    },
    rollupOptions: {
      external: CORE_EXTERNALS,
    },
  },
});
```

> **Prüfregel:** In der fertigen `dist/client.js` müssen `import ... from "react"` bzw. `"react/jsx-runtime"` stehen – es darf **kein** gebündelter React-Code enthalten sein.

### 7.4 UI-, Layout- & Theme-Engine-2.0-Vorgaben

1. **Volle Container-Breite nutzen:** Der Core begrenzt `<main>` bereits konsistent (z. B. `max-w-[1200px]` in den Einstellungen). `SettingsPanel`- und `HauptAnsicht`-Root-Container verwenden `w-full space-y-6` – **keine** schmalen linksbündigen `max-w-xl`/`max-w-3xl`-Wrapper um ganze Panels!
2. **Einheitlicher Seitenkopf für Settings- & App-Ansichten:**
   - Haupttitel: `h1` mit `font-display text-2xl font-semibold tracking-tight text-sl-heading` (nicht `font-bold`).
   - Untertitel: `text-sm text-sl-muted`.
   - Optionale Trennlinie: `<hr className="border-sl-border" />`.
3. **Semantische Core-Klassen (`.sl-*`) verwenden:**
   - Container: `.sl-panel`, `.sl-card`, `.sl-card-interactive`, `.sl-popover`, `.sl-divider`
   - Formulare & Aktionen: `.sl-input`, `.sl-btn-primary`, `.sl-btn-secondary`, `.sl-btn-ghost`
   - Navigation & Daten: `.sl-nav-item`, `.sl-subnav-tab`, `.sl-table`
4. **Semantische Tailwind- & CSS-Tokens statt harter Farben:**
   - Hintergründe: `bg-sl-canvas`, `bg-sl-surface`, `bg-sl-surface-2`, `bg-sl-hover`, `bg-sl-active`, `bg-sl-accent`, `bg-sl-accent-soft`
   - Text: `text-sl-heading`, `text-sl-text`, `text-sl-muted`, `text-sl-subtle`, `text-sl-accent`, `text-sl-accent-contrast`
   - Rahmen: `border-sl-border`, `border-sl-border-strong`
   - Statusfarben: `--sl-success`, `--sl-warning`, `--sl-danger`, `--sl-info` (mit jeweils passendem `*-soft` bzw. semantischen Utility-Klassen).
   - Zahlen, Kontingente, Timestamps, IDs: `font-mono tabular-nums`.
5. **CSS-Isolation:** Falls `dist/client.css` genutzt wird, **keine** globalen Resets (`*`, `body`, `h1`, `button`) oder ungescopten Klassennamen schreiben – nur plugin-eigene Präfixe (z. B. `.sl-p-<pluginId>-*`). Alle Theme-Tokens werden vom Core bereitgestellt.

---

## 8. Sicherheit, Datenschutz & Multi-Space-Regeln

- **Space-Hierarchie (max. 4 Ebenen, `depth` 0–3):** Plugins dürfen keine Annahmen über feste Ebenen-Namen („Verein“, „Team“) treffen. Immer den generischen `space.kind` / `space.name` nutzen.
- **Rollenmodell (`SpaceRolle`):** `'SPACE_ADMIN' | 'STAFF' | 'MEMBER' | 'GUEST'`. Sensible Aktionen im Backend **immer** explizit gegen `ctx.effectiveRole` prüfen (Frontend-Ausblendung allein ist niemals Sicherheit!).
- **DSGVO-Anforderungen (`metrics:emit`):** Niemals personenbezogene Nutzungs- oder Klickprofile speichern. Für Nutzungsstatistiken ausschließlich `ctx.metrics.increment(...)` nutzen – der Core aggregiert tagesbasiert mit k-Anonymität (`k >= 5`) und Crypto-Shredding.
- **Kein XSS / keine rohe HTML-Injektion:** Kein unbereinigtes `dangerouslySetInnerHTML`. Externe Links validieren (`https://` / `http://`), keine `javascript:`-URIs.
- **Public & Guest Security:** Auf öffentlichen Routen und Gast-Endpunkten niemals interne IDs anderer Nutzer, E-Mail-Adressen oder fremde Space-Daten zurückgeben.

---

## 9. Build-, Archiv- (`.tar.gz`) & Release-Vertrag

Der `MinimalArchiveInstaller` des Cores installiert Plugins über Release-Tarballs (`.tar.gz`) aus GitHub Releases, Upload oder Katalog:

1. **Format:** Standard-**USTAR** `.tar.gz` (kompatibel mit GNU `tar --format=ustar -czf ...` oder Node-Tar-Packern).
2. **Größenlimit:** Maximal **50 MiB** (komprimiert).
3. **Verzeichnisstruktur im Archiv:** Entweder direkt im Root (`plugin.json`, `dist/client.js`, `dist/server.js`, …) oder genau ein gemeinsamer Top-Level-Ordner (wie bei GitHub-Release-Tarballs) – der Core erkennt den Prefix anhand von `plugin.json` automatisch. Keine Symlinks, keine `..`-Pfade.
4. **Download-URLs (SSRF-Schutz):** Externe Installations-URLs müssen `https://` sein und dürfen nicht auf lokale/private IP-Bereiche zeigen.
5. **Integrität & Rollback:** Der Core berechnet automatisch den `sha256`-Hash, entpackt atomar in ein `.staging-*`-Verzeichnis, führt den Blue/Green-Switch durch und behält bis zu 2 Vorversionen für ein sofortiges Rollback bei Ladefehlern.

### Beispiel-Packbefehl für CI/Release

```bash
tar --format=ustar -czf "sidelineos-${PLUGIN_ID}-${VERSION}.tar.gz" \
  plugin.json \
  dist/
```

---

## 10. Verbindlicher Docs-as-Code-Standard

Jedes offizielle SidelineOS-Plugin muss den Docs-as-Code-Standard (siehe `docs/handshakes/docs-as-code-standard.md`) erfüllen:

1. **Genau 4 Dokumentations-Dateien unter `docs/`:**
   - `docs/01-ueberblick.md` (`section: ueberblick`)
   - `docs/02-nutzer-dokumentation.md` (`section: nutzer`)
   - `docs/03-administration.md` (`section: administration`)
   - `docs/04-entwicklung.md` (`section: entwicklung`)
   - Optional: Unterordner nur bei echtem Bedarf, plus `docs/assets/sidelineos-logo.svg`.
2. **Pflicht-YAML-Frontmatter** in jeder Markdown-Datei unter `docs/`:
   ```yaml
   ---
   title: "Seitentitel"
   description: "Kurze SEO- und Vorschau-Beschreibung"
   section: ueberblick # ueberblick | nutzer | administration | entwicklung
   order: 10
   pluginId: "<manifest.id>"
   category: "<manifest.catalogCategory>"
   audience:
     - user # user | coach | admin | developer
   ---
   ```
3. **Standardisierte `README.md`:** Logo, Kurzbeschreibung, Zielgruppen, eingehende/ausgehende SDK-Schnittstellen (Entity-Slots, URIs, Grants, Permissions), lokaler Quickstart, KI-Transparenzhinweis und Lizenz (`AGPL-3.0-or-later`).
4. **Sync-Workflow:** `.github/workflows/sync-docs.yml` mit `DOC_SLUG: <manifest.id>` und Secret `DOCS_SYNC_TOKEN`.

---

## 11. Verbindliche Abnahme-Checkliste (Definition of Done)

Vor dem ersten Release (und als Prüfliste für KI-Agenten) muss jeder Punkt erfüllt sein:

- [ ] `plugin.json` valide gegen SDK `3.0` (`id`-Regex, `sdkVersion: "3.0"`, `minCoreVersion: "0.3.0"`, gültige `catalogCategory`, gültiges `icon`, gültige `permissions`).
- [ ] Bei `navigation.surface === 'app'`: `navigation.section` gesetzt, max. 3 `sidebarGroups`.
- [ ] Alle deklarierten UI-Features (`widgets`, `profileTabs`, `entitySlots`, `settingsPanels`) haben ihre korrespondierende `ui:*`-Permission; Limits (`<= 6` Widgets/Tabs/PublicRoutes, `<= 8` EntitySlots) eingehalten.
- [ ] `dist/client.js` (ESM) externalisiert exakt alle 6 Core-Pakete (`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `lucide-react`, `@sidelineos/plugin-sdk`) – kein gebündeltes React!
- [ ] `dist/server.js` (ESM) exportiert `backendPlugin` oder `default` via `definiereBackendPlugin`, nutzt ausschließlich parametrisierte Queries im eigenen Schema `plugin_<slug>` und vorwärtskompatible `migrations`.
- [ ] Keine `window.alert`/`confirm`/`prompt`/`open`; volle Container-Breite (`w-full`) in Panels; konsequente Nutzung von `.sl-*`-Klassen & `--sl-*`-Tokens; kein Plugin-Jargon in Endnutzer-Texten.
- [ ] `ctx.isReadOnly` im Frontend berücksichtigt; Rollen- & Scope-Prüfungen im Backend durchgesetzt; bei privilegierten Capabilities wird ein ausstehender Freigabezustand (`pendingCapabilities`) sauber behandelt.
- [ ] Datei-Uploads laufen über `ctx.storage` / `/_storage/*` (inkl. `sizeBytes` und `entityUri`), kompatibel mit Multi-Pool & Migration.
- [ ] Release-Tarball ist ein USTAR `.tar.gz` (`<= 50 MiB`) mit `plugin.json` und `dist/`.
- [ ] `docs/` enthält die 4 Pflichtsektionen mit gültigem Frontmatter, `README.md` und `.github/workflows/sync-docs.yml`.
- [ ] `npm run lint`, `npm test` und `npm run build` laufen fehlerfrei durch.

---

## 12. Copy-Paste-Startprompt für ein neues Plugin-Repository

```markdown
Wir entwickeln ein neues SidelineOS-Plugin für SidelineOS Core v0.3.0 (`@sidelineos/plugin-sdk` v3.0).

Bitte lies und befolge verbindlich alle Regeln aus dem beigefügten Handshake-Dokument
`new-plugin-sdk-v3-handshake.md`:
- Plugin-ID: `<hier-id-eintragen>`
- Name: `<hier-name-eintragen>`
- catalogCategory: `<core | dev | tactics | creation | organisation | community | data>`
- navigation.surface: `<app | headless | system>`
- navigation.section (falls app): `<overview | organisation | tactics | creation | members | community | tools>`
- scopes: `<z. B. ['user', 'space']>`
- Fachlicher Funktionsumfang: <kurz beschreiben>

Achte insbesondere auf:
1. Striktes `plugin.json`-Manifest nach SDK v3.0 (inkl. minimaler, exakt passender `permissions`).
2. Korrekte Externalisierung der 6 Core-ImportMap-Pakete im Client-Build (`dist/client.js`).
3. Isoliertes DB-Schema `plugin_<slug>` mit vorwärtskompatiblen Migrationen (`dist/server.js`).
4. Konsequente Nutzung der Core-Theme-Tokens (`--sl-*`, `.sl-*`), volle Panel-Breite (`w-full`) und `ctx.isReadOnly`.
5. Vollständige 4-Sektionen-Doku unter `docs/` + `README.md` + Release-Tarball-Workflow (USTAR `.tar.gz`).
```
