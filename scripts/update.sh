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

PREV_RELEASE="$(readlink -f "$CURRENT_LINK")"
ACTIVE_FULL=""
if [[ -f "$PREV_RELEASE/release-meta.json" ]]; then
  ACTIVE_FULL="$(node -e '
const fs = require("fs");
try {
  const meta = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  process.stdout.write(meta.fullCommit || "");
} catch {}
' "$PREV_RELEASE/release-meta.json")"
fi
OLD_COMMIT="${ACTIVE_FULL:0:7}"
if [[ -z "$OLD_COMMIT" ]]; then
  OLD_COMMIT="$(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
fi
info "Current active release: ${OLD_COMMIT} (${PREV_RELEASE})"

# 3. Fetch latest from origin/main and compare against the ACTIVE built release
info "Fetching latest changes from origin/main..."
git -C "$REPO_DIR" fetch origin main

LOCAL_FULL="$(git -C "$REPO_DIR" rev-parse HEAD)"
REMOTE_FULL="$(git -C "$REPO_DIR" rev-parse origin/main)"
NEW_COMMIT="$(git -C "$REPO_DIR" rev-parse --short origin/main)"

if [[ -n "$ACTIVE_FULL" && "$ACTIVE_FULL" == "$REMOTE_FULL" ]]; then
  if [[ "$LOCAL_FULL" != "$REMOTE_FULL" ]] && git -C "$REPO_DIR" merge-base --is-ancestor "$LOCAL_FULL" "$REMOTE_FULL"; then
    git -C "$REPO_DIR" merge --ff-only "$REMOTE_FULL" >/dev/null
  fi
  ok "Active release is already up to date on main ($NEW_COMMIT). No restart needed."
  exit 0
fi

if ! git -C "$REPO_DIR" merge-base --is-ancestor "$LOCAL_FULL" "$REMOTE_FULL"; then
  err "Local branch has diverged from origin/main. Refusing destructive pull."
  exit 1
fi

if [[ "$LOCAL_FULL" == "$REMOTE_FULL" && "$ACTIVE_FULL" != "$REMOTE_FULL" ]]; then
  warn "Git HEAD is at $NEW_COMMIT, but active release is ${OLD_COMMIT}. Retrying build cleanly."
fi

# 4. Build and test origin/main in an isolated directory BEFORE pulling HEAD or touching live service
RELEASE_NAME="$(date +%Y%m%d_%H%M%S)_${NEW_COMMIT}"
NEW_RELEASE="$RELEASES_DIR/$RELEASE_NAME"
mkdir -p "$NEW_RELEASE"

cleanup_failed_release() {
  rm -rf "$NEW_RELEASE"
}

info "Staging release $RELEASE_NAME from origin/main ($NEW_COMMIT)..."
git -C "$REPO_DIR" archive "$REMOTE_FULL" | tar -x -C "$NEW_RELEASE"

info "Installing dev+prod dependencies, running typecheck, build & tests (live service unaffected)..."
if ! (
  cd "$NEW_RELEASE"
  if [[ -f package-lock.json ]]; then
    NODE_ENV=development npm ci --include=dev
  else
    NODE_ENV=development npm install --include=dev
  fi
  npm run typecheck
  npm run build
  npm test
); then
  err "Build or tests failed for $NEW_COMMIT. Production service and local git HEAD were NOT touched."
  cleanup_failed_release
  exit 1
fi

BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
node -e '
const fs = require("fs");
const [outFile, fullCommit, shortCommit, releaseId, builtAt] = process.argv.slice(1);
fs.writeFileSync(outFile, JSON.stringify({
  fullCommit,
  shortCommit,
  releaseId,
  builtAt,
  buildStatus: "built",
  activatedAt: ""
}, null, 2) + "\n");
' "$NEW_RELEASE/release-meta.json" "$REMOTE_FULL" "$NEW_COMMIT" "$RELEASE_NAME" "$BUILT_AT"

ok "New release $RELEASE_NAME built and passed all checks!"

# 5. Safe online SQLite backup via node:sqlite VACUUM INTO + integrity_check
mkdir -p "$BACKUP_DIR"
DB_PATH="$(grep -E '^DATA_DIR=' "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"\r' || true)"
DB_PATH="${DB_PATH:-$DATA_DIR}/rouzrun.db"
if [[ -f "$DB_PATH" ]]; then
  BACKUP_FILE="$BACKUP_DIR/rouzrun_$(date +%Y%m%d_%H%M%S)_pre_${NEW_COMMIT}.db"
  node "$NEW_RELEASE/scripts/backup-db.mjs" "$DB_PATH" "$BACKUP_FILE"
  ok "Database backed up & verified at $BACKUP_FILE"
fi

# 6. Align least-privilege ownership & group access
SERVICE_USER="$(stat -c '%U' "$DATA_DIR" 2>/dev/null || echo "minirun")"
if id "$SERVICE_USER" >/dev/null 2>&1; then
  sudo chown -R "$SERVICE_USER:$SERVICE_USER" "$NEW_RELEASE"
  sudo chmod -R g+rX "$NEW_RELEASE"
fi

PORT="$(grep -E '^PORT=' "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"\r' || true)"
PORT="${PORT:-3005}"

warn "Restarting ${SERVICE_NAME} service may briefly interrupt active multiplayer matches."
info "Switching active release symlink -> $NEW_RELEASE"
ln -sfn "$NEW_RELEASE" "$CURRENT_LINK"
if id "$SERVICE_USER" >/dev/null 2>&1; then
  sudo chown -h "$SERVICE_USER:$SERVICE_USER" "$CURRENT_LINK" || true
fi

sudo systemctl restart "$SERVICE_NAME"

# 7. Verify production health check; auto-rollback on failure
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
  if id "$SERVICE_USER" >/dev/null 2>&1; then
    sudo chown -h "$SERVICE_USER:$SERVICE_USER" "$CURRENT_LINK" || true
  fi
  sudo systemctl restart "$SERVICE_NAME"
  sleep 2
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    warn "Automatic rollback succeeded; previous release ($OLD_COMMIT) is healthy."
  else
    err "Rollback health check also failed! Inspect logs with: bash scripts/logs.sh"
  fi
  exit 1
fi

ACTIVATED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
node -e '
const fs = require("fs");
const [metaFile, activatedAt] = process.argv.slice(1);
const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
meta.buildStatus = "active";
meta.activatedAt = activatedAt;
fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n");
' "$NEW_RELEASE/release-meta.json" "$ACTIVATED_AT"

# Fast-forward git HEAD ONLY after the new release is live & verified
if [[ "$LOCAL_FULL" != "$REMOTE_FULL" ]]; then
  git -C "$REPO_DIR" merge --ff-only "$REMOTE_FULL"
fi

echo "$NEW_RELEASE" >> "$HISTORY_FILE"

# Prune old releases beyond last 5 (never touches shared/, active, or previous release)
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
