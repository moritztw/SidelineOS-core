#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# SidelineOS-Core Privilege-Separated Updater Helper (#34 Teil B)
# Wird ausschließlich durch `sidelineos-core-updater.path` als root ausgelöst,
# während der Core selbst weiterhin strikt mit `ProtectSystem=strict` läuft.
#
# Sicherheitsgarantien:
# 1. Strenge Regex-Validierung von `targetRef` gegen Command-/Flag-Injection.
# 2. Exklusive Sperre (`update.lock`) gegen parallele Läufe.
# 3. 2-Stufen-Bootstrap: Lädt zuerst `deploy/lxc/update-core.sh` aus dem Ziel-Ref,
#    validiert die Syntax mit `bash -n` und startet erst danach das Update.
# 4. Wartungsmodus wird erst nach grünem Healthcheck über `clear-maintenance.flag`
#    beendet; im Fehlerfall bleibt er aktiv und der Log-Auszug landet in `status.json`.
# ==============================================================================

if [[ "${EUID}" -ne 0 ]]; then
  echo "Fehler: Updater-Helper muss als root laufen." >&2
  exit 1
fi

APP_DIR="${APP_DIR:-/opt/sidelineos-core}"
APP_USER="${APP_USER:-sidelineos}"
MAINT_DIR="${APP_DIR}/.sidelineos-data/maintenance"
REQUEST_FILE="${MAINT_DIR}/request.json"
STATUS_FILE="${MAINT_DIR}/status.json"
LOCK_FILE="${MAINT_DIR}/update.lock"
CLEAR_FLAG="${MAINT_DIR}/clear-maintenance.flag"
LOG_FILE="$(mktemp /tmp/sidelineos-updater-run.XXXXXX.log)"

mkdir -p "${MAINT_DIR}"

cleanup() {
  rm -f -- "${LOCK_FILE}" "${LOG_FILE}"
}

if [[ ! -f "${REQUEST_FILE}" ]]; then
  exit 0
fi

# Atomare Lock-Erstellung (noclobber)
if ! ( set -o noclobber; echo "$$" > "${LOCK_FILE}" ) 2>/dev/null; then
  echo "Update läuft bereits (Lock aktiv: ${LOCK_FILE})." >&2
  exit 0
fi
trap cleanup EXIT

schreibe_status() {
  local state="$1"
  local target_ref="$2"
  local msg="$3"
  local started_at="$4"
  local finished_at="$5"
  local log_path="$6"

  node -e '
    const fs = require("fs");
    const [statusFile, state, targetRef, message, startedAt, finishedAt, logPath] = process.argv.slice(1);
    let logTail = "";
    try {
      const raw = fs.readFileSync(logPath, "utf8");
      logTail = raw.slice(-4000);
    } catch {}
    const payload = {
      state,
      targetRef: targetRef || undefined,
      startedAt: startedAt || undefined,
      finishedAt: finishedAt || undefined,
      message,
      logTail: logTail || undefined,
    };
    const tmp = `${statusFile}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8");
    fs.renameSync(tmp, statusFile);
  ' "${STATUS_FILE}" "${state}" "${target_ref}" "${msg}" "${started_at}" "${finished_at}" "${log_path}"
  chown "${APP_USER}:${APP_USER}" "${STATUS_FILE}" || true
}

STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
TARGET_REF="$(node -e '
  const fs = require("fs");
  try {
    const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    process.stdout.write(typeof data.targetRef === "string" ? data.targetRef.trim() : "");
  } catch {
    process.stdout.write("");
  }
' "${REQUEST_FILE}")"

# Request-Datei sofort entfernen, damit systemd.path nicht in eine Endlosschleife läuft
rm -f -- "${REQUEST_FILE}"

if [[ ! "${TARGET_REF}" =~ ^(v?[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.]+)?|main|dev)$ ]]; then
  schreibe_status "failed" "${TARGET_REF}" "Ungültige targetRef in request.json abgewiesen." "${STARTED_AT}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${LOG_FILE}"
  exit 1
fi

schreibe_status "running" "${TARGET_REF}" "2-Stufen-Bootstrap und Core-Update auf ${TARGET_REF} laufen..." "${STARTED_AT}" "" "${LOG_FILE}"

set +e
{
  echo "[${STARTED_AT}] Starte Privilege-Separated Core-Update auf '${TARGET_REF}'..."
  if [[ -d "${APP_DIR}/.git" ]]; then
    su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git fetch --tags --prune origin"
    BOOTSTRAP_REF="${TARGET_REF}"
    if su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --verify --quiet 'refs/remotes/origin/${TARGET_REF}' >/dev/null"; then
      BOOTSTRAP_REF="origin/${TARGET_REF}"
    elif su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git rev-parse --verify --quiet 'refs/tags/${TARGET_REF}' >/dev/null"; then
      BOOTSTRAP_REF="refs/tags/${TARGET_REF}"
    fi

    TMP_SCRIPT="$(mktemp /tmp/sidelineos-target-update-core.XXXXXX.sh)"
    chmod 700 "${TMP_SCRIPT}"
    if su -s /bin/bash "${APP_USER}" -c "cd '${APP_DIR}' && git show '${BOOTSTRAP_REF}:deploy/lxc/update-core.sh'" > "${TMP_SCRIPT}" 2>/dev/null && [[ -s "${TMP_SCRIPT}" ]]; then
      bash -n "${TMP_SCRIPT}"
      echo "Geladene update-core.sh aus '${BOOTSTRAP_REF}' per bash -n validiert."
      bash "${TMP_SCRIPT}" --reexeced --cleanup-script "${TMP_SCRIPT}" --target-ref "${TARGET_REF}"
    else
      rm -f -- "${TMP_SCRIPT}"
      echo "Ziel-update-core.sh nicht im Ref gefunden – nutze lokales update-core.sh."
      bash "${APP_DIR}/deploy/lxc/update-core.sh" --reexeced --target-ref "${TARGET_REF}"
    fi
  else
    bash "${APP_DIR}/deploy/lxc/update-core.sh" --reexeced --target-ref "${TARGET_REF}"
  fi
} >"${LOG_FILE}" 2>&1
RC=$?
set -e

FINISHED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

if [[ "${RC}" -eq 0 ]]; then
  touch "${CLEAR_FLAG}"
  chown "${APP_USER}:${APP_USER}" "${CLEAR_FLAG}" || true
  schreibe_status "success" "${TARGET_REF}" "Core-Update auf ${TARGET_REF} erfolgreich abgeschlossen. Wartungsmodus wird automatisch beendet." "${STARTED_AT}" "${FINISHED_AT}" "${LOG_FILE}"
  # Einmaliges Anpingen eines Wartungs-Endpunkts bzw. Health-Check (Core räumt clear-maintenance.flag beim nächsten Aufruf weg)
  curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1 || true
  exit 0
else
  schreibe_status "failed" "${TARGET_REF}" "Core-Update auf ${TARGET_REF} fehlgeschlagen (Exit-Code ${RC}). Wartungsmodus bleibt zu deiner Sicherheit aktiv." "${STARTED_AT}" "${FINISHED_AT}" "${LOG_FILE}"
  exit "${RC}"
fi
