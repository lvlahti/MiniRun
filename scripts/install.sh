#!/usr/bin/env bash
set -euo pipefail

# MiniRun (RouzRun) - Ubuntu Production Installation Script
# Usage: bash scripts/install.sh

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED_DIR="$REPO_DIR/shared"
DATA_DIR="$SHARED_DIR/data"
BACKUP_DIR="$SHARED_DIR/backups"
RELEASES_DIR="$REPO_DIR/releases"
CURRENT_LINK="$REPO_DIR/current"
ENV_FILE="$SHARED_DIR/.env"
HISTORY_FILE="$SHARED_DIR/release_history.log"
SERVICE_NAME="minirun"

info() { echo -e "\033[1;36m[MiniRun]\033[0m $*"; }
ok()   { echo -e "\033[1;32m[OK]\033[0m $*"; }
warn() { echo -e "\033[1;33m[WARN]\033[0m $*"; }
err()  { echo -e "\033[1;31m[ERROR]\033[0m $*" >&2; }

if [[ "$(uname -s)" != "Linux" ]]; then
  err "This installer is intended for Ubuntu/Linux servers."
  exit 1
fi

info "Checking prerequisites..."
for cmd in git curl tar systemctl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    err "Missing required tool: $cmd"
    echo "Install prerequisites on Ubuntu with: sudo apt update && sudo apt install -y git curl ca-certificates tar"
    exit 1
  fi
done

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  err "Node.js and npm are required (Node.js >= 22.5 for built-in node:sqlite)."
  echo "Install Node.js 24 LTS on Ubuntu:"
  echo "  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -"
  echo "  sudo apt install -y nodejs"
  exit 1
fi

NODE_VER_RAW="$(node -v | sed 's/^v//')"
NODE_MAJOR="${NODE_VER_RAW%%.*}"
NODE_MINOR="$(echo "$NODE_VER_RAW" | cut -d. -f2)"
if (( NODE_MAJOR < 22 || (NODE_MAJOR == 22 && NODE_MINOR < 5) )); then
  err "Node.js v${NODE_VER_RAW} is too old. MiniRun requires Node.js >= 22.5 (Node 24 LTS recommended)."
  exit 1
fi
ok "Node.js v${NODE_VER_RAW} and npm $(npm -v) detected."

# Determine dedicated non-root service account
SERVICE_USER="${MINIRUN_USER:-minirun}"
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  if command -v useradd >/dev/null 2>&1; then
    info "Creating dedicated non-root system user '$SERVICE_USER'..."
    sudo useradd --system --shell /usr/sbin/nologin --home-dir "$REPO_DIR" "$SERVICE_USER"
  else
    SERVICE_USER="$(whoami)"
    warn "Could not create system user; using current non-root user '$SERVICE_USER'."
  fi
fi

# Create persistent directories outside replaceable release directories
info "Preparing persistent directories in $SHARED_DIR ..."
mkdir -p "$DATA_DIR" "$BACKUP_DIR" "$RELEASES_DIR"
touch "$HISTORY_FILE"

if [[ ! -f "$ENV_FILE" ]]; then
  info "Creating $ENV_FILE from .env.example ..."
  ADMIN_SECRET="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 || echo "change-this-admin-token")"
  sed \
    -e "s|^DATA_DIR=.*|DATA_DIR=${DATA_DIR}|" \
    -e "s|^ADMIN_TOKEN=.*|ADMIN_TOKEN=${ADMIN_SECRET}|" \
    "$REPO_DIR/.env.example" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  ok "Created $ENV_FILE (existing configs will never be overwritten)."
else
  ok "Preserving existing $ENV_FILE."
fi

# Read PORT from .env
# shellcheck disable=SC1090
set -a && source "$ENV_FILE" && set +a
PORT="${PORT:-3005}"

# Build initial release in releases/
COMMIT_SHA="$(git -C "$REPO_DIR" rev-parse --short HEAD 2>/dev/null || echo "initial")"
RELEASE_NAME="$(date +%Y%m%d_%H%M%S)_${COMMIT_SHA}"
RELEASE_PATH="$RELEASES_DIR/$RELEASE_NAME"

info "Preparing release $RELEASE_NAME ..."
mkdir -p "$RELEASE_PATH"
if git -C "$REPO_DIR" rev-parse HEAD >/dev/null 2>&1; then
  git -C "$REPO_DIR" archive HEAD | tar -x -C "$RELEASE_PATH"
else
  cp -a "$REPO_DIR/package.json" "$REPO_DIR/tsconfig.base.json" "$REPO_DIR/packages" "$RELEASE_PATH/"
  [[ -f "$REPO_DIR/package-lock.json" ]] && cp -a "$REPO_DIR/package-lock.json" "$RELEASE_PATH/"
fi

pushd "$RELEASE_PATH" >/dev/null
if [[ -f package-lock.json ]]; then
  info "Installing production & workspace dependencies with npm ci..."
  npm ci
else
  info "Installing dependencies with npm install..."
  npm install
fi

info "Building frontend and backend..."
npm run build
popd >/dev/null

ln -sfn "$RELEASE_PATH" "$CURRENT_LINK"
echo "$RELEASE_PATH" >> "$HISTORY_FILE"

info "Setting ownership for $SERVICE_USER ..."
sudo chown -R "$SERVICE_USER:$SERVICE_USER" "$SHARED_DIR" "$RELEASES_DIR"
sudo chown -h "$SERVICE_USER:$SERVICE_USER" "$CURRENT_LINK" || true
chmod +x "$REPO_DIR"/scripts/*.sh

NODE_BIN="$(command -v node)"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"

info "Installing systemd service at $SERVICE_FILE ..."
sudo tee "$SERVICE_FILE" >/dev/null <<EOF
[Unit]
Description=MiniRun (RouzRun) 3D Multiplayer Trap Racing Server
After=network.target

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_USER}
WorkingDirectory=${CURRENT_LINK}/packages/server
EnvironmentFile=${ENV_FILE}
ExecStart=${NODE_BIN} dist/index.js
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${SERVICE_NAME}
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

info "Enabling and starting ${SERVICE_NAME} service..."
sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}"
sudo systemctl restart "${SERVICE_NAME}"

info "Waiting for health check at http://127.0.0.1:${PORT}/health ..."
HEALTH_OK=0
for _ in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  err "Health check failed! Recent logs:"
  sudo journalctl -u "${SERVICE_NAME}" -n 40 --no-pager || true
  exit 1
fi

echo ""
ok "MiniRun installed and running!"
echo "  Service:     ${SERVICE_NAME} (enabled on boot)"
echo "  Health URL:  http://127.0.0.1:${PORT}/health"
echo "  Env File:    ${ENV_FILE}"
echo "  Data Dir:    ${DATA_DIR}"
echo "  Active Rel:  ${RELEASE_PATH}"
echo ""
echo "Next steps:"
echo "  1. Review ${ENV_FILE} (set CORS_ORIGIN=https://run.rouzgame.ir if needed)."
echo "  2. Configure Nginx using deploy/nginx.conf.example for run.rouzgame.ir, then: sudo nginx -t && sudo systemctl reload nginx"
echo "  3. Manage service: bash scripts/status.sh | bash scripts/logs.sh | bash scripts/update.sh"
