import { HornId, SurfaceKind, VehicleModelId, VehicleNetState, clamp } from '@rouzrun/shared';
import { EngineAudioSystem } from './EngineAudioSystem.js';

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  engine: number;
  environment: number;
  ui: number;
}

const STORAGE_KEY = 'rouzrun_audio_v2';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private envGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  private engineAudio: EngineAudioSystem;
  private musicInterval: ReturnType<typeof setInterval> | null = null;
  private musicStep = 0;
  private musicPlaying = false;
  private lastSuspensionThumpAt = 0;

  settings: AudioSettings = {
    master: 0.72,
    music: 0.4,
    sfx: 0.8,
    engine: 0.65,
    environment: 0.68,
    ui: 0.7,
  };

  constructor() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) this.settings = { ...this.settings, ...JSON.parse(saved) };
    } catch {
      // ignore
    }

    this.engineAudio = new EngineAudioSystem(
      () => this.ctx,
      () => this.engineGain,
      () => this.sfxGain,
      () => this.envGain
    );
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -8;
      this.limiter.knee.value = 12;
      this.limiter.ratio.value = 8;
      this.limiter.attack.value = 0.004;
      this.limiter.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.engineGain = this.ctx.createGain();
      this.envGain = this.ctx.createGain();
      this.uiGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.engineGain.connect(this.masterGain);
      this.envGain.connect(this.masterGain);
      this.uiGain.connect(this.masterGain);
      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
      this.applyVolumes();
      this.engineAudio.preload();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  saveSettings(next: AudioSettings): void {
    this.settings = { ...next };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.value = this.settings.master;
    if (this.musicGain) this.musicGain.gain.value = this.settings.music;
    if (this.sfxGain) this.sfxGain.gain.value = this.settings.sfx;
    if (this.engineGain) this.engineGain.gain.value = this.settings.engine;
    if (this.envGain) this.envGain.gain.value = this.settings.environment;
    if (this.uiGain) this.uiGain.gain.value = this.settings.ui;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    channel: 'sfx' | 'ui' | 'music' | 'env',
    volume = 0.25,
    freqEnd?: number,
    customDest?: AudioNode
  ): void {
    if (!this.ctx) return;
    const dest =
      customDest ??
      (channel === 'ui'
        ? this.uiGain
        : channel === 'music'
        ? this.musicGain
        : channel === 'env'
        ? this.envGain
        : this.sfxGain);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  startEngine(): void {
    this.unlock();
    this.engineAudio.start();
  }

  stopEngine(): void {
    this.updateEngine(0, false, false);
    this.engineAudio.disposeRemote();
  }

  updateEngine(speed: number, isBoosting: boolean, active: boolean): void {
    this.updateEngineTelemetry({
      active,
      modelId: 'sports',
      rpm: 900 + clamp(speed / 42, 0, 1) * 5800,
      throttle: speed > 1 ? 0.7 : 0,
      brake: 0,
      speed,
      isGrounded: true,
      isDrifting: false,
      isBoosting,
      tireSlip: 0,
      surfaceType: 'normal',
    });
  }

  updateEngineTelemetry(params: {
    active: boolean;
    modelId: VehicleModelId;
    rpm: number;
    throttle: number;
    brake: number;
    speed: number;
    isGrounded: boolean;
    isDrifting: boolean;
    isBoosting: boolean;
    tireSlip: number;
    surfaceType: SurfaceKind;
  }): void {
    this.engineAudio.updateLocalVehicle(params);
  }

  updateListener(
    pos: { x: number; y: number; z: number },
    forward: { x: number; y: number; z: number },
    up: { x: number; y: number; z: number }
  ): void {
    this.engineAudio.updateListener(pos, forward, up);
  }

  updateRemoteEngines(
    remotes: Array<{ playerId: string; state: VehicleNetState; modelId: VehicleModelId }>,
    listenerPos: { x: number; y: number; z: number }
  ): void {
    this.engineAudio.updateRemoteEngines(remotes, listenerPos);
  }

  playGearShift(upshift: boolean): void {
    this.engineAudio.playGearShift(upshift);
  }

  playExhaustPop(intensity = 0.7): void {
    this.engineAudio.playExhaustPop(intensity);
  }

  playSuspensionThump(intensity = 0.5): void {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this.lastSuspensionThumpAt < 180) return;
    this.lastSuspensionThumpAt = now;
    this.tone(92, 0.085, 'triangle', 'env', clamp(0.14 * intensity, 0.04, 0.18), 44);
  }

  startMusic(): void {
    if (this.musicPlaying) return;
    this.unlock();
    this.musicPlaying = true;
    const bassNotes = [130.81, 130.81, 164.81, 196.0, 146.83, 146.83, 174.61, 196.0];
    const leadNotes = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880.0, 783.99];
    this.musicInterval = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const b = bassNotes[this.musicStep % bassNotes.length];
      this.tone(b, 0.22, 'triangle', 'music', 0.14);
      if (this.musicStep % 2 === 0) {
        const l = leadNotes[(this.musicStep / 2) % leadNotes.length];
        this.tone(l, 0.18, 'sine', 'music', 0.08);
      }
      this.musicStep += 1;
    }, 240);
  }

  stopMusic(): void {
    this.musicPlaying = false;
    if (this.musicInterval) {
      clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }

  playClick(): void {
    this.unlock();
    this.tone(620, 0.06, 'sine', 'ui', 0.18, 860);
  }

  playPlaceTrap(): void {
    this.unlock();
    this.tone(330, 0.09, 'triangle', 'sfx', 0.26, 660);
  }

  playError(): void {
    this.unlock();
    this.tone(210, 0.16, 'sawtooth', 'ui', 0.22, 130);
  }

  playCountdown(count: number): void {
    this.unlock();
    if (count > 0) {
      this.tone(440, 0.18, 'triangle', 'sfx', 0.3);
    } else {
      this.tone(880, 0.4, 'triangle', 'sfx', 0.35, 1046);
    }
  }

  playJump(): void {
    this.unlock();
    this.tone(210, 0.16, 'sine', 'sfx', 0.24, 540);
  }

  playLand(intensity = 0.6): void {
    this.unlock();
    const vol = clamp(0.14 + intensity * 0.14, 0.1, 0.3);
    this.tone(115, 0.12, 'triangle', 'sfx', vol, 48);
  }

  playCheckpoint(): void {
    this.unlock();
    this.tone(587, 0.12, 'sine', 'sfx', 0.24);
    setTimeout(() => this.tone(880, 0.18, 'sine', 'sfx', 0.24), 90);
  }

  playFinish(): void {
    this.unlock();
    [523, 659, 784, 1046].forEach((f, idx) => {
      setTimeout(() => this.tone(f, 0.25, 'triangle', 'sfx', 0.28), idx * 95);
    });
  }

  playTrapHit(word: string, pos?: { x: number; y: number; z: number }): void {
    this.unlock();
    const trigger = (dest?: AudioNode) => {
      if (word === 'BOING!') {
        this.tone(220, 0.28, 'sine', 'sfx', 0.28, 720, dest);
      } else if (word === 'ZAP!') {
        this.tone(920, 0.22, 'sawtooth', 'sfx', 0.22, 220, dest);
      } else if (word === 'KABOOM!' || word === 'SMASH!') {
        this.tone(140, 0.32, 'sawtooth', 'sfx', 0.3, 42, dest);
      } else {
        this.tone(310, 0.2, 'square', 'sfx', 0.22, 120, dest);
      }
    };
    if (pos) {
      this.engineAudio.playSpatialOneShot(pos, (d) => trigger(d));
    } else {
      trigger();
    }
  }

  playCollision(intensity = 0.5, pos?: { x: number; y: number; z: number }): void {
    this.unlock();
    const trigger = (dest?: AudioNode) => {
      this.tone(135, 0.14, 'triangle', 'sfx', clamp(0.24 * intensity, 0.08, 0.3), 58, dest);
    };
    if (pos) {
      this.engineAudio.playSpatialOneShot(pos, (d) => trigger(d));
    } else {
      trigger();
    }
  }

  playHorn(hornId: HornId, pos?: { x: number; y: number; z: number }): void {
    this.unlock();
    const trigger = (dest?: AudioNode) => {
      switch (hornId) {
        case 'clown':
          this.tone(392, 0.13, 'square', 'sfx', 0.22, undefined, dest);
          setTimeout(() => this.tone(523, 0.18, 'square', 'sfx', 0.22, undefined, dest), 130);
          break;
        case 'airhorn':
          this.tone(466, 0.35, 'sawtooth', 'sfx', 0.24, undefined, dest);
          this.tone(587, 0.35, 'sawtooth', 'sfx', 0.18, undefined, dest);
          break;
        case 'musical':
          [523, 659, 784].forEach((f, i) =>
            setTimeout(() => this.tone(f, 0.12, 'triangle', 'sfx', 0.2, undefined, dest), i * 85)
          );
          break;
        case 'laser':
          this.tone(1100, 0.22, 'sine', 'sfx', 0.22, 240, dest);
          break;
        default:
          this.tone(340, 0.22, 'sawtooth', 'sfx', 0.2, undefined, dest);
          this.tone(425, 0.22, 'sawtooth', 'sfx', 0.18, undefined, dest);
          break;
      }
    };
    if (pos) {
      this.engineAudio.playSpatialOneShot(pos, (d) => trigger(d));
    } else {
      trigger();
    }
  }

  playGadgetBoost(): void {
    this.unlock();
    this.tone(440, 0.14, 'sine', 'sfx', 0.22, 880);
    setTimeout(() => this.tone(660, 0.18, 'triangle', 'sfx', 0.18, 1080), 65);
  }

  playEraserPop(): void {
    this.unlock();
    this.tone(520, 0.14, 'triangle', 'ui', 0.24, 180);
  }

  playDraftClaim(): void {
    this.unlock();
    this.tone(587, 0.1, 'sine', 'ui', 0.24, 784);
  }

  playFallWind(): void {
    this.unlock();
    this.tone(240, 0.55, 'sine', 'sfx', 0.18, 95);
  }

  playEliminated(): void {
    this.unlock();
    this.tone(220, 0.22, 'sawtooth', 'sfx', 0.24, 110);
    setTimeout(() => this.tone(146, 0.36, 'sawtooth', 'sfx', 0.26, 72), 180);
  }
}
