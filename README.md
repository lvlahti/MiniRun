# MiniRun (RouzRun) — 3D Multiplayer Trap Racing Game

**BUILD. DRIVE. SABOTAGE. SURVIVE. WIN.**

MiniRun (in-game title **RouzRun**) is a browser-based 3D multiplayer cartoon trap-racing party game built with **TypeScript**, **Three.js**, **Node.js**, **Express**, **Socket.IO**, and **SQLite (`node:sqlite`)**.

---

## Quick Start (Ubuntu Production)

```bash
git clone https://github.com/lvlahti/MiniRun.git
cd MiniRun
bash scripts/install.sh
```

Future updates from GitHub:

```bash
cd MiniRun
bash scripts/update.sh
```

---

## Project Overview

- **Party Draft & 6-Phase Party Loop:** Shared **3×3 Competitive / Turn-Based Draft** (4 Traps + 4 Helpful Gadgets + 1 Universal Eraser) → Course Building → `3 - 2 - 1 - GO!` Countdown → Racing → Round Results → Next Round (plus Free Build, Classic Trap Race, Classic Race, Extreme Deathrun, Time Trial, and Unlimited Sandbox Practice).
- **9 Suspended Floating Arenas:** All 9 official maps float above a bottomless void with smooth Catmull-Rom spline curves, banked corners, moving platforms, tunnels, bounce pads, low-gravity zones, and conveyor strips:
  - **Small (3):** Sky Playground (`sky_islands`), Mini Town (`mini_town`), Candy Rush (`candy_chaos`)
  - **Medium (3):** Pirate Bay (`pirate_bay`), Frosty Peaks (`frosty_peaks`), Crazy Factory (`lava_factory`)
  - **Large (3):** Neon Highway (`neon_highway`), Toy Room Adventure (`toy_room`), Cosmic Chaos (`cosmic_chaos`)
- **40 Traps + 40 Helpful Gadgets + Universal Eraser (81 Items):** Server-authoritative placement & fairness validator, animated 3D preview modal (`👁 Preview`), and Universal Eraser capable of deleting both your own and opponent traps/gadgets.
- **Host Speed & Survival Controls:** Host-configurable Maximum Speed (`30–180 km/h`, default `80 km/h`, presets `50 / 80 / 120 / 160`), Boosted Speed cap, Per-Round Respawn Limit (`0–10`, default `3`, presets `0 / 1 / 3 / 10`), Elimination → 4-mode Spectator Cam (`Follow`, `Free Cam`, `Cinematic`, `Overhead`), Saved Room Presets, Causal Death/Fall Attribution, Cinematic Void Falls, and Mouse-Wheel Chase Camera Zoom.
- **Real Online Multiplayer (2–16 Players):** Authoritative 60 Hz server simulation, 20 Hz snapshots, client-side prediction & reconciliation, invite codes, shareable `?join=CODE` links, map voting, chat, and optional `[BOT]` AI drivers.

---

## System Requirements

- **Node.js >= 22.5** (Node.js **24 LTS** recommended — uses built-in `node:sqlite`)
- **npm >= 10**
- **Git**, **curl**, **tar**
- **Ubuntu 22.04 / 24.04 LTS** with `systemd` and `nginx` (for production hosting)

---

## Local Windows Development

```powershell
npm.cmd install
npm.cmd run dev
```

- Client dev server: `http://localhost:5173` (proxies `/api`, `/health`, and `/socket.io` to `http://127.0.0.1:3005`)
- Game server: `http://localhost:3005`

Production build & test on Windows:

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
```

---

## GitHub Authentication (For Pushing / Private Pulls)

On Ubuntu or Windows, use GitHub CLI (`gh auth login`) or SSH keys (`ssh-keygen -t ed25519`):

```bash
# HTTPS with GitHub CLI
gh auth login
gh auth status

# Or SSH
git remote set-url origin git@github.com:lvlahti/MiniRun.git
```

For public repositories (`https://github.com/lvlahti/MiniRun.git`), cloning and updating on Ubuntu work over HTTPS without storing credentials.

---

## Ubuntu Production Installation

1. Install Node.js 24 LTS if not already installed:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt update && sudo apt install -y nodejs git curl tar
```

2. Clone and run the installer:

```bash
cd /opt
sudo git clone https://github.com/lvlahti/MiniRun.git
sudo chown -R "$USER:$USER" /opt/MiniRun
cd /opt/MiniRun
bash scripts/install.sh
```

What `install.sh` does:
- Verifies Node.js >= 22.5, npm, git, curl, and systemd.
- Creates a dedicated non-root `minirun` system user.
- Creates `shared/.env` (from `.env.example`, never overwriting an existing `.env`), `shared/data/`, and `shared/backups/` outside replaceable release directories.
- Installs dependencies with `npm ci` and builds `@rouzrun/shared`, `@rouzrun/server`, and `@rouzrun/client`.
- Installs and enables `/etc/systemd/system/minirun.service` (auto-starts on reboot, stays running after SSH disconnect).
- Starts the service and verifies `http://127.0.0.1:3005/health`.

---

## Updating Production Safely

```bash
cd /opt/MiniRun
bash scripts/update.sh
```

`update.sh` performs a safe zero-waste release swap:
1. Acquires a concurrency lock (`flock`) and verifies a clean Git working tree.
2. Fetches `origin/main` and exits cleanly if already up to date.
3. Fast-forward pulls `main` and builds + tests the new version in an isolated `releases/<timestamp>_<sha>` folder while the live server continues running.
4. Backs up `shared/data/rouzrun.db` into `shared/backups/`.
5. Warns about active matches, flips the `current` symlink, restarts **only** `minirun`, and checks `/health`.
6. Automatically rolls back to the previous release if `/health` fails.

---

## Rolling Back a Release

```bash
cd /opt/MiniRun
bash scripts/rollback.sh
# Or target a specific release directory name under releases/:
bash scripts/rollback.sh 20261207_221500_abc1234
```

`rollback.sh` restores the previous code release while **preserving `shared/data/`** so newer player progress is never silently overwritten.

---

## Service Management Commands

```bash
bash scripts/start.sh     # Start minirun service
bash scripts/stop.sh      # Stop minirun service
bash scripts/restart.sh   # Restart minirun service
bash scripts/status.sh    # Show systemd status, active commit, and /health output
bash scripts/logs.sh      # Tail live journalctl logs
```

---

## Nginx Reverse Proxy & WebSockets (`run.rouzgame.ir`)

Copy [deploy/nginx.conf.example](deploy/nginx.conf.example) to `/etc/nginx/sites-available/run.rouzgame.ir`, enable HTTPS certificates (e.g., via Certbot), symlink to `sites-enabled`, and reload Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name run.rouzgame.ir;

    # ... SSL certificate directives ...

    location / {
        proxy_pass http://127.0.0.1:3005;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/run.rouzgame.ir /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### Deploying Under Another Domain or Subpath

- **Different domain:** Update `server_name` in Nginx and `CORS_ORIGIN=https://your-domain.com` in `shared/.env`, then `bash scripts/restart.sh`.
- **Subpath (e.g., `/minirun`):** Set `BASE_PATH=/minirun` in `shared/.env`, rebuild client with `VITE_BASE_PATH=/minirun/`, and proxy `location /minirun/` to `http://127.0.0.1:3005/minirun/` with the same WebSocket `Upgrade`/`Connection` headers.

---

## Environment Variables (`shared/.env`)

| Variable | Default (Prod) | Description |
| --- | --- | --- |
| `NODE_ENV` | `production` | Enables production host default (`127.0.0.1`) |
| `PORT` | `3005` | Internal HTTP & WebSocket port |
| `HOST` | `127.0.0.1` | Bind address (`127.0.0.1` behind Nginx) |
| `CORS_ORIGIN` | `*` | Allowed origin(s), comma-separated (e.g. `https://run.rouzgame.ir`) |
| `BASE_PATH` | `/` | Mount path (change to `/minirun` for subpath hosting) |
| `DATA_DIR` | `./data` | Persistent SQLite directory (`shared/data` in production) |
| `ADMIN_TOKEN` | generated | Secret header `x-admin-token` for `/api/admin/*` |

---

## Database Backup & Recovery

`update.sh` automatically backs up `shared/data/rouzrun.db` into `shared/backups/` before each update. Manual backup & restore:

```bash
# Manual backup
cp /opt/MiniRun/shared/data/rouzrun.db /opt/MiniRun/shared/backups/manual_$(date +%F).db

# Manual restore (stop service first)
bash scripts/stop.sh
cp /opt/MiniRun/shared/backups/<backup-file>.db /opt/MiniRun/shared/data/rouzrun.db
bash scripts/start.sh
```

---

## Multiplayer Testing

1. Open `https://run.rouzgame.ir` (or `http://localhost:3005` locally) in two separate browser windows or incognito sessions.
2. In Window 1, click **Quick Match** or **Create Room** and copy the 6-character invite code (or invite URL `?join=CODE`).
3. In Window 2, enter the invite code (or open the invite link) to join the same lobby.
4. Click **Start Match**, place traps in the 30s Trap Builder, click **Ready**, and race together!

---

## Game Controls

### Driving & Camera
- **W / Up Arrow:** Accelerate
- **S / Down Arrow:** Brake / Reverse
- **A / D or Left / Right Arrow:** Steer
- **Space:** Jump (or Skip Cinematic Fall)
- **Left Ctrl:** Handbrake / Drift (charges Nitro!)
- **Left Shift:** Nitro Boost
- **E:** Use Mystery Power-Up
- **R:** Reset Vehicle to Checkpoint (uses 1 respawn in timed matches)
- **C:** Cycle Camera (`chase`, `close`, `wide`, `cinematic`)
- **Mouse Wheel:** Smoothly zoom Chase Camera distance in/out (persisted)
- **H:** Horn
- **Tab:** Scoreboard Overlay
- **F3:** Toggle Developer Physics Debug & Telemetry Overlay
- **Esc:** Pause Menu

### Spectator Mode (When Eliminated or Joining as Spectator)
- **Modes:** `Follow`, `Free Cam`, `Cinematic`, `Overhead`
- **Free Cam Flight:** `WASD` + `Space` (Up) + `Ctrl/C` (Down) + `Shift` (Fast) + Left/Right Drag Look

### Trap, Gadget & Eraser Building
- **Left Click:** Place selected Trap/Gadget or Erase hovered item with the Universal Eraser
- **Right Drag:** Orbit Camera
- **Mouse Wheel:** Zoom
- **WASD / Arrows / Middle Drag:** Pan Camera
- **Q / E:** Rotate Trap / Gadget
- **Delete:** Remove Selected Owned Trap / Gadget
- **Ctrl+Z / Ctrl+Y:** Undo / Redo

---

## Troubleshooting

- **Service won't start:** Check `bash scripts/logs.sh` and verify Node.js >= 22.5 (`node -v`).
- **WebSockets disconnect behind Nginx:** Ensure `proxy_http_version 1.1`, `Upgrade`, `Connection "upgrade"`, and `proxy_read_timeout 86400s` are present in your Nginx `location` block.
- **Health endpoint check:** `curl -i http://127.0.0.1:3005/health` should return `200 OK` with `{"ok":true,"service":"minirun",...}`.
