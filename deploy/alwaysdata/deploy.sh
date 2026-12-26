#!/usr/bin/env bash
# Build (if needed) and upload the SaveLink bundle to an AlwaysData account.
#
# Usage:
#   bash deploy/alwaysdata/deploy.sh <alwaysdata-account>
#
# Prerequisites:
#   - Free AlwaysData account exists with Node.js 22 (or 24/26)
#   - SSH key added in Remote access > SSH/SFTP > SSH keys (or password login)
#   - The Node.js site has already been created once in Web > Sites with:
#       node /home/<account>/savelink/alwaysdata-server.cjs
#
# The script uploads deploy/alwaysdata/dist/savelink-alwaysdata.tar.gz, moves
# the previous savelink/ bundle aside, extracts the new one, stops the old site
# process (AlwaysData restarts it on the next request) and leaves the database
# in /home/<account>/savelink-data untouched.
set -euo pipefail

ACCOUNT="${1:-}"
if [ -z "$ACCOUNT" ]; then
  echo "Usage: bash deploy/alwaysdata/deploy.sh <alwaysdata-account>" >&2
  exit 2
fi
if ! printf '%s' "$ACCOUNT" | grep -Eq '^[A-Za-z0-9_-]+$'; then
  echo "Account name contains unexpected characters: $ACCOUNT" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BUNDLE="$ROOT/deploy/alwaysdata/dist/savelink-alwaysdata.tar.gz"
if [ ! -f "$BUNDLE" ]; then
  echo "Bundle not found; building it now (npm run deploy:alwaysdata:bundle)..."
  (cd "$ROOT" && npm run deploy:alwaysdata:bundle)
fi

HOST="ssh-${ACCOUNT}.alwaysdata.net"
echo "Uploading $(basename "$BUNDLE") to ${ACCOUNT}@${HOST}:/home/${ACCOUNT}/ ..."
scp "$BUNDLE" "${ACCOUNT}@${HOST}:/home/${ACCOUNT}/savelink-alwaysdata.tar.gz"

echo "Extracting on AlwaysData and stopping the old process (if any)..."
ssh "${ACCOUNT}@${HOST}" "bash -s -- ${ACCOUNT}" <<'REMOTE'
set -euo pipefail
ACCOUNT="$1"
HOME_DIR="/home/${ACCOUNT}"
BUNDLE="${HOME_DIR}/savelink-alwaysdata.tar.gz"
APP="${HOME_DIR}/savelink"
DATA="${HOME_DIR}/savelink-data"

if [ -d "$APP" ]; then
  PREV="${HOME_DIR}/savelink.prev.$(date -u +%Y%m%dT%H%M%SZ)"
  mv "$APP" "$PREV"
  echo "Previous bundle moved to $PREV"
fi

tar -xzf "$BUNDLE" -C "$HOME_DIR"
mkdir -p "$DATA"
echo "Node.js: $(node -v) (ABI $(node -p 'process.versions.modules'))"
test -f "$APP/alwaysdata-server.cjs" || { echo "Bundle extraction failed" >&2; exit 1; }
echo "Bundle extracted to $APP"

# Stop the previous site process if it is still running. AlwaysData starts a
# fresh process from the new bundle on the next HTTP request.
pkill -f "${APP}/alwaysdata-server.cjs" 2>/dev/null || true
echo "Done. Open https://${ACCOUNT}.alwaysdata.net/api/health to start and verify the new build."
REMOTE
