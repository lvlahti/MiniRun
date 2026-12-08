#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="minirun"
LINES="${1:-100}"
echo "[MiniRun] Showing last ${LINES} log lines (Ctrl+C to exit follow mode)..."
sudo journalctl -u "${SERVICE_NAME}" -n "${LINES}" -f
