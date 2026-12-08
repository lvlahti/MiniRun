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

- **Party Draft & Visual-Only 3×3 Cards:** Shared **3×3 Competitive / Turn-Based Draft** (4 Traps + 4 Helpful Gadgets + 1 Universal Eraser) rendered with live animated 3D thumbnail icons and localized floating hover/focus/touch tooltips (`👁 Preview` modal on click) → Course Building → `3 - 2 - 1 - GO!` Countdown → Racing → Round Results → Next Round (plus Free Build, Classic Trap Race, Classic Race, Extreme Deathrun, Time Trial, and Unlimited Sandbox Practice).
- **9 Redesigned Floating Arenas & Volumetric 3D Roads:** All 9 official maps float above a bottomless void with solid volumetric 3D road geometry (default `0.6m` slab thickness with underside & side walls), seamless internal curb/cap suppression across `y_split`, `y_merge`, `t_junction`, `cross`, and `roundabout` intersections (while keeping elevated overpasses cleanly separated), cutout holes, moving platforms, animated tilting bridges, bounce pads, low-gravity zones, and conveyor strips — every mandatory ramp jump is clearable at `50 km/h` and `80 km/h` without turbo:
  - **Small (3):** Sky Islands Circuit (`sky_islands`), Mini Town Crossroads (`mini_town`), Candy Rush Circuit (`candy_chaos`)
  - **Medium (3):** Pirate Bay Harbor (`pirate_bay`), Frosty Peaks Summit (`frosty_peaks`), Lava Factory Core (`lava_factory`)
  - **Large (3):** Neon Highway Grid (`neon_highway`), Toy Room Madness (`toy_room`), Cosmic Chaos Orbit (`cosmic_chaos`)
- **40 Traps (Exact 20 Deadly / 20 Disruption) + 40 Helpful Gadgets + Universal Eraser (81 Items):** Complete collision & visual remaster with multi-part hitboxes (harmless structural bases vs active lethal components), swept anti-tunneling checks, cartoon vehicle destruction + respawn flow, server-authoritative placement & unrestricted smooth `0–360°` item rotation (`R`/`E` + Shift/Alt speed modifiers + optional 15°/45° snap), animated 3D preview modal (`👁 Preview`), and Universal Eraser.
- **Floating Cartoon Nametags & Realistic Vehicle Lighting:** Clean floating overhead cartoon pill nametags showing ONLY each player's exact username (player-color border, bottom pointer triangle, EN LTR / FA RTL script shaping, camera-facing distance scaling/fade, crowd stagger, raycast obstacle occlusion, and 4 configurable Settings controls — replacing the former rear license plate system), alongside interactive headlights (`L`), brake/reverse lights, left/right turn signals (`Z`/`X`), hazard lights (`K`), automatic night/fog illumination, and rear-view camera (`V`).
- **7 Dynamic Weather Conditions & Per-Map Music/Ambience:** Sunny, Rainy, Snowy, Foggy, Sunset, Cloudy, and Night modes with pooled atmospheric particles, lighting/fog transitions, realistic rain/snow grip modifiers (preserving all mandatory jumps), an 8-channel audio mixer, dynamic phase/map music & ambience for all 9 arenas (`AUDIO_LICENSES.md`), and **Individual Map Records & Leaderboards** (`Official Time Trial` vs `Casual`, SQLite Migration #2 `map_records`, Guest session isolation; `Official Time Trial` requires default settings including `Power-up Pickups: OFF`).
- **Interactive 3D Multiplayer Lobby Showroom (2–16 Players):** Live 3D floating showroom staging every joined vehicle on illuminated ready pedestals with click-to-inspect orbit, camera zoom, weather updates, floating username nametags, and optional **Power-up Pickups** toggle (`OFF` by default — removing ambient track pickup squares unless explicitly enabled).
- **Configurable Relative Turbo & Survival Controls:** Independent host settings for **Maximum Speed** (`30–180 km/h`, default `80`), **Turbo Speed Bonus** (`0–100 km/h`, default `+20`), **Turbo Duration per Round** (`0–30 s`, default `3s`, non-stacking & non-refilling unless optional `turboRechargeEnabled` is turned on), **Per-Round Respawn Limit** (`0–10`, default `3`), Elimination → 4-mode Spectator Cam (`Follow`, `Free Cam`, `Cinematic`, `Overhead`), Saved Room Presets, Causal Death/Fall Attribution, Cinematic Void Falls, and Mouse-Wheel Chase Camera Zoom.
- **24 Balanced Cartoon Vehicles & Animated Cloth Flags:** 24 selectable cartoon vehicles across 4 categories with distinct per-vehicle procedural V8/sport/utility sound tuning, plus an integrated **Flag Studio (`256×128` PNG)** with realistic Verlet cloth fluttering on each roof/rear antenna mount.
- **Professional Drag-and-Drop 3D Map Editor (`schemaVersion: 2`):** Interactive visual asset library (10 categories with rendered geometric thumbnails), pointer drag-and-drop placement into the 3D viewport with green/yellow/red live preview, magnetic endpoint/junction snapping with hysteresis + `Alt` bypass, independent Grid/Angle snap, full 3D camera controls (Right-drag Orbit, Middle-drag Pan, Wheel Zoom, `WASD+Shift` Flight, `F` Focus, `Home` Frame, View Cube presets), direct 3D transform/resize/curve/bank/thickness handles, Connected Edit Modes (`Selected Only` / `Preserve Connected` / `Move Chain`), strict 3-state BFS validation (`Ready` / `Warnings` / `Invalid`), and **Test Drive** with **← Return to Editor** camera & state restoration. Unlocked server-side via `MAP_EDITOR_ACCESS_CODE`.
- **Full English & Persian (`fa`) Localization + Google Auth:** Complete bilingual EN/FA dictionaries with instant `LTR`/`RTL` layout switching, Google `Vazirmatn` font (plus optional self-hosted `IRANSANS_FONT_URL`), and optional **Google Identity Services** sign-in backed by SQLite migrations (`Guest` players stay ephemeral with zero DB persistence; signed-in drivers save stats, garage loadouts, flags, presets, and map records).
- **Real Online Multiplayer (2–16 Players):** Authoritative 60 Hz server simulation, 20 Hz snapshots, client-side prediction & reconciliation, invite codes, shareable `?join=CODE` links, map voting, chat, and optional `[BOT]` AI drivers.

---

## System Requirements

- **Node.js >= 22.5** (Node.js **24 LTS** recommended — uses built-in `node:sqlite`)
- **npm >= 10**
- **Git**, **curl**, **tar**
- **Ubuntu 22.04 / 24.04 LTS** with `systemd` and `nginx` (for production hosting)

---

## Local Windows Development

Quick batch helpers (runs client + server dev servers, tracks PIDs cleanly without killing unrelated Node processes):

```powershell
.\start-dev.bat
.\restart-dev.bat
.\stop-dev.bat
```

Or via npm directly:

```powershell
npm.cmd install
npm.cmd run dev
```

- Client dev server: `http://localhost:5173` (proxies `/api`, `/health`, `/assets/fonts`, and `/socket.io` to `http://127.0.0.1:3005`)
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
- Creates a dedicated non-root `minirun` system user with least-privilege group ownership (no unsafe world-writable `777` permissions).
- Creates `shared/.env` (from `.env.example`, never overwriting an existing `.env`), `shared/data/`, `shared/backups/`, and `shared/fonts/` outside replaceable release directories, symlinking `shared/.env` and `shared/data` into the active release.
- Installs dev + production dependencies (`NODE_ENV=development npm ci --include=dev`) and builds `@rouzrun/shared`, `@rouzrun/server`, and `@rouzrun/client`.
- Installs and enables `/etc/systemd/system/minirun.service` (auto-starts on reboot, stays running after SSH disconnect).
- Starts the service and verifies `http://127.0.0.1:3005/health`.

---

## Updating Production Safely

```bash
cd /opt/MiniRun
bash scripts/update.sh
```

`update.sh` performs an atomic release swap:
1. Acquires a concurrency lock (`flock`) and verifies a clean Git working tree without modifying tracked file permissions.
2. Fetches `origin/main` and exits cleanly if already up to date.
3. Archives the fetched target ref (`origin/main`) into an isolated `releases/<timestamp>_<sha>` folder while the live server continues running, installs deps, builds all workspaces, and runs `npm test` BEFORE flipping anything live (leaving `HEAD` untouched until verification succeeds).
4. Runs `node scripts/backup-db.mjs` (online SQLite `VACUUM INTO` + `PRAGMA integrity_check`) into `shared/backups/`.
5. Warns about active matches, atomically swaps the `current` symlink + records `shared/release-meta.json`, updates `HEAD` fast-forward, restarts **only** `minirun`, and checks `/health`.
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
| `SESSION_SECRET` | generated | HMAC secret for auth & editor session cookies |
| `MAP_EDITOR_ACCESS_CODE` | empty | Server-side secret access code required to unlock the 3D Map Editor |
| `MAP_EDITOR_ALLOWED_EMAILS` | empty | Optional comma-separated Google account emails permitted to unlock the editor |
| `GOOGLE_AUTH_ENABLED` | `false` | Enable Google Identity Services sign-in (`true` on HTTPS domains; keep `false` for IP-only HTTP) |
| `GOOGLE_CLIENT_ID` | empty | Google OAuth 2.0 Web Client ID (when `GOOGLE_AUTH_ENABLED=true`) |
| `GOOGLE_CLIENT_SECRET` | empty | Optional OAuth client secret |
| `PUBLIC_BASE_URL` | empty | Public site origin (e.g. `https://run.rouzgame.ir`) |
| `IRANSANS_FONT_URL` | empty | Optional URL path (e.g. `/assets/fonts/iransans.woff2`) overriding default Persian `Vazirmatn` font |

### Configuring Optional Features on Ubuntu

- **Protected 3D Map Editor:** Edit `/opt/MiniRun/shared/.env` and set `MAP_EDITOR_ACCESS_CODE=<your-secret-code>`, then run `bash scripts/restart.sh`. Saved maps remain publicly playable for everyone while editor creation/editing stays protected.
- **Self-Hosted IRANSans Font:** Because IRANSans is commercially licensed, the repository ships Google **Vazirmatn** by default. To use your own licensed font file, copy it to `/opt/MiniRun/shared/fonts/iransans.woff2`, set `IRANSANS_FONT_URL=/assets/fonts/iransans.woff2` in `shared/.env`, and restart.
- **Google Authentication (HTTPS Domains vs IP-Only HTTP):** Keep `GOOGLE_AUTH_ENABLED=false` for plain HTTP IP testing (Guest mode works seamlessly without writing anything to SQLite/leaderboards). On an HTTPS domain (e.g. `https://run.rouzgame.ir`), create a Google Web OAuth Client ID with authorized JS origin `https://run.rouzgame.ir`, set `GOOGLE_AUTH_ENABLED=true` and `GOOGLE_CLIENT_ID=...` in `shared/.env`, and restart.

---

## Database Backup & Recovery

`update.sh` runs `node scripts/backup-db.mjs` (SQLite online `VACUUM INTO` + `PRAGMA integrity_check`) into `shared/backups/` before each update. Manual backup & restore:

```bash
# Safe online SQLite backup
node /opt/MiniRun/current/scripts/backup-db.mjs /opt/MiniRun/shared/data/rouzrun.db /opt/MiniRun/shared/backups/manual_$(date +%F).db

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
