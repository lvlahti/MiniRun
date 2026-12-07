#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$REPO_DIR/shared/.env"
SERVICE_NAME="minirun"

PORT="3005"
if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a && source "$ENV_FILE" && set +a
  PORT="${PORT:-3005}"
fi

echo "=== MiniRun Service Status ==="
sudo systemctl status "${SERVICE_NAME}" --no-pager -l || true
echo ""
echo "=== Active Release & Commit ==="
readlink -f "$REPO_DIR/current" 2>/dev/null || echo "Not installed"
git -C "$REPO_DIR" log -1 --oneline 2>/dev/null || true
echo ""
echo "=== Health Check (http://127.0.0.1:${PORT}/health) ==="
curl -fsS "http://127.0.0.1:${PORT}/health" || echo "Health endpoint unreachable"
echo ""
