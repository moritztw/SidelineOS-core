---
title: "Deployment: Proxmox LXC & Cloudflare R2"
description: "Produktionsnaher Leitfaden für SidelineOS Core v0.3.0 in einem Debian-12-LXC unter Proxmox VE mit PostgreSQL, systemd und Cloudflare R2."
section: administration
order: 20
pluginId: "core"
category: "core"
audience:
  - admin
---

# Deployment-Leitfaden: Proxmox LXC + Cloudflare R2 (+ Multi-Arch / Raspberry Pi)

Dieser Leitfaden beschreibt das produktionsnahe Deployment von **SidelineOS-Core (`v0.3.0`)** in einem kombinierten **Debian-12-LXC** unter **Proxmox VE** (PostgreSQL + Node.js 22 + systemd) mit **Cloudflare R2** als S3-Object-Storage – vollständig ohne Docker auf dem Host.

---

## 1. Proxmox LXC anlegen

| Parameter | Empfehlung | Hinweis |
| :--- | :--- | :--- |
| **Template** | `debian-12-standard` (Bookworm) | `amd64` auf Proxmox; Skripte laufen ebenso auf `arm64` |
| **Typ** | Unprivilegierter Container | `nesting=1` aktivieren (nötig für `systemd`-Härtung) |
| **CPU / RAM** | `2 vCPU` · `2048 MB RAM` · `512 MB Swap` | Ausreichend für PostgreSQL + Node 22 + `vite build` |
| **Root-Disk** | `16 GB` | Medien liegen in Cloudflare R2 / S3, nicht im LXC |
| **Netzwerk** | DHCP oder statische LAN-IP (`Port 3000`) | Hinter Reverse-Proxy oder Cloudflare Tunnel |

> **Hinweis zu `nesting=1`:** Falls der `systemd`-Start in einem strikten LXC ohne Nesting mit `226/NAMESPACE` fehlschlägt, aktiviere in Proxmox **Optionen → Features → Nesting** oder kommentiere `PrivateTmp=true`, `ProtectSystem=strict` und `ProtectHome=true` in `/etc/systemd/system/sidelineos-core.service` aus.

---

## 2. SidelineOS-Core im LXC installieren

Im frisch gestarteten Debian-LXC als `root`:

```bash
apt-get update && apt-get install -y curl git ca-certificates
git clone https://github.com/moritztw/SidelineOS-core.git /opt/sidelineos-core
cd /opt/sidelineos-core
bash deploy/lxc/install-core.sh
```

Das Skript richtet idempotent ein:
1. Systempakete + lokales **PostgreSQL** (`127.0.0.1:5432`, Rolle & DB `sidelineos` mit Zufallspasswort)
2. **Node.js 22.x** (`amd64` & `arm64`)
3. Unprivilegierten Systembenutzer `sidelineos`
4. Sichere `.env` (`chmod 600`, zufälliges `SESSION_SECRET`, `NODE_ENV="production"`, `ALLOW_DEV_PLUGINS="false"`)
5. Production-Build (`npm ci && npm run build && npm run build:sdk`)
6. `systemd`-Service `sidelineos-core` inkl. Healthcheck auf `http://127.0.0.1:3000/api/health`

---

## 3. `.env` & Cloudflare R2 konfigurieren

Bearbeite `/opt/sidelineos-core/.env`:

```env
APP_URL="https://sideline.deine-domain.tld"
APP_BRAND_NAME="SidelineOS"
VITE_APP_BRAND_NAME="SidelineOS"
DEFAULT_LOCALE="de"

INITIAL_SYSADMIN_EMAIL="deine@email.tld"
INITIAL_SYSADMIN_USERNAME="sysadmin"
INITIAL_SYSADMIN_PASSWORD="SEHR_STARKES_PASSWORT_MIND_12_ZEICHEN"
```

### Cloudflare R2 über `SidelineOS-storage` + `SidelineOS-storage-s3` anbinden

1. Lege im Cloudflare-Dashboard unter **R2 Object Storage** einen Bucket (z. B. `sidelineos-prod`) an.
2. Erstelle einen **R2 API Token** mit *Object Read & Write* für diesen Bucket.
3. Konfiguriere den Storage-Node nach dem Sysadmin-Login unter **Einstellungen → System → Storage** (`Endpoint`, `Region: auto`, `Bucket`, `Access Key`, `Secret Key`, `Force Path Style: aktiv`).
4. **Wichtig – CORS-Regel auf dem R2-Bucket setzen** (für direkte Browser-Uploads & -Streams über Presigned-URLs):

```json
[
  {
    "AllowedOrigins": ["https://sideline.deine-domain.tld"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

> **Hinweis zu `VITE_APP_BRAND_NAME`:** `VITE_*`-Variablen werden beim `vite build` ins Frontend einkompiliert. Nach Änderungen einmal neu bauen und neu starten:
> ```bash
> cd /opt/sidelineos-core
> sudo -u sidelineos npm run build
> systemctl restart sidelineos-core
> ```

---

## 4. Reverse-Proxy & HTTPS

SidelineOS-Core lauscht im LXC auf `0.0.0.0:3000` (`trust proxy = 1`). Dein Reverse-Proxy (Nginx Proxy Manager, Caddy, Traefik oder Cloudflare Tunnel) leitet HTTPS-Anfragen auf `http://<LXC-IP>:3000` weiter und setzt:

- `Host`
- `X-Forwarded-For`
- `X-Forwarded-Proto: https` (erforderlich für `HttpOnly; Secure`-Session-Cookies)

---

## 5. Updates, Snapshots & Backup / Restore

### Vor jedem Update
1. In Proxmox einen **LXC-Snapshot** erstellen.
2. Update ausführen (erstellt automatisch ein `pg_dump` nach `/var/backups/sidelineos/` und nutzt einen 2-Stufen-Bootstrap):

```bash
cd /opt/sidelineos-core
bash deploy/lxc/update-core.sh
# oder gezielt für ein Release-Tag:
bash deploy/lxc/update-core.sh v0.3.0
```

### Optionales Core-Self-Update aus der Sysadmin-UI

```bash
ENABLE_AUTO_UPDATER=true bash deploy/lxc/install-core.sh
```

Der unprivilegierte Core schreibt ausschließlich eine validierte `request.json` nach `.sidelineos-data/maintenance/`; der getrennte Root-Helper `sidelineos-core-updater.service` führt das Update aus, prüft `/api/health` und hebt den Wartungsmodus automatisch wieder auf.

### Manuelles DB-Backup & Restore

```bash
# Backup
su - postgres -c "pg_dump sidelineos" | gzip -c > sidelineos_backup.sql.gz

# Restore (Dienst vorher stoppen)
systemctl stop sidelineos-core
gunzip -c sidelineos_backup.sql.gz | su - postgres -c "psql sidelineos"
systemctl start sidelineos-core
```

---

## 6. Multi-Arch (Raspberry Pi & Docker)

- **Raspberry Pi (`arm64`):** `deploy/lxc/install-core.sh` und `deploy/lxc/update-core.sh` erkennen `arm64` automatisch.
- **Multi-Arch-Docker-Image:** Ein fertiges Template liegt unter `deploy/docker/Dockerfile`:

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -f deploy/docker/Dockerfile -t sidelineos-core:v0.3.0 .
```

---

## 7. Abnahme-Checkliste nach Erstinstallation

1. **Health & TLS:** `https://sideline.deine-domain.tld/api/health` liefert `{"ok":true,"coreVersion":"0.3.0","sdkVersion":"3.0","dbDialekt":"postgres"}`.
2. **Sysadmin-Login:** Anmeldung mit `INITIAL_SYSADMIN_*`; Reload behält Session (`Secure`-Cookie aktiv).
3. **Erster Space:** Über **Neuen Space erstellen** (`/spaces/new`) einen Test-Space anlegen und Unter-Space erstellen.
4. **Schnellsuche (`⌘K`):** Space über die globale Suche finden und direkt anspringen.
5. **Storage & Backup:** R2-Verbindung prüfen (`HeadBucket`) und ersten DB-Dump testen.
