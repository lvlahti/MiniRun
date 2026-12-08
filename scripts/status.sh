#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED_DIR="$REPO_DIR/shared"
DATA_DIR="$SHARED_DIR/data"
BACKUP_DIR="$SHARED_DIR/backups"
ENV_FILE="$SHARED_DIR/.env"
SERVICE_NAME="minirun"

PORT="$(grep -E '^PORT=' "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"\r' || true)"
PORT="${PORT:-3005}"

echo "=== MiniRun Service Status ==="
sudo systemctl status "${SERVICE_NAME}" --no-pager -l || true

echo ""
echo "=== Active Release Metadata ==="
ACTIVE_REL="$(readlink -f "$REPO_DIR/current" 2>/dev/null || echo "")"
if [[ -n "$ACTIVE_REL" ]]; then
  echo "  Symlink target: $ACTIVE_REL"
  if [[ -f "$ACTIVE_REL/release-meta.json" ]]; then
    cat "$ACTIVE_REL/release-meta.json"
  else
    echo "  (release-meta.json not found)"
  fi
else
  echo "  Not installed ($REPO_DIR/current missing)"
fi

echo ""
echo "=== Git Checkout Status ==="
git -C "$REPO_DIR" log -1 --oneline 2>/dev/null || true
if git -C "$REPO_DIR" rev-parse origin/main >/dev/null 2>&1; then
  LOCAL_SHA="$(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo "?")"
  REMOTE_SHA="$(git -C "$REPO_DIR" rev-parse --short origin/main 2>/dev/null || echo "?")"
  echo "  Local HEAD: ${LOCAL_SHA} | Last fetched origin/main: ${REMOTE_SHA}"
fi

echo ""
echo "=== SQLite Database & Latest Backup ==="
if [[ -f "$DATA_DIR/rouzrun.db" ]]; then
  ls -lh "$DATA_DIR/rouzrun.db"
else
  echo "  No database created yet at $DATA_DIR/rouzrun.db"
fi
LATEST_BK="$(ls -1t "$BACKUP_DIR"/*.db 2>/dev/null | head -n 1 || true)"
echo "  Latest backup: ${LATEST_BK:-None}"

echo ""
echo "=== Health Check (http://127.0.0.1:${PORT}/health) ==="
curl -fsS "http://127.0.0.1:${PORT}/health" || echo "Health endpoint unreachable"
echo ""
