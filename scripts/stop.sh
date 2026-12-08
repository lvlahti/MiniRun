#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="minirun"
echo "[MiniRun] Stopping ${SERVICE_NAME} service..."
sudo systemctl stop "${SERVICE_NAME}"
echo "[MiniRun] ${SERVICE_NAME} stopped."
