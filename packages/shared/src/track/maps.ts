import { Vec3 } from '../types/game.js';
import { compileTrackRibbons } from './spline.js';
import { TrackCheckpoint, TrackDefinition, TrackRibbon, TrackSample } from './types.js';

function checkpointFromSample(index: number, sample: TrackSample): TrackCheckpoint {
  return {
    index,
    position: { ...sample.position },
    yaw: Math.atan2(sample.tangent.x, sample.tangent.z),
    width: sample.width,
    progress: sample.progress,
  };
}

function findClosestSample(
  samples: TrackSample[],
  ribbonId: string,
  targetProgress: number
): TrackSample {
  const candidates = samples.filter((s) => s.ribbonId === ribbonId);
  let best = candidates[0] ?? samples[0];
  let bestDiff = Infinity;
  for (const s of candidates) {
    const d = Math.abs(s.progress - targetProgress);
    if (d < bestDiff) {
      bestDiff = d;
      best = s;
    }
  }
  return best;
}

function createSkyIslandsMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'sky_r1',
      progressStart: 0,
      progressEnd: 0.43,
      points: [
        { x: 0, y: 12, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 12, z: 32, width: 16, kind: 'road', guardRails: false, isProtected: false },
        { x: 4, y: 12.4, z: 62, width: 15, kind: 'road' },
        { x: 24, y: 13.8, z: 94, width: 14, kind: 'road', bankAngle: 0.11 },
        { x: 58, y: 15, z: 114, width: 14, kind: 'road', bankAngle: 0.1 },
        { x: 92, y: 16.4, z: 102, width: 15, kind: 'road', bankAngle: 0.04 },
        { x: 112, y: 17, z: 72, width: 16, kind: 'platform', guardRails: true, isProtected: true },
        { x: 114, y: 17.4, z: 46, width: 14, kind: 'ramp', isProtected: true },
        { x: 114, y: 22.0, z: 23, width: 13, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'sky_r2',
      progressStart: 0.45,
      progressEnd: 1.0,
      points: [
        { x: 114, y: 18.5, z: 9, width: 16, kind: 'platform', isProtected: true },
        { x: 112, y: 18.5, z: -24, width: 15, kind: 'road' },
        { x: 96, y: 19.2, z: -56, width: 12, kind: 'bridge', bankAngle: -0.06 },
        { x: 60, y: 20.2, z: -74, width: 11, kind: 'bridge' },
        { x: 20, y: 20.4, z: -72, width: 12, kind: 'bridge' },
        { x: -12, y: 21.4, z: -52, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -26, y: 22.0, z: -22, width: 16, kind: 'platform', isProtected: true },
        { x: -36, y: 22.3, z: 8, width: 14, kind: 'road', bankAngle: 0.06 },
        { x: -54, y: 23.0, z: 34, width: 14, kind: 'ramp', isProtected: true },
        { x: -56, y: 26.6, z: 56, width: 14, kind: 'finish', guardRails: true, isProtected: true },
        { x: -56, y: 26.6, z: 84, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -56, y: 26.6, z: 110, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'sky_shortcut',
      isAlternate: true,
      progressStart: 0.14,
      progressEnd: 0.34,
      points: [
        { x: 24, y: 13.8, z: 94, width: 9.5, kind: 'shortcut' },
        { x: 58, y: 15.2, z: 92, width: 8.5, kind: 'shortcut' },
        { x: 92, y: 16.4, z: 102, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1Sample = findClosestSample(samples, 'sky_r1', 0.34);
  const cp2Sample = findClosestSample(samples, 'sky_r2', 0.77);

  const pu1 = findClosestSample(samples, 'sky_r1', 0.11);
  const pu2 = findClosestSample(samples, 'sky_shortcut', 0.24);
  const pu3 = findClosestSample(samples, 'sky_r1', 0.23);
  const pu4 = findClosestSample(samples, 'sky_r2', 0.52);
  const pu5 = findClosestSample(samples, 'sky_r2', 0.65);
  const pu6 = findClosestSample(samples, 'sky_r2', 0.86);

  const powerUpSpawns: Vec3[] = [pu1, pu2, pu3, pu4, pu5, pu6].map((s) => ({
    x: s.position.x,
    y: s.position.y + 1.1,
    z: s.position.z,
  }));

  return {
    id: 'sky_islands',
    name: 'Sky Islands',
    description: 'Smooth floating skyways, banked cloud curves, stunt jumps, and high-flying shortcuts!',
    theme: 'sky_islands',
    difficulty: 'Easy',
    fallLimitY: -8,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1Sample), checkpointFromSample(2, cp2Sample)],
    powerUpSpawns,
    decorations: [
      { kind: 'island', position: { x: 0, y: 6, z: 25 }, scale: 28, rotationY: 0.2 },
      { kind: 'island', position: { x: 112, y: 11, z: 62 }, scale: 24, rotationY: 1.1 },
      { kind: 'island', position: { x: 114, y: 12, z: -8 }, scale: 25, rotationY: 2.3 },
      { kind: 'island', position: { x: -26, y: 16, z: -22 }, scale: 22, rotationY: 0.7 },
      { kind: 'island', position: { x: -56, y: 20, z: 86 }, scale: 26, rotationY: 1.8 },
      { kind: 'windmill', position: { x: -22, y: 14, z: 45 }, scale: 1.6, rotationY: 0.5 },
      { kind: 'windmill', position: { x: 136, y: 19, z: 56 }, scale: 1.5, rotationY: -0.9 },
      { kind: 'balloon', position: { x: 45, y: 34, z: 65 }, scale: 2.2, rotationY: 0, color: '#ff5252' },
      { kind: 'balloon', position: { x: -40, y: 38, z: 60 }, scale: 2.0, rotationY: 0.8, color: '#ffca28' },
      { kind: 'balloon', position: { x: 85, y: 36, z: -30 }, scale: 2.4, rotationY: 1.4, color: '#40c4ff' },
      { kind: 'cloud', position: { x: -60, y: 26, z: -10 }, scale: 4.5, rotationY: 0.4 },
      { kind: 'cloud', position: { x: 65, y: 28, z: 20 }, scale: 5.0, rotationY: 1.2 },
      { kind: 'cloud', position: { x: 155, y: 24, z: -20 }, scale: 4.2, rotationY: 2.0 },
      { kind: 'cloud', position: { x: 15, y: 30, z: -105 }, scale: 5.2, rotationY: 0.8 },
      { kind: 'tree', position: { x: -13, y: 12, z: 20 }, scale: 1.4, rotationY: 0.2 },
      { kind: 'tree', position: { x: 13, y: 12, z: 28 }, scale: 1.3, rotationY: 1.4 },
      { kind: 'tree', position: { x: -70, y: 26.5, z: 90 }, scale: 1.5, rotationY: 0.7 },
    ],
  };
}

function createCandyChaosMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'candy_r1',
      progressStart: 0,
      progressEnd: 0.42,
      points: [
        { x: 0, y: 8, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 8, z: 34, width: 16, kind: 'road' },
        { x: -16, y: 9, z: 72, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -50, y: 10, z: 92, width: 14, kind: 'road', bankAngle: -0.09 },
        { x: -80, y: 10.5, z: 70, width: 15, kind: 'platform', isProtected: true },
        { x: -82, y: 11.2, z: 54, width: 14, kind: 'ramp', isProtected: true },
        { x: -82, y: 15.0, z: 38, width: 13, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'candy_r2',
      progressStart: 0.44,
      progressEnd: 1.0,
      points: [
        { x: -82, y: 11, z: 24, width: 16, kind: 'platform', isProtected: true },
        { x: -80, y: 11, z: -14, width: 14, kind: 'road' },
        { x: -54, y: 12, z: -48, width: 12, kind: 'bridge', bankAngle: 0.08 },
        { x: -14, y: 12.2, z: -58, width: 12, kind: 'bridge' },
        { x: 26, y: 13, z: -44, width: 15, kind: 'platform', isProtected: true },
        { x: 46, y: 14, z: -8, width: 14, kind: 'road', bankAngle: 0.08 },
        { x: 46, y: 14.5, z: 10, width: 13, kind: 'ramp', isProtected: true },
        { x: 46, y: 17.5, z: 28, width: 14, kind: 'finish', guardRails: true, isProtected: true },
        { x: 46, y: 17.5, z: 58, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: 46, y: 17.5, z: 86, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'candy_shortcut',
      isAlternate: true,
      progressStart: 0.11,
      progressEnd: 0.33,
      points: [
        { x: -16, y: 9.0, z: 72, width: 9, kind: 'shortcut' },
        { x: -48, y: 9.8, z: 54, width: 8.5, kind: 'shortcut' },
        { x: -80, y: 10.5, z: 70, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1Sample = findClosestSample(samples, 'candy_r1', 0.31);
  const cp2Sample = findClosestSample(samples, 'candy_r2', 0.72);
  const puSamples = [
    findClosestSample(samples, 'candy_r1', 0.16),
    findClosestSample(samples, 'candy_shortcut', 0.27),
    findClosestSample(samples, 'candy_r2', 0.58),
    findClosestSample(samples, 'candy_r2', 0.8),
  ];

  return {
    id: 'candy_chaos',
    name: 'Candy Chaos',
    description: 'Sweeping chocolate highways, frosted bridges, giant donuts, and sweet shortcuts!',
    theme: 'candy_chaos',
    difficulty: 'Medium',
    fallLimitY: -10,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1Sample), checkpointFromSample(2, cp2Sample)],
    powerUpSpawns: puSamples.map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    decorations: [
      { kind: 'donut', position: { x: -42, y: 15, z: 52 }, scale: 5.5, rotationY: 0.6, color: '#ff80ab' },
      { kind: 'donut', position: { x: 10, y: 18, z: -15 }, scale: 6.0, rotationY: 1.2, color: '#80d8ff' },
      { kind: 'lollipop', position: { x: -18, y: 8, z: 16 }, scale: 2.2, rotationY: 0.3, color: '#ff4081' },
      { kind: 'lollipop', position: { x: 64, y: 14, z: 36 }, scale: 2.5, rotationY: 1.0, color: '#ffea00' },
      { kind: 'candy_cane', position: { x: -96, y: 10, z: 54 }, scale: 2.4, rotationY: 0.5 },
      { kind: 'candy_cane', position: { x: 30, y: 17, z: 66 }, scale: 2.4, rotationY: -0.4 },
      { kind: 'island', position: { x: -42, y: 3, z: 54 }, scale: 32, rotationY: 0.4 },
      { kind: 'island', position: { x: 20, y: 7, z: -12 }, scale: 30, rotationY: 1.6 },
    ],
  };
}

function createLavaFactoryMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'lava_r1',
      progressStart: 0,
      progressEnd: 0.42,
      points: [
        { x: 0, y: 10, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 10, z: 36, width: 16, kind: 'road' },
        { x: 24, y: 11, z: 68, width: 13.5, kind: 'road', bankAngle: 0.08 },
        { x: 58, y: 11.4, z: 68, width: 12.5, kind: 'bridge' },
        { x: 84, y: 13, z: 42, width: 14.5, kind: 'platform', isProtected: true },
        { x: 86, y: 13.6, z: 26, width: 13, kind: 'ramp', isProtected: true },
        { x: 86, y: 17.6, z: 10, width: 12.5, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'lava_r2',
      progressStart: 0.44,
      progressEnd: 1.0,
      points: [
        { x: 86, y: 13.5, z: -5, width: 15.5, kind: 'platform', isProtected: true },
        { x: 84, y: 13.5, z: -42, width: 13.5, kind: 'road', bankAngle: -0.08 },
        { x: 54, y: 14, z: -72, width: 11.5, kind: 'bridge' },
        { x: 10, y: 14, z: -72, width: 11.5, kind: 'bridge' },
        { x: -24, y: 15, z: -50, width: 15, kind: 'platform', isProtected: true },
        { x: -38, y: 16, z: -14, width: 13.5, kind: 'road', bankAngle: -0.08 },
        { x: -38, y: 16.5, z: 6, width: 13, kind: 'ramp', isProtected: true },
        { x: -38, y: 20, z: 24, width: 14, kind: 'finish', guardRails: true, isProtected: true },
        { x: -38, y: 20, z: 54, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -38, y: 20, z: 82, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1Sample = findClosestSample(samples, 'lava_r1', 0.3);
  const cp2Sample = findClosestSample(samples, 'lava_r2', 0.72);
  const puSamples = [
    findClosestSample(samples, 'lava_r1', 0.2),
    findClosestSample(samples, 'lava_r2', 0.5),
    findClosestSample(samples, 'lava_r2', 0.62),
    findClosestSample(samples, 'lava_r2', 0.8),
  ];

  return {
    id: 'lava_factory',
    name: 'Lava Factory',
    description: 'Curving steel catwalks over bubbling magma, industrial gears, and fiery jumps!',
    theme: 'lava_factory',
    difficulty: 'Wild',
    fallLimitY: -4,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1Sample), checkpointFromSample(2, cp2Sample)],
    powerUpSpawns: puSamples.map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    decorations: [
      { kind: 'gear', position: { x: 42, y: 8, z: 10 }, scale: 7, rotationY: 0 },
      { kind: 'gear', position: { x: -12, y: 12, z: -18 }, scale: 6, rotationY: 0.7 },
      { kind: 'pipe', position: { x: 105, y: 16, z: 18 }, scale: 2.4, rotationY: 0.4 },
      { kind: 'pipe', position: { x: -60, y: 18, z: 20 }, scale: 2.6, rotationY: -0.6 },
      { kind: 'crystal', position: { x: 26, y: 6, z: -36 }, scale: 3.5, rotationY: 0.9, color: '#ff6d00' },
      { kind: 'crystal', position: { x: -65, y: 10, z: -45 }, scale: 4.0, rotationY: 0.2, color: '#ff3d00' },
    ],
  };
}

export const BUILTIN_MAPS: Record<string, TrackDefinition> = {
  sky_islands: createSkyIslandsMap(),
  candy_chaos: createCandyChaosMap(),
  lava_factory: createLavaFactoryMap(),
};

export const BUILTIN_MAP_LIST: TrackDefinition[] = Object.values(BUILTIN_MAPS);

export function getMapById(mapId: string): TrackDefinition {
  return BUILTIN_MAPS[mapId] ?? BUILTIN_MAPS.sky_islands;
}
