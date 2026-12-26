#!/usr/bin/env bash
# Shared helpers for SaveLink's backup, restore-drill and restore scripts.
# Sourced by savelink-backup, savelink-restore-check and savelink-restore.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_BIN="${NODE_BIN:-node}"
DB_TOOL="${SAVELINK_DB_TOOL:-$SCRIPT_DIR/savelink-db-tool.cjs}"

DATA_DIR="${SAVELINK_DATA_DIR:-/srv/savelink/data}"
DB_PATH="${SAVELINK_DB_PATH:-$DATA_DIR/linknest.db}"
FILES_DIR="${SAVELINK_FILES_DIR:-$DATA_DIR/files}"
STAGE_ROOT="${SAVELINK_BACKUP_STAGE:-/srv/savelink/backup-stage}"
LARGE_THRESHOLD_BYTES="${LARGE_FILE_THRESHOLD_BYTES:-2147483648}"
RESTIC_BIN="${RESTIC_BIN:-restic}"
RESTIC_CACHE_DIR="${RESTIC_CACHE_DIR:-/var/cache/savelink-backup}"
export RESTIC_CACHE_DIR

log() {
  printf '%s [savelink-backup] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

die() {
  log "ERROR: $*"
  exit 1
}

# Prints the configured providers (b2, r2, ...), one per line.
provider_list() {
  local raw="${SAVELINK_BACKUP_PROVIDERS:-b2,r2}"
  local item
  local IFS=','
  for item in $raw; do
    item="${item//[[:space:]]/}"
    if [ -n "$item" ]; then
      printf '%s\n' "$item"
    fi
  done
}

require_restic_password() {
  if [ -z "${RESTIC_PASSWORD:-}" ] && [ -z "${RESTIC_PASSWORD_FILE:-}" ]; then
    die "Set RESTIC_PASSWORD_FILE (recommended) or RESTIC_PASSWORD before running this script"
  fi
  if [ -n "${RESTIC_PASSWORD_FILE:-}" ] && [ ! -r "$RESTIC_PASSWORD_FILE" ]; then
    die "RESTIC_PASSWORD_FILE is not readable: $RESTIC_PASSWORD_FILE"
  fi
}

# Runs restic against one provider's repository with that provider's S3
# credentials. RESTIC_PASSWORD / RESTIC_PASSWORD_FILE pass through untouched.
run_restic() {
  local provider="$1"
  shift
  case "$provider" in
    b2)
      [ -n "${RESTIC_B2_REPOSITORY:-}" ] || die "RESTIC_B2_REPOSITORY is not set"
      env \
        RESTIC_REPOSITORY="$RESTIC_B2_REPOSITORY" \
        AWS_ACCESS_KEY_ID="${RESTIC_B2_ACCESS_KEY_ID:-}" \
        AWS_SECRET_ACCESS_KEY="${RESTIC_B2_SECRET_ACCESS_KEY:-}" \
        "$RESTIC_BIN" "$@"
      ;;
    r2)
      [ -n "${RESTIC_R2_REPOSITORY:-}" ] || die "RESTIC_R2_REPOSITORY is not set"
      env \
        RESTIC_REPOSITORY="$RESTIC_R2_REPOSITORY" \
        AWS_ACCESS_KEY_ID="${RESTIC_R2_ACCESS_KEY_ID:-}" \
        AWS_SECRET_ACCESS_KEY="${RESTIC_R2_SECRET_ACCESS_KEY:-}" \
        AWS_DEFAULT_REGION="${RESTIC_R2_REGION:-auto}" \
        "$RESTIC_BIN" "$@"
      ;;
    *)
      die "Unknown backup provider: $provider"
      ;;
  esac
}

# Healthchecks.io dead-man's-switch ping. Never fails the calling job just
# because the monitoring endpoint had a hiccup.
#   $1 = check URL, $2 = "" | start | fail, $3 = optional POST body (log text)
ping_url() {
  local url="$1"
  local suffix="${2:-}"
  local body="${3:-}"
  local target
  [ -n "$url" ] || return 0
  target="${url%/}"
  if [ -n "$suffix" ]; then
    target="$target/$suffix"
  fi
  if [ -n "$body" ]; then
    curl -fsS -m 15 --retry 2 --retry-delay 2 -o /dev/null --data-binary "$body" "$target" ||
      log "WARN: healthcheck ping failed: $target"
  else
    curl -fsS -m 15 --retry 2 --retry-delay 2 -o /dev/null "$target" ||
      log "WARN: healthcheck ping failed: $target"
  fi
}

restic_snapshot_id_from_json() {
  "$NODE_BIN" "$DB_TOOL" snapshot-id
}

usage_common() {
  cat >&2 <<'EOF'
Environment (normally from /etc/savelink/backup.env via systemd):
  RESTIC_PASSWORD_FILE or RESTIC_PASSWORD   restic repository password
  RESTIC_B2_REPOSITORY, RESTIC_B2_ACCESS_KEY_ID, RESTIC_B2_SECRET_ACCESS_KEY
  RESTIC_R2_REPOSITORY, RESTIC_R2_ACCESS_KEY_ID, RESTIC_R2_SECRET_ACCESS_KEY
  HEALTHCHECKS_*_PING_URL                   optional Healthchecks.io URLs
  SAVELINK_BACKUP_PROVIDERS                 default: b2,r2
  SAVELINK_DATA_DIR                         default: /srv/savelink/data
  SAVELINK_BACKUP_STAGE                     default: /srv/savelink/backup-stage
EOF
}
