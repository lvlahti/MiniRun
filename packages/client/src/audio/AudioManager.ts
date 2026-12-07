import { HornId } from '@rouzrun/shared';

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  engine: number;
  ui: number;
}

const STORAGE_KEY = 'rouzrun_audio_v1';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private uiGain: GainNode | null = null;

  private engineOsc: OscillatorNode | null = null;
  private engineSubGain: GainNode | null = null;
  private musicInterval: ReturnType<typeof setInterval> | null = null;
  private musicStep = 0;
  private musicPlaying = false;

  settings: AudioSettings = {
    master: 0.7,
    music: 0.45,
    sfx: 0.8,
    engine: 0.45,
    ui: 0.7,
  };

  constructor() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) this.settings = { ...this.settings, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.engineGain = this.ctx.createGain();
      this.uiGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.engineGain.connect(this.masterGain);
      this.uiGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.applyVolumes();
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
    if (this.uiGain) this.uiGain.gain.value = this.settings.ui;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    channel: 'sfx' | 'ui' | 'music',
    volume = 0.25,
    freqEnd?: number
  ): void {
    if (!this.ctx) return;
    const dest = channel === 'ui' ? this.uiGain : channel === 'music' ? this.musicGain : this.sfxGain;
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
    if (!this.ctx || !this.engineGain || this.engineOsc) return;
    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 65;
    sub.gain.value = 0.08;
    osc.connect(sub);
    sub.connect(this.engineGain);
    osc.start();
    this.engineOsc = osc;
    this.engineSubGain = sub;
  }

  updateEngine(speed: number, isBoosting: boolean, active: boolean): void {
    if (!this.engineOsc || !this.engineSubGain || !this.ctx) return;
    if (!active) {
      this.engineSubGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      return;
    }
    const targetFreq = 62 + Math.min(45, speed) * 2.4 + (isBoosting ? 35 : 0);
    this.engineOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.06);
    this.engineSubGain.gain.setTargetAtTime(isBoosting ? 0.14 : 0.08, this.ctx.currentTime, 0.06);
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
      this.tone(b, 0.22, 'triangle', 'music', 0.16);
      if (this.musicStep % 2 === 0) {
        const l = leadNotes[(this.musicStep / 2) % leadNotes.length];
        this.tone(l, 0.18, 'sine', 'music', 0.09);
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
    this.tone(240, 0.16, 'sine', 'sfx', 0.28, 590);
  }

  playLand(): void {
    this.unlock();
    this.tone(130, 0.1, 'triangle', 'sfx', 0.2, 68);
  }

  playCheckpoint(): void {
    this.unlock();
    this.tone(587, 0.12, 'sine', 'sfx', 0.25);
    setTimeout(() => this.tone(880, 0.18, 'sine', 'sfx', 0.25), 90);
  }

  playFinish(): void {
    this.unlock();
    [523, 659, 784, 1046].forEach((f, idx) => {
      setTimeout(() => this.tone(f, 0.25, 'triangle', 'sfx', 0.28), idx * 95);
    });
  }

  playTrapHit(word: string): void {
    this.unlock();
    if (word === 'BOING!') {
      this.tone(220, 0.28, 'sine', 'sfx', 0.3, 720);
    } else if (word === 'ZAP!') {
      this.tone(920, 0.22, 'sawtooth', 'sfx', 0.25, 220);
    } else if (word === 'KABOOM!' || word === 'SMASH!') {
      this.tone(140, 0.32, 'sawtooth', 'sfx', 0.34, 42);
    } else {
      this.tone(310, 0.2, 'square', 'sfx', 0.24, 120);
    }
  }

  playCollision(intensity = 0.5): void {
    this.unlock();
    this.tone(160, 0.14, 'triangle', 'sfx', 0.2 * intensity, 75);
  }

  playHorn(hornId: HornId): void {
    this.unlock();
    switch (hornId) {
      case 'clown':
        this.tone(392, 0.13, 'square', 'sfx', 0.24);
        setTimeout(() => this.tone(523, 0.18, 'square', 'sfx', 0.24), 130);
        break;
      case 'airhorn':
        this.tone(466, 0.35, 'sawtooth', 'sfx', 0.28);
        this.tone(587, 0.35, 'sawtooth', 'sfx', 0.22);
        break;
      case 'musical':
        [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.12, 'triangle', 'sfx', 0.22), i * 85));
        break;
      case 'laser':
        this.tone(1100, 0.22, 'sine', 'sfx', 0.25, 240);
        break;
      default:
        this.tone(340, 0.22, 'sawtooth', 'sfx', 0.22);
        this.tone(425, 0.22, 'sawtooth', 'sfx', 0.2);
        break;
    }
  }
}
