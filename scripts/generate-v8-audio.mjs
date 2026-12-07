#!/usr/bin/env node
/**
 * Procedural Cross-Plane 90-Degree Naturally Aspirated V8 & Driving SFX Generator
 * Generates seamless 22050 Hz 16-bit mono PCM WAV loops in packages/client/public/audio/.
 * Output assets are original procedural works dedicated under CC0 1.0 Universal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ENGINE_DIR = path.join(ROOT, 'packages', 'client', 'public', 'audio', 'engine');
const SFX_DIR = path.join(ROOT, 'packages', 'client', 'public', 'audio', 'sfx');

fs.mkdirSync(ENGINE_DIR, { recursive: true });
fs.mkdirSync(SFX_DIR, { recursive: true });

const SAMPLE_RATE = 22050;

function writeWavMono16(filePath, floatSamples, sampleRate = SAMPLE_RATE) {
  const n = floatSamples.length;
  const dataBytes = n * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM
  buf.writeUInt16LE(1, 20); // format 1 = PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(floatSamples[i]));
  const gain = peak > 0.001 ? 0.84 / peak : 1.0;

  for (let i = 0; i < n; i++) {
    const clamped = Math.max(-1, Math.min(1, floatSamples[i] * gain));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, buf);
  return (buf.length / 1024).toFixed(1);
}

// Deterministic PRNG for reproducible texture without buzzing artifacts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a seamless periodic loop using an exact integer number of 720-degree 4-stroke cycles.
 * Cross-plane V8 firing schedule across 720 degrees:
 *   Bank A cylinders: 0, 180, 270, 450 deg (unequal spacing -> unmistakable V8 lope!)
 *   Bank B cylinders: 90, 360, 540, 630 deg
 */
function synthesizeV8Loop(opts) {
  const {
    rpm,
    approxSec,
    load, // 0..1
    intakeMix,
    exhaustMix,
    burble,
    cutoffHz,
    seed,
  } = opts;

  const cycleSec = 120 / rpm; // seconds per 720° 4-stroke cycle
  const cycles = Math.max(4, Math.round(approxSec / cycleSec));
  const durationSec = cycles * cycleSec;
  const N = Math.round(durationSec * SAMPLE_RATE);
  const samples = new Float32Array(N);
  const rand = mulberry32(seed);

  // Cylinder firing angles (radians in [0, 2*PI) representing 720 deg cycle)
  const bankA = [0, Math.PI * 0.5, Math.PI * 0.75, Math.PI * 1.25];
  const bankB = [Math.PI * 0.25, Math.PI, Math.PI * 1.5, Math.PI * 1.75];

  // Low-frequency smooth mechanical flutter per cycle (wrapped smoothly)
  const modPhase = rand() * Math.PI * 2;
  const f1 = rpm / 60; // crankshaft Hz
  const fHalf = f1 * 0.5; // camshaft (4-stroke) Hz
  const fFire = f1 * 4; // 8 ignitions per 2 revs = 4 * crank Hz

  // 1-pole state-variable style smooth filter state
  let lp1 = 0;
  let lp2 = 0;
  let hp1 = 0;
  let prevX = 0;
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / SAMPLE_RATE;
  const alphaLp = dt / (rc + dt);

  // Subtle pink-filtered noise for intake aspiration (made periodic over N)
  const rawNoise = new Float32Array(N);
  let p0 = 0, p1 = 0, p2 = 0;
  for (let i = 0; i < N; i++) {
    const white = rand() * 2 - 1;
    p0 = 0.996 * p0 + white * 0.06;
    p1 = 0.97 * p1 + white * 0.14;
    p2 = 0.85 * p2 + white * 0.22;
    rawNoise[i] = p0 + p1 * 0.65 + p2 * 0.35;
  }

  // Helmholtz body & muffler resonance accumulators (run two passes so wrap is 100% seamless)
  let resA = 0, resAV = 0;
  let resB = 0, resBV = 0;
  const omegaResA = 2 * Math.PI * Math.min(260, 72 + f1 * 1.45);
  const omegaResB = 2 * Math.PI * Math.min(420, 128 + f1 * 2.1);

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      const t = (i / N) * durationSec;
      const cycleAngle = ((t / cycleSec) % 1) * Math.PI * 2;

      // Sum cylinder pressure pulses from Bank A & Bank B
      let bankAPulse = 0;
      for (let c = 0; c < 4; c++) {
        let dA = cycleAngle - bankA[c];
        if (dA < 0) dA += Math.PI * 2;
        if (dA < 0.85) {
          bankAPulse += Math.sin(dA * 3.9) * Math.exp(-dA * (4.2 - load * 1.4));
        }
        let dB = cycleAngle - bankB[c];
        if (dB < 0) dB += Math.PI * 2;
        if (dB < 0.85) {
          bankB[c];
          bankAPulse += 0.92 * Math.sin(dB * 4.1) * Math.exp(-dB * (4.0 - load * 1.3));
        }
      }

      // Warm harmonic foundation (cam subharmonic + crank + firing + octave, cosine-phased for punchy round tone)
      const wobble = 1 + 0.08 * Math.sin(2 * Math.PI * fHalf * t + modPhase);
      const subHarm = 0.34 * Math.sin(2 * Math.PI * fHalf * t);
      const crankHarm = 0.42 * Math.sin(2 * Math.PI * f1 * t + 0.4);
      const bankHarm = 0.28 * Math.sin(2 * Math.PI * (f1 * 1.5) * t);
      const fireHarm1 = 0.46 * Math.sin(2 * Math.PI * fFire * t);
      const fireHarm2 = (0.16 + 0.14 * load) * Math.sin(2 * Math.PI * (fFire * 2) * t + 0.3);
      const fireHarm3 = (0.06 + 0.09 * load) * Math.sin(2 * Math.PI * (fFire * 3) * t + 0.7);

      const coreCombustion =
        (bankAPulse * 0.48 + subHarm + crankHarm + bankHarm + fireHarm1 + fireHarm2 + fireHarm3) *
        wobble;

      // Damped dual exhaust chamber resonators
      const fA = (coreCombustion - resA) * omegaResA * omegaResA - resAV * (omegaResA * 0.46);
      resAV += fA * dt;
      resA += resAV * dt;

      const fB = (coreCombustion - resB) * omegaResB * omegaResB - resBV * (omegaResB * 0.52);
      resBV += fB * dt;
      resB += resBV * dt;

      // Smooth warm muffler saturation (keeps timbre rich & silky, never harsh buzzing)
      const muffler = Math.tanh((coreCombustion * 0.55 + resA * 0.42 + resB * 0.25) * (0.9 + load * 0.55));

      // Intake air roar + overrun burble modulation
      const intakeMod = 0.65 + 0.35 * Math.sin(2 * Math.PI * fFire * t);
      const intake = rawNoise[i] * intakeMix * intakeMod;

      let burbleSignal = 0;
      if (burble > 0) {
        const popEnv = Math.max(0, Math.sin(2 * Math.PI * (fHalf * 3) * t + rawNoise[i] * 2.5));
        burbleSignal = Math.pow(popEnv, 5) * rawNoise[i] * burble;
      }

      const rawMix = muffler * exhaustMix + intake + burbleSignal;

      // Dual-pole warm low-pass roll-off + DC-blocking high-pass at 32 Hz
      lp1 += alphaLp * (rawMix - lp1);
      lp2 += alphaLp * (lp1 - lp2);
      hp1 = 0.991 * (hp1 + lp2 - prevX);
      prevX = lp2;

      if (pass === 1) {
        samples[i] = hp1;
      }
    }
  }

  // Periodic loop micro-crossfade across edges (32 samples) so sample 0 and N-1 meet smoothly
  const edge = 32;
  for (let i = 0; i < edge; i++) {
    const a = i / edge;
    const prevIdx = (N - edge + i) % N;
    samples[i] = samples[i] * a + samples[prevIdx] * (1 - a) * 0.2 + samples[i] * 0.2;
  }

  return samples;
}

function synthesizeGearShift(seed) {
  const N = Math.round(0.22 * SAMPLE_RATE);
  const out = new Float32Array(N);
  const rand = mulberry32(seed);
  let lp = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SAMPLE_RATE;
    const thudEnv = Math.exp(-t * 28);
    const blipEnv = Math.sin(Math.min(1, t / 0.16) * Math.PI) * Math.exp(-t * 9);
    const thud = Math.sin(2 * Math.PI * (92 - t * 180) * t) * thudEnv;
    const clunk = (rand() * 2 - 1) * Math.exp(-t * 45) * 0.35;
    const blip = Math.sin(2 * Math.PI * (165 + t * 140) * t) * blipEnv * 0.55;
    const x = thud + clunk + blip;
    lp += 0.24 * (x - lp);
    out[i] = lp;
  }
  return out;
}

function synthesizeExhaustPop(seed) {
  const N = Math.round(0.18 * SAMPLE_RATE);
  const out = new Float32Array(N);
  const rand = mulberry32(seed);
  let lp = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * 32) + 0.5 * Math.exp(-Math.pow((t - 0.045) * 45, 2));
    const pop = Math.sin(2 * Math.PI * (135 - t * 240) * t) * 0.75 + (rand() * 2 - 1) * 0.65;
    lp += 0.28 * (pop * env - lp);
    out[i] = lp;
  }
  return out;
}

function synthesizeSeamlessFilteredNoiseLoop(approxSec, opts) {
  const N = Math.round(approxSec * SAMPLE_RATE);
  const out = new Float32Array(N);
  const rand = mulberry32(opts.seed);
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) raw[i] = rand() * 2 - 1;

  // Periodic wrap pass
  let b1 = 0, b2 = 0, b3 = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      const t = i / SAMPLE_RATE;
      const w = raw[i];
      if (opts.kind === 'tire_roll') {
        b1 = 0.965 * b1 + w * 0.08;
        b2 = 0.88 * b2 + w * 0.05;
        const hum = Math.sin(2 * Math.PI * (94 * (Math.round(approxSec * 94) / (approxSec * 94))) * t) * 0.14;
        if (pass === 1) out[i] = b1 * 0.8 + b2 * 0.35 + hum;
      } else if (opts.kind === 'tire_screech') {
        // Multi-mode resonant slip squeal + rubber scrub noise
        b1 = 0.94 * b1 + w * 0.09;
        const nMod = 0.75 + 0.25 * b1 * 3.5;
        const m1 = Math.sin(2 * Math.PI * 740 * t + b1 * 2.1);
        const m2 = Math.sin(2 * Math.PI * 1190 * t + b1 * 1.4) * 0.65;
        const m3 = Math.sin(2 * Math.PI * 1680 * t) * 0.25;
        const scrub = (b2 = 0.78 * b2 + w * 0.22);
        const mix = (m1 + m2 + m3) * nMod * 0.42 + scrub * 0.35;
        b3 += 0.35 * (mix - b3);
        if (pass === 1) out[i] = Math.tanh(b3 * 1.2);
      } else if (opts.kind === 'wind_rush') {
        b1 = 0.985 * b1 + w * 0.04;
        b2 = 0.91 * b2 + w * 0.09;
        const gust = 0.82 + 0.18 * Math.sin(2 * Math.PI * (1 / approxSec) * 2 * t);
        if (pass === 1) out[i] = (b1 * 0.9 + b2 * 0.35) * gust;
      } else {
        // nitro_whoosh
        b1 = 0.975 * b1 + w * 0.07;
        b2 = 0.86 * b2 + w * 0.14;
        const jetTone = Math.sin(2 * Math.PI * 110 * t) * 0.22 + Math.sin(2 * Math.PI * 220 * t) * 0.12;
        if (pass === 1) out[i] = Math.tanh((b1 * 0.95 + b2 * 0.55 + jetTone) * 1.15);
      }
    }
  }
  return out;
}

const manifest = [
  { dir: ENGINE_DIR, name: 'v8_idle.wav', fn: () => synthesizeV8Loop({ rpm: 850, approxSec: 2.8, load: 0.18, intakeMix: 0.04, exhaustMix: 0.95, burble: 0.06, cutoffHz: 950, seed: 101 }) },
  { dir: ENGINE_DIR, name: 'v8_low.wav', fn: () => synthesizeV8Loop({ rpm: 2100, approxSec: 2.2, load: 0.42, intakeMix: 0.07, exhaustMix: 0.95, burble: 0.02, cutoffHz: 1550, seed: 202 }) },
  { dir: ENGINE_DIR, name: 'v8_mid.wav', fn: () => synthesizeV8Loop({ rpm: 3800, approxSec: 1.9, load: 0.62, intakeMix: 0.12, exhaustMix: 0.92, burble: 0, cutoffHz: 2300, seed: 303 }) },
  { dir: ENGINE_DIR, name: 'v8_high.wav', fn: () => synthesizeV8Loop({ rpm: 5750, approxSec: 1.7, load: 0.82, intakeMix: 0.18, exhaustMix: 0.9, burble: 0, cutoffHz: 3200, seed: 404 }) },
  { dir: ENGINE_DIR, name: 'v8_full_throttle.wav', fn: () => synthesizeV8Loop({ rpm: 6650, approxSec: 1.7, load: 1.0, intakeMix: 0.26, exhaustMix: 0.92, burble: 0, cutoffHz: 3750, seed: 505 }) },
  { dir: ENGINE_DIR, name: 'v8_decel.wav', fn: () => synthesizeV8Loop({ rpm: 3200, approxSec: 2.0, load: 0.12, intakeMix: 0.05, exhaustMix: 0.9, burble: 0.36, cutoffHz: 1450, seed: 606 }) },
  { dir: ENGINE_DIR, name: 'v8_shift.wav', fn: () => synthesizeGearShift(707) },
  { dir: ENGINE_DIR, name: 'v8_exhaust_pop.wav', fn: () => synthesizeExhaustPop(808) },
  { dir: SFX_DIR, name: 'tire_roll.wav', fn: () => synthesizeSeamlessFilteredNoiseLoop(1.8, { kind: 'tire_roll', seed: 901 }) },
  { dir: SFX_DIR, name: 'tire_screech.wav', fn: () => synthesizeSeamlessFilteredNoiseLoop(1.6, { kind: 'tire_screech', seed: 902 }) },
  { dir: SFX_DIR, name: 'wind_rush.wav', fn: () => synthesizeSeamlessFilteredNoiseLoop(2.0, { kind: 'wind_rush', seed: 903 }) },
  { dir: SFX_DIR, name: 'nitro_whoosh.wav', fn: () => synthesizeSeamlessFilteredNoiseLoop(1.6, { kind: 'nitro_whoosh', seed: 904 }) },
];

let totalKb = 0;
for (const item of manifest) {
  const data = item.fn();
  const kb = Number(writeWavMono16(path.join(item.dir, item.name), data));
  totalKb += kb;
  console.log(`Generated ${path.relative(ROOT, path.join(item.dir, item.name))} (${kb} KB)`);
}
console.log(`Total audio bundle: ${(totalKb / 1024).toFixed(2)} MB across ${manifest.length} WAV files.`);
