#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="minirun"
echo "[MiniRun] Restarting ${SERVICE_NAME} service..."
sudo systemctl restart "${SERVICE_NAME}"
sudo systemctl status "${SERVICE_NAME}" --no-pager -l
