#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SidelineOS-Core Update-Skript für Proxmox-LXC / systemd (inkl. PostgreSQL-Backup)
# Nutzung: sudo bash deploy/lxc/update-core.sh [optionaler-git-tag-oder-branch]
# ==============================================================================

if [[ "${EUID}" -ne 0 ]]; then
  echo "Fehler: Bitte als root ausführen." >&2
  exit 1
fi

APP_DIR="${APP_DIR:-/opt/sidelineos-core}"
APP_USER="${APP_USER:-sidelineos}"
DB_NAME="${DB_NAME:-sidelineos}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sidelineos}"
ALLOW_PGLITE_LXC="${ALLOW_PGLITE_LXC:-false}"
TARGET_REF="${1:-}"

if [[ ! -f "${APP_DIR}/package.json" ]]; then
  echo "Fehler: ${APP_DIR}/package.json nicht gefunden." >&2
  exit 1
fi

if [[ ! -f "${APP_DIR}/.env" ]]; then
  echo "Fehler: ${APP_DIR}/.env nicht gefunden. Abbruch zum Schutz bestehender Daten." >&2
  exit 1
fi

# DATABASE_URL aus .env auslesen (ohne Shell-Code auszuführen)
ENV_DATABASE_URL="$(grep -E '^DATABASE_URL=' "${APP_DIR}/.env" | tail -n 1 | cut -d= -f2- | sed -E 's/^["'\'']//; s/["'\'']$//' || true)"
ERWARTETER_DIALEKT="postgres"

if [[ -z "${ENV_DATABASE_URL}" ]]; then
  if [[ "${ALLOW_PGLITE_LXC}" != "true" ]]; then
    echo "Fehler: DATABASE_URL ist in ${APP_DIR}/.env leer oder fehlt!" >&2
    echo "Abbruch, damit der Dienst nicht versehentlich auf eine lokale PGlite-Datenbank umschaltet." >&2
    echo "Bitte DATABASE_URL in ${APP_DIR}/.env prüfen (oder explizit ALLOW_PGLITE_LXC=true setzen)." >&2
    exit 1
  fi
  ERWARTETER_DIALEKT="pglite"
else
  # Echten Datenbanknamen aus DATABASE_URL ableiten, sofern vorhanden
  PARSED_DB_NAME="$(printf '%s' "${ENV_DATABASE_URL}" | sed -E 's|^[^/]+//[^/]+/([^?]+).*|\1|' || true)"
  if [[ -n "${PARSED_DB_NAME}" && "${PARSED_DB_NAME}" != "${ENV_DATABASE_URL}" ]]; then
    DB_NAME="${PARSED_DB_NAME}"
  fi
fi

mkdir -p "${APP_DIR}/.sidelineos-data/plugins" "${APP_DIR}/.sidelineos-data/pglite"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}/.sidelineos-data"

BACKUP_FILE=""
echo "==> [1/5] Datenbank-Backup erstellen (${ERWARTETER_DIALEKT})..."
mkdir -p "${BACKUP_DIR}"
STAMP="$(date +%Y%m%d-%H%M%S)"
if [[ "${ERWARTETER_DIALEKT}" == "postgres" ]]; then
  BACKUP_FILE="${BACKUP_DIR}/${DB_NAME}_${STAMP}.sql.gz"
  su - postgres -c "pg_dump '${DB_NAME}'" | gzip -c > "${BACKUP_FILE}"
  chmod 600 "${BACKUP_FILE}"
  echo "    PostgreSQL-Backup gespeichert: ${BACKUP_FILE}"
else
  PGLITE_DIR="${APP_DIR}/.sidelineos-data/pglite"
  BACKUP_FILE="${BACKUP_DIR}/pglite_${STAMP}.tar.gz"
  if [[ -d "${PGLITE_DIR}" ]]; then
    tar -czf "${BACKUP_FILE}" -C "${APP_DIR}/.sidelineos-data" pglite
    chmod 600 "${BACKUP_FILE}"
    echo "    PGlite-Backup gespeichert: ${BACKUP_FILE}"
  fi
fi

echo "==> [2/5] Quellcode aktualisieren..."
if [[ -d "${APP_DIR}/.git" ]]; then
  if [[ -n "${TARGET_REF}" ]]; then
    su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git fetch --tags --prune && git checkout '${TARGET_REF}'"
  else
    su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git pull --ff-only"
  fi
else
  echo "    Kein .git-Verzeichnis vorhanden – überspringe Git-Pull und baue lokalen Stand."
fi

ermittle_core_version() {
  if [[ -d "${APP_DIR}/.git" ]]; then
    local tag
    tag="$(su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git describe --tags --exact-match HEAD 2>/dev/null" || true)"
    if [[ -n "${tag}" ]]; then
      printf '%s\n' "${tag#v}"
      return
    fi
    local branch sha
    branch="$(su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git symbolic-ref --short HEAD 2>/dev/null || git rev-parse --abbrev-ref HEAD 2>/dev/null" || true)"
    sha="$(su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --short HEAD 2>/dev/null" || true)"
    if [[ -n "${branch}" && "${branch}" != "HEAD" && -n "${sha}" ]]; then
      local clean_branch
      clean_branch="$(printf '%s' "${branch}" | sed -E 's|[^a-zA-Z0-9._-]+|-|g; s|^-+||; s|-+$||')"
      printf '%s-%s\n' "${clean_branch}" "${sha}"
      return
    fi
  fi
  node -e "const fs=require('fs');console.log(JSON.parse(fs.readFileSync('${APP_DIR}/package.json','utf8')).version || '0.2.0');"
}

NEW_CORE_VERSION="$(ermittle_core_version)"
if grep -q '^CORE_VERSION=' "${APP_DIR}/.env"; then
  sed -i -E "s|^CORE_VERSION=.*|CORE_VERSION=\"${NEW_CORE_VERSION}\"|" "${APP_DIR}/.env"
else
  printf '\nCORE_VERSION="%s"\n' "${NEW_CORE_VERSION}" >> "${APP_DIR}/.env"
fi
chown "${APP_USER}:${APP_USER}" "${APP_DIR}/.env"
chmod 600 "${APP_DIR}/.env"
echo "    CORE_VERSION in .env aktualisiert: ${NEW_CORE_VERSION}"

echo "==> [3/5] Abhängigkeiten & Production-Build erneuern..."
su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && npm ci && npm run build && npm run build:sdk"

echo "==> [4/5] Service-Unit prüfen & neu starten (inkl. automatischer DB-Migrationen)..."
cp "${APP_DIR}/deploy/lxc/sidelineos-core.service" /etc/systemd/system/sidelineos-core.service
systemctl daemon-reload
systemctl restart sidelineos-core

echo "==> [5/5] Healthcheck & Datenbank-Dialekt prüfen..."
HEALTH_BODY=""
for _ in $(seq 1 20); do
  if HEALTH_BODY="$(curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null)"; then
    break
  fi
  sleep 1
done

if [[ -n "${HEALTH_BODY}" ]]; then
  echo "    Health: ${HEALTH_BODY}"
  if ! printf '%s' "${HEALTH_BODY}" | grep -q "\"dbDialekt\":\"${ERWARTETER_DIALEKT}\""; then
    echo "WARNUNG: Erwarteter Datenbank-Dialekt war '${ERWARTETER_DIALEKT}', Antwort war aber abweichend!" >&2
    journalctl -u sidelineos-core -n 40 --no-pager >&2
    exit 1
  fi
  echo "Update erfolgreich abgeschlossen (DB-Dialekt '${ERWARTETER_DIALEKT}' bestätigt)."
  exit 0
fi

echo "Fehler: Healthcheck nach Update nicht erreichbar. Logs:" >&2
journalctl -u sidelineos-core -n 40 --no-pager >&2
if [[ -n "${BACKUP_FILE}" && "${ERWARTETER_DIALEKT}" == "postgres" ]]; then
  echo "" >&2
  echo "Restore-Hinweis bei Bedarf:" >&2
  echo "  systemctl stop sidelineos-core && gunzip -c '${BACKUP_FILE}' | su - postgres -c \"psql '${DB_NAME}'\" && systemctl start sidelineos-core" >&2
fi
exit 1
