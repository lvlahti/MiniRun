import {
  POWERUP_REGISTRY,
  PlayerInfo,
  TRAP_REGISTRY,
  TrackDefinition,
  TrapInstance,
  VehicleNetState,
} from '@rouzrun/shared';
import { InputManager } from '../input/InputManager.js';

export class HudUIController {
  private root: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private feedItems: string[] = [];
  private scoreboardVisible = false;
  private pauseVisible = false;
  private countdownText = '';

  constructor(
    container: HTMLElement,
    private input: InputManager,
    private callbacks: {
      onPauseExit: () => void;
      onOpenSettings: () => void;
      onTriggerTrap: (trapInstanceId: string) => void;
      onSwitchCamera: () => void;
      onBuildPractice?: () => void;
    }
  ) {
    this.root = container;
  }

  mount(params: {
    round: number;
    totalRounds: number;
    totalCheckpoints: number;
    isPractice: boolean;
    isSpectator: boolean;
    ownedTriggerTraps: TrapInstance[];
  }): void {
    this.root.innerHTML = `
      <div class="hud-layer">
        <div class="hud-top-left">
          <div class="pos-badge" id="hud-pos">1st</div>
          <div class="hud-pill" id="hud-cp">CP 0/${params.totalCheckpoints}</div>
          <div class="hud-pill" id="hud-score">0 pts</div>
        </div>

        <div class="hud-top-center">
          <div class="hud-pill">ROUND ${params.round}/${params.totalRounds}</div>
          <div class="hud-pill" id="hud-timer" style="border-color:var(--accent-yellow);">⏱ 0s</div>
          <div class="trap-warning-pill" id="hud-warn" style="display:none;">⚠ TRAP AHEAD</div>
        </div>

        <div class="hud-top-right">
          <canvas id="hud-minimap" width="160" height="160" style="background:rgba(15,23,42,0.85);border:3px solid #38bdf8;border-radius:16px;"></canvas>
          <div style="display:flex;gap:6px;" class="interactive">
            <button class="btn btn-dark btn-sm" id="hud-cam">📷 Cam (C)</button>
            ${
              params.isPractice
                ? `<button class="btn btn-cyan btn-sm" id="hud-prac-bld">🛠 Place Traps</button>`
                : ''
            }
            <button class="btn btn-dark btn-sm" id="hud-pause">⏸ Esc</button>
          </div>
          <div id="hud-feed" style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;font-size:12px;"></div>
        </div>

        ${
          params.ownedTriggerTraps.length > 0
            ? `<div class="interactive" style="position:absolute;left:18px;bottom:22px;display:flex;flex-direction:column;gap:6px;">
                ${params.ownedTriggerTraps
                  .slice(0, 4)
                  .map(
                    (t, idx) => `<button class="btn btn-pink btn-sm hud-trig" data-id="${t.id}">⚡ Trigger ${TRAP_REGISTRY[t.trapId].name} (${idx + 1})</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div class="hud-powerup-slot" id="hud-pu" style="display:none;"></div>

        <div class="hud-bottom-right">
          <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <span style="font-family:var(--font-display);font-size:34px;color:var(--accent-yellow);" id="hud-speed">0</span>
            <span style="font-weight:800;color:var(--text-muted);">KM/H</span>
          </div>
          <div class="nitro-track"><div class="nitro-fill" id="hud-nitro" style="width:75%;"></div></div>
          <div style="font-size:11px;color:var(--text-muted);margin-top:4px;display:flex;justify-content:space-between;">
            <span>Space: Jump • Ctrl: Drift • Shift: Nitro</span>
            <span>R: Reset</span>
          </div>
        </div>

        <div class="countdown-banner" id="hud-cd" style="display:none;"></div>

        ${
          params.isSpectator
            ? `<div class="hud-pill" style="position:absolute;bottom:24px;left:50%;transform:translateX(-50%);border-color:var(--accent-pink);">👁️ SPECTATOR MODE — Right-Drag to Orbit, WASD to Move</div>`
            : ''
        }

        <div class="touch-controls">
          <div class="touch-pad">
            <button class="touch-btn" id="t-left">◀</button>
            <button class="touch-btn" id="t-right">▶</button>
          </div>
          <div class="touch-pad">
            <button class="touch-btn" id="t-jump">🦘</button>
            <button class="touch-btn" id="t-drift">💨</button>
            <button class="touch-btn" id="t-nitro">🔥</button>
            <button class="touch-btn" id="t-pu">🎁</button>
            <button class="touch-btn" id="t-brake">🛑</button>
            <button class="touch-btn" id="t-gas">▲</button>
          </div>
        </div>

        <div id="hud-scoreboard" class="modal-backdrop" style="display:none;pointer-events:none;"></div>
        <div id="hud-pause-modal" class="modal-backdrop" style="display:none;"></div>
      </div>
    `;

    this.minimapCanvas = this.root.querySelector('#hud-minimap');
    this.root.querySelector('#hud-cam')?.addEventListener('click', () => this.callbacks.onSwitchCamera());
    this.root.querySelector('#hud-pause')?.addEventListener('click', () => this.togglePause());
    this.root.querySelector('#hud-prac-bld')?.addEventListener('click', () => this.callbacks.onBuildPractice?.());

    this.root.querySelectorAll('.hud-trig').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onTriggerTrap((btn as HTMLElement).dataset.id!);
      });
    });

    this.bindTouchControls();
    if (this.countdownText) this.setCountdown(this.countdownText);
  }

  private bindTouchControls(): void {
    const hold = (sel: string, down: () => void, up: () => void) => {
      const el = this.root.querySelector(sel);
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        down();
      });
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    };
    hold('#t-gas', () => (this.input.touchThrottle = 1), () => (this.input.touchThrottle = 0));
    hold('#t-brake', () => (this.input.touchThrottle = -1), () => (this.input.touchThrottle = 0));
    hold('#t-left', () => (this.input.touchSteer = -1), () => (this.input.touchSteer = 0));
    hold('#t-right', () => (this.input.touchSteer = 1), () => (this.input.touchSteer = 0));
    hold('#t-nitro', () => (this.input.touchNitro = true), () => (this.input.touchNitro = false));
    hold('#t-drift', () => (this.input.touchDrift = true), () => (this.input.touchDrift = false));
    this.root.querySelector('#t-jump')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.input.touchJump = true;
    });
    this.root.querySelector('#t-pu')?.addEventListener('pointerdown', () => {
      this.input.touchPowerUp = true;
    });
  }

  setCountdown(text: string): void {
    this.countdownText = text;
    const el = this.root.querySelector('#hud-cd') as HTMLElement | null;
    if (!el) return;
    if (!text) {
      el.style.display = 'none';
    } else {
      el.style.display = 'block';
      el.textContent = text;
    }
  }

  pushFeed(text: string): void {
    this.feedItems.unshift(text);
    if (this.feedItems.length > 4) this.feedItems.pop();
    const feed = this.root.querySelector('#hud-feed');
    if (feed) {
      feed.innerHTML = this.feedItems
        .map((f) => `<div class="hud-pill" style="padding:4px 10px;font-size:12px;">${f}</div>`)
        .join('');
    }
  }

  togglePause(): void {
    this.pauseVisible = !this.pauseVisible;
    const modal = this.root.querySelector('#hud-pause-modal') as HTMLElement | null;
    if (!modal) return;
    if (!this.pauseVisible) {
      modal.style.display = 'none';
      return;
    }
    modal.style.display = 'flex';
    modal.innerHTML = `
      <div class="cartoon-panel" style="width:340px;display:grid;gap:10px;text-align:center;">
        <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">PAUSED</h2>
        <button class="btn btn-green" id="p-resume">▶ Resume</button>
        <button class="btn btn-cyan" id="p-settings">⚙️ Settings</button>
        <button class="btn btn-red" id="p-exit">🚪 Leave Match</button>
      </div>
    `;
    modal.querySelector('#p-resume')!.addEventListener('click', () => this.togglePause());
    modal.querySelector('#p-settings')!.addEventListener('click', () => this.callbacks.onOpenSettings());
    modal.querySelector('#p-exit')!.addEventListener('click', () => {
      this.pauseVisible = false;
      this.callbacks.onPauseExit();
    });
  }

  setScoreboardVisible(show: boolean, players: PlayerInfo[]): void {
    this.scoreboardVisible = show;
    const el = this.root.querySelector('#hud-scoreboard') as HTMLElement | null;
    if (!el) return;
    if (!show) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';
    const sorted = [...players].sort((a, b) => b.totalScore - a.totalScore);
    el.innerHTML = `
      <div class="cartoon-panel" style="width:min(540px,92vw);">
        <h3 style="margin:0 0 10px;font-family:var(--font-display);color:var(--accent-yellow);">Match Scoreboard</h3>
        <table class="results-table">
          <thead><tr><th>#</th><th>Player</th><th>Score</th><th>Finishes</th><th>Ping</th></tr></thead>
          <tbody>
            ${sorted
              .map(
                (p, i) => `
              <tr>
                <td>${i + 1}</td>
                <td><b style="color:${p.avatarColor};">${p.name}</b></td>
                <td>${p.totalScore}</td>
                <td>${p.finishesCount}</td>
                <td>${p.pingMs}ms</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  update(params: {
    localVehicle: VehicleNetState | null;
    totalPlayers: number;
    timeLeftSec: number;
    postFinishActive: boolean;
    postFinishSec: number;
    nearbyTrapWarning: string | null;
    track: TrackDefinition;
    localScore: number;
    isPractice: boolean;
  }): void {
    const v = params.localVehicle;
    if (v) {
      const posEl = this.root.querySelector('#hud-pos');
      if (posEl) {
        const ord =
          v.racePosition === 1
            ? '1st'
            : v.racePosition === 2
            ? '2nd'
            : v.racePosition === 3
            ? '3rd'
            : `${v.racePosition}th`;
        posEl.textContent = v.finished ? '🏁 FINISHED' : `${ord} / ${params.totalPlayers}`;
      }
      const cpEl = this.root.querySelector('#hud-cp');
      if (cpEl) cpEl.textContent = `CP ${v.checkpointIndex}/${params.track.checkpoints.length}`;

      const spdEl = this.root.querySelector('#hud-speed');
      if (spdEl) spdEl.textContent = String(Math.round(v.speed * 3.4));

      const nitEl = this.root.querySelector('#hud-nitro') as HTMLElement | null;
      if (nitEl) nitEl.style.width = `${Math.round(v.nitro)}%`;

      const puEl = this.root.querySelector('#hud-pu') as HTMLElement | null;
      if (puEl) {
        if (v.activePowerUp) {
          const def = POWERUP_REGISTRY[v.activePowerUp];
          puEl.style.display = 'flex';
          puEl.innerHTML = `<span style="font-size:24px;">${def.icon}</span><span>${def.name}</span><span style="color:var(--accent-yellow);font-size:12px;">[Press E]</span>`;
        } else if (v.activePowerUpEffect && v.effectTimer > 0) {
          const def = POWERUP_REGISTRY[v.activePowerUpEffect];
          puEl.style.display = 'flex';
          puEl.innerHTML = `<span style="font-size:22px;">${def.icon}</span><span>${def.name} ${v.effectTimer.toFixed(1)}s</span>`;
        } else {
          puEl.style.display = 'none';
        }
      }
    }

    const scoreEl = this.root.querySelector('#hud-score');
    if (scoreEl) scoreEl.textContent = `${params.localScore} pts`;

    const timerEl = this.root.querySelector('#hud-timer');
    if (timerEl) {
      timerEl.textContent = params.postFinishActive
        ? `🏁 Finish in ${params.postFinishSec}s!`
        : params.isPractice
        ? `⏱ ${params.timeLeftSec}s`
        : `⏱ ${params.timeLeftSec}s`;
    }

    const warnEl = this.root.querySelector('#hud-warn') as HTMLElement | null;
    if (warnEl) {
      if (params.nearbyTrapWarning) {
        warnEl.style.display = 'block';
        warnEl.textContent = `⚠ ${params.nearbyTrapWarning}`;
      } else {
        warnEl.style.display = 'none';
      }
    }

    this.drawMinimap(params.track, v);
  }

  private drawMinimap(track: TrackDefinition, v: VehicleNetState | null): void {
    const c = this.minimapCanvas;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, c.width, c.height);

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const seg of track.segments) {
      minX = Math.min(minX, seg.start.x, seg.end.x);
      maxX = Math.max(maxX, seg.start.x, seg.end.x);
      minZ = Math.min(minZ, seg.start.z, seg.end.z);
      maxZ = Math.max(maxZ, seg.start.z, seg.end.z);
    }
    const span = Math.max(20, maxX - minX, maxZ - minZ) + 24;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const mapPt = (x: number, z: number): [number, number] => [
      ((x - cx) / span + 0.5) * 140 + 10,
      ((z - cz) / span + 0.5) * 140 + 10,
    ];

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const seg of track.segments) {
      const [x1, y1] = mapPt(seg.start.x, seg.start.z);
      const [x2, y2] = mapPt(seg.end.x, seg.end.z);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    if (v) {
      const [vx, vy] = mapPt(v.position.x, v.position.z);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(vx, vy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
