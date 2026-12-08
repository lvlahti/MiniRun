import { HornId, SurfaceKind, VehicleModelId, VehicleNetState, clamp } from '@rouzrun/shared';

interface EngineModelProfile {
  pitchScale: number;
  cutoffBias: number;
  decelPresence: number;
}

const MODEL_AUDIO_PROFILES: Record<VehicleModelId, EngineModelProfile> = {
  sports: { pitchScale: 1.0, cutoffBias: 1.05, decelPresence: 1.0 },
  monster_truck: { pitchScale: 0.78, cutoffBias: 0.82, decelPresence: 1.2 },
  go_kart: { pitchScale: 1.38, cutoffBias: 1.2, decelPresence: 0.7 },
  pickup: { pitchScale: 0.84, cutoffBias: 0.88, decelPresence: 1.15 },
  buggy: { pitchScale: 1.14, cutoffBias: 1.08, decelPresence: 0.9 },
  futuristic: { pitchScale: 1.24, cutoffBias: 1.22, decelPresence: 0.65 },
  police: { pitchScale: 0.96, cutoffBias: 1.0, decelPresence: 1.0 },
  minibus: { pitchScale: 0.88, cutoffBias: 0.9, decelPresence: 0.85 },
  banana: { pitchScale: 1.1, cutoffBias: 0.96, decelPresence: 0.8 },
  shopping_cart: { pitchScale: 1.28, cutoffBias: 1.14, decelPresence: 0.6 },
  toy_car: { pitchScale: 1.32, cutoffBias: 1.1, decelPresence: 0.7 },
  retro_racer: { pitchScale: 0.92, cutoffBias: 0.94, decelPresence: 1.25 },
  mini_formula: { pitchScale: 1.35, cutoffBias: 1.25, decelPresence: 1.15 },
  mini_hatch: { pitchScale: 1.12, cutoffBias: 1.0, decelPresence: 0.85 },
  bubble_car: { pitchScale: 1.22, cutoffBias: 1.05, decelPresence: 0.75 },
  retro_muscle: { pitchScale: 0.82, cutoffBias: 0.92, decelPresence: 1.35 },
  drift_coupe: { pitchScale: 1.08, cutoffBias: 1.12, decelPresence: 1.2 },
  explorer_jeep: { pitchScale: 0.86, cutoffBias: 0.88, decelPresence: 1.1 },
  camper_van: { pitchScale: 0.84, cutoffBias: 0.86, decelPresence: 0.85 },
  fire_truck: { pitchScale: 0.76, cutoffBias: 0.8, decelPresence: 1.2 },
  delivery_van: { pitchScale: 0.88, cutoffBias: 0.9, decelPresence: 0.9 },
  electric_bolt: { pitchScale: 1.36, cutoffBias: 1.3, decelPresence: 0.45 },
  duck_mobile: { pitchScale: 1.18, cutoffBias: 1.02, decelPresence: 0.8 },
  dino_mobile: { pitchScale: 0.9, cutoffBias: 0.95, decelPresence: 1.15 },
};

const ENGINE_LAYERS = [
  { key: 'idle', file: 'audio/engine/v8_idle.wav', baseRpm: 850, center: 950, width: 1350 },
  { key: 'low', file: 'audio/engine/v8_low.wav', baseRpm: 2100, center: 2250, width: 1650 },
  { key: 'mid', file: 'audio/engine/v8_mid.wav', baseRpm: 3800, center: 4000, width: 1950 },
  { key: 'high', file: 'audio/engine/v8_high.wav', baseRpm: 5750, center: 6000, width: 2200 },
  { key: 'full_throttle', file: 'audio/engine/v8_full_throttle.wav', baseRpm: 6650, center: 6800, width: 2500 },
  { key: 'decel', file: 'audio/engine/v8_decel.wav', baseRpm: 3200, center: 3400, width: 2800 },
] as const;

type EngineLayerKey = (typeof ENGINE_LAYERS)[number]['key'];

const ONESHOT_FILES = {
  shift: 'audio/engine/v8_shift.wav',
  exhaust_pop: 'audio/engine/v8_exhaust_pop.wav',
  tire_roll: 'audio/sfx/tire_roll.wav',
  tire_screech: 'audio/sfx/tire_screech.wav',
  wind_rush: 'audio/sfx/wind_rush.wav',
  nitro_whoosh: 'audio/sfx/nitro_whoosh.wav',
} as const;

type AudioBufferKey = EngineLayerKey | keyof typeof ONESHOT_FILES;

interface RemoteVoice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  panner: PannerNode;
}

/**
 * Multi-layer RPM-based V8 engine + driving SFX + 3D spatial audio system.
 * Crossfades smoothly across sampled idle, low, mid, high, full-throttle, and overrun decel layers
 * without audible loop seams or harsh synthetic buzzing.
 */
export class EngineAudioSystem {
  private buffers = new Map<AudioBufferKey, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;
  private started = false;

  // Local engine loop nodes
  private localLayers = new Map<EngineLayerKey, { src: AudioBufferSourceNode; gain: GainNode }>();
  private engineFilter: BiquadFilterNode | null = null;
  private engineMasterSub: GainNode | null = null;

  // Continuous driving SFX loops
  private tireRollSrc: AudioBufferSourceNode | null = null;
  private tireRollFilter: BiquadFilterNode | null = null;
  private tireRollGain: GainNode | null = null;

  private tireScreechSrc: AudioBufferSourceNode | null = null;
  private tireScreechGain: GainNode | null = null;

  private windSrc: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private nitroSrc: AudioBufferSourceNode | null = null;
  private nitroGain: GainNode | null = null;

  // Remote 3D spatialized engine voices (capped at 6 nearest racers)
  private remoteVoices = new Map<string, RemoteVoice>();
  private lastExhaustPopTime = 0;

  constructor(
    private getCtx: () => AudioContext | null,
    private getEngineDest: () => AudioNode | null,
    private getSfxDest: () => AudioNode | null,
    private getEnvDest: () => AudioNode | null
  ) {}

  preload(): void {
    const ctx = this.getCtx();
    if (!ctx || this.loadingPromise) return;

    const allEntries: Array<[AudioBufferKey, string]> = [
      ...ENGINE_LAYERS.map((l) => [l.key, l.file] as [AudioBufferKey, string]),
      ...(Object.entries(ONESHOT_FILES) as Array<[AudioBufferKey, string]>),
    ];

    this.loadingPromise = Promise.all(
      allEntries.map(async ([key, relPath]) => {
        try {
          const base = (import.meta.env.BASE_URL || './').trim();
          const url = new URL(`${base.endsWith('/') ? base : `${base}/`}${relPath}`, document.baseURI).toString();
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(key, buf);
        } catch {
          // Safe fallback generated below if offline/unavailable
        }
      })
    ).then(() => {
      if (this.started) this.ensureLoopsRunning();
    });
  }

  private getOrCreateFallbackBuffer(ctx: AudioContext, key: AudioBufferKey): AudioBuffer {
    const existing = this.buffers.get(key);
    if (existing) return existing;

    // Gentle filtered fallback so audio never throws even if WAV fetch hasn't finished
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.0);
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    const baseHz =
      key === 'idle'
        ? 56
        : key === 'low'
        ? 110
        : key === 'mid'
        ? 175
        : key === 'high'
        ? 250
        : key === 'full_throttle'
        ? 300
        : 140;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const tone =
        key === 'tire_roll' || key === 'wind_rush' || key === 'nitro_whoosh'
          ? (Math.random() * 2 - 1) * 0.22
          : Math.sin(2 * Math.PI * baseHz * t) * 0.25 +
            Math.sin(2 * Math.PI * baseHz * 1.5 * t) * 0.14;
      lp += 0.15 * (tone - lp);
      data[i] = lp;
    }
    return buf;
  }

  start(): void {
    this.started = true;
    this.preload();
    this.ensureLoopsRunning();
  }

  private ensureLoopsRunning(): void {
    const ctx = this.getCtx();
    const engDest = this.getEngineDest();
    const envDest = this.getEnvDest();
    const sfxDest = this.getSfxDest();
    if (!ctx || !engDest || !envDest || !sfxDest) return;

    // Wait until buffers decoded (or use fallback once loaded)
    if (this.buffers.size === 0) return;

    if (!this.engineMasterSub) {
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 1800;
      this.engineFilter.Q.value = 0.7;

      this.engineMasterSub = ctx.createGain();
      this.engineMasterSub.gain.value = 0;

      this.engineFilter.connect(this.engineMasterSub);
      this.engineMasterSub.connect(engDest);
    }

    for (const layer of ENGINE_LAYERS) {
      if (this.localLayers.has(layer.key)) continue;
      const buf = this.getOrCreateFallbackBuffer(ctx, layer.key);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.engineFilter!);
      src.start();
      this.localLayers.set(layer.key, { src, gain: g });
    }

    if (!this.tireRollSrc) {
      const src = ctx.createBufferSource();
      src.buffer = this.getOrCreateFallbackBuffer(ctx, 'tire_roll');
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 260;
      f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(envDest);
      src.start();
      this.tireRollSrc = src;
      this.tireRollFilter = f;
      this.tireRollGain = g;
    }

    if (!this.tireScreechSrc) {
      const src = ctx.createBufferSource();
      src.buffer = this.getOrCreateFallbackBuffer(ctx, 'tire_screech');
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(sfxDest);
      src.start();
      this.tireScreechSrc = src;
      this.tireScreechGain = g;
    }

    if (!this.windSrc) {
      const src = ctx.createBufferSource();
      src.buffer = this.getOrCreateFallbackBuffer(ctx, 'wind_rush');
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 600;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(envDest);
      src.start();
      this.windSrc = src;
      this.windFilter = f;
      this.windGain = g;
    }

    if (!this.nitroSrc) {
      const src = ctx.createBufferSource();
      src.buffer = this.getOrCreateFallbackBuffer(ctx, 'nitro_whoosh');
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(sfxDest);
      src.start();
      this.nitroSrc = src;
      this.nitroGain = g;
    }
  }

  updateLocalVehicle(params: {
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
    const ctx = this.getCtx();
    if (!ctx) return;
    if (params.active && this.localLayers.size === 0 && this.buffers.size > 0) {
      this.ensureLoopsRunning();
    }

    const tNow = ctx.currentTime;
    if (!params.active) {
      this.engineMasterSub?.gain.setTargetAtTime(0, tNow, 0.08);
      this.tireRollGain?.gain.setTargetAtTime(0, tNow, 0.06);
      this.tireScreechGain?.gain.setTargetAtTime(0, tNow, 0.05);
      this.windGain?.gain.setTargetAtTime(0, tNow, 0.08);
      this.nitroGain?.gain.setTargetAtTime(0, tNow, 0.06);
      return;
    }

    const prof = MODEL_AUDIO_PROFILES[params.modelId] ?? MODEL_AUDIO_PROFILES.sports;
    const rpm = clamp(params.rpm, 850, 7800);
    const load = clamp(params.throttle + (params.isBoosting ? 0.35 : 0), 0, 1);
    const coasting = params.throttle < 0.08 && params.speed > 5 && rpm > 2100;

    // Smooth equal-power triangular/cosine layer weighting
    let weightSum = 0;
    const weights: Record<EngineLayerKey, number> = {
      idle: 0,
      low: 0,
      mid: 0,
      high: 0,
      full_throttle: 0,
      decel: 0,
    };

    for (const layer of ENGINE_LAYERS) {
      if (layer.key === 'full_throttle') {
        const rpmMask = clamp((rpm - 4200) / 2600, 0, 1);
        weights[layer.key] = rpmMask * Math.pow(load, 1.3) * 0.95;
      } else if (layer.key === 'decel') {
        const decelRpmMask = clamp(1 - Math.abs(rpm - layer.center) / layer.width, 0, 1);
        weights[layer.key] = coasting ? decelRpmMask * 0.95 * prof.decelPresence : 0.02;
      } else {
        const dist = Math.abs(rpm - layer.center) / layer.width;
        const w = Math.max(0, Math.cos(Math.min(1, dist) * (Math.PI * 0.5)));
        weights[layer.key] = w * (coasting ? 0.45 : 1.0);
      }
      weightSum += weights[layer.key];
    }

    const norm = weightSum > 0.001 ? 1 / Math.max(0.85, weightSum) : 1;
    for (const layer of ENGINE_LAYERS) {
      const node = this.localLayers.get(layer.key);
      if (!node) continue;
      const ratio = clamp((rpm / layer.baseRpm) * prof.pitchScale, 0.55, 1.75);
      node.src.playbackRate.setTargetAtTime(ratio, tNow, 0.045);
      const gainVal = Math.sqrt(clamp(weights[layer.key] * norm, 0, 1)) * 0.55;
      node.gain.gain.setTargetAtTime(gainVal, tNow, 0.055);
    }

    // Load- & throttle-responsive warmth filter + presence gain
    if (this.engineFilter && this.engineMasterSub) {
      const filterHz = (850 + (rpm / 7800) * 2100 + load * 1250) * prof.cutoffBias;
      this.engineFilter.frequency.setTargetAtTime(clamp(filterHz, 650, 5200), tNow, 0.05);
      const masterEngineVol = 0.24 + load * 0.16 + (rpm / 7800) * 0.08 + (params.isBoosting ? 0.06 : 0);
      this.engineMasterSub.gain.setTargetAtTime(masterEngineVol, tNow, 0.05);
    }

    // Tire rolling sound (surface-aware filtering)
    if (this.tireRollGain && this.tireRollFilter && this.tireRollSrc) {
      const rollLevel = params.isGrounded ? clamp(params.speed / 32, 0, 1) * 0.18 : 0;
      const surfFreq =
        params.surfaceType === 'ice'
          ? 780
          : params.surfaceType === 'grass'
          ? 180
          : params.surfaceType === 'sand'
          ? 150
          : params.surfaceType === 'metal'
          ? 420
          : params.surfaceType === 'oil'
          ? 210
          : 270;
      this.tireRollFilter.frequency.setTargetAtTime(surfFreq + params.speed * 4, tNow, 0.08);
      this.tireRollSrc.playbackRate.setTargetAtTime(0.75 + clamp(params.speed / 45, 0, 0.9), tNow, 0.08);
      this.tireRollGain.gain.setTargetAtTime(rollLevel, tNow, 0.07);
    }

    // Tire screech on drift / high tire slip (suppressed on slippery ice/oil)
    if (this.tireScreechGain && this.tireScreechSrc) {
      const canScreech =
        params.isGrounded &&
        params.surfaceType !== 'ice' &&
        params.surfaceType !== 'oil' &&
        (params.isDrifting || params.tireSlip > 0.22);
      const screechLevel = canScreech
        ? clamp(params.tireSlip * 0.28 + (params.isDrifting ? 0.12 : 0), 0, 0.3)
        : 0;
      this.tireScreechSrc.playbackRate.setTargetAtTime(
        0.92 + clamp(params.speed / 70, 0, 0.25),
        tNow,
        0.06
      );
      this.tireScreechGain.gain.setTargetAtTime(screechLevel, tNow, 0.05);
    }

    // Wind rush increases smoothly with speed & airborne height
    if (this.windGain && this.windFilter) {
      const airBoost = params.isGrounded ? 1.0 : 1.35;
      const windLevel = clamp((params.speed - 8) / 36, 0, 1) * 0.2 * airBoost;
      this.windFilter.frequency.setTargetAtTime(350 + params.speed * 26, tNow, 0.08);
      this.windGain.gain.setTargetAtTime(windLevel, tNow, 0.08);
    }

    // Nitro boost layer
    if (this.nitroGain && this.nitroSrc) {
      this.nitroSrc.playbackRate.setTargetAtTime(params.isBoosting ? 1.08 : 0.95, tNow, 0.06);
      this.nitroGain.gain.setTargetAtTime(params.isBoosting ? 0.28 : 0, tNow, 0.06);
    }
  }

  updateListener(pos: { x: number; y: number; z: number }, forward: { x: number; y: number; z: number }, up: { x: number; y: number; z: number }): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const listener = ctx.listener;
    if (listener.positionX) {
      const t = ctx.currentTime;
      listener.positionX.setTargetAtTime(pos.x, t, 0.02);
      listener.positionY.setTargetAtTime(pos.y, t, 0.02);
      listener.positionZ.setTargetAtTime(pos.z, t, 0.02);
      listener.forwardX.setTargetAtTime(forward.x, t, 0.02);
      listener.forwardY.setTargetAtTime(forward.y, t, 0.02);
      listener.forwardZ.setTargetAtTime(forward.z, t, 0.02);
      listener.upX.setTargetAtTime(up.x, t, 0.02);
      listener.upY.setTargetAtTime(up.y, t, 0.02);
      listener.upZ.setTargetAtTime(up.z, t, 0.02);
    }
  }

  updateRemoteEngines(
    remotes: Array<{ playerId: string; state: VehicleNetState; modelId: VehicleModelId }>,
    listenerPos: { x: number; y: number; z: number }
  ): void {
    const ctx = this.getCtx();
    const engDest = this.getEngineDest();
    if (!ctx || !engDest || this.buffers.size === 0) return;

    const sorted = [...remotes]
      .filter((r) => r.state.respawnTimer <= 0 && !r.state.finished)
      .map((r) => ({
        ...r,
        dist: Math.hypot(
          r.state.position.x - listenerPos.x,
          r.state.position.y - listenerPos.y,
          r.state.position.z - listenerPos.z
        ),
      }))
      .filter((r) => r.dist < 75)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 6);

    const activeIds = new Set(sorted.map((s) => s.playerId));
    for (const [pid, voice] of this.remoteVoices.entries()) {
      if (!activeIds.has(pid)) {
        try {
          voice.src.stop();
        } catch {
          // ignore
        }
        voice.panner.disconnect();
        this.remoteVoices.delete(pid);
      }
    }

    const tNow = ctx.currentTime;
    for (const r of sorted) {
      let voice = this.remoteVoices.get(r.playerId);
      if (!voice) {
        const src = ctx.createBufferSource();
        src.buffer = this.getOrCreateFallbackBuffer(ctx, 'mid');
        src.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0;
        const panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 7;
        panner.maxDistance = 75;
        panner.rolloffFactor = 1.3;

        src.connect(g);
        g.connect(panner);
        panner.connect(engDest);
        src.start();
        voice = { src, gain: g, panner };
        this.remoteVoices.set(r.playerId, voice);
      }

      const prof = MODEL_AUDIO_PROFILES[r.modelId] ?? MODEL_AUDIO_PROFILES.sports;
      const rpm = clamp(r.state.rpm || 1800, 900, 7600);
      voice.src.playbackRate.setTargetAtTime(clamp((rpm / 3800) * prof.pitchScale, 0.45, 1.85), tNow, 0.06);
      voice.gain.gain.setTargetAtTime(0.24, tNow, 0.06);
      if (voice.panner.positionX) {
        voice.panner.positionX.setTargetAtTime(r.state.position.x, tNow, 0.04);
        voice.panner.positionY.setTargetAtTime(r.state.position.y, tNow, 0.04);
        voice.panner.positionZ.setTargetAtTime(r.state.position.z, tNow, 0.04);
      }
    }
  }

  playGearShift(upshift: boolean): void {
    const ctx = this.getCtx();
    const sfxDest = this.getSfxDest();
    if (!ctx || !sfxDest) return;
    const buf = this.buffers.get('shift');
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = upshift ? 1.05 : 0.88;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    src.connect(g);
    g.connect(sfxDest);
    src.start();
  }

  playExhaustPop(intensity = 0.7): void {
    const ctx = this.getCtx();
    const sfxDest = this.getSfxDest();
    if (!ctx || !sfxDest) return;
    const now = performance.now();
    if (now - this.lastExhaustPopTime < 450) return;
    this.lastExhaustPopTime = now;
    const buf = this.buffers.get('exhaust_pop');
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.9 + Math.random() * 0.22;
    const g = ctx.createGain();
    g.gain.value = clamp(0.16 * intensity, 0.06, 0.22);
    src.connect(g);
    g.connect(sfxDest);
    src.start();
  }

  playSpatialOneShot(
    pos: { x: number; y: number; z: number },
    fn: (dest: AudioNode) => void
  ): void {
    const ctx = this.getCtx();
    const sfxDest = this.getSfxDest();
    if (!ctx || !sfxDest) return;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 8;
    panner.maxDistance = 80;
    panner.rolloffFactor = 1.2;
    if (panner.positionX) {
      panner.positionX.value = pos.x;
      panner.positionY.value = pos.y;
      panner.positionZ.value = pos.z;
    }
    panner.connect(sfxDest);
    fn(panner);
    setTimeout(() => panner.disconnect(), 1200);
  }

  disposeRemote(): void {
    for (const voice of this.remoteVoices.values()) {
      try {
        voice.src.stop();
      } catch {
        // ignore
      }
      voice.panner.disconnect();
    }
    this.remoteVoices.clear();
  }

  static _unused(_h: HornId): void {
    void _h;
  }
}
