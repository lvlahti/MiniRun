#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="minirun"
echo "[MiniRun] Starting ${SERVICE_NAME} service..."
sudo systemctl start "${SERVICE_NAME}"
sudo systemctl status "${SERVICE_NAME}" --no-pager -l
