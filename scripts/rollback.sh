#!/usr/bin/env bash
set -euo pipefail

# MiniRun (RouzRun) - Safe Release Rollback Script
# Usage: bash scripts/rollback.sh [optional_release_name]

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED_DIR="$REPO_DIR/shared"
DATA_DIR="$SHARED_DIR/data"
BACKUP_DIR="$SHARED_DIR/backups"
RELEASES_DIR="$REPO_DIR/releases"
CURRENT_LINK="$REPO_DIR/current"
ENV_FILE="$SHARED_DIR/.env"
HISTORY_FILE="$SHARED_DIR/release_history.log"
SERVICE_NAME="minirun"

info() { echo -e "\033[1;36m[MiniRun Rollback]\033[0m $*"; }
ok()   { echo -e "\033[1;32m[OK]\033[0m $*"; }
warn() { echo -e "\033[1;33m[WARN]\033[0m $*"; }
err()  { echo -e "\033[1;31m[ERROR]\033[0m $*" >&2; }

if [[ ! -L "$CURRENT_LINK" ]]; then
  err "No active release symlink found at $CURRENT_LINK."
  exit 1
fi

CURRENT_REL="$(readlink -f "$CURRENT_LINK")"
TARGET_REL=""

if [[ $# -ge 1 ]]; then
  CANDIDATE="$RELEASES_DIR/$1"
  if [[ ! -d "$CANDIDATE" ]]; then
    err "Release not found: $CANDIDATE"
    exit 1
  fi
  TARGET_REL="$CANDIDATE"
else
  if [[ -f "$HISTORY_FILE" ]]; then
    while IFS= read -r line; do
      if [[ -n "$line" && "$line" != "$CURRENT_REL" && -d "$line" ]]; then
        TARGET_REL="$line"
        break
      fi
    done < <(tac "$HISTORY_FILE")
  fi
  if [[ -z "$TARGET_REL" || ! -d "$TARGET_REL" ]]; then
    TARGET_REL="$(ls -1dt "$RELEASES_DIR"/* 2>/dev/null | awk -v cur="$CURRENT_REL" '$0 != cur {print; exit}')"
  fi
fi

if [[ -z "$TARGET_REL" || ! -d "$TARGET_REL" ]]; then
  err "No previous working release available to roll back to."
  exit 1
fi

warn "Rolling back code from:"
echo "  Current: $CURRENT_REL"
echo "  Target:  $TARGET_REL"
warn "Persistent database in $DATA_DIR is preserved (newer player data will NOT be overwritten)."

if [[ -d "$BACKUP_DIR" ]]; then
  LATEST_BK="$(ls -1t "$BACKUP_DIR"/*.db 2>/dev/null | head -n 1 || true)"
  if [[ -n "$LATEST_BK" ]]; then
    info "Latest pre-update DB backup available: $LATEST_BK"
  fi
fi

SERVICE_USER="$(stat -c '%U' "$DATA_DIR" 2>/dev/null || echo "minirun")"
ln -sfn "$TARGET_REL" "$CURRENT_LINK"
if id "$SERVICE_USER" >/dev/null 2>&1; then
  sudo chown -h "$SERVICE_USER:$SERVICE_USER" "$CURRENT_LINK" || true
fi
sudo systemctl restart "$SERVICE_NAME"

PORT="$(grep -E '^PORT=' "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"\r' || true)"
PORT="${PORT:-3005}"

HEALTH_OK=0
for _ in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  err "Rollback service restarted, but health check failed. Check: bash scripts/logs.sh"
  exit 1
fi

if [[ -f "$TARGET_REL/release-meta.json" ]]; then
  node -e '
const fs = require("fs");
const [metaFile, activatedAt] = process.argv.slice(1);
try {
  const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
  meta.buildStatus = "active";
  meta.activatedAt = activatedAt;
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n");
} catch {}
' "$TARGET_REL/release-meta.json" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" || true
fi

echo "$TARGET_REL" >> "$HISTORY_FILE"
ok "Rollback completed! Active release is now $TARGET_REL"
