# SidelineOS-Core v0.2.0 — System- & Micro-Kernel-Architektur

Dieses Dokument beschreibt die verbindliche Architektur von **SidelineOS-Core v0.2.0**: ein schlanker, sportart- und speicherort-agnostischer **Micro-Kernel** kombiniert mit **unabhängigen System- und Fach-Plugins** über `@sidelineos/plugin-sdk` **v2.0**.

---

## 1. Architekturprinzipien (KISS & Micro-Kernel)

1. **Minimaler Core-Kernel:** `SidelineOS-core` enthält ausschließlich:
   - Authentifizierung, `scrypt`-Passwort-Hashing, `HttpOnly`/Bearer-Sessions & Ersteinrichtung (`/api/v2/auth/*`)
   - Mandanten- und Rollenmodell `Club (1:n) -> Team -> flexible Gruppen/Tags` (`#23`, `#25`, `#26`)
   - Plugin-Runtime-Loader, Gateway (`/api/v2/plugins/*`), isolierte `plugin_<slug>`-DB-Schemas & minimaler `.tar.gz`-Archiv-Installer (+ `CORE_BOOTSTRAP_PLUGINS`)
   - Abstrakter Storage-Broker (Präfix-Isolation, Club-Speicherpool-Quotas `#21/#24`, Multi-Node-Routing über `nodeId` `#22` — **0 AWS/S3-Abhängigkeiten**)
   - Reiner Notification-Dispatcher (In-App-Posteingang + `notifications:channel`-Plugins — **0 SMTP-Abhängigkeiten**)
   - Feste 4-Ebenen-Navigation & minimaler Notfall-Admin (`/admin/system/recovery`)
2. **Ausgelagerte System-Plugins (5 eigene Repos):** Vereins-/Team-UI (`SidelineOS-org-admin`), Multi-Node S3/R2/MinIO/Garage (`SidelineOS-storage-s3`), E-Mail/SMTP (`SidelineOS-channel-smtp`), Plugin-Store & Updates (`SidelineOS-plugin-store`) und isolierte Dev-Git-Tools (`SidelineOS-dev-git-tools`). Siehe [`docs/plugins/README.md`](./plugins/README.md).
3. **Explizite Capability-Freigabe:** Kein Plugin erhält jemals direkten SQL-Zugriff auf das Schema `core`. Privilegierte System-Capabilities (`storage:provider`, `core:org-manage`, `core:users-manage`, `core:plugins-manage`, `core:storage-quota-manage`, `core:storage-nodes-manage`, `dev:git-install`) werden erst nach expliziter Sysadmin-Freigabe aktiv.

---

## 2. Mandanten-, Rollen- & Lebenszyklusmodell (#23, #25, #26)

| Ebene | Rollen | Regeln |
| :--- | :--- | :--- |
| **System (`istSysadmin`)** | System-Administrator | `/admin/system/*` — Instanzstatus, Plugin-Archive, Capability-Freigaben, Storage-Nodes & Quotas; **strikt kein Zugriff auf Vereinsinhalte** (`#23`). |
| **Verein (`core.club_memberships`)** | `CLUB_ADMIN`, `CLUB_MEMBER` | Zwingende 1:n-Beziehung zu Teams. Ein aktiver `CLUB_ADMIN` kaskadiert unveränderlich als `TEAM_ADMIN` in jedes aktive und zukünftige Team seines Vereins (`#23`). |
| **Team (`core.team_memberships`)** | `TEAM_ADMIN`, `STAFF`, `MEMBER` + `groups: string[]` | Sportartagnostische Gruppen/Tags. Atomare Einlösung von Team-Einladungen legt Club- + Team-Mitgliedschaft in einer Transaktion an (`#26`). |
| **Team-Status (`ACTIVE \| ARCHIVED`)** | Lesemodus im Archiv | Archivierte Teams werden standardmäßig im Switcher ausgeblendet; alle schreibenden Gateway-Requests & Uploads werden serverseitig mit `HTTP 409 TEAM_ARCHIVED_READ_ONLY` blockiert, während Lese- und Download-Zugriffe offen bleiben (`#25`). |

---

## 3. Virtueller Storage-Broker & Vereins-Speicherpool (#21, #22, #24)

- **Gemeinsamer Club-Pool:** Kontingente (`storage_quota_bytes`, `storage_soft_limit_percent`, Standard `90 %`) liegen auf `core.clubs`. Alle Teams teilen sich diesen Pool dynamisch.
- **Soft-Limit (90 %):** Globales Core-Warnbanner für Club-/Team-Admins.
- **Hard-Limit (100 %):** Upload-Presigning und Multipart-Init werden mit `HTTP 413 STORAGE_QUOTA_EXCEEDED` gestoppt; Downloads (`getSignedDownloadUrl`) bleiben jederzeit verfügbar.
- **Multi-Node-Routing:** Jedes `Club`-Objekt trägt eine virtuelle `storage_node_id` (Standard `default`). Der Core reicht `nodeId` transparent an den registrierten `StorageProviderAdapter` weiter — konkrete S3-/R2-/MinIO-/Garage-Konfiguration und Node-Migration liegen in `SidelineOS-storage-s3`.

---

## 4. Verbindliche 4-Ebenen-Navigation

Siehe [`docs/navigation-guidelines.md`](./navigation-guidelines.md):
- **Ebene 0:** Feste `CoreTopBar` (wird von Plugins nie überschrieben)
- **Ebene 1:** Start-Hub (`/`, nur Fach-Plugins mit `surface: 'app'`)
- **Ebene 2:** Einheitliche linke `ContextSidebar` (248 px, echte URL-Routen)
- **Ebene 3:** In-Page Sub-Navigation & Aktionen innerhalb der Inhaltsfläche
