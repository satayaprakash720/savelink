#!/usr/bin/env bash
# One-time bootstrap for a fresh Oracle Cloud Always Free Ampere A1 VM
# (Ubuntu 24.04 arm64, 2 OCPU / 12 GB RAM / 200 GB disk).
#
# Run from the SaveLink repository checkout on the VM:
#   sudo bash deploy/scripts/install.sh
#
# Safe to re-run: it never overwrites /etc/savelink/*.env, the restic password
# or the live data directory. See DEPLOY.md for the full runbook.
set -Eeuo pipefail

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Run with sudo: sudo bash deploy/scripts/install.sh" >&2
  exit 1
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR="/srv/savelink/app"
DATA_DIR="/srv/savelink/data"
STAGE_DIR="/srv/savelink/backup-stage"
CACHE_DIR="/var/cache/savelink-backup"
ETC_DIR="/etc/savelink"
LITESTREAM_VERSION="${LITESTREAM_VERSION:-0.5.21}"

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[ -f "$REPO_DIR/package.json" ] || die "Run this script from inside the SaveLink checkout (deploy/scripts/install.sh)"

log "Installing OS packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg rsync openssl build-essential python3 restic sqlite3

log "Installing Node.js 22"
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$node_major" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node --version

log "Installing Litestream ${LITESTREAM_VERSION}"
if ! command -v litestream >/dev/null 2>&1; then
  case "$(uname -m)" in
    x86_64|amd64) litestream_arch="x86_64" ;;
    aarch64|arm64) litestream_arch="arm64" ;;
    *) die "Unsupported CPU architecture for Litestream: $(uname -m)" ;;
  esac
  tmp_deb="$(mktemp /tmp/litestream.XXXXXX.deb)"
  curl -fsSL "https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-${litestream_arch}.deb" -o "$tmp_deb"
  dpkg -i "$tmp_deb" || apt-get install -f -y
  rm -f "$tmp_deb"
fi
# The systemd unit calls /usr/local/bin/litestream; link whatever path the .deb used.
if [ ! -x /usr/local/bin/litestream ]; then
  litestream_path="$(command -v litestream || true)"
  [ -n "$litestream_path" ] || die "Litestream binary not found after installation"
  ln -sf "$litestream_path" /usr/local/bin/litestream
fi
/usr/local/bin/litestream version

log "Installing Tailscale"
if ! command -v tailscale >/dev/null 2>&1; then
  curl -fsSL https://tailscale.com/install.sh | sh
fi

log "Creating savelink user and directories"
if ! id -u savelink >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /srv/savelink --create-home --shell /usr/sbin/nologin savelink
fi
install -d -m 0755 /srv/savelink "$STAGE_DIR" "$CACHE_DIR" "$ETC_DIR"
install -d -o savelink -g savelink -m 0755 "$DATA_DIR" "$DATA_DIR/files"
install -d -o savelink -g savelink -m 0755 "$APP_DIR"

log "Copying SaveLink into $APP_DIR"
if [ "$REPO_DIR" != "$APP_DIR" ]; then
  rsync -a --delete \
    --exclude node_modules \
    --exclude .next \
    --exclude data \
    --exclude .git \
    --exclude extension/dist \
    --exclude test-results \
    --exclude playwright-report \
    --exclude .env \
    --exclude .env.local \
    --exclude '*.tsbuildinfo' \
    "$REPO_DIR/" "$APP_DIR/"
fi

log "Installing npm dependencies and building the production app"
cd "$APP_DIR"
npm ci
npm run build
chown -R savelink:savelink "$APP_DIR"

log "Installing backup/restore scripts, systemd units and Litestream config"
install -m 0755 "$REPO_DIR/deploy/scripts/savelink-backup" /usr/local/bin/savelink-backup
install -m 0755 "$REPO_DIR/deploy/scripts/savelink-restore-check" /usr/local/bin/savelink-restore-check
install -m 0755 "$REPO_DIR/deploy/scripts/savelink-restore" /usr/local/bin/savelink-restore
install -m 0644 "$REPO_DIR/deploy/scripts/savelink-backup-lib.sh" /usr/local/bin/savelink-backup-lib.sh
install -m 0755 "$REPO_DIR/deploy/scripts/savelink-db-tool.cjs" /usr/local/bin/savelink-db-tool.cjs

install -m 0644 "$REPO_DIR/deploy/litestream.yml" /etc/litestream.yml
install -m 0644 "$REPO_DIR/deploy/systemd/"*.service /etc/systemd/system/
install -m 0644 "$REPO_DIR/deploy/systemd/"*.timer /etc/systemd/system/

if [ ! -f "$ETC_DIR/savelink.env" ]; then
  install -m 0600 -o root -g root "$REPO_DIR/deploy/env/savelink.env.example" "$ETC_DIR/savelink.env"
  echo "created $ETC_DIR/savelink.env (template)"
fi
if [ ! -f "$ETC_DIR/backup.env" ]; then
  install -m 0600 -o root -g root "$REPO_DIR/deploy/env/backup.env.example" "$ETC_DIR/backup.env"
  echo "created $ETC_DIR/backup.env (template)"
fi
if [ ! -f "$ETC_DIR/restic-password" ]; then
  (umask 077; openssl rand -base64 32 > "$ETC_DIR/restic-password")
  chown root:root "$ETC_DIR/restic-password"
  chmod 0600 "$ETC_DIR/restic-password"
  echo "generated a new restic repository password at $ETC_DIR/restic-password"
fi

systemctl daemon-reload

if [ -n "${TAILSCALE_AUTHKEY:-}" ] && command -v tailscale >/dev/null 2>&1; then
  log "Connecting Tailscale with the supplied auth key"
  tailscale up --auth-key "$TAILSCALE_AUTHKEY" --hostname "${TAILSCALE_HOSTNAME:-savelink-vm}"
fi

cat <<'EOF'

============================================================
SaveLink is installed. Finish activation:

  1. Edit the app environment (OAuth keys + OAUTH_BASE_URL):
       sudo nano /etc/savelink/savelink.env

  2. Edit the backup environment (B2 + R2 keys, bucket/endpoint,
     Healthchecks.io URLs):
       sudo nano /etc/savelink/backup.env

  3. Copy the restic password into your password manager (recovery kit):
       sudo cat /etc/savelink/restic-password

  4. Initialise the encrypted restic repositories:
       sudo /usr/local/bin/savelink-backup --init

  5. Enable and start everything:
       sudo systemctl enable --now litestream savelink
       sudo systemctl enable --now savelink-backup.timer savelink-restore-check.timer

  6. Connect Tailscale (if not done yet) and publish via Funnel:
       sudo tailscale up
       sudo tailscale funnel --bg 3000
       tailscale funnel status

  7. Smoke-test:
       curl -fsS http://127.0.0.1:3000/api/health
       sudo savelink-backup          # first manual backup
       sudo savelink-restore-check   # first restore drill

Full runbook, account setup and recovery steps: DEPLOY.md
============================================================
EOF
