#!/usr/bin/env bash
set -euo pipefail

# MiniRun (RouzRun) - Zero-Downtime Build + Safe Atomic Update Script
# Usage: bash scripts/update.sh

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED_DIR="$REPO_DIR/shared"
DATA_DIR="$SHARED_DIR/data"
BACKUP_DIR="$SHARED_DIR/backups"
RELEASES_DIR="$REPO_DIR/releases"
CURRENT_LINK="$REPO_DIR/current"
ENV_FILE="$SHARED_DIR/.env"
HISTORY_FILE="$SHARED_DIR/release_history.log"
LOCK_FILE="/tmp/minirun-update.lock"
SERVICE_NAME="minirun"

info() { echo -e "\033[1;36m[MiniRun Update]\033[0m $*"; }
ok()   { echo -e "\033[1;32m[OK]\033[0m $*"; }
warn() { echo -e "\033[1;33m[WARN]\033[0m $*"; }
err()  { echo -e "\033[1;31m[ERROR]\033[0m $*" >&2; }

# 1. Concurrency lock
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  err "Another MiniRun update is already in progress."
  exit 1
fi

if [[ ! -d "$SHARED_DIR" || ! -L "$CURRENT_LINK" ]]; then
  err "MiniRun does not appear to be installed yet. Run: bash scripts/install.sh"
  exit 1
fi

# 2. Refuse unsafe overwrites if local repo has uncommitted edits
if [[ -n "$(git -C "$REPO_DIR" status --porcelain)" ]]; then
  err "Unexpected uncommitted local Git changes detected in $REPO_DIR."
  git -C "$REPO_DIR" status --short
  err "Refusing to overwrite local changes. Commit, stash, or clean them first."
  exit 1
fi

OLD_COMMIT="$(git -C "$REPO_DIR" rev-parse --short HEAD)"
PREV_RELEASE="$(readlink -f "$CURRENT_LINK")"
info "Current installed commit: $OLD_COMMIT ($PREV_RELEASE)"

# 3. Fetch latest from origin/main and check if update exists
info "Fetching latest changes from origin/main..."
git -C "$REPO_DIR" fetch origin main

LOCAL_FULL="$(git -C "$REPO_DIR" rev-parse HEAD)"
REMOTE_FULL="$(git -C "$REPO_DIR" rev-parse origin/main)"

if [[ "$LOCAL_FULL" == "$REMOTE_FULL" ]]; then
  ok "Already up to date on main ($OLD_COMMIT). No restart needed."
  exit 0
fi

# Ensure fast-forward is possible
if ! git -C "$REPO_DIR" merge-base --is-ancestor HEAD origin/main; then
  err "Local branch has diverged from origin/main. Refusing destructive pull."
  exit 1
fi

info "Downloading approved changes from main..."
git -C "$REPO_DIR" pull --ff-only origin main
NEW_COMMIT="$(git -C "$REPO_DIR" rev-parse --short HEAD)"
info "New commit ready to build: $NEW_COMMIT"

# 4. Build and test new release in an isolated directory while current service stays live
RELEASE_NAME="$(date +%Y%m%d_%H%M%S)_${NEW_COMMIT}"
NEW_RELEASE="$RELEASES_DIR/$RELEASE_NAME"
mkdir -p "$NEW_RELEASE"

cleanup_failed_release() {
  rm -rf "$NEW_RELEASE"
}

git -C "$REPO_DIR" archive HEAD | tar -x -C "$NEW_RELEASE"

info "Installing dependencies & building new release $RELEASE_NAME (live service unaffected)..."
if ! (
  cd "$NEW_RELEASE"
  if [[ -f package-lock.json ]]; then
    npm ci
  else
    npm install
  fi
  npm run typecheck
  npm run build
  npm test
); then
  err "Build or tests failed for $NEW_COMMIT. Production service was NOT touched."
  cleanup_failed_release
  exit 1
fi
ok "New release $RELEASE_NAME built and passed all tests!"

# 5. Backup persistent SQLite database before switching
mkdir -p "$BACKUP_DIR"
if [[ -f "$DATA_DIR/rouzrun.db" ]]; then
  BACKUP_FILE="$BACKUP_DIR/rouzrun_$(date +%Y%m%d_%H%M%S)_pre_${NEW_COMMIT}.db"
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$DATA_DIR/rouzrun.db" ".backup '$BACKUP_FILE'"
  else
    cp -a "$DATA_DIR/rouzrun.db" "$BACKUP_FILE"
  fi
  ok "Database backed up to $BACKUP_FILE"
fi

# Keep permissions aligned with service user
SERVICE_USER="$(stat -c '%U' "$DATA_DIR" 2>/dev/null || echo "minirun")"
if id "$SERVICE_USER" >/dev/null 2>&1; then
  sudo chown -R "$SERVICE_USER:$SERVICE_USER" "$NEW_RELEASE"
fi
chmod +x "$REPO_DIR"/scripts/*.sh

# Load PORT for health check
# shellcheck disable=SC1090
set -a && source "$ENV_FILE" && set +a
PORT="${PORT:-3005}"

warn "Restarting ${SERVICE_NAME} service may briefly interrupt active multiplayer matches."
info "Switching active release symlink -> $NEW_RELEASE"
ln -sfn "$NEW_RELEASE" "$CURRENT_LINK"
if id "$SERVICE_USER" >/dev/null 2>&1; then
  sudo chown -h "$SERVICE_USER:$SERVICE_USER" "$CURRENT_LINK" || true
fi

sudo systemctl restart "$SERVICE_NAME"

# 6. Verify production health check; auto-rollback on failure
info "Verifying health at http://127.0.0.1:${PORT}/health ..."
HEALTH_OK=0
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  err "Health check FAILED on $NEW_COMMIT! Rolling back automatically to $PREV_RELEASE ..."
  ln -sfn "$PREV_RELEASE" "$CURRENT_LINK"
  sudo systemctl restart "$SERVICE_NAME"
  sleep 2
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    warn "Automatic rollback succeeded; previous release ($OLD_COMMIT) is healthy."
  else
    err "Rollback health check also failed! Inspect logs with: bash scripts/logs.sh"
  fi
  exit 1
fi

echo "$NEW_RELEASE" >> "$HISTORY_FILE"

# Prune old releases beyond last 5 (never touches shared/ or backups/)
mapfile -t OLD_RELS < <(ls -1dt "$RELEASES_DIR"/* 2>/dev/null | tail -n +6 || true)
for r in "${OLD_RELS[@]}"; do
  if [[ "$r" != "$NEW_RELEASE" && "$r" != "$PREV_RELEASE" ]]; then
    rm -rf "$r"
  fi
done

echo ""
ok "MiniRun updated successfully!"
echo "  Previous commit: $OLD_COMMIT"
echo "  New commit:      $NEW_COMMIT"
echo "  Active release:  $NEW_RELEASE"
echo "  Health status:   OK (http://127.0.0.1:${PORT}/health)"
