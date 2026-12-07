import { Vec3 } from '../types/game.js';
import { recommendRaceDurationSec } from '../physics/vehicleConfig.js';
import { computeTrackRouteLength } from './geometry.js';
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

function finalizeMapMetadata(track: TrackDefinition): TrackDefinition {
  const routeLengthMeters = computeTrackRouteLength({
    samples: track.samples,
    segments: track.segments,
  });
  const estimatedDurationSec = Math.max(
    25,
    Math.round(recommendRaceDurationSec(routeLengthMeters, 80) * 0.52)
  );
  return {
    ...track,
    routeLengthMeters,
    estimatedDurationSec,
  };
}

// =====================================================================
// SMALL MAPS (3) — ~480–620m, quick 25–40s sprints
// =====================================================================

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
        { x: 114, y: 21.6, z: 24, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'sky_r2',
      progressStart: 0.45,
      progressEnd: 1.0,
      points: [
        { x: 114, y: 18.2, z: 10, width: 16, kind: 'platform', isProtected: true },
        { x: 112, y: 18.2, z: -24, width: 15, kind: 'road' },
        { x: 96, y: 19.0, z: -56, width: 12.5, kind: 'bridge', bankAngle: -0.06 },
        { x: 60, y: 20.0, z: -74, width: 12, kind: 'bridge' },
        { x: 20, y: 20.2, z: -72, width: 12.5, kind: 'bridge' },
        { x: -12, y: 21.2, z: -52, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -26, y: 21.8, z: -22, width: 16, kind: 'platform', isProtected: true },
        { x: -36, y: 22.1, z: 8, width: 14, kind: 'road', bankAngle: 0.06 },
        { x: -54, y: 22.8, z: 34, width: 14, kind: 'ramp', isProtected: true },
        { x: -56, y: 25.8, z: 54, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -56, y: 25.8, z: 84, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -56, y: 25.8, z: 110, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'sky_shortcut',
      isAlternate: true,
      progressStart: 0.14,
      progressEnd: 0.34,
      points: [
        { x: 24, y: 13.8, z: 94, width: 9.5, kind: 'shortcut' },
        { x: 58, y: 15.2, z: 92, width: 8.8, kind: 'shortcut' },
        { x: 92, y: 16.4, z: 102, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'sky_r1', 0.34);
  const cp2 = findClosestSample(samples, 'sky_r2', 0.77);

  const powerUpSpawns: Vec3[] = [
    findClosestSample(samples, 'sky_r1', 0.11),
    findClosestSample(samples, 'sky_shortcut', 0.24),
    findClosestSample(samples, 'sky_r1', 0.23),
    findClosestSample(samples, 'sky_r2', 0.52),
    findClosestSample(samples, 'sky_r2', 0.65),
    findClosestSample(samples, 'sky_r2', 0.86),
  ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z }));

  return finalizeMapMetadata({
    id: 'sky_islands',
    name: 'Sky Playground',
    description: 'Floating pastel islands in open air with cloud curves, gentle stunt jumps, and a breezy shortcut!',
    theme: 'sky_islands',
    sizeCategory: 'small',
    difficulty: 'Easy',
    fallLimitY: -8,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns,
    bounceZones: [
      { id: 'sky_cloud_bounce', center: { x: 40, y: 20.1, z: -73 }, radius: 5.2, impulseY: 13.5 },
    ],
    spectatorCameras: [
      { label: 'Cloud Overlook', position: { x: 45, y: 52, z: 20 }, lookAt: { x: 35, y: 16, z: 15 } },
      { label: 'Ramp Approach', position: { x: 145, y: 36, z: 30 }, lookAt: { x: 114, y: 19, z: 18 } },
    ],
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
      { kind: 'tree', position: { x: -13, y: 12, z: 20 }, scale: 1.4, rotationY: 0.2 },
      { kind: 'tree', position: { x: 13, y: 12, z: 28 }, scale: 1.3, rotationY: 1.4 },
      { kind: 'tree', position: { x: -70, y: 26.5, z: 90 }, scale: 1.5, rotationY: 0.7 },
    ],
  });
}

function createMiniTownMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'town_r1',
      progressStart: 0,
      progressEnd: 0.52,
      points: [
        { x: 0, y: 14, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 14, z: 36, width: 17, kind: 'road', guardRails: true },
        { x: 0, y: 14.5, z: 72, width: 16, kind: 'road' },
        { x: -24, y: 15.2, z: 102, width: 15, kind: 'road', bankAngle: -0.09 },
        { x: -62, y: 15.8, z: 104, width: 15, kind: 'platform', guardRails: true, isProtected: true },
        { x: -94, y: 16.0, z: 80, width: 14.5, kind: 'road', bankAngle: -0.08 },
        { x: -102, y: 16.0, z: 42, width: 14, kind: 'bridge' },
      ],
    },
    {
      id: 'town_r2',
      progressStart: 0.52,
      progressEnd: 1.0,
      points: [
        { x: -102, y: 16.0, z: 42, width: 14, kind: 'bridge' },
        { x: -98, y: 16.4, z: 4, width: 15, kind: 'road' },
        { x: -76, y: 17.0, z: -30, width: 14, kind: 'road', bankAngle: -0.08 },
        { x: -38, y: 17.5, z: -42, width: 14.5, kind: 'platform', isProtected: true },
        { x: 2, y: 18.0, z: -34, width: 14, kind: 'road' },
        { x: 30, y: 18.8, z: -6, width: 14.5, kind: 'ramp', isProtected: true },
        { x: 38, y: 21.0, z: 22, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: 38, y: 21.0, z: 54, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: 38, y: 21.0, z: 82, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'town_alley',
      isAlternate: true,
      progressStart: 0.16,
      progressEnd: 0.42,
      points: [
        { x: -24, y: 15.2, z: 102, width: 9.5, kind: 'shortcut' },
        { x: -58, y: 15.6, z: 74, width: 8.8, kind: 'shortcut' },
        { x: -94, y: 16.0, z: 80, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'town_r1', 0.36);
  const cp2 = findClosestSample(samples, 'town_r2', 0.78);

  return finalizeMapMetadata({
    id: 'mini_town',
    name: 'Mini Town',
    description: 'Sky-high neighborhood streets with cozy cottages, parkway flyovers, and a back-alley shortcut.',
    theme: 'cartoon_city',
    sizeCategory: 'small',
    difficulty: 'Easy',
    fallLimitY: -6,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      findClosestSample(samples, 'town_r1', 0.14),
      findClosestSample(samples, 'town_alley', 0.28),
      findClosestSample(samples, 'town_r2', 0.62),
      findClosestSample(samples, 'town_r2', 0.86),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    spectatorCameras: [
      { label: 'Town Square', position: { x: -35, y: 50, z: 35 }, lookAt: { x: -45, y: 16, z: 40 } },
      { label: 'Main Street', position: { x: 25, y: 40, z: 90 }, lookAt: { x: 0, y: 15, z: 45 } },
    ],
    decorations: [
      { kind: 'island', position: { x: 0, y: 8, z: 32 }, scale: 30, rotationY: 0 },
      { kind: 'island', position: { x: -64, y: 10, z: 98 }, scale: 26, rotationY: 0.7 },
      { kind: 'island', position: { x: -38, y: 11.5, z: -36 }, scale: 25, rotationY: 1.4 },
      { kind: 'island', position: { x: 38, y: 15, z: 54 }, scale: 28, rotationY: 0.3 },
      { kind: 'house', position: { x: -16, y: 14.5, z: 42 }, scale: 2.2, rotationY: 1.5, color: '#fb7185' },
      { kind: 'house', position: { x: 16, y: 14.5, z: 52 }, scale: 2.3, rotationY: -1.5, color: '#38bdf8' },
      { kind: 'house', position: { x: -62, y: 16.0, z: 122 }, scale: 2.4, rotationY: 0.2, color: '#facc15' },
      { kind: 'house', position: { x: -42, y: 17.8, z: -58 }, scale: 2.2, rotationY: 3.1, color: '#34d399' },
      { kind: 'house', position: { x: 56, y: 21.2, z: 56 }, scale: 2.3, rotationY: -1.6, color: '#c084fc' },
      { kind: 'tree', position: { x: -15, y: 14, z: 18 }, scale: 1.4, rotationY: 0.5 },
      { kind: 'tree', position: { x: 15, y: 14, z: 22 }, scale: 1.3, rotationY: 2.1 },
      { kind: 'tree', position: { x: -82, y: 16, z: 62 }, scale: 1.5, rotationY: 1.0 },
      { kind: 'balloon', position: { x: -35, y: 38, z: 20 }, scale: 2.0, rotationY: 0.4, color: '#f97316' },
      { kind: 'cloud', position: { x: -135, y: 24, z: 40 }, scale: 4.5, rotationY: 0.6 },
    ],
  });
}

function createCandyChaosMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'candy_r1',
      progressStart: 0,
      progressEnd: 0.42,
      points: [
        { x: 0, y: 10, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 10, z: 34, width: 16, kind: 'road' },
        { x: -16, y: 11, z: 72, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -50, y: 12, z: 92, width: 14, kind: 'road', bankAngle: -0.09 },
        { x: -80, y: 12.5, z: 70, width: 15, kind: 'platform', isProtected: true },
        { x: -82, y: 13.2, z: 54, width: 14, kind: 'ramp', isProtected: true },
        { x: -82, y: 16.8, z: 38, width: 13.5, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'candy_r2',
      progressStart: 0.44,
      progressEnd: 1.0,
      points: [
        { x: -82, y: 13, z: 24, width: 16, kind: 'platform', isProtected: true },
        { x: -80, y: 13, z: -14, width: 14.5, kind: 'road' },
        { x: -54, y: 14, z: -48, width: 12.5, kind: 'bridge', bankAngle: 0.08 },
        { x: -14, y: 14.2, z: -58, width: 12.5, kind: 'bridge' },
        { x: 26, y: 15, z: -44, width: 15, kind: 'platform', isProtected: true },
        { x: 46, y: 16, z: -8, width: 14, kind: 'road', bankAngle: 0.08 },
        { x: 46, y: 16.5, z: 10, width: 13.5, kind: 'ramp', isProtected: true },
        { x: 46, y: 19.3, z: 28, width: 14.5, kind: 'finish', guardRails: true, isProtected: true },
        { x: 46, y: 19.3, z: 58, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: 46, y: 19.3, z: 86, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'candy_shortcut',
      isAlternate: true,
      progressStart: 0.11,
      progressEnd: 0.33,
      points: [
        { x: -16, y: 11.0, z: 72, width: 9.2, kind: 'shortcut' },
        { x: -48, y: 11.8, z: 54, width: 8.8, kind: 'shortcut' },
        { x: -80, y: 12.5, z: 70, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'candy_r1', 0.31);
  const cp2 = findClosestSample(samples, 'candy_r2', 0.72);

  return finalizeMapMetadata({
    id: 'candy_chaos',
    name: 'Candy Rush',
    description: 'Frosted wafer highways suspended in the sky with sticky caramel slime, giant donuts, and sweet shortcuts!',
    theme: 'candy_chaos',
    sizeCategory: 'small',
    difficulty: 'Medium',
    fallLimitY: -8,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      findClosestSample(samples, 'candy_r1', 0.16),
      findClosestSample(samples, 'candy_shortcut', 0.27),
      findClosestSample(samples, 'candy_r2', 0.58),
      findClosestSample(samples, 'candy_r2', 0.8),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    surfaceZones: [
      { id: 'candy_slime', surface: 'slime', center: { x: -80, y: 13.02, z: -12 }, halfX: 5.5, halfZ: 9, label: 'CARAMEL' },
    ],
    spectatorCameras: [
      { label: 'Donut Vista', position: { x: -20, y: 46, z: 25 }, lookAt: { x: -35, y: 14, z: 10 } },
    ],
    decorations: [
      { kind: 'donut', position: { x: -42, y: 17, z: 52 }, scale: 5.5, rotationY: 0.6, color: '#ff80ab' },
      { kind: 'donut', position: { x: 10, y: 20, z: -15 }, scale: 6.0, rotationY: 1.2, color: '#80d8ff' },
      { kind: 'lollipop', position: { x: -18, y: 10, z: 16 }, scale: 2.2, rotationY: 0.3, color: '#ff4081' },
      { kind: 'lollipop', position: { x: 64, y: 16, z: 36 }, scale: 2.5, rotationY: 1.0, color: '#ffea00' },
      { kind: 'candy_cane', position: { x: -96, y: 12, z: 54 }, scale: 2.4, rotationY: 0.5 },
      { kind: 'candy_cane', position: { x: 30, y: 19, z: 66 }, scale: 2.4, rotationY: -0.4 },
      { kind: 'island', position: { x: -42, y: 5, z: 54 }, scale: 32, rotationY: 0.4 },
      { kind: 'island', position: { x: 20, y: 9, z: -12 }, scale: 30, rotationY: 1.6 },
    ],
  });
}

// =====================================================================
// MEDIUM MAPS (3) — ~820–980m (1.5–2× small), 45–65s races
// =====================================================================

function createPirateBayMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'pirate_r1',
      progressStart: 0,
      progressEnd: 0.38,
      points: [
        { x: 0, y: 14, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 14, z: 42, width: 16, kind: 'road', guardRails: true },
        { x: 18, y: 14.8, z: 86, width: 15, kind: 'road', bankAngle: 0.08 },
        { x: 58, y: 15.8, z: 118, width: 13.5, kind: 'bridge', bankAngle: 0.09 },
        { x: 104, y: 16.6, z: 124, width: 15, kind: 'platform', guardRails: true, isProtected: true },
        { x: 144, y: 17.0, z: 100, width: 14, kind: 'road', bankAngle: 0.06 },
        { x: 160, y: 17.5, z: 60, width: 13, kind: 'bridge' },
        { x: 160, y: 20.6, z: 36, width: 13, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'pirate_r2',
      progressStart: 0.4,
      progressEnd: 0.7,
      points: [
        { x: 160, y: 17.5, z: 20, width: 16, kind: 'platform', isProtected: true },
        { x: 154, y: 17.0, z: -24, width: 14.5, kind: 'road' },
        { x: 126, y: 16.8, z: -72, width: 13, kind: 'bridge', bankAngle: -0.07 },
        { x: 78, y: 17.2, z: -108, width: 14.5, kind: 'platform', guardRails: true, isProtected: true },
        { x: 24, y: 18.0, z: -116, width: 13, kind: 'bridge' },
        { x: -28, y: 19.0, z: -100, width: 14.5, kind: 'road', bankAngle: -0.09 },
      ],
    },
    {
      id: 'pirate_r3',
      progressStart: 0.7,
      progressEnd: 1.0,
      points: [
        { x: -28, y: 19.0, z: -100, width: 14.5, kind: 'road', bankAngle: -0.09 },
        { x: -72, y: 20.2, z: -72, width: 15, kind: 'platform', isProtected: true },
        { x: -94, y: 21.0, z: -32, width: 13.5, kind: 'bridge' },
        { x: -82, y: 21.5, z: 14, width: 14, kind: 'road', bankAngle: 0.08 },
        { x: -58, y: 22.0, z: 48, width: 14, kind: 'ramp', isProtected: true },
        { x: -54, y: 24.4, z: 72, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -54, y: 24.4, z: 106, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -54, y: 24.4, z: 134, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'pirate_plank',
      isAlternate: true,
      progressStart: 0.44,
      progressEnd: 0.64,
      points: [
        { x: 154, y: 17.0, z: -24, width: 9.0, kind: 'shortcut' },
        { x: 114, y: 17.2, z: -48, width: 8.5, kind: 'shortcut' },
        { x: 78, y: 17.2, z: -108, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'pirate_r1', 0.28);
  const cp2 = findClosestSample(samples, 'pirate_r2', 0.56);
  const cp3 = findClosestSample(samples, 'pirate_r3', 0.84);

  return finalizeMapMetadata({
    id: 'pirate_bay',
    name: 'Pirate Bay',
    description: 'Skyborne galleon docks, swaying wooden plank bridges, drifting sandbar platforms, and cannon launches!',
    theme: 'pirate_island',
    sizeCategory: 'medium',
    difficulty: 'Medium',
    fallLimitY: -6,
    ribbons,
    samples,
    segments,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
    ],
    powerUpSpawns: [
      findClosestSample(samples, 'pirate_r1', 0.14),
      findClosestSample(samples, 'pirate_r1', 0.31),
      findClosestSample(samples, 'pirate_plank', 0.54),
      findClosestSample(samples, 'pirate_r2', 0.6),
      findClosestSample(samples, 'pirate_r3', 0.8),
      findClosestSample(samples, 'pirate_r3', 0.92),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    surfaceZones: [
      { id: 'pirate_sand', surface: 'sand', center: { x: 104, y: 16.62, z: 124 }, halfX: 7, halfZ: 9, label: 'SANDBAR' },
      { id: 'pirate_sand_2', surface: 'sand', center: { x: -72, y: 20.22, z: -72 }, halfX: 6.5, halfZ: 8, label: 'BEACH' },
    ],
    movingPlatforms: [
      {
        id: 'pirate_ferry',
        center: { x: 24, y: 17.8, z: -116 },
        halfX: 6,
        halfZ: 7,
        axis: 'x',
        amplitude: 5,
        speed: 0.7,
      },
    ],
    spectatorCameras: [
      { label: 'Galleon Cove', position: { x: 40, y: 58, z: 10 }, lookAt: { x: 50, y: 17, z: -10 } },
      { label: 'Plank Leap', position: { x: 195, y: 38, z: 25 }, lookAt: { x: 160, y: 18, z: 28 } },
    ],
    decorations: [
      { kind: 'island', position: { x: 104, y: 10, z: 124 }, scale: 30, rotationY: 0.4 },
      { kind: 'island', position: { x: 78, y: 11, z: -108 }, scale: 28, rotationY: 1.5 },
      { kind: 'island', position: { x: -72, y: 14, z: -72 }, scale: 28, rotationY: 2.2 },
      { kind: 'pirate_ship', position: { x: 50, y: 16, z: 25 }, scale: 3.2, rotationY: 0.7 },
      { kind: 'pirate_ship', position: { x: -125, y: 22, z: 10 }, scale: 2.8, rotationY: -0.5 },
      { kind: 'palm', position: { x: 92, y: 16.6, z: 136 }, scale: 2.0, rotationY: 0.3 },
      { kind: 'palm', position: { x: 118, y: 16.6, z: 134 }, scale: 1.8, rotationY: 1.8 },
      { kind: 'palm', position: { x: -86, y: 20.2, z: -84 }, scale: 2.0, rotationY: 0.9 },
      { kind: 'windmill', position: { x: 175, y: 18, z: 45 }, scale: 1.5, rotationY: 0.2 },
      { kind: 'balloon', position: { x: 10, y: 40, z: -40 }, scale: 2.4, rotationY: 0.5, color: '#ef4444' },
    ],
  });
}

function createFrostyPeaksMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'frost_r1',
      progressStart: 0,
      progressEnd: 0.36,
      points: [
        { x: 0, y: 22, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 21.5, z: 44, width: 16, kind: 'road', guardRails: true },
        { x: -24, y: 20.0, z: 86, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -66, y: 18.0, z: 112, width: 14.5, kind: 'road', bankAngle: -0.12 },
        { x: -112, y: 16.5, z: 98, width: 15.5, kind: 'platform', guardRails: true, isProtected: true },
        { x: -140, y: 16.5, z: 62, width: 14, kind: 'ramp', isProtected: true },
        { x: -142, y: 20.4, z: 38, width: 13.5, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'frost_r2',
      progressStart: 0.38,
      progressEnd: 0.68,
      points: [
        { x: -142, y: 17.0, z: 20, width: 16.5, kind: 'platform', isProtected: true },
        { x: -136, y: 16.5, z: -26, width: 14.5, kind: 'road' },
        { x: -102, y: 16.0, z: -72, width: 13, kind: 'bridge', bankAngle: 0.08 },
        { x: -52, y: 16.0, z: -106, width: 15, kind: 'platform', isProtected: true },
        { x: 4, y: 17.0, z: -108, width: 13, kind: 'bridge' },
        { x: 56, y: 18.5, z: -88, width: 14.5, kind: 'road', bankAngle: 0.1 },
      ],
    },
    {
      id: 'frost_r3',
      progressStart: 0.68,
      progressEnd: 1.0,
      points: [
        { x: 56, y: 18.5, z: -88, width: 14.5, kind: 'road', bankAngle: 0.1 },
        { x: 96, y: 20.2, z: -52, width: 14.5, kind: 'road', bankAngle: 0.11 },
        { x: 108, y: 21.8, z: -4, width: 15, kind: 'platform', isProtected: true },
        { x: 92, y: 22.8, z: 42, width: 13.5, kind: 'bridge' },
        { x: 64, y: 23.6, z: 76, width: 14, kind: 'ramp', isProtected: true },
        { x: 48, y: 26.0, z: 98, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: 38, y: 26.0, z: 128, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: 32, y: 26.0, z: 152, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'frost_ice_cut',
      isAlternate: true,
      progressStart: 0.44,
      progressEnd: 0.62,
      points: [
        { x: -136, y: 16.5, z: -26, width: 9.2, kind: 'shortcut' },
        { x: -94, y: 16.2, z: -48, width: 8.8, kind: 'shortcut' },
        { x: -52, y: 16.0, z: -106, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'frost_r1', 0.27);
  const cp2 = findClosestSample(samples, 'frost_r2', 0.54);
  const cp3 = findClosestSample(samples, 'frost_r3', 0.84);

  return finalizeMapMetadata({
    id: 'frosty_peaks',
    name: 'Frosty Peaks',
    description: 'High-altitude glacier ribbons suspended over the void, featuring slick ice sheets and snowy alpine jumps!',
    theme: 'frozen_madness',
    sizeCategory: 'medium',
    difficulty: 'Medium',
    fallLimitY: -5,
    ribbons,
    samples,
    segments,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
    ],
    powerUpSpawns: [
      findClosestSample(samples, 'frost_r1', 0.14),
      findClosestSample(samples, 'frost_r1', 0.3),
      findClosestSample(samples, 'frost_ice_cut', 0.53),
      findClosestSample(samples, 'frost_r2', 0.58),
      findClosestSample(samples, 'frost_r3', 0.78),
      findClosestSample(samples, 'frost_r3', 0.9),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    surfaceZones: [
      { id: 'frost_ice_1', surface: 'ice', center: { x: -52, y: 16.02, z: -106 }, halfX: 12, halfZ: 9, label: 'GLACIER ICE' },
      { id: 'frost_ice_2', surface: 'ice', center: { x: 108, y: 21.82, z: -4 }, halfX: 7, halfZ: 11, label: 'FROST DECK' },
    ],
    spectatorCameras: [
      { label: 'Glacier Crest', position: { x: -20, y: 60, z: 20 }, lookAt: { x: -25, y: 18, z: -10 } },
      { label: 'Ice Bridge', position: { x: -55, y: 40, z: -145 }, lookAt: { x: -30, y: 16, z: -100 } },
    ],
    decorations: [
      { kind: 'island', position: { x: -112, y: 10, z: 98 }, scale: 28, rotationY: 0.3 },
      { kind: 'island', position: { x: -52, y: 10, z: -106 }, scale: 30, rotationY: 1.4 },
      { kind: 'island', position: { x: 108, y: 15, z: -4 }, scale: 28, rotationY: 2.1 },
      { kind: 'cabin', position: { x: -130, y: 16.5, z: 112 }, scale: 2.3, rotationY: 0.8 },
      { kind: 'cabin', position: { x: 128, y: 21.8, z: 8 }, scale: 2.4, rotationY: -1.2 },
      { kind: 'pine', position: { x: -18, y: 20.5, z: 24 }, scale: 1.8, rotationY: 0.2 },
      { kind: 'pine', position: { x: 18, y: 21.0, z: 32 }, scale: 1.6, rotationY: 1.1 },
      { kind: 'pine', position: { x: -70, y: 16.0, z: -120 }, scale: 2.0, rotationY: 0.7 },
      { kind: 'pine', position: { x: 122, y: 21.8, z: -18 }, scale: 1.9, rotationY: 2.3 },
      { kind: 'crystal', position: { x: -10, y: 14, z: -60 }, scale: 4.0, rotationY: 0.5, color: '#7dd3fc' },
      { kind: 'crystal', position: { x: -165, y: 18, z: 10 }, scale: 4.5, rotationY: 1.2, color: '#bae6fd' },
    ],
  });
}

function createLavaFactoryMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'lava_r1',
      progressStart: 0,
      progressEnd: 0.36,
      points: [
        { x: 0, y: 12, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 12, z: 42, width: 16, kind: 'road', guardRails: true },
        { x: 26, y: 13, z: 84, width: 14, kind: 'road', bankAngle: 0.09 },
        { x: 72, y: 14, z: 102, width: 13, kind: 'bridge', bankAngle: 0.08 },
        { x: 116, y: 15, z: 82, width: 15, kind: 'platform', isProtected: true },
        { x: 134, y: 15.8, z: 44, width: 13.5, kind: 'ramp', isProtected: true },
        { x: 134, y: 19.8, z: 22, width: 13, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'lava_r2',
      progressStart: 0.38,
      progressEnd: 0.68,
      points: [
        { x: 134, y: 15.8, z: 6, width: 16, kind: 'platform', isProtected: true },
        { x: 132, y: 15.8, z: -38, width: 14, kind: 'road', bankAngle: -0.08 },
        { x: 102, y: 16.2, z: -82, width: 12.5, kind: 'bridge' },
        { x: 52, y: 16.5, z: -102, width: 14, kind: 'platform', guardRails: true, isProtected: true },
        { x: -4, y: 17.0, z: -96, width: 12.5, kind: 'bridge' },
        { x: -54, y: 17.6, z: -72, width: 14.5, kind: 'road', bankAngle: -0.09 },
      ],
    },
    {
      id: 'lava_r3',
      progressStart: 0.68,
      progressEnd: 1.0,
      points: [
        { x: -54, y: 17.6, z: -72, width: 14.5, kind: 'road', bankAngle: -0.09 },
        { x: -84, y: 18.4, z: -32, width: 15, kind: 'platform', isProtected: true },
        { x: -78, y: 19.2, z: 14, width: 13.5, kind: 'road', bankAngle: 0.08 },
        { x: -54, y: 19.8, z: 48, width: 13.5, kind: 'ramp', isProtected: true },
        { x: -48, y: 22.8, z: 70, width: 14.5, kind: 'finish', guardRails: true, isProtected: true },
        { x: -48, y: 22.8, z: 104, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -48, y: 22.8, z: 132, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'lava_r1', 0.27);
  const cp2 = findClosestSample(samples, 'lava_r2', 0.55);
  const cp3 = findClosestSample(samples, 'lava_r3', 0.84);

  return finalizeMapMetadata({
    id: 'lava_factory',
    name: 'Crazy Factory',
    description: 'Suspended industrial catwalks, speeding conveyor strips, spinning gears, and molten core jumps above the void!',
    theme: 'lava_factory',
    sizeCategory: 'medium',
    difficulty: 'Wild',
    fallLimitY: -5,
    ribbons,
    samples,
    segments,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
    ],
    powerUpSpawns: [
      findClosestSample(samples, 'lava_r1', 0.16),
      findClosestSample(samples, 'lava_r1', 0.31),
      findClosestSample(samples, 'lava_r2', 0.5),
      findClosestSample(samples, 'lava_r2', 0.62),
      findClosestSample(samples, 'lava_r3', 0.78),
      findClosestSample(samples, 'lava_r3', 0.9),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    surfaceZones: [
      { id: 'lava_metal_1', surface: 'metal', center: { x: 52, y: 16.52, z: -102 }, halfX: 8, halfZ: 7, label: 'STEEL DECK' },
    ],
    conveyorZones: [
      {
        id: 'lava_conveyor',
        center: { x: -84, y: 18.42, z: -32 },
        halfX: 5.5,
        halfZ: 12,
        rotationY: 0,
        dirX: 0,
        dirZ: 1,
        force: 9.5,
      },
    ],
    movingPlatforms: [
      {
        id: 'lava_gantry',
        center: { x: -4, y: 17.0, z: -96 },
        halfX: 6,
        halfZ: 6.5,
        axis: 'z',
        amplitude: 4.5,
        speed: 0.75,
      },
    ],
    spectatorCameras: [
      { label: 'Foundry Core', position: { x: 35, y: 58, z: 0 }, lookAt: { x: 30, y: 16, z: 0 } },
    ],
    decorations: [
      { kind: 'gear', position: { x: 42, y: 10, z: 12 }, scale: 7, rotationY: 0 },
      { kind: 'gear', position: { x: -12, y: 14, z: -22 }, scale: 6.5, rotationY: 0.7 },
      { kind: 'gear', position: { x: 96, y: 12, z: -20 }, scale: 6.0, rotationY: 1.2 },
      { kind: 'pipe', position: { x: 152, y: 18, z: 22 }, scale: 2.5, rotationY: 0.4 },
      { kind: 'pipe', position: { x: -70, y: 20, z: 24 }, scale: 2.6, rotationY: -0.6 },
      { kind: 'crystal', position: { x: 26, y: 8, z: -40 }, scale: 3.8, rotationY: 0.9, color: '#ff6d00' },
      { kind: 'crystal', position: { x: -95, y: 12, z: -55 }, scale: 4.2, rotationY: 0.2, color: '#ff3d00' },
    ],
  });
}

// =====================================================================
// LARGE MAPS (3) — ~1250–1500m (2.5–3× small), 70–100s epics
// =====================================================================

function createNeonHighwayMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'neon_r1',
      progressStart: 0,
      progressEnd: 0.28,
      points: [
        { x: 0, y: 16, z: 0, width: 19, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 16, z: 54, width: 17, kind: 'road', guardRails: true },
        { x: 0, y: 17, z: 112, width: 16, kind: 'road', guardRails: true },
        { x: 32, y: 18.5, z: 168, width: 15, kind: 'road', bankAngle: 0.13 },
        { x: 88, y: 20.0, z: 196, width: 14.5, kind: 'road', bankAngle: 0.13 },
        { x: 146, y: 21.0, z: 174, width: 15, kind: 'platform', guardRails: true, isProtected: true },
        { x: 184, y: 22.0, z: 126, width: 14, kind: 'ramp', isProtected: true },
        { x: 194, y: 26.2, z: 98, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'neon_r2',
      progressStart: 0.3,
      progressEnd: 0.56,
      points: [
        { x: 196, y: 22.0, z: 78, width: 17, kind: 'platform', isProtected: true },
        { x: 196, y: 22.0, z: 18, width: 15, kind: 'road' },
        { x: 184, y: 21.0, z: -48, width: 14, kind: 'road', bankAngle: -0.1 },
        { x: 144, y: 20.0, z: -112, width: 13.5, kind: 'bridge', bankAngle: -0.1 },
        { x: 82, y: 19.5, z: -152, width: 15, kind: 'platform', guardRails: true, isProtected: true },
        { x: 12, y: 19.5, z: -166, width: 13.5, kind: 'bridge' },
        { x: -58, y: 20.0, z: -154, width: 14.5, kind: 'road', bankAngle: -0.11 },
      ],
    },
    {
      id: 'neon_r3',
      progressStart: 0.56,
      progressEnd: 0.82,
      points: [
        { x: -58, y: 20.0, z: -154, width: 14.5, kind: 'road', bankAngle: -0.11 },
        { x: -122, y: 21.0, z: -116, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -162, y: 22.0, z: -56, width: 14, kind: 'bridge' },
        { x: -172, y: 23.0, z: 12, width: 15, kind: 'platform', guardRails: true, isProtected: true },
        { x: -152, y: 24.5, z: 78, width: 14, kind: 'road', bankAngle: 0.09 },
        { x: -110, y: 26.0, z: 126, width: 14.5, kind: 'road', bankAngle: 0.1 },
      ],
    },
    {
      id: 'neon_r4',
      progressStart: 0.82,
      progressEnd: 1.0,
      points: [
        { x: -110, y: 26.0, z: 126, width: 14.5, kind: 'road', bankAngle: 0.1 },
        { x: -72, y: 27.5, z: 154, width: 15, kind: 'platform', isProtected: true },
        { x: -48, y: 28.5, z: 124, width: 14, kind: 'ramp', isProtected: true },
        { x: -48, y: 31.8, z: 98, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -48, y: 31.8, z: 58, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -48, y: 31.8, z: 24, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'neon_shortcut',
      isAlternate: true,
      progressStart: 0.6,
      progressEnd: 0.78,
      points: [
        { x: -122, y: 21.0, z: -116, width: 9.5, kind: 'shortcut' },
        { x: -120, y: 22.8, z: -12, width: 9.0, kind: 'shortcut' },
        { x: -152, y: 24.5, z: 78, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'neon_r1', 0.22);
  const cp2 = findClosestSample(samples, 'neon_r2', 0.45);
  const cp3 = findClosestSample(samples, 'neon_r3', 0.7);
  const cp4 = findClosestSample(samples, 'neon_r4', 0.88);

  return finalizeMapMetadata({
    id: 'neon_highway',
    name: 'Neon Highway',
    description: 'High-speed glowing cyber expressways floating above a neon void with tunnel arches and turbo strips!',
    theme: 'neon_city',
    sizeCategory: 'large',
    difficulty: 'Medium',
    fallLimitY: -6,
    ribbons,
    samples,
    segments,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
      checkpointFromSample(4, cp4),
    ],
    powerUpSpawns: [
      findClosestSample(samples, 'neon_r1', 0.1),
      findClosestSample(samples, 'neon_r1', 0.24),
      findClosestSample(samples, 'neon_r2', 0.38),
      findClosestSample(samples, 'neon_r2', 0.5),
      findClosestSample(samples, 'neon_shortcut', 0.68),
      findClosestSample(samples, 'neon_r3', 0.72),
      findClosestSample(samples, 'neon_r4', 0.86),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    tunnels: [
      { id: 'neon_tunnel_1', center: { x: 196, y: 22.0, z: 20 }, length: 52, radius: 8.5, rotationY: 0, color: '#22d3ee' },
    ],
    conveyorZones: [
      {
        id: 'neon_turbo_lane',
        center: { x: 0, y: 16.52, z: 82 },
        halfX: 4.5,
        halfZ: 18,
        rotationY: 0,
        dirX: 0,
        dirZ: 1,
        force: 12,
      },
    ],
    spectatorCameras: [
      { label: 'Cyber Skyline', position: { x: 20, y: 78, z: 15 }, lookAt: { x: 15, y: 21, z: 10 } },
      { label: 'Neon Tunnel', position: { x: 235, y: 42, z: 22 }, lookAt: { x: 196, y: 23, z: 20 } },
    ],
    decorations: [
      { kind: 'skyscraper', position: { x: -34, y: 6, z: 80 }, scale: 3.4, rotationY: 0, color: '#0ea5e9' },
      { kind: 'skyscraper', position: { x: 36, y: 8, z: 96 }, scale: 3.8, rotationY: 0.4, color: '#ec4899' },
      { kind: 'skyscraper', position: { x: 112, y: 10, z: 42 }, scale: 4.0, rotationY: 0.2, color: '#a855f7' },
      { kind: 'skyscraper', position: { x: -92, y: 10, z: -28 }, scale: 4.2, rotationY: -0.3, color: '#22d3ee' },
      { kind: 'skyscraper', position: { x: 24, y: 8, z: -90 }, scale: 3.6, rotationY: 0.8, color: '#f43f5e' },
      { kind: 'neon_arch', position: { x: 0, y: 16, z: 54 }, scale: 1.4, rotationY: 0, color: '#22d3ee' },
      { kind: 'neon_arch', position: { x: -172, y: 23, z: 12 }, scale: 1.4, rotationY: 0, color: '#ec4899' },
      { kind: 'crystal', position: { x: 240, y: 18, z: -50 }, scale: 4.5, rotationY: 0.5, color: '#a855f7' },
    ],
  });
}

function createToyRoomMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'toy_r1',
      progressStart: 0,
      progressEnd: 0.27,
      points: [
        { x: 0, y: 18, z: 0, width: 19, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 18, z: 52, width: 17, kind: 'road', guardRails: true },
        { x: -28, y: 19, z: 104, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -84, y: 20, z: 132, width: 14.5, kind: 'road', bankAngle: -0.12 },
        { x: -142, y: 21, z: 110, width: 16, kind: 'platform', guardRails: true, isProtected: true },
        { x: -178, y: 22, z: 62, width: 14, kind: 'ramp', isProtected: true },
        { x: -182, y: 26, z: 36, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'toy_r2',
      progressStart: 0.29,
      progressEnd: 0.55,
      points: [
        { x: -182, y: 22.2, z: 18, width: 17, kind: 'platform', isProtected: true },
        { x: -176, y: 21.8, z: -38, width: 15, kind: 'road' },
        { x: -140, y: 21.0, z: -96, width: 13.5, kind: 'bridge', bankAngle: 0.09 },
        { x: -82, y: 20.5, z: -136, width: 15, kind: 'platform', isProtected: true },
        { x: -16, y: 20.5, z: -148, width: 13.5, kind: 'bridge' },
        { x: 48, y: 21.0, z: -136, width: 14.5, kind: 'road', bankAngle: 0.1 },
      ],
    },
    {
      id: 'toy_r3',
      progressStart: 0.55,
      progressEnd: 0.82,
      points: [
        { x: 48, y: 21.0, z: -136, width: 14.5, kind: 'road', bankAngle: 0.1 },
        { x: 108, y: 22.2, z: -102, width: 15, kind: 'road', bankAngle: 0.1 },
        { x: 150, y: 23.5, z: -48, width: 14, kind: 'bridge' },
        { x: 164, y: 24.5, z: 18, width: 16, kind: 'platform', guardRails: true, isProtected: true },
        { x: 142, y: 25.5, z: 82, width: 14, kind: 'road', bankAngle: -0.09 },
        { x: 96, y: 26.5, z: 126, width: 14.5, kind: 'road', bankAngle: -0.08 },
      ],
    },
    {
      id: 'toy_r4',
      progressStart: 0.82,
      progressEnd: 1.0,
      points: [
        { x: 96, y: 26.5, z: 126, width: 14.5, kind: 'road', bankAngle: -0.08 },
        { x: 64, y: 27.5, z: 148, width: 15, kind: 'platform', isProtected: true },
        { x: 48, y: 28.5, z: 118, width: 14, kind: 'ramp', isProtected: true },
        { x: 48, y: 31.5, z: 92, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: 48, y: 31.5, z: 54, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: 48, y: 31.5, z: 22, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'toy_ruler_cut',
      isAlternate: true,
      progressStart: 0.34,
      progressEnd: 0.5,
      points: [
        { x: -176, y: 21.8, z: -38, width: 9.2, kind: 'shortcut' },
        { x: -124, y: 21.2, z: -64, width: 8.8, kind: 'shortcut' },
        { x: -82, y: 20.5, z: -136, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'toy_r1', 0.21);
  const cp2 = findClosestSample(samples, 'toy_r2', 0.45);
  const cp3 = findClosestSample(samples, 'toy_r3', 0.7);
  const cp4 = findClosestSample(samples, 'toy_r4', 0.88);

  return finalizeMapMetadata({
    id: 'toy_room',
    name: 'Toy Room Adventure',
    description: 'Giant suspended plastic stunt tracks weaving around oversized toy blocks, books, pencils, and bouncy cushions!',
    theme: 'toy_room',
    sizeCategory: 'large',
    difficulty: 'Hard',
    fallLimitY: -6,
    ribbons,
    samples,
    segments,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
      checkpointFromSample(4, cp4),
    ],
    powerUpSpawns: [
      findClosestSample(samples, 'toy_r1', 0.1),
      findClosestSample(samples, 'toy_r1', 0.23),
      findClosestSample(samples, 'toy_ruler_cut', 0.42),
      findClosestSample(samples, 'toy_r2', 0.48),
      findClosestSample(samples, 'toy_r3', 0.66),
      findClosestSample(samples, 'toy_r3', 0.77),
      findClosestSample(samples, 'toy_r4', 0.88),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    bounceZones: [
      { id: 'toy_cushion', center: { x: 164, y: 24.52, z: 18 }, radius: 5.5, impulseY: 14 },
    ],
    surfaceZones: [
      { id: 'toy_slime', surface: 'slime', center: { x: -82, y: 20.52, z: -136 }, halfX: 7, halfZ: 8, label: 'SLIME PAD' },
    ],
    spectatorCameras: [
      { label: 'Toy Desk Top', position: { x: -10, y: 82, z: 10 }, lookAt: { x: -10, y: 22, z: 0 } },
    ],
    decorations: [
      { kind: 'toy_block', position: { x: -32, y: 16, z: 36 }, scale: 5.0, rotationY: 0.4, color: '#ef4444' },
      { kind: 'toy_block', position: { x: 120, y: 22, z: -32 }, scale: 5.5, rotationY: 1.1, color: '#3b82f6' },
      { kind: 'toy_block', position: { x: -120, y: 20, z: 48 }, scale: 4.8, rotationY: 0.8, color: '#facc15' },
      { kind: 'book_stack', position: { x: -95, y: 12, z: -55 }, scale: 3.4, rotationY: 0.6 },
      { kind: 'book_stack', position: { x: 88, y: 18, z: 54 }, scale: 3.6, rotationY: -0.4 },
      { kind: 'pencil', position: { x: 26, y: 22, z: -76 }, scale: 3.2, rotationY: 0.9 },
      { kind: 'pencil', position: { x: -195, y: 24, z: -15 }, scale: 3.0, rotationY: 0.2 },
      { kind: 'donut', position: { x: 10, y: 34, z: 80 }, scale: 5.5, rotationY: 0.7, color: '#22c55e' },
    ],
  });
}

function createCosmicChaosMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'space_r1',
      progressStart: 0,
      progressEnd: 0.28,
      points: [
        { x: 0, y: 24, z: 0, width: 19, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 24, z: 54, width: 17, kind: 'road', guardRails: true },
        { x: 34, y: 25, z: 110, width: 15, kind: 'road', bankAngle: 0.12 },
        { x: 96, y: 26.5, z: 142, width: 14.5, kind: 'road', bankAngle: 0.12 },
        { x: 156, y: 28.0, z: 118, width: 16, kind: 'platform', guardRails: true, isProtected: true },
        { x: 192, y: 28.5, z: 68, width: 14, kind: 'ramp', isProtected: true },
        { x: 196, y: 32.5, z: 42, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'space_r2',
      progressStart: 0.3,
      progressEnd: 0.56,
      points: [
        { x: 196, y: 27.5, z: 22, width: 17, kind: 'platform', isProtected: true },
        { x: 186, y: 27.0, z: -38, width: 15, kind: 'road' },
        { x: 148, y: 26.5, z: -104, width: 13.5, kind: 'bridge', bankAngle: -0.09 },
        { x: 86, y: 26.0, z: -148, width: 15.5, kind: 'platform', isProtected: true },
        { x: 16, y: 26.0, z: -164, width: 13.5, kind: 'bridge' },
        { x: -56, y: 26.5, z: -152, width: 14.5, kind: 'road', bankAngle: -0.1 },
      ],
    },
    {
      id: 'space_r3',
      progressStart: 0.56,
      progressEnd: 0.82,
      points: [
        { x: -56, y: 26.5, z: -152, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: -124, y: 27.5, z: -116, width: 15, kind: 'road', bankAngle: -0.1 },
        { x: -168, y: 28.5, z: -56, width: 14, kind: 'bridge' },
        { x: -178, y: 29.5, z: 16, width: 16, kind: 'platform', isProtected: true },
        { x: -152, y: 31.0, z: 86, width: 14, kind: 'road', bankAngle: 0.09 },
        { x: -102, y: 32.5, z: 132, width: 15, kind: 'road', bankAngle: 0.09 },
      ],
    },
    {
      id: 'space_r4',
      progressStart: 0.82,
      progressEnd: 1.0,
      points: [
        { x: -102, y: 32.5, z: 132, width: 15, kind: 'road', bankAngle: 0.09 },
        { x: -64, y: 33.5, z: 154, width: 15.5, kind: 'platform', isProtected: true },
        { x: -46, y: 34.5, z: 122, width: 14, kind: 'ramp', isProtected: true },
        { x: -46, y: 37.5, z: 94, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -46, y: 37.5, z: 54, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: -46, y: 37.5, z: 20, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'space_wormhole',
      isAlternate: true,
      progressStart: 0.34,
      progressEnd: 0.5,
      points: [
        { x: 186, y: 27.0, z: -38, width: 9.5, kind: 'shortcut' },
        { x: 128, y: 26.8, z: -56, width: 9.0, kind: 'shortcut' },
        { x: 86, y: 26.0, z: -148, width: 9.5, kind: 'shortcut' },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1 = findClosestSample(samples, 'space_r1', 0.21);
  const cp2 = findClosestSample(samples, 'space_r2', 0.45);
  const cp3 = findClosestSample(samples, 'space_r3', 0.7);
  const cp4 = findClosestSample(samples, 'space_r4', 0.88);

  return finalizeMapMetadata({
    id: 'cosmic_chaos',
    name: 'Cosmic Chaos',
    description: 'Orbital spaceways suspended above the starry abyss with low-gravity lunar zones, asteroid ferries, and warp strips!',
    theme: 'space_station',
    sizeCategory: 'large',
    difficulty: 'Wild',
    fallLimitY: -8,
    ribbons,
    samples,
    segments,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
      checkpointFromSample(4, cp4),
    ],
    powerUpSpawns: [
      findClosestSample(samples, 'space_r1', 0.1),
      findClosestSample(samples, 'space_r1', 0.23),
      findClosestSample(samples, 'space_wormhole', 0.42),
      findClosestSample(samples, 'space_r2', 0.48),
      findClosestSample(samples, 'space_r3', 0.66),
      findClosestSample(samples, 'space_r3', 0.77),
      findClosestSample(samples, 'space_r4', 0.88),
    ].map((s) => ({ x: s.position.x, y: s.position.y + 1.1, z: s.position.z })),
    lowGravZones: [
      { id: 'space_low_g_1', center: { x: 86, y: 26.0, z: -148 }, radius: 14 },
      { id: 'space_low_g_2', center: { x: -178, y: 29.5, z: 16 }, radius: 14 },
    ],
    movingPlatforms: [
      {
        id: 'space_asteroid_ferry',
        center: { x: 16, y: 26.0, z: -164 },
        halfX: 6.5,
        halfZ: 7,
        axis: 'z',
        amplitude: 5,
        speed: 0.65,
      },
    ],
    conveyorZones: [
      {
        id: 'space_ion_strip',
        center: { x: 0, y: 24.02, z: 42 },
        halfX: 4.5,
        halfZ: 15,
        rotationY: 0,
        dirX: 0,
        dirZ: 1,
        force: 11.5,
      },
    ],
    spectatorCameras: [
      { label: 'Orbital Ring', position: { x: 10, y: 92, z: 10 }, lookAt: { x: 10, y: 28, z: 0 } },
      { label: 'Lunar Deck', position: { x: 100, y: 54, z: -190 }, lookAt: { x: 86, y: 26, z: -148 } },
    ],
    decorations: [
      { kind: 'planet', position: { x: 60, y: 56, z: -30 }, scale: 14, rotationY: 0.4, color: '#6366f1' },
      { kind: 'planet', position: { x: -120, y: 64, z: 45 }, scale: 11, rotationY: 1.2, color: '#ec4899' },
      { kind: 'planet', position: { x: 245, y: 42, z: 120 }, scale: 9, rotationY: 0.7, color: '#f59e0b' },
      { kind: 'asteroid', position: { x: 120, y: 18, z: 50 }, scale: 4.2, rotationY: 0.2 },
      { kind: 'asteroid', position: { x: -55, y: 19, z: -72 }, scale: 4.8, rotationY: 1.4 },
      { kind: 'asteroid', position: { x: -220, y: 26, z: -35 }, scale: 5.0, rotationY: 2.1 },
      { kind: 'neon_arch', position: { x: 0, y: 24, z: 42 }, scale: 1.4, rotationY: 0, color: '#818cf8' },
      { kind: 'neon_arch', position: { x: 196, y: 27.5, z: 22 }, scale: 1.4, rotationY: 0, color: '#38bdf8' },
    ],
  });
}

// =====================================================================
// DEV PROVING GROUNDS (kept strictly in DEV_MAPS)
// =====================================================================

function createDrivingTestArena(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'arena_main',
      progressStart: 0,
      progressEnd: 1.0,
      points: [
        { x: 0, y: 10, z: 0, width: 20, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 10, z: 45, width: 20, kind: 'road', guardRails: true },
        { x: 0, y: 10, z: 105, width: 20, kind: 'road', guardRails: true },
        { x: 0, y: 10, z: 185, width: 20, kind: 'road', guardRails: true },
        { x: 26, y: 10.6, z: 226, width: 17, kind: 'road', bankAngle: 0.12 },
        { x: 72, y: 11.2, z: 240, width: 17, kind: 'road', bankAngle: 0.12 },
        { x: 112, y: 11.0, z: 212, width: 16, kind: 'road', bankAngle: 0.08 },
        { x: 116, y: 10.5, z: 158, width: 18, kind: 'platform', guardRails: true },
        { x: 96, y: 10.5, z: 112, width: 16, kind: 'road' },
        { x: 124, y: 10.5, z: 66, width: 16, kind: 'road' },
        { x: 106, y: 10.5, z: 20, width: 16, kind: 'road' },
        { x: 106, y: 12.2, z: -10, width: 15, kind: 'ramp', isProtected: true },
        { x: 106, y: 10.5, z: -26, width: 17, kind: 'platform', isProtected: true },
        { x: 106, y: 14.5, z: -56, width: 15, kind: 'ramp', isProtected: true },
        { x: 106, y: 11.0, z: -76, width: 18, kind: 'platform', guardRails: true, isProtected: true },
        { x: 74, y: 10.5, z: -98, width: 17, kind: 'road' },
        { x: 30, y: 10.2, z: -90, width: 17, kind: 'road', bankAngle: -0.08 },
        { x: 4, y: 10.0, z: -56, width: 17, kind: 'road' },
        { x: 0, y: 10.0, z: -26, width: 19, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
  const cp1Sample = findClosestSample(samples, 'arena_main', 0.34);
  const cp2Sample = findClosestSample(samples, 'arena_main', 0.72);

  return finalizeMapMetadata({
    id: 'dev_test_arena',
    name: 'Dev Proving Grounds',
    description: 'Developer vehicle testing loop with straight, banked corners, slalom, speed bumps, ramps, surfaces & barriers.',
    theme: 'sky_islands',
    sizeCategory: 'medium',
    difficulty: 'Easy',
    fallLimitY: -10,
    isDevOnly: true,
    ribbons,
    samples,
    segments,
    checkpoints: [checkpointFromSample(1, cp1Sample), checkpointFromSample(2, cp2Sample)],
    powerUpSpawns: [],
    decorations: [
      { kind: 'tree', position: { x: -16, y: 10, z: 30 }, scale: 1.5, rotationY: 0.4 },
      { kind: 'tree', position: { x: 16, y: 10, z: 80 }, scale: 1.5, rotationY: 1.2 },
      { kind: 'balloon', position: { x: 55, y: 30, z: 110 }, scale: 2.2, rotationY: 0.2, color: '#38bdf8' },
    ],
    surfaceZones: [
      { id: 'zone_asphalt', surface: 'asphalt', center: { x: 0, y: 10.02, z: 52 }, halfX: 9, halfZ: 16, label: 'ASPHALT' },
      { id: 'zone_grass', surface: 'grass', center: { x: 116, y: 10.52, z: 158 }, halfX: 8, halfZ: 14, label: 'GRASS' },
      { id: 'zone_sand', surface: 'sand', center: { x: 106, y: 10.52, z: 22 }, halfX: 7, halfZ: 12, label: 'SAND' },
      { id: 'zone_metal', surface: 'metal', center: { x: 106, y: 11.02, z: -76 }, halfX: 8, halfZ: 10, label: 'METAL' },
      { id: 'zone_ice', surface: 'ice', center: { x: 74, y: 10.52, z: -98 }, halfX: 12, halfZ: 8, rotationY: 0.5, label: 'ICE' },
      { id: 'zone_oil', surface: 'oil', center: { x: 30, y: 10.22, z: -90 }, halfX: 10, halfZ: 7, rotationY: -0.4, label: 'OIL' },
    ],
    speedBumps: [
      { id: 'bump_1', center: { x: 0, y: 10, z: 76 }, width: 14, length: 2.2, height: 0.28, rotationY: 0 },
      { id: 'bump_2', center: { x: 0, y: 10, z: 82 }, width: 14, length: 2.2, height: 0.34, rotationY: 0 },
      { id: 'bump_3', center: { x: 0, y: 10, z: 88 }, width: 14, length: 2.2, height: 0.38, rotationY: 0 },
      { id: 'bump_4', center: { x: 0, y: 10, z: 94 }, width: 14, length: 2.2, height: 0.32, rotationY: 0 },
    ],
    barriers: [
      { id: 'slalom_1', center: { x: 108, y: 10.9, z: 128 }, halfX: 1.4, halfY: 0.7, halfZ: 1.4, rotationY: 0, color: '#ef4444' },
      { id: 'slalom_2', center: { x: 108, y: 10.9, z: 88 }, halfX: 1.4, halfY: 0.7, halfZ: 1.4, rotationY: 0, color: '#facc15' },
      { id: 'slalom_3', center: { x: 112, y: 10.9, z: 46 }, halfX: 1.4, halfY: 0.7, halfZ: 1.4, rotationY: 0, color: '#ef4444' },
      { id: 'brake_wall', center: { x: -7.2, y: 10.9, z: 178 }, halfX: 2.0, halfY: 0.8, halfZ: 1.0, rotationY: 0, color: '#38bdf8' },
    ],
  });
}

export const BUILTIN_MAPS: Record<string, TrackDefinition> = {
  // Small (3)
  sky_islands: createSkyIslandsMap(),
  mini_town: createMiniTownMap(),
  candy_chaos: createCandyChaosMap(),
  // Medium (3)
  pirate_bay: createPirateBayMap(),
  frosty_peaks: createFrostyPeaksMap(),
  lava_factory: createLavaFactoryMap(),
  // Large (3)
  neon_highway: createNeonHighwayMap(),
  toy_room: createToyRoomMap(),
  cosmic_chaos: createCosmicChaosMap(),
};

export const DEV_MAPS: Record<string, TrackDefinition> = {
  dev_test_arena: createDrivingTestArena(),
};

export const ALL_MAPS: Record<string, TrackDefinition> = {
  ...BUILTIN_MAPS,
  ...DEV_MAPS,
};

export const BUILTIN_MAP_LIST: TrackDefinition[] = Object.values(BUILTIN_MAPS);

export function getMapById(mapId: string): TrackDefinition {
  return ALL_MAPS[mapId] ?? BUILTIN_MAPS.sky_islands;
}
