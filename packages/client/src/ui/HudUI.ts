import {
  DeathEventNotification,
  POWERUP_REGISTRY,
  PlayerInfo,
  TRAP_REGISTRY,
  TrackDefinition,
  TrapInstance,
  VehicleNetState,
} from '@rouzrun/shared';
import { SpectatorMode } from '../graphics/CameraController.js';
import { t } from '../i18n/i18n.js';
import { InputManager } from '../input/InputManager.js';

export class HudUIController {
  private root: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimapBgCanvas: HTMLCanvasElement | null = null;
  private minimapBgTrackId = '';
  private minimapBounds = { cx: 0, cz: 0, span: 100 };
  private feedItems: string[] = [];
  private deathItems: string[] = [];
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
      onSkipFall?: () => void;
      onSpectatorMode?: (mode: SpectatorMode) => void;
      onSpectatorTargetDelta?: (dir: number) => void;
      onBuildPractice?: () => void;
      onPracticeResetCar?: () => void;
      onPracticeChangeMap?: () => void;
      onPracticeMaxSpeed?: (kmh: number) => void;
      onPracticeClearAll?: () => void;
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
    maxSpeedKmh: number;
    ownedTriggerTraps: TrapInstance[];
  }): void {
    this.root.innerHTML = `
      <div class="hud-layer">
        <div class="speed-lines" id="hud-speed-lines"></div>
        <div class="foam-overlay" id="hud-foam-overlay" style="display:none;"></div>

        <div class="hud-top-left">
          <div class="pos-badge" id="hud-pos">1st</div>
          <div class="hud-pill" id="hud-cp">CP 0/${params.totalCheckpoints}</div>
          <div class="hud-pill" id="hud-respawns" style="border-color:var(--accent-pink);">❤️ 3/3</div>
          <div class="hud-pill final-attempt-pill" id="hud-final-attempt" style="display:none;">⚠ FINAL ATTEMPT!</div>
          <div class="hud-pill" id="hud-score">0 pts</div>
        </div>

        <div class="hud-top-center">
          <div class="hud-pill">${t('hud.round', { round: params.round, total: params.totalRounds })}</div>
          <div class="hud-pill" id="hud-timer" style="border-color:var(--accent-yellow);">⏱ 0s</div>
          <div class="hud-pill" id="hud-maxspd" style="border-color:var(--accent-cyan);">${t('hud.maxSpeed', { kmh: params.maxSpeedKmh })}</div>
          <div class="trap-warning-pill" id="hud-warn" style="display:none;">⚠ TRAP AHEAD</div>
        </div>

        <div class="hud-top-right">
          <canvas id="hud-minimap" width="152" height="152" style="background:rgba(15,23,42,0.85);border:3px solid #38bdf8;border-radius:16px;"></canvas>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;" class="interactive">
            <button class="btn btn-dark btn-sm" id="hud-cam">📷 Cam (C)</button>
            <button class="btn btn-dark btn-sm" id="hud-pause">⏸ Esc</button>
          </div>
          ${
            params.isPractice
              ? `<div class="cartoon-panel builder-sandbox-bar interactive" style="padding:6px 8px;gap:5px;">
                  <button class="btn btn-cyan btn-xs" id="hud-prac-bld">🛠 Edit Course</button>
                  <button class="btn btn-dark btn-xs" id="hud-prac-rst">🔄 Reset Car</button>
                  <button class="btn btn-dark btn-xs" id="hud-prac-map">🗺 Map</button>
                  <select class="field-select" id="hud-prac-spd" style="padding:2px 6px;width:auto;font-size:11px;">
                    ${[50, 80, 120, 160].map((v) => `<option value="${v}" ${params.maxSpeedKmh === v ? 'selected' : ''}>${v}km/h</option>`).join('')}
                  </select>
                  <button class="btn btn-red btn-xs" id="hud-prac-clr">🧹 Clear</button>
                </div>`
              : ''
          }
          <div id="hud-feed" style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;font-size:12px;"></div>
          <div id="hud-death-feed" style="display:flex;flex-direction:column;gap:4px;align-items:flex-end;font-size:11.5px;"></div>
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

        <div id="hud-effects-bar" style="position:absolute;left:18px;bottom:92px;display:flex;gap:6px;flex-wrap:wrap;"></div>
        <div class="hud-powerup-slot" id="hud-pu" style="display:none;"></div>

        <div class="hud-bottom-right">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <span style="display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;border-radius:8px;background:#38bdf8;color:#0f172a;font-family:var(--font-display);font-size:18px;font-weight:800;" id="hud-gear">1</span>
            <span style="font-family:var(--font-display);font-size:32px;color:var(--accent-yellow);line-height:1;" id="hud-speed">0</span>
            <span style="font-weight:800;color:var(--text-muted);font-size:12px;">KM/H</span>
          </div>
          <div style="height:5px;background:rgba(15,23,42,0.8);border-radius:999px;overflow:hidden;margin:4px 0;">
            <div id="hud-rpm" style="height:100%;width:12%;background:linear-gradient(90deg,#22c55e,#facc15,#ef4444);transition:width 0.05s linear;"></div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:10.5px;font-weight:800;margin-bottom:2px;">
            <span id="hud-turbo-bonus" style="color:var(--accent-cyan);">TURBO +20 KM/H</span>
            <span id="hud-turbo-time" style="color:var(--text-muted);">3.0s / 3.0s</span>
          </div>
          <div class="nitro-track"><div class="nitro-fill" id="hud-nitro" style="width:100%;"></div></div>
          <div style="font-size:10.5px;color:var(--text-muted);margin-top:4px;display:flex;justify-content:space-between;">
            <span>${t('hud.controlsHint')}</span>
            <span>${t('hud.reset')}</span>
          </div>
        </div>

        <div class="countdown-banner" id="hud-cd" style="display:none;"></div>

        <div class="cinematic-skip-pill interactive" id="hud-fall-skip" style="display:none;">
          ${t('hud.wipedOut')} <button class="btn btn-dark btn-xs" id="hud-fall-skip-btn" style="margin-left:8px;">${t('hud.skip')}</button>
        </div>

        <div class="cartoon-panel spectator-bar interactive" id="hud-spec-bar" style="display:${params.isSpectator ? 'flex' : 'none'};">
          <span class="badge-chip" id="hud-spec-badge" style="background:#db2777;color:#fff;">👁 SPECTATING</span>
          <button class="btn btn-dark btn-xs spec-mode-btn" data-smode="spec_follow">Follow</button>
          <button class="btn btn-dark btn-xs spec-mode-btn" data-smode="spec_free">Free Cam</button>
          <button class="btn btn-dark btn-xs spec-mode-btn" data-smode="spec_cinematic">Cinematic</button>
          <button class="btn btn-dark btn-xs spec-mode-btn" data-smode="spec_overhead">Overhead</button>
          <button class="btn btn-cyan btn-xs" id="spec-prev">◀</button>
          <b id="hud-spec-target" style="min-width:95px;text-align:center;font-size:12px;">Auto Target</b>
          <button class="btn btn-cyan btn-xs" id="spec-next">▶</button>
        </div>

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
    this.root.querySelector('#hud-prac-rst')?.addEventListener('click', () => this.callbacks.onPracticeResetCar?.());
    this.root.querySelector('#hud-prac-map')?.addEventListener('click', () => this.callbacks.onPracticeChangeMap?.());
    this.root.querySelector('#hud-prac-spd')?.addEventListener('change', (e) => {
      this.callbacks.onPracticeMaxSpeed?.(Number((e.target as HTMLSelectElement).value));
    });
    this.root.querySelector('#hud-prac-clr')?.addEventListener('click', () => this.callbacks.onPracticeClearAll?.());

    this.root.querySelector('#hud-fall-skip-btn')?.addEventListener('click', () => {
      this.callbacks.onSkipFall?.();
    });

    this.root.querySelectorAll('.spec-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onSpectatorMode?.((btn as HTMLElement).dataset.smode as SpectatorMode);
      });
    });
    this.root.querySelector('#spec-prev')?.addEventListener('click', () => this.callbacks.onSpectatorTargetDelta?.(-1));
    this.root.querySelector('#spec-next')?.addEventListener('click', () => this.callbacks.onSpectatorTargetDelta?.(1));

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
        .map((f) => `<div class="hud-pill" style="padding:4px 10px;font-size:11.5px;">${f}</div>`)
        .join('');
    }
  }

  pushDeathEvent(ev: DeathEventNotification): void {
    const icon = ev.eliminated ? '💀' : ev.cause === 'trap' ? '💥' : ev.cause === 'vehicle' ? '💢' : '🪂';
    let msg = ev.message;
    if (ev.eliminated) {
      msg = t('death.eliminated', { name: ev.victimName });
    } else if (ev.cause === 'trap' && ev.attackerName) {
      msg = t('death.trap', {
        name: ev.victimName,
        attacker: ev.attackerName,
        trap: ev.trapName ?? 'Trap',
      });
    } else if (ev.cause === 'vehicle' && ev.attackerName) {
      msg = t('death.vehicle', { name: ev.victimName, attacker: ev.attackerName });
    } else if (ev.cause === 'ice') {
      msg = t('death.ice', { name: ev.victimName });
    } else if (ev.cause === 'oil') {
      msg = t('death.oil', { name: ev.victimName });
    } else if (ev.cause === 'manual_reset') {
      msg = t('death.manual_reset', { name: ev.victimName, rem: ev.remainingRespawns });
    } else {
      msg = t('death.fall', { name: ev.victimName, rem: ev.remainingRespawns });
    }
    this.deathItems.unshift(`${icon} ${msg}`);
    if (this.deathItems.length > 4) this.deathItems.pop();
    const el = this.root.querySelector('#hud-death-feed');
    if (el) {
      el.innerHTML = this.deathItems
        .map(
          (line) =>
            `<div class="hud-pill" style="padding:4px 10px;font-size:11.5px;border-color:#fb7185;background:rgba(127,29,29,0.78);">${line}</div>`
        )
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
          <thead><tr><th>#</th><th>Player</th><th>Score</th><th>Finishes</th><th>Respawns</th><th>Ping</th></tr></thead>
          <tbody>
            ${sorted
              .map(
                (p, i) => `
              <tr>
                <td>${i + 1}</td>
                <td><b style="color:${p.avatarColor};">${p.name}</b> ${p.eliminated ? '💀' : ''}</td>
                <td>${p.totalScore}</td>
                <td>${p.finishesCount}</td>
                <td>${p.remainingRespawns ?? '-'}</td>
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
    isSpectating: boolean;
    spectatorMode: SpectatorMode;
    spectatingTargetName: string | null;
    fallCinematicActive: boolean;
    maxSpeedKmh: number;
  }): void {
    const v = params.localVehicle;
    const maxSpdEl = this.root.querySelector('#hud-maxspd');
    if (maxSpdEl) maxSpdEl.textContent = t('hud.maxSpeed', { kmh: params.maxSpeedKmh });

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
        posEl.textContent = v.eliminated
          ? t('hud.out')
          : v.finished
          ? t('hud.finished')
          : `${ord} / ${params.totalPlayers}`;
      }
      const cpEl = this.root.querySelector('#hud-cp');
      if (cpEl) cpEl.textContent = `CP ${v.checkpointIndex}/${params.track.checkpoints.length}`;

      const respEl = this.root.querySelector('#hud-respawns') as HTMLElement | null;
      const finalEl = this.root.querySelector('#hud-final-attempt') as HTMLElement | null;
      if (respEl) {
        if (params.isPractice) {
          respEl.textContent = '❤️ ∞ Sandbox';
        } else {
          respEl.textContent = `❤️ ${v.remainingRespawns}/${v.maxRespawns}`;
        }
      }
      if (finalEl) {
        finalEl.style.display =
          !params.isPractice && v.remainingRespawns === 0 && !v.eliminated && !v.finished
            ? 'block'
            : 'none';
      }

      const spdEl = this.root.querySelector('#hud-speed');
      if (spdEl) spdEl.textContent = String(Math.round(v.speed * 3.4));

      const gearEl = this.root.querySelector('#hud-gear');
      if (gearEl) gearEl.textContent = v.gear === -1 ? 'R' : v.gear === 0 ? 'N' : String(v.gear ?? 1);

      const rpmEl = this.root.querySelector('#hud-rpm') as HTMLElement | null;
      if (rpmEl) {
        const rpmPct = Math.max(8, Math.min(100, (((v.rpm ?? 900) - 900) / (7800 - 900)) * 100));
        rpmEl.style.width = `${Math.round(rpmPct)}%`;
      }

      const nitEl = this.root.querySelector('#hud-nitro') as HTMLElement | null;
      const bonusEl = this.root.querySelector('#hud-turbo-bonus') as HTMLElement | null;
      const timeEl = this.root.querySelector('#hud-turbo-time') as HTMLElement | null;
      const turboMax = v.turboMaxSec ?? 0;
      const turboRem = v.turboRemainingSec ?? 0;
      const turboBonus = v.turboBonusKmh ?? 0;
      const turboPct = turboMax > 0 ? Math.max(0, Math.min(100, (turboRem / turboMax) * 100)) : 0;
      if (nitEl) {
        nitEl.style.width = `${Math.round(turboPct)}%`;
        nitEl.classList.toggle('boosting', v.isBoosting);
      }
      if (bonusEl) {
        bonusEl.textContent =
          turboMax <= 0 || turboBonus <= 0
            ? t('hud.turboDisabled')
            : t('hud.turboBonus', { kmh: Math.round(turboBonus) });
      }
      if (timeEl) {
        if (turboMax <= 0 || turboBonus <= 0) {
          timeEl.textContent = t('hud.turboDisabled');
          timeEl.style.color = '#94a3b8';
        } else if (turboRem <= 0.05) {
          timeEl.textContent = t('hud.turboEmpty', { max: turboMax.toFixed(1) });
          timeEl.style.color = '#f87171';
        } else {
          timeEl.textContent = t('hud.turboRemaining', {
            rem: turboRem.toFixed(1),
            max: turboMax.toFixed(1),
          });
          timeEl.style.color = v.isBoosting ? '#facc15' : '#94a3b8';
        }
      }

      const speedLines = this.root.querySelector('#hud-speed-lines') as HTMLElement | null;
      if (speedLines) {
        const boostGlow = v.isBoosting ? 0.55 : v.speed > 30 ? (v.speed - 30) / 24 : 0;
        speedLines.style.opacity = String(Math.max(0, Math.min(0.6, boostGlow)));
      }

      const foamEl = this.root.querySelector('#hud-foam-overlay') as HTMLElement | null;
      if (foamEl) {
        foamEl.style.display = v.foamTimer > 0 ? 'block' : 'none';
      }

      const effectsEl = this.root.querySelector('#hud-effects-bar');
      if (effectsEl) {
        const badges: string[] = [];
        if (v.spawnProtectionTimer > 0) badges.push(`🛡 Spawn ${v.spawnProtectionTimer.toFixed(1)}s`);
        if (v.gliderTimer > 0) badges.push(`🪂 Glider ${v.gliderTimer.toFixed(1)}s`);
        if (v.ghostTimer > 0) badges.push(`👻 Ghost ${v.ghostTimer.toFixed(1)}s`);
        if (v.lowGravTimer > 0) badges.push(`🌙 Low-G ${v.lowGravTimer.toFixed(1)}s`);
        if (v.reverseControlTimer > 0) badges.push(`🌀 Reversed ${v.reverseControlTimer.toFixed(1)}s`);
        if (v.bubbleTimer > 0) badges.push(`🫧 Bubbled ${v.bubbleTimer.toFixed(1)}s`);
        effectsEl.innerHTML = badges.map((b) => `<div class="hud-pill" style="padding:3px 9px;font-size:11.5px;">${b}</div>`).join('');
      }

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

    const skipEl = this.root.querySelector('#hud-fall-skip') as HTMLElement | null;
    if (skipEl) {
      skipEl.style.display = params.fallCinematicActive ? 'flex' : 'none';
    }

    const specBar = this.root.querySelector('#hud-spec-bar') as HTMLElement | null;
    if (specBar) {
      specBar.style.display = params.isSpectating ? 'flex' : 'none';
      const tgt = this.root.querySelector('#hud-spec-target');
      if (tgt) {
        tgt.textContent =
          params.spectatorMode === 'spec_free'
            ? 'Free Flight (WASD)'
            : params.spectatorMode === 'spec_overhead'
            ? 'Overhead Tactical'
            : params.spectatingTargetName ?? 'Arena View';
      }
      specBar.querySelectorAll('.spec-mode-btn').forEach((btn) => {
        const active = (btn as HTMLElement).dataset.smode === params.spectatorMode;
        btn.classList.toggle('btn-primary', active);
        btn.classList.toggle('btn-dark', !active);
      });
    }

    const scoreEl = this.root.querySelector('#hud-score');
    if (scoreEl) scoreEl.textContent = `${params.localScore} pts`;

    const timerEl = this.root.querySelector('#hud-timer');
    if (timerEl) {
      timerEl.textContent = params.postFinishActive
        ? `🏁 Finish in ${params.postFinishSec}s!`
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

    if (!this.minimapBgCanvas || this.minimapBgTrackId !== track.id) {
      const bg = document.createElement('canvas');
      bg.width = c.width;
      bg.height = c.height;
      const bctx = bg.getContext('2d');
      if (bctx) {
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
        this.minimapBounds = { cx, cz, span };

        bctx.strokeStyle = '#64748b';
        bctx.lineWidth = 6;
        bctx.lineCap = 'round';
        bctx.beginPath();
        for (const seg of track.segments) {
          const x1 = ((seg.start.x - cx) / span + 0.5) * 132 + 10;
          const y1 = ((seg.start.z - cz) / span + 0.5) * 132 + 10;
          const x2 = ((seg.end.x - cx) / span + 0.5) * 132 + 10;
          const y2 = ((seg.end.z - cz) / span + 0.5) * 132 + 10;
          bctx.moveTo(x1, y1);
          bctx.lineTo(x2, y2);
        }
        bctx.stroke();
      }
      this.minimapBgCanvas = bg;
      this.minimapBgTrackId = track.id;
    }

    ctx.clearRect(0, 0, c.width, c.height);
    if (this.minimapBgCanvas) {
      ctx.drawImage(this.minimapBgCanvas, 0, 0);
    }

    if (v) {
      const { cx, cz, span } = this.minimapBounds;
      const vx = ((v.position.x - cx) / span + 0.5) * 132 + 10;
      const vy = ((v.position.z - cz) / span + 0.5) * 132 + 10;
      ctx.fillStyle = v.eliminated ? '#ef4444' : '#facc15';
      ctx.beginPath();
      ctx.arc(vx, vy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
