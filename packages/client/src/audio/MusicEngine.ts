import { WeatherKind } from '@rouzrun/shared';

export type MusicPhase =
  | 'menu'
  | 'lobby'
  | 'draft'
  | 'building'
  | 'countdown'
  | 'racing'
  | 'final_stretch'
  | 'results'
  | 'elimination'
  | 'victory';

interface MapScore {
  bpm: number;
  bassOsc: OscillatorType;
  leadOsc: OscillatorType;
  bassNotes: number[];
  leadNotes: number[];
  ambienceKind: 'wind' | 'city' | 'chime' | 'ocean' | 'arctic' | 'factory' | 'neon' | 'toy' | 'space';
}

const MAP_SCORES: Record<string, MapScore> = {
  sky_islands: {
    bpm: 118,
    bassOsc: 'triangle',
    leadOsc: 'sine',
    bassNotes: [130.81, 130.81, 164.81, 196.0, 146.83, 146.83, 174.61, 196.0],
    leadNotes: [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880.0, 783.99],
    ambienceKind: 'wind',
  },
  mini_town: {
    bpm: 124,
    bassOsc: 'triangle',
    leadOsc: 'triangle',
    bassNotes: [110.0, 110.0, 130.81, 146.83, 164.81, 146.83, 130.81, 98.0],
    leadNotes: [440.0, 523.25, 587.33, 659.25, 523.25, 440.0, 392.0, 493.88],
    ambienceKind: 'city',
  },
  candy_chaos: {
    bpm: 132,
    bassOsc: 'sine',
    leadOsc: 'triangle',
    bassNotes: [146.83, 146.83, 220.0, 196.0, 174.61, 174.61, 196.0, 220.0],
    leadNotes: [587.33, 739.99, 880.0, 739.99, 659.25, 880.0, 987.77, 880.0],
    ambienceKind: 'chime',
  },
  pirate_bay: {
    bpm: 126,
    bassOsc: 'sawtooth',
    leadOsc: 'triangle',
    bassNotes: [146.83, 146.83, 110.0, 146.83, 174.61, 164.81, 146.83, 110.0],
    leadNotes: [587.33, 659.25, 698.46, 587.33, 440.0, 523.25, 587.33, 440.0],
    ambienceKind: 'ocean',
  },
  frosty_peaks: {
    bpm: 112,
    bassOsc: 'sine',
    leadOsc: 'sine',
    bassNotes: [130.81, 196.0, 164.81, 196.0, 146.83, 220.0, 174.61, 196.0],
    leadNotes: [783.99, 659.25, 880.0, 987.77, 1046.5, 880.0, 783.99, 659.25],
    ambienceKind: 'arctic',
  },
  lava_factory: {
    bpm: 136,
    bassOsc: 'sawtooth',
    leadOsc: 'square',
    bassNotes: [82.41, 82.41, 98.0, 82.41, 110.0, 98.0, 92.5, 82.41],
    leadNotes: [329.63, 392.0, 440.0, 329.63, 493.88, 440.0, 392.0, 329.63],
    ambienceKind: 'factory',
  },
  neon_highway: {
    bpm: 138,
    bassOsc: 'sawtooth',
    leadOsc: 'sawtooth',
    bassNotes: [110.0, 110.0, 110.0, 130.81, 98.0, 98.0, 116.54, 130.81],
    leadNotes: [440.0, 659.25, 523.25, 659.25, 587.33, 783.99, 659.25, 880.0],
    ambienceKind: 'neon',
  },
  toy_room: {
    bpm: 128,
    bassOsc: 'triangle',
    leadOsc: 'sine',
    bassNotes: [164.81, 196.0, 220.0, 196.0, 146.83, 174.61, 196.0, 164.81],
    leadNotes: [659.25, 783.99, 880.0, 1046.5, 880.0, 783.99, 659.25, 587.33],
    ambienceKind: 'toy',
  },
  cosmic_chaos: {
    bpm: 122,
    bassOsc: 'sawtooth',
    leadOsc: 'sine',
    bassNotes: [98.0, 98.0, 123.47, 146.83, 110.0, 110.0, 146.83, 164.81],
    leadNotes: [392.0, 587.33, 739.99, 587.33, 440.0, 659.25, 880.0, 739.99],
    ambienceKind: 'space',
  },
};

const PHASE_OVERRIDES: Partial<Record<MusicPhase, { bpm: number; bass: number[]; lead: number[]; bassOsc: OscillatorType; leadOsc: OscillatorType }>> = {
  menu: {
    bpm: 108,
    bassOsc: 'triangle',
    leadOsc: 'sine',
    bass: [130.81, 164.81, 196.0, 146.83],
    lead: [523.25, 659.25, 587.33, 783.99],
  },
  lobby: {
    bpm: 114,
    bassOsc: 'triangle',
    leadOsc: 'triangle',
    bass: [146.83, 174.61, 220.0, 196.0],
    lead: [587.33, 698.46, 880.0, 783.99],
  },
  draft: {
    bpm: 132,
    bassOsc: 'square',
    leadOsc: 'triangle',
    bass: [164.81, 164.81, 196.0, 220.0],
    lead: [659.25, 783.99, 880.0, 987.77],
  },
  building: {
    bpm: 106,
    bassOsc: 'sine',
    leadOsc: 'sine',
    bass: [130.81, 146.83, 164.81, 146.83],
    lead: [523.25, 587.33, 659.25, 523.25],
  },
  results: {
    bpm: 118,
    bassOsc: 'triangle',
    leadOsc: 'sine',
    bass: [196.0, 220.0, 261.63, 196.0],
    lead: [783.99, 880.0, 1046.5, 987.77],
  },
};

/**
 * Original dynamic multitrack music & ambience synthesizer for all 9 MiniRun maps
 * plus gameplay phases and weather soundscapes. Smoothly crossfades without restarting
 * mid-track across respawns.
 */
export class MusicEngine {
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private phase: MusicPhase = 'menu';
  private mapId = 'sky_islands';
  private weather: WeatherKind = 'sunny';
  private active = false;
  private weatherNoiseSource: AudioBufferSourceNode | null = null;
  private weatherNoiseGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;

  constructor(
    private getCtx: () => AudioContext | null,
    private getMusicGain: () => GainNode | null,
    private getEnvGain: () => GainNode | null,
    private getWeatherGain: () => GainNode | null
  ) {}

  setPhase(next: MusicPhase): void {
    if (this.phase === next && this.active) return;
    this.phase = next;
    if (next === 'elimination') {
      this.playSting('elimination');
    } else if (next === 'victory') {
      this.playSting('victory');
    }
    this.restartLoopIfTempoChanged();
  }

  setMap(mapId: string): void {
    if (this.mapId === mapId) return;
    this.mapId = mapId;
    this.restartLoopIfTempoChanged();
  }

  setWeather(weather: WeatherKind): void {
    this.weather = weather;
    this.updateWeatherNoiseLoop();
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.restartLoopIfTempoChanged();
    this.updateWeatherNoiseLoop();
  }

  stop(): void {
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.weatherNoiseSource) {
      try {
        this.weatherNoiseSource.stop();
      } catch {
        // ignore
      }
      this.weatherNoiseSource = null;
    }
  }

  private restartLoopIfTempoChanged(): void {
    if (!this.active) return;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const score = MAP_SCORES[this.mapId] ?? MAP_SCORES.sky_islands;
    const pOv = PHASE_OVERRIDES[this.phase];
    const baseBpm = pOv ? pOv.bpm : this.phase === 'final_stretch' ? score.bpm + 14 : score.bpm;
    const stepMs = Math.max(125, Math.round((60_000 / baseBpm) / 2));

    this.timer = setInterval(() => this.tick(), stepMs);
  }

  private playNote(
    freq: number,
    dur: number,
    type: OscillatorType,
    dest: AudioNode,
    vol: number
  ): void {
    const ctx = this.getCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  private tick(): void {
    const ctx = this.getCtx();
    const mDest = this.getMusicGain();
    if (!ctx || !mDest || ctx.state !== 'running') return;

    if (this.phase === 'countdown') {
      // Tension pulse every step during 3-2-1
      const pitch = 220 + (this.step % 4) * 55;
      this.playNote(pitch, 0.14, 'triangle', mDest, 0.11);
      this.step += 1;
      return;
    }

    const score = MAP_SCORES[this.mapId] ?? MAP_SCORES.sky_islands;
    const pOv = PHASE_OVERRIDES[this.phase];
    const bassArr = pOv ? pOv.bass : score.bassNotes;
    const leadArr = pOv ? pOv.lead : score.leadNotes;
    const bassOsc = pOv ? pOv.bassOsc : score.bassOsc;
    const leadOsc = pOv ? pOv.leadOsc : score.leadOsc;

    const bassF = bassArr[this.step % bassArr.length];
    this.playNote(bassF, 0.2, bassOsc, mDest, 0.11);

    if (this.step % 2 === 0) {
      const leadF = leadArr[Math.floor(this.step / 2) % leadArr.length];
      const leadVol = this.phase === 'building' ? 0.05 : 0.075;
      this.playNote(leadF, 0.19, leadOsc, mDest, leadVol);
      if (this.phase === 'final_stretch') {
        this.playNote(leadF * 1.5, 0.11, 'sine', mDest, 0.045);
      }
    }

    // Subtle map-specific environmental accent every 8th beat
    const envDest = this.getEnvGain();
    if (envDest && this.step % 8 === 0) {
      if (score.ambienceKind === 'chime' || score.ambienceKind === 'toy') {
        this.playNote(1318.5, 0.35, 'sine', envDest, 0.04);
      } else if (score.ambienceKind === 'space' || score.ambienceKind === 'neon') {
        this.playNote(880, 0.45, 'triangle', envDest, 0.03);
      } else if (score.ambienceKind === 'factory') {
        this.playNote(110, 0.12, 'square', envDest, 0.035);
      }
    }

    this.step += 1;
  }

  private updateWeatherNoiseLoop(): void {
    const ctx = this.getCtx();
    const wDest = this.getWeatherGain();
    if (!ctx || !wDest) return;

    if (!this.weatherNoiseSource) {
      const bufSize = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.8;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(wDest);
      src.start();

      this.weatherNoiseSource = src;
      this.weatherFilter = filter;
      this.weatherNoiseGain = gain;
    }

    if (this.weatherFilter && this.weatherNoiseGain) {
      const now = ctx.currentTime;
      if (this.weather === 'rainy') {
        this.weatherFilter.frequency.setTargetAtTime(1600, now, 0.2);
        this.weatherNoiseGain.gain.setTargetAtTime(0.08, now, 0.3);
      } else if (this.weather === 'snowy') {
        this.weatherFilter.frequency.setTargetAtTime(480, now, 0.2);
        this.weatherNoiseGain.gain.setTargetAtTime(0.05, now, 0.3);
      } else if (this.weather === 'foggy') {
        this.weatherFilter.frequency.setTargetAtTime(320, now, 0.2);
        this.weatherNoiseGain.gain.setTargetAtTime(0.025, now, 0.3);
      } else {
        this.weatherNoiseGain.gain.setTargetAtTime(0.008, now, 0.3);
      }
    }
  }

  playSting(kind: 'elimination' | 'victory'): void {
    const mDest = this.getMusicGain();
    if (!mDest) return;
    if (kind === 'victory') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        setTimeout(() => this.playNote(f, 0.28, 'triangle', mDest, 0.16), idx * 95);
      });
    } else {
      [329.63, 277.18, 220.0].forEach((f, idx) => {
        setTimeout(() => this.playNote(f, 0.24, 'sawtooth', mDest, 0.12), idx * 110);
      });
    }
  }
}
