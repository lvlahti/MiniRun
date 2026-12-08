import { WeatherKind } from '../types/game.js';

export interface WeatherSpec {
  id: WeatherKind;
  label: string;
  tractionMultiplier: number;
  brakeMultiplier: number;
  autoHeadlights: boolean;
  fogDensity: number;
  skyTintTop?: string;
  skyTintHorizon?: string;
  ambientIntensityMul: number;
  sunIntensityMul: number;
  wetRoad: boolean;
  snowRoad: boolean;
}

export const ALL_WEATHER_KINDS: WeatherKind[] = [
  'sunny',
  'rainy',
  'snowy',
  'foggy',
  'sunset',
  'cloudy',
  'night',
];

export const WEATHER_CONFIGS: Record<WeatherKind, WeatherSpec> = {
  sunny: {
    id: 'sunny',
    label: 'Sunny',
    tractionMultiplier: 1.0,
    brakeMultiplier: 1.0,
    autoHeadlights: false,
    fogDensity: 0.0014,
    ambientIntensityMul: 1.0,
    sunIntensityMul: 1.0,
    wetRoad: false,
    snowRoad: false,
  },
  rainy: {
    id: 'rainy',
    label: 'Rainy',
    tractionMultiplier: 0.8,
    brakeMultiplier: 0.88,
    autoHeadlights: true,
    fogDensity: 0.0032,
    skyTintTop: '#334155',
    skyTintHorizon: '#94a3b8',
    ambientIntensityMul: 0.78,
    sunIntensityMul: 0.55,
    wetRoad: true,
    snowRoad: false,
  },
  snowy: {
    id: 'snowy',
    label: 'Snowy',
    tractionMultiplier: 0.65,
    brakeMultiplier: 0.78,
    autoHeadlights: true,
    fogDensity: 0.0036,
    skyTintTop: '#64748b',
    skyTintHorizon: '#e2e8f0',
    ambientIntensityMul: 0.92,
    sunIntensityMul: 0.72,
    wetRoad: false,
    snowRoad: true,
  },
  foggy: {
    id: 'foggy',
    label: 'Foggy',
    tractionMultiplier: 1.0,
    brakeMultiplier: 1.0,
    autoHeadlights: true,
    fogDensity: 0.0092,
    skyTintTop: '#94a3b8',
    skyTintHorizon: '#e2e8f0',
    ambientIntensityMul: 0.85,
    sunIntensityMul: 0.45,
    wetRoad: false,
    snowRoad: false,
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset',
    tractionMultiplier: 1.0,
    brakeMultiplier: 1.0,
    autoHeadlights: false,
    fogDensity: 0.0022,
    skyTintTop: '#312e81',
    skyTintHorizon: '#fb923c',
    ambientIntensityMul: 0.82,
    sunIntensityMul: 0.95,
    wetRoad: false,
    snowRoad: false,
  },
  cloudy: {
    id: 'cloudy',
    label: 'Cloudy',
    tractionMultiplier: 0.98,
    brakeMultiplier: 0.98,
    autoHeadlights: false,
    fogDensity: 0.0024,
    skyTintTop: '#475569',
    skyTintHorizon: '#cbd5e1',
    ambientIntensityMul: 0.88,
    sunIntensityMul: 0.68,
    wetRoad: false,
    snowRoad: false,
  },
  night: {
    id: 'night',
    label: 'Night',
    tractionMultiplier: 1.0,
    brakeMultiplier: 1.0,
    autoHeadlights: true,
    fogDensity: 0.0038,
    skyTintTop: '#020617',
    skyTintHorizon: '#1e1b4b',
    ambientIntensityMul: 0.36,
    sunIntensityMul: 0.22,
    wetRoad: false,
    snowRoad: false,
  },
};

export function resolveWeatherPhysics(
  weather: WeatherKind,
  physicsEnabled = true,
  intensity = 0.75
): { tractionMul: number; brakeMul: number } {
  const spec = WEATHER_CONFIGS[weather] ?? WEATHER_CONFIGS.sunny;
  if (!physicsEnabled) return { tractionMul: 1.0, brakeMul: 1.0 };
  const clampedInt = Math.max(0.2, Math.min(1.0, intensity));
  // Blend between 1.0 and configured multiplier using intensity (intensity >= 0.75 preserves near-full effect)
  const scale = Math.max(0.4, clampedInt / 0.75);
  const tractionMul = Math.max(0.58, 1 - (1 - spec.tractionMultiplier) * Math.min(1.08, scale));
  const brakeMul = Math.max(0.7, 1 - (1 - spec.brakeMultiplier) * Math.min(1.08, scale));
  return {
    tractionMul: Number(tractionMul.toFixed(3)),
    brakeMul: Number(brakeMul.toFixed(3)),
  };
}

export function pickRandomWeather(pool: WeatherKind[] = ALL_WEATHER_KINDS): WeatherKind {
  return pool[Math.floor(Math.random() * pool.length)] ?? 'sunny';
}
