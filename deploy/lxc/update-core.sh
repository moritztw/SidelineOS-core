#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SidelineOS-Core Update-Skript für Proxmox-LXC / systemd (inkl. PostgreSQL-Backup)
# 2-Stufen-Bootstrap: Lädt vor dem eigentlichen Update zuerst die neue
# `deploy/lxc/update-core.sh` aus dem Ziel-Ref, validiert sie mit `bash -n`
# und führt anschließend die neue Skript-Version per `exec` aus.
#
# Nutzung:
#   sudo bash deploy/lxc/update-core.sh [optionaler-git-tag-oder-branch]
#   sudo bash deploy/lxc/update-core.sh --target-ref v0.3.0
# ==============================================================================

if [[ "${EUID}" -ne 0 ]]; then
  echo "Fehler: Bitte als root ausführen." >&2
  exit 1
fi

APP_DIR="${APP_DIR:-/opt/sidelineos-core}"
APP_USER="${APP_USER:-sidelineos}"
DB_NAME="${DB_NAME:-sidelineos}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sidelineos}"
ALLOW_PGLITE_LXC="${ALLOW_PGLITE_LXC:-}"

REEXECED="false"
CLEANUP_SCRIPT=""
TARGET_REF=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --reexeced)
      REEXECED="true"
      shift
      ;;
    --cleanup-script)
      CLEANUP_SCRIPT="${2:-}"
      shift 2
      ;;
    --target-ref)
      TARGET_REF="${2:-}"
      shift 2
      ;;
    -*)
      echo "Fehler: Unbekannte Option '$1'." >&2
      exit 1
      ;;
    *)
      if [[ -z "${TARGET_REF}" ]]; then
        TARGET_REF="$1"
      fi
      shift
      ;;
  esac
done

if [[ -n "${CLEANUP_SCRIPT}" && -f "${CLEANUP_SCRIPT}" ]]; then
  trap 'rm -f -- "${CLEANUP_SCRIPT}"' EXIT
fi

if [[ -n "${TARGET_REF}" ]]; then
  if [[ ! "${TARGET_REF}" =~ ^(v?[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.]+)?|main|dev)$ ]]; then
    echo "Fehler: Ungültige Ziel-Ref '${TARGET_REF}' (erlaubt: SemVer-Tags wie v0.3.0 sowie main oder dev)." >&2
    exit 1
  fi
fi

if [[ ! -f "${APP_DIR}/package.json" ]]; then
  echo "Fehler: ${APP_DIR}/package.json nicht gefunden." >&2
  exit 1
fi

if [[ ! -f "${APP_DIR}/.env" ]]; then
  echo "Fehler: ${APP_DIR}/.env nicht gefunden. Abbruch zum Schutz bestehender Daten." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# Stufe 1 (2-Stufen-Bootstrap): Zuerst die aktuelle update-core.sh aus dem Ziel-Ref
# laden, per `bash -n` prüfen und via `exec` starten.
# ------------------------------------------------------------------------------
if [[ "${REEXECED}" != "true" && -d "${APP_DIR}/.git" ]]; then
  echo "==> [0/5] 2-Stufen-Bootstrap: Lade neue update-core.sh aus Ziel-Ref..."
  su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git fetch --tags --prune origin"

  BOOTSTRAP_REF=""
  if [[ -n "${TARGET_REF}" ]]; then
    if su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --verify --quiet 'refs/remotes/origin/${TARGET_REF}' >/dev/null"; then
      BOOTSTRAP_REF="origin/${TARGET_REF}"
    elif su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --verify --quiet 'refs/tags/${TARGET_REF}' >/dev/null"; then
      BOOTSTRAP_REF="refs/tags/${TARGET_REF}"
    else
      BOOTSTRAP_REF="${TARGET_REF}"
    fi
  else
    CURRENT_BRANCH="$(su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git symbolic-ref --short HEAD 2>/dev/null" || true)"
    if [[ -n "${CURRENT_BRANCH}" ]] && su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --verify --quiet 'refs/remotes/origin/${CURRENT_BRANCH}' >/dev/null"; then
      BOOTSTRAP_REF="origin/${CURRENT_BRANCH}"
    fi
  fi

  if [[ -n "${BOOTSTRAP_REF}" ]]; then
    TMP_UPDATER="$(mktemp /tmp/sidelineos-update-core.XXXXXX.sh)"
    chmod 700 "${TMP_UPDATER}"
    if su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git show '${BOOTSTRAP_REF}:deploy/lxc/update-core.sh'" > "${TMP_UPDATER}" 2>/dev/null && [[ -s "${TMP_UPDATER}" ]]; then
      if ! bash -n "${TMP_UPDATER}"; then
        rm -f -- "${TMP_UPDATER}"
        echo "Fehler: Geladene update-core.sh aus '${BOOTSTRAP_REF}' enthält Syntaxfehler. Abbruch!" >&2
        exit 1
      fi
      echo "    Neue update-core.sh aus '${BOOTSTRAP_REF}' validiert – starte Stufe 2..."
      if [[ -n "${TARGET_REF}" ]]; then
        exec bash "${TMP_UPDATER}" --reexeced --cleanup-script "${TMP_UPDATER}" --target-ref "${TARGET_REF}"
      else
        exec bash "${TMP_UPDATER}" --reexeced --cleanup-script "${TMP_UPDATER}"
      fi
    else
      rm -f -- "${TMP_UPDATER}"
      echo "    Hinweis: deploy/lxc/update-core.sh in '${BOOTSTRAP_REF}' nicht gefunden – fahre mit lokalem Skript fort."
    fi
  fi
fi

# Werte aus .env sicher auslesen (ohne Shell-Code auszuführen)
lese_env_wert() {
  local key="$1"
  local line
  line="$(grep -E "^(export[[:space:]]+)?${key}=" "${APP_DIR}/.env" | tail -n 1 || true)"
  if [[ -z "${line}" ]]; then
    return 0
  fi
  local val="${line#*=}"
  val="$(printf '%s' "${val}" | tr -d '\r' | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/^["'\'']//; s/["'\'']$//')"
  printf '%s' "${val}"
}

ENV_DATABASE_URL="$(lese_env_wert DATABASE_URL)"
ENV_PGLITE_DATA_DIR="$(lese_env_wert PGLITE_DATA_DIR)"
if [[ -z "${ALLOW_PGLITE_LXC}" ]]; then
  ALLOW_PGLITE_LXC="$(lese_env_wert ALLOW_PGLITE_LXC)"
fi
ALLOW_PGLITE_LXC="${ALLOW_PGLITE_LXC:-false}"

PGLITE_RAW_DIR="${ENV_PGLITE_DATA_DIR:-.sidelineos-data/pglite}"
if [[ "${PGLITE_RAW_DIR}" == memory://* ]]; then
  echo "Fehler: PGLITE_DATA_DIR='${PGLITE_RAW_DIR}' (RAM) ist im Produktivbetrieb nicht zulässig." >&2
  exit 1
fi
if [[ "${PGLITE_RAW_DIR}" == /* ]]; then
  PGLITE_DIR="${PGLITE_RAW_DIR}"
else
  PGLITE_DIR="${APP_DIR}/${PGLITE_RAW_DIR}"
fi

ERWARTETER_DIALEKT="postgres"

if [[ -z "${ENV_DATABASE_URL}" ]]; then
  # Prüfen, ob lokal bereits eine befüllte PostgreSQL-Datenbank existiert, während PGlite noch leer ist
  PG_HAT_BESTANDSDATEN="false"
  if command -v psql >/dev/null 2>&1 && id -u postgres >/dev/null 2>&1 && systemctl is-active --quiet postgresql 2>/dev/null; then
    PG_CORE_COUNT="$(su - postgres -c "psql -tAc \"SELECT count(*) FROM information_schema.tables WHERE table_schema = 'core'\" '${DB_NAME}' 2>/dev/null" | tr -d '[:space:]' || true)"
    if [[ "${PG_CORE_COUNT}" =~ ^[1-9][0-9]*$ ]]; then
      PG_HAT_BESTANDSDATEN="true"
    fi
  fi

  if [[ "${PG_HAT_BESTANDSDATEN}" == "true" && ! -f "${PGLITE_DIR}/PG_VERSION" && "${ALLOW_PGLITE_LXC}" != "true" ]]; then
    echo "Fehler: DATABASE_URL ist in ${APP_DIR}/.env leer, aber in PostgreSQL ('${DB_NAME}') existieren bereits SidelineOS-Tabellen!" >&2
    echo "Abbruch, damit der Dienst nicht versehentlich von PostgreSQL auf ein leeres PGlite umschaltet." >&2
    echo "Option 1 (PostgreSQL weiter nutzen): DATABASE_URL=\"postgresql://...\" in ${APP_DIR}/.env eintragen." >&2
    echo "Option 2 (bewusst auf PGlite wechseln): ALLOW_PGLITE_LXC=true bash deploy/lxc/update-core.sh (oder ALLOW_PGLITE_LXC=\"true\" in .env)." >&2
    exit 1
  fi

  ERWARTETER_DIALEKT="pglite"
  echo "Hinweis: DATABASE_URL ist leer – verwende persistentes PGlite unter ${PGLITE_DIR}."
else
  # Echten Datenbanknamen aus DATABASE_URL ableiten, sofern vorhanden
  PARSED_DB_NAME="$(printf '%s' "${ENV_DATABASE_URL}" | sed -E 's|^[^/]+//[^/]+/([^?]+).*|\1|' || true)"
  if [[ -n "${PARSED_DB_NAME}" && "${PARSED_DB_NAME}" != "${ENV_DATABASE_URL}" ]]; then
    DB_NAME="${PARSED_DB_NAME}"
  fi
fi

mkdir -p "${APP_DIR}/.sidelineos-data/plugins" "${APP_DIR}/.sidelineos-data/maintenance" "${PGLITE_DIR}"
chown -R "${APP_USER}:${APP_USER}" "${APP_DIR}/.sidelineos-data" "${PGLITE_DIR}"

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
  BACKUP_FILE="${BACKUP_DIR}/pglite_${STAMP}.tar.gz"
  if [[ -d "${PGLITE_DIR}" && -n "$(ls -A "${PGLITE_DIR}" 2>/dev/null)" ]]; then
    TAR_RC=0
    tar -czf "${BACKUP_FILE}" -C "$(dirname "${PGLITE_DIR}")" "$(basename "${PGLITE_DIR}")" || TAR_RC=$?
    if [[ "${TAR_RC}" -gt 1 ]]; then
      exit "${TAR_RC}"
    fi
    chmod 600 "${BACKUP_FILE}"
    echo "    PGlite-Backup gespeichert: ${BACKUP_FILE}"
  else
    echo "    Noch keine PGlite-Daten in ${PGLITE_DIR} vorhanden – initiales Backup übersprungen."
  fi
fi

echo "==> [2/5] Quellcode aktualisieren..."
if [[ -d "${APP_DIR}/.git" ]]; then
  if [[ -n "${TARGET_REF}" ]]; then
    su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git fetch --tags --prune origin"
    if su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --verify --quiet 'refs/remotes/origin/${TARGET_REF}' >/dev/null"; then
      su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git checkout -B '${TARGET_REF}' 'origin/${TARGET_REF}'"
    else
      su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git checkout '${TARGET_REF}'"
    fi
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
if [[ -f /etc/systemd/system/sidelineos-core-updater.service && -f "${APP_DIR}/deploy/lxc/sidelineos-core-updater.service" ]]; then
  cp "${APP_DIR}/deploy/lxc/sidelineos-core-updater.service" /etc/systemd/system/sidelineos-core-updater.service
fi
if [[ -f /etc/systemd/system/sidelineos-core-updater.path && -f "${APP_DIR}/deploy/lxc/sidelineos-core-updater.path" ]]; then
  cp "${APP_DIR}/deploy/lxc/sidelineos-core-updater.path" /etc/systemd/system/sidelineos-core-updater.path
fi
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
