---
title: "Administration"
description: "Betrieb, Installation, Rechte, Plugin-Verwaltung, Speicherpools, Datenschutz/DSGVO und Upgrade-Hinweise für SidelineOS Core v0.3.0."
section: administration
order: 10
pluginId: "core"
category: "core"
audience:
  - admin
---

# Administration & Betrieb

Dieses Handbuch richtet sich an **Space-Administratoren** (Vereine, Abteilungen, Teams) und **System-Administratoren** (Self-Hosting, Infrastruktur, Sicherheit, Updates).

---

## 1. Dreiteilige Einstellungs-Architektur

Über das Benutzermenü (**Einstellungen**) oder den Fußbereich der Seitenleiste (**Space-Einstellungen**) öffnet sich eine klar getrennte 3-stufige Verwaltungsnavigation:

1. **Mein Account** (`/settings/account/*`): Persönliches Profil, Theme, Passwort, persönlicher Speicherpool sowie Account-Panels installierter Module.
2. **Space-Einstellungen** (`/spaces/:spaceId/settings/*`): Sichtbar für alle Nutzer mit `SPACE_ADMIN`-Rolle in mindestens einem Space (inkl. direktem Space-Auswahlfeld bei mehreren Admin-Spaces).
   - Stammdaten, Beschreibung, Sichtbarkeit (`private` / `org` / `public`), Beitrittsregel (`invite_only` / `approval` / `open`), Mitgliederlisten-Sichtbarkeit (`members` / `admins_only`) und Akzentfarbe.
   - Aktivierung/Deaktivierung installierter Arbeitsbereiche pro Space (inkl. Anzeige über übergeordnete Spaces geerbter Bereiche).
   - Verwaltung von Unter-Spaces (bis Tiefe 3), Speicherpool-Status sowie Archivierung/Reaktivierung.
   - Erweiterte Panels aus System-Plugins wie `SidelineOS-org-admin` (Einladungslinks, Rollen, Tags) und `SidelineOS-storage` (Quotas, BYO-Storage).
3. **System** (`/admin/system/*`): Ausschließlich für **System-Administratoren** (`istSysadmin = true`).
   - Instanzstatus, Notfall-Archiv-Installer (`.tar.gz`-Upload oder `https://`-URL), Blue/Green-Upgrades & Rollback.
   - Freigabe privilegierter Capabilities, globales Aktivieren/Deaktivieren von Plugins.
   - Instanz-Standard-Theme, Wartungsmodus, Core-Update-Prüfung und DSGVO-Nutzungsstatistiken.

---

## 2. Self-Hosting & Installation

### Voraussetzungen

- **Node.js `>= 22.x`**
- **PostgreSQL `>= 15`** für Produktivbetrieb *(lokales PGlite nur für Entwicklung/Evaluation)*
- **HTTPS Reverse-Proxy** (z. B. Caddy, Nginx Proxy Manager, Traefik oder Cloudflare Tunnel) mit gesetztem `X-Forwarded-Proto: https` (erforderlich für `Secure; HttpOnly`-Cookies)
- Optional: S3-kompatibler Objektspeicher (z. B. Cloudflare R2, MinIO, Garage) über `SidelineOS-storage` + `SidelineOS-storage-s3`

Ausführliche Schritt-für-Schritt-Anleitung für Produktiv-LXCs:  
→ **[Proxmox LXC & Cloudflare R2 Deployment-Leitfaden](03-administration/proxmox-lxc.md)**

### Wichtige Umgebungsvariablen (`.env`)

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `APP_URL` | `http://localhost:3000` | Öffentliche Basis-URL der Instanz (ohne abschließenden Slash) |
| `APP_BRAND_NAME` / `VITE_APP_BRAND_NAME` | `SidelineOS` | Sichtbarer Instanz-Markenname (`VITE_*` beim Build einkompiliert) |
| `DEFAULT_LOCALE` | `de` | Standardsprache (`de` oder `en`) |
| `SESSION_SECRET` | *(Zufallswert)* | **In Produktion fest setzen** (mind. 32 zufällige Zeichen) |
| `SESSION_TTL_HOURS` | `168` | Session-Laufzeit in Stunden (Standard: 7 Tage) |
| `DATABASE_URL` | *(leer)* | PostgreSQL-Verbindungsstring (`postgres://...`); hat immer Vorrang vor PGlite |
| `PGLITE_DATA_DIR` | `.sidelineos-data/pglite` | Persistenter PGlite-Pfad, falls `DATABASE_URL` nicht gesetzt ist |
| `INITIAL_SYSADMIN_EMAIL` / `_USERNAME` / `_PASSWORD` | *(leer)* | Legt beim ersten Start automatisch den ersten Sysadmin ohne UI-Wizard an |
| `PLUGIN_DATA_DIR` | `.sidelineos-data/plugins` | Speicherort installierter Plugin-Bundles (inkl. Blue/Green-Revisionen) |
| `CORE_BOOTSTRAP_PLUGINS` | *(Standard-System-Plugins)* | Kommagetrennte `.tar.gz`-Pfade oder `https://`-URLs für Erst-Bootstrapping |
| `MAX_UPLOAD_BYTES` | `5368709120` (5 GiB) | Maximale Dateigröße pro Upload im Storage-Broker |
| `DEFAULT_SPACE_STORAGE_QUOTA_BYTES` | `26843545600` (25 GiB) | Standard-Speicherlimit für neue Root-Spaces *(Alias: `DEFAULT_CLUB_STORAGE_QUOTA_BYTES`)* |
| `ALLOW_DEV_PLUGINS` | `false` | Nur in Dev/Staging auf `true` setzen (schaltet `dev-git-tools` frei) |

---

## 3. Plugin-Verwaltung & Sicherheit

### Privilegierte Capabilities

Standard-Berechtigungen (wie `db:plugin-schema`, `storage:space-rw`, `ui:home-widget`, `grants:manage`, `metrics:emit`) sind nach Installation unmittelbar aktiv. **Privilegierte System-Capabilities** müssen dagegen explizit durch einen System-Administrator unter **System → Status & Archive** freigegeben werden:

- `storage:provider`, `storage:driver`
- `core:org-manage`, `core:users-manage`, `core:plugins-manage`
- `core:storage-quota-manage`, `core:storage-nodes-manage`
- `core:analytics-read`, `core:space-lock`
- `public:routes`, `dev:git-install`

### Blue/Green-Upgrades & Rollback

Beim Aktualisieren eines Plugins entpackt der Core die neue Version zunächst in ein separates Verzeichnis, prüft Manifest (`sdkVersion: "3.0"`), Schema und Integrität, und schaltet erst danach atomar um. Tritt ein Fehler auf, stellt ein Klick auf **Rollback** die vorherige Version sofort wieder her.

---

## 4. Speicherpools & Kontingente

- **Root-Spaces (`depth = 0`)** besitzen stets einen eigenen Speicherpool (`storageMode = 'own'`).
- **Unter-Spaces (`depth 1..3`)** teilen standardmäßig den Pool ihres übergeordneten Spaces (`storageMode = 'inherit_parent'`), können aber ein zusätzliches hartes Unterkontingent oder einen eigenen Pool (`storageMode = 'own'`) erhalten.
- **Soft- & Hard-Limit:** Ab **90 %** (konfigurierbar `50–99 %`) erscheint ein Hinweisbanner im Space; bei **100 %** werden neue Uploads mit `413` gestoppt, während Downloads und Lesezugriffe jederzeit offen bleiben.
- **BYO-Storage (Bring Your Own Storage):** Benutzerkonten (`user:<uuid>`) und Spaces (`space:<id>`) können über `SidelineOS-storage` einen eigenen S3-Node anbinden; für BYO-Nodes greifen die System-Pool-Quotas nicht.

---

## 5. Datenschutz & DSGVO-konforme Nutzungsstatistiken

Der Core enthält eine integrierte, nach **Privacy by Design (Art. 25 DSGVO)** konzipierte Nutzungsstatistik für System-Administratoren:

1. **Keine personenbezogenen Rohdaten in Auswertungen:** Gespeichert werden ausschließlich anonymisierte Tages-Rollups (`event_count`, `unique_actors`) in `core.analytics_daily_rollups` – ohne `user_uuid`, IP-Adresse, User-Agent oder Session-ID.
2. **Tägliches Crypto-Shredding:** Zur Zählung eindeutiger Tages-Akteure erzeugt der Core pro Kalendertag ein zufälliges Salt (`core.analytics_salts`) und speichert ausschließlich `HMAC-SHA256(daily_salt, user_uuid || scope_key || metric_key)`. Abgelaufene Salts und Hash-Tabellen (`bucket_date < CURRENT_DATE`) werden unwiderruflich gelöscht – eine nachträgliche Zuordnung oder mehrtägige Verfolgung ist technisch ausgeschlossen.
3. **k-Anonymität (`k >= 5`):** Alle Lese-APIs (`GET /api/v3/admin/system/analytics` & `core:analytics-read`) unterdrücken exakte Nutzerzahlen unterhalb des Schwellenwerts (`uniqueActors: null`, `suppressed: true`), sodass keine Rückschlüsse auf Einzelpersonen in kleinen Gruppen möglich sind.
4. **Vollständig abschaltbar:** Über die System-Einstellung `analytics_enabled` lässt sich die Erfassung instanzweit deaktivieren.

---

## 6. Upgrade von Core `v0.2.x` auf `v0.3.0`

1. **Vollständiges Backup erstellen:** PostgreSQL-Dump (`pg_dump`) sowie Proxmox-Snapshot bzw. Datenverzeichnis-Sicherung anlegen.
2. **Core aktualisieren & starten:** Beim ersten Start führt der Core die SQL-Migration **`004_unified_spaces_and_analytics.sql`** automatisch und verlustfrei aus:
   - Bestehende `core.clubs` werden zu Root-Spaces (`depth = 0`, `kind = 'club'`, identische `id`).
   - Bestehende `core.teams` werden zu Child-Spaces (`depth = 1`, `kind = 'team'`, identische `id`, `parent_space_id = club_id`).
   - Bestehende S3-/Storage-Objekte bleiben dank automatischer Legacy-Präfix-Zuordnung (`legacy_club_id`, `legacy_team_id`) ohne Datenverschiebung erreichbar.
3. **Plugins auf SDK `3.0` aktualisieren:** Da `v0.3.0` ein Clean Cut für `@sidelineos/plugin-sdk` v3.0 ist, müssen installierte Plugins anschließend auf ihre SDK-3.0-Releases aktualisiert werden (siehe [SDK-Migration v2 → v3](04-entwicklung/sdk-v3-migration.md)).
