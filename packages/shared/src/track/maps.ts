import { recommendRaceDurationSec } from '../physics/vehicleConfig.js';
import { computeTrackRouteLength } from './geometry.js';
import { compileTrackRibbons } from './spline.js';
import {
  DEFAULT_ROAD_THICKNESS,
  TrackCheckpoint,
  TrackDefinition,
  TrackJunctionDef,
  TrackRibbon,
  TrackSample,
} from './types.js';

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
    Math.round(recommendRaceDurationSec(routeLengthMeters, 80) * 0.56)
  );
  return {
    ...track,
    routeLengthMeters,
    estimatedDurationSec,
  };
}

// =====================================================================
// SMALL MAPS (3) — Technical floating circuits (~520–680m)
// =====================================================================

function createSkyIslandsMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'sky_r1',
      progressStart: 0,
      progressEnd: 0.48,
      points: [
        { x: 0, y: 12, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 12, z: 32, width: 16, kind: 'road' },
        { x: 0, y: 12.1, z: 66, width: 16, kind: 'road' },
        { x: -10, y: 12.8, z: 90, width: 14.5, kind: 'road', bankAngle: -0.07 },
        { x: 14, y: 13.8, z: 108, width: 15, kind: 'road', bankAngle: 0.09 },
        { x: 38, y: 14.5, z: 118, width: 17, kind: 'platform', isProtected: true },
        { x: 68, y: 15.8, z: 120, width: 14.5, kind: 'road', bankAngle: 0.12 },
        { x: 98, y: 17.0, z: 96, width: 14, kind: 'road', bankAngle: 0.13 },
        { x: 108, y: 17.5, z: 58, width: 15, kind: 'road', bankAngle: 0.08 },
        { x: 104, y: 18.0, z: 26, width: 16, kind: 'platform', isProtected: true },
        { x: 104, y: 21.4, z: 4, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'sky_r2',
      progressStart: 0.50,
      progressEnd: 1.0,
      points: [
        { x: 104, y: 17.6, z: -4.2, width: 16, kind: 'platform', isProtected: true },
        { x: 102, y: 17.6, z: -38, width: 14.5, kind: 'road' },
        { x: 76, y: 18.4, z: -70, width: 13.5, kind: 'bridge', bankAngle: -0.1 },
        { x: 32, y: 19.8, z: -78, width: 13.5, kind: 'bridge' },
        { x: -10, y: 21.0, z: -56, width: 14, kind: 'road', bankAngle: -0.12 },
        { x: -34, y: 21.6, z: -20, width: 15, kind: 'platform', isProtected: true },
        { x: -50, y: 22.0, z: 16, width: 14, kind: 'road', bankAngle: 0.09 },
        { x: -64, y: 22.8, z: 52, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -64, y: 22.8, z: 92, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'sky_shortcut',
      isAlternate: true,
      progressStart: 0.18,
      progressEnd: 0.45,
      points: [
        { x: 38, y: 14.5, z: 118, width: 14, kind: 'platform', isProtected: true },
        { x: 60, y: 15.8, z: 84, width: 9.5, kind: 'shortcut' },
        { x: 82, y: 17.0, z: 54, width: 9.5, kind: 'shortcut' },
        { x: 104, y: 18.0, z: 26, width: 14, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'sky_split',
      kind: 'y_split',
      center: { x: 38, y: 14.5, z: 118 },
      radius: 13,
      width: 15,
      rotationY: 1.15,
      armAnglesRad: [-2.4, 1.5, 0.72],
      progress: 0.2,
    },
    {
      id: 'sky_merge',
      kind: 'y_merge',
      center: { x: 104, y: 18.0, z: 26 },
      radius: 13,
      width: 15,
      rotationY: Math.PI,
      armAnglesRad: [Math.PI, 0.15, -0.7],
      progress: 0.44,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'sky_r1', 0.28);
  const cp2 = findClosestSample(samples, 'sky_r2', 0.68);

  return finalizeMapMetadata({
    id: 'sky_islands',
    name: 'Sky Islands Circuit',
    description: 'Floating cloud islands with a smooth Y-split skybridge shortcut, chicane, and ramp leap above the void.',
    theme: 'sky_islands',
    difficulty: 'Easy',
    sizeCategory: 'small',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    holes: [{ id: 'sky_hole_1', center: { x: 6, y: 19.8, z: -74.5 }, radius: 2.2 }],
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      { x: 64, y: 17.2, z: 112 },
      { x: 32, y: 21.2, z: -78 },
      { x: -34, y: 23.0, z: -20 },
    ],
    bounceZones: [{ id: 'sky_cloud_bounce', center: { x: 66, y: 18.7, z: -72 }, radius: 4.5, impulseY: 12.5 }],
    spectatorCameras: [
      { label: 'Split Hub', position: { x: 16, y: 42, z: 126 }, lookAt: { x: 46, y: 15, z: 96 } },
      { label: 'Cloud Jump', position: { x: 136, y: 36, z: -2 }, lookAt: { x: 104, y: 18, z: -4 } },
    ],
    decorations: [
      { kind: 'island', position: { x: -45, y: 4, z: 44 }, scale: 3.2, rotationY: 0.4 },
      { kind: 'island', position: { x: 145, y: 6, z: 48 }, scale: 3.0, rotationY: 1.2 },
      { kind: 'cloud', position: { x: 52, y: 27, z: 24 }, scale: 2.8, rotationY: 0.1 },
      { kind: 'cloud', position: { x: -70, y: 30, z: -42 }, scale: 3.1, rotationY: 1.6 },
      { kind: 'balloon', position: { x: 24, y: 34, z: -18 }, scale: 2.2, rotationY: 0.5, color: '#f43f5e' },
      { kind: 'balloon', position: { x: 88, y: 38, z: 128 }, scale: 2.4, rotationY: 1.1, color: '#38bdf8' },
      { kind: 'windmill', position: { x: -42, y: 8, z: 42 }, scale: 1.4, rotationY: 0.8 },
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
        { x: 0, y: 12, z: 0, width: 17, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 12, z: 30, width: 16, kind: 'road' },
        { x: -10, y: 12, z: 54, width: 15, kind: 'road', bankAngle: -0.06 },
        { x: 0, y: 12, z: 70, width: 15, kind: 'road', isProtected: true },
      ],
    },
    {
      id: 'town_r2',
      progressStart: 0.52,
      progressEnd: 1.0,
      points: [
        { x: 22, y: 12, z: 96, width: 15, kind: 'road', isProtected: true },
        { x: 64, y: 12.6, z: 98, width: 14.5, kind: 'road' },
        { x: 96, y: 14.2, z: 76, width: 14, kind: 'road', bankAngle: 0.1 },
        { x: 96, y: 15.6, z: 36, width: 14, kind: 'road' },
        { x: 76, y: 16.5, z: 4, width: 14.5, kind: 'road', bankAngle: 0.08 },
        { x: 68, y: 18.8, z: -18, width: 14, kind: 'ramp', isProtected: true },
        { x: 68, y: 15.8, z: -28, width: 15, kind: 'platform', isProtected: true },
        { x: 52, y: 15.8, z: -60, width: 14, kind: 'road', bankAngle: 0.08 },
        { x: 10, y: 16.0, z: -68, width: 14, kind: 'road' },
        { x: -34, y: 16.0, z: -50, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -58, y: 16.0, z: -26, width: 17, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'town_west_loop',
      isAlternate: true,
      progressStart: 0.30,
      progressEnd: 0.72,
      points: [
        { x: -24, y: 12, z: 96, width: 14, kind: 'shortcut' },
        { x: -64, y: 13.0, z: 94, width: 11, kind: 'shortcut' },
        { x: -84, y: 14.4, z: 54, width: 11, kind: 'shortcut', bankAngle: -0.09 },
        { x: -70, y: 15.4, z: 10, width: 11, kind: 'shortcut' },
        { x: -34, y: 16.0, z: -20, width: 13, kind: 'shortcut' },
        { x: -34, y: 16.0, z: -50, width: 15, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'town_roundabout',
      kind: 'roundabout',
      center: { x: 0, y: 12, z: 96 },
      radius: 24,
      innerRadius: 10.5,
      width: 15,
      rotationY: 0,
      armAnglesRad: [Math.PI, Math.PI * 0.5, -Math.PI * 0.5],
      progress: 0.35,
    },
    {
      id: 'town_finish_merge',
      kind: 't_junction',
      center: { x: -34, y: 16.0, z: -50 },
      radius: 13,
      width: 15,
      rotationY: -Math.PI * 0.5,
      armAnglesRad: [0, Math.PI * 0.5, -0.78],
      progress: 0.9,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'town_r2', 0.62);
  const cp2 = findClosestSample(samples, 'town_r2', 0.86);

  return finalizeMapMetadata({
    id: 'mini_town',
    name: 'Toy City Roundabout',
    description: 'Suspended miniature city featuring a smooth central roundabout, dual downtown branches, and plaza jump.',
    theme: 'cartoon_city',
    difficulty: 'Easy',
    sizeCategory: 'small',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      { x: 0, y: 13.4, z: 114 },
      { x: 96, y: 16.8, z: 56 },
      { x: -78, y: 15.8, z: 34 },
    ],
    speedBumps: [{ id: 'town_crosswalk', center: { x: 0, y: 12, z: 42 }, width: 14, length: 2.2, height: 0.25, rotationY: 0 }],
    decorations: [
      { kind: 'house', position: { x: 0, y: 12, z: 96 }, scale: 1.35, rotationY: 0.4, color: '#fb7185' },
      { kind: 'house', position: { x: -24, y: 9, z: 36 }, scale: 1.5, rotationY: 1.2, color: '#38bdf8' },
      { kind: 'house', position: { x: 46, y: 9, z: 42 }, scale: 1.6, rotationY: 0.2, color: '#fbbf24' },
      { kind: 'tree', position: { x: 114, y: 12, z: 14 }, scale: 1.7, rotationY: 0.6 },
      { kind: 'balloon', position: { x: 12, y: 34, z: 68 }, scale: 2.2, rotationY: 0.3, color: '#a855f7' },
    ],
  });
}

function createCandyChaosMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'candy_r1',
      progressStart: 0,
      progressEnd: 0.48,
      points: [
        { x: 0, y: 14, z: 0, width: 17, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 14, z: 34, width: 16, kind: 'road' },
        { x: 22, y: 14.5, z: 66, width: 15, kind: 'road', bankAngle: 0.08 },
        { x: -16, y: 15.2, z: 98, width: 15, kind: 'road', bankAngle: -0.09 },
        { x: -64, y: 16.0, z: 94, width: 16, kind: 'platform', isProtected: true },
        { x: -94, y: 16.4, z: 60, width: 14, kind: 'road', bankAngle: -0.1 },
        { x: -86, y: 19.4, z: 32, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'candy_r2',
      progressStart: 0.50,
      progressEnd: 1.0,
      points: [
        { x: -85, y: 15.8, z: 23.8, width: 17, kind: 'platform', isProtected: true },
        { x: -82, y: 15.8, z: -18, width: 17, kind: 'road' },
        { x: -64, y: 16.2, z: -58, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: -24, y: 17.0, z: -76, width: 14, kind: 'road' },
        { x: 18, y: 17.5, z: -56, width: 14, kind: 'road', bankAngle: -0.08 },
        { x: 42, y: 18.0, z: -18, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: 42, y: 18.0, z: 24, width: 17, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'candy_shortcut',
      isAlternate: true,
      progressStart: 0.14,
      progressEnd: 0.42,
      points: [
        { x: 22, y: 14.5, z: 66, width: 12, kind: 'platform', isProtected: true },
        { x: 46, y: 16.0, z: 24, width: 9.5, kind: 'shortcut' },
        { x: 42, y: 18.0, z: -18, width: 13, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'candy_split',
      kind: 'y_split',
      center: { x: 22, y: 14.5, z: 66 },
      radius: 12,
      width: 14,
      rotationY: -0.2,
      armAnglesRad: [Math.PI, -0.5, 2.6],
      progress: 0.16,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'candy_r1', 0.25);
  const cp2 = findClosestSample(samples, 'candy_r2', 0.72);

  return finalizeMapMetadata({
    id: 'candy_chaos',
    name: 'Candy Twist Coaster',
    description: 'Pastel frosted S-curves, twin waffle center holes, and a sugary split shortcut floating in the sky.',
    theme: 'candy_chaos',
    difficulty: 'Medium',
    sizeCategory: 'small',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    holes: [
      { id: 'candy_donut_hole_1', center: { x: -78.2, y: 15.8, z: 0 }, radius: 2.2 },
      { id: 'candy_donut_hole_2', center: { x: -24, y: 17.0, z: -79.4 }, radius: 2.1 },
    ],
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      { x: -16, y: 16.5, z: 98 },
      { x: -64, y: 17.5, z: -58 },
      { x: 44, y: 17.5, z: 24 },
    ],
    surfaceZones: [{ id: 'candy_slime', surface: 'slime', center: { x: -82, y: 15.82, z: -26 }, halfX: 5.5, halfZ: 8, label: 'SYRUP' }],
    decorations: [
      { kind: 'donut', position: { x: 64, y: 20, z: 48 }, scale: 2.4, rotationY: 0.5, color: '#f472b6' },
      { kind: 'lollipop', position: { x: -34, y: 12, z: 54 }, scale: 1.9, rotationY: 0.2, color: '#ec4899' },
      { kind: 'candy_cane', position: { x: -102, y: 14, z: 18 }, scale: 2.0, rotationY: 1.0, color: '#f43f5e' },
      { kind: 'donut', position: { x: -8, y: 28, z: -42 }, scale: 2.6, rotationY: 1.8, color: '#38bdf8' },
    ],
  });
}

// =====================================================================
// MEDIUM MAPS (3) — Technical floating circuits (~780–1,050m)
// =====================================================================

function createPirateBayMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'pirate_r1',
      progressStart: 0,
      progressEnd: 0.34,
      points: [
        { x: 0, y: 15, z: 0, width: 17, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 15, z: 38, width: 16, kind: 'road' },
        { x: 24, y: 15.6, z: 74, width: 15, kind: 'road', bankAngle: 0.1 },
        { x: 52, y: 16.2, z: 102, width: 16, kind: 'platform', isProtected: true },
      ],
    },
    {
      id: 'pirate_r2',
      progressStart: 0.34,
      progressEnd: 0.68,
      points: [
        { x: 52, y: 16.2, z: 102, width: 15, kind: 'road', isProtected: true },
        { x: 100, y: 16.6, z: 120, width: 14, kind: 'road', bankAngle: 0.11 },
        { x: 132, y: 17.5, z: 86, width: 13.5, kind: 'road', bankAngle: 0.12 },
        { x: 126, y: 18.2, z: 42, width: 14, kind: 'platform', isProtected: true },
        { x: 112, y: 18.2, z: 22, width: 12, kind: 'bridge', isProtected: true },
      ],
    },
    {
      id: 'pirate_r3',
      progressStart: 0.70,
      progressEnd: 1.0,
      points: [
        { x: 96, y: 18.2, z: -2, width: 14, kind: 'platform', isProtected: true },
        { x: 74, y: 18.8, z: -38, width: 14, kind: 'road', bankAngle: -0.1 },
        { x: 32, y: 19.6, z: -72, width: 14, kind: 'road', bankAngle: -0.12 },
        { x: -24, y: 20.2, z: -78, width: 14.5, kind: 'road' },
        { x: -64, y: 21.0, z: -50, width: 14, kind: 'road', bankAngle: -0.1 },
        { x: -72, y: 23.2, z: -26, width: 13.5, kind: 'ramp', isProtected: true },
        { x: -72, y: 20.2, z: -15, width: 15, kind: 'platform', isProtected: true },
        { x: -64, y: 20.2, z: 24, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -60, y: 20.2, z: 62, width: 17, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'pirate_plank',
      isAlternate: true,
      progressStart: 0.34,
      progressEnd: 0.66,
      points: [
        { x: 52, y: 16.2, z: 102, width: 13, kind: 'platform', isProtected: true },
        { x: 76, y: 17.2, z: 68, width: 9.5, kind: 'shortcut' },
        { x: 86, y: 18.0, z: 28, width: 9.5, kind: 'shortcut' },
        { x: 96, y: 18.2, z: -2, width: 14, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'pirate_split',
      kind: 'y_split',
      center: { x: 52, y: 16.2, z: 102 },
      radius: 13,
      width: 14,
      rotationY: 0.85,
      armAnglesRad: [-2.4, 0.36, 1.3],
      progress: 0.34,
    },
    {
      id: 'pirate_merge',
      kind: 'y_merge',
      center: { x: 96, y: 18.2, z: -2 },
      radius: 12.5,
      width: 14,
      rotationY: -2.4,
      armAnglesRad: [-2.4, 0.5, -0.5],
      progress: 0.7,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'pirate_r2', 0.48);
  const cp2 = findClosestSample(samples, 'pirate_r3', 0.84);

  return finalizeMapMetadata({
    id: 'pirate_bay',
    name: 'Pirate Cove Piers',
    description: 'Skyborne pirate docks with a Y-split plank route, dynamic seesaw drawbridge, cliff hairpin, and ramp leap.',
    theme: 'pirate_island',
    difficulty: 'Medium',
    sizeCategory: 'medium',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    tiltingBridges: [
      {
        id: 'pirate_seesaw',
        center: { x: 104, y: 18.2, z: 10 },
        halfX: 6.0,
        halfZ: 12.0,
        rotationY: -0.58,
        axis: 'roll',
        maxAngleRad: 0.16,
        speed: 1.5,
      },
    ],
    holes: [{ id: 'pirate_cannon_hole', center: { x: -24, y: 20.2, z: -81.4 }, radius: 2.1 }],
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      { x: 100, y: 18.0, z: 120 },
      { x: 58, y: 18.5, z: 54 },
      { x: -64, y: 22.3, z: -50 },
    ],
    surfaceZones: [{ id: 'pirate_sand', surface: 'sand', center: { x: 100, y: 16.62, z: 120 }, halfX: 6, halfZ: 8, label: 'SAND' }],
    decorations: [
      { kind: 'pirate_ship', position: { x: 16, y: 8, z: -12 }, scale: 1.8, rotationY: 0.7 },
      { kind: 'palm', position: { x: -26, y: 12, z: 54 }, scale: 1.7, rotationY: 0.3 },
      { kind: 'palm', position: { x: 146, y: 13, z: 98 }, scale: 1.8, rotationY: 1.5 },
      { kind: 'island', position: { x: -84, y: 4, z: 14 }, scale: 3.4, rotationY: 0.9 },
    ],
  });
}

function createFrostyPeaksMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'frost_r1',
      progressStart: 0,
      progressEnd: 0.34,
      points: [
        { x: 0, y: 16, z: 0, width: 17, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 16, z: 36, width: 16, kind: 'road' },
        { x: 30, y: 17.5, z: 72, width: 15, kind: 'road', bankAngle: 0.1 },
        { x: 0, y: 19.2, z: 106, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: -34, y: 20.6, z: 132, width: 16, kind: 'platform', isProtected: true },
      ],
    },
    {
      id: 'frost_r2',
      progressStart: 0.34,
      progressEnd: 0.68,
      points: [
        { x: -34, y: 20.6, z: 132, width: 15, kind: 'road', isProtected: true },
        { x: -82, y: 21.8, z: 118, width: 14, kind: 'road', bankAngle: -0.13 },
        { x: -102, y: 22.8, z: 74, width: 14, kind: 'road', bankAngle: -0.11 },
        { x: -78, y: 23.5, z: 32, width: 14.5, kind: 'platform', isProtected: true },
        { x: -58, y: 25.8, z: 10, width: 14, kind: 'ramp', isProtected: true },
      ],
    },
    {
      id: 'frost_r3',
      progressStart: 0.70,
      progressEnd: 1.0,
      points: [
        { x: -48, y: 22.8, z: -1, width: 16, kind: 'platform', isProtected: true },
        { x: -24, y: 22.2, z: -36, width: 15, kind: 'road', bankAngle: 0.08 },
        { x: 18, y: 21.0, z: -64, width: 15, kind: 'road', bankAngle: -0.12 },
        { x: 64, y: 19.6, z: -48, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: 84, y: 18.2, z: -8, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: 84, y: 18.2, z: 34, width: 17, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'frost_ice_cut',
      isAlternate: true,
      progressStart: 0.34,
      progressEnd: 0.64,
      points: [
        { x: -34, y: 20.6, z: 132, width: 13, kind: 'platform', isProtected: true },
        { x: -42, y: 22.0, z: 76, width: 9.5, kind: 'shortcut' },
        { x: -46, y: 22.8, z: 34, width: 10, kind: 'shortcut' },
        { x: -48, y: 22.8, z: -1, width: 15, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'frost_split',
      kind: 'y_split',
      center: { x: -34, y: 20.6, z: 132 },
      radius: 13,
      width: 14.5,
      rotationY: -1.85,
      armAnglesRad: [0.85, -1.8, -3.0],
      progress: 0.34,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'frost_r2', 0.48);
  const cp2 = findClosestSample(samples, 'frost_r3', 0.84);

  return finalizeMapMetadata({
    id: 'frosty_peaks',
    name: 'Glacier Switchbacks',
    description: 'High-altitude alpine ribbons with banked snow switchbacks, icy ridge split, and sweeping downhill drifts.',
    theme: 'frozen_madness',
    difficulty: 'Hard',
    sizeCategory: 'medium',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      { x: 0, y: 20.5, z: 106 },
      { x: -102, y: 24.2, z: 74 },
      { x: 18, y: 22.4, z: -64 },
    ],
    surfaceZones: [
      { id: 'frost_ice_1', surface: 'ice', center: { x: -82, y: 21.82, z: 118 }, halfX: 8, halfZ: 9, rotationY: 0.4, label: 'ICE' },
      { id: 'frost_ice_2', surface: 'ice', center: { x: -42, y: 22.02, z: 76 }, halfX: 5.5, halfZ: 12, label: 'BLACK ICE' },
    ],
    decorations: [
      { kind: 'pine', position: { x: -24, y: 12, z: 46 }, scale: 1.8, rotationY: 0.2 },
      { kind: 'pine', position: { x: 48, y: 14, z: 86 }, scale: 2.0, rotationY: 1.1 },
      { kind: 'cabin', position: { x: 112, y: 14, z: 24 }, scale: 1.6, rotationY: -0.8 },
      { kind: 'crystal', position: { x: -120, y: 18, z: 96 }, scale: 2.3, rotationY: 0.6, color: '#bae6fd' },
    ],
  });
}

function createLavaFactoryMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'lava_r1',
      progressStart: 0,
      progressEnd: 0.48,
      points: [
        { x: 0, y: 15, z: 0, width: 17, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 15, z: 36, width: 16, kind: 'road' },
        { x: -14, y: 15, z: 68, width: 15, kind: 'road' },
        { x: 0, y: 15, z: 92, width: 15, kind: 'road', isProtected: true },
        { x: 38, y: 16.5, z: 100, width: 14, kind: 'road' },
        { x: 78, y: 19.2, z: 82, width: 14, kind: 'road', bankAngle: 0.1 },
        { x: 86, y: 22.5, z: 38, width: 14, kind: 'road', bankAngle: 0.11 },
        { x: 52, y: 25.0, z: 4, width: 14, kind: 'road', bankAngle: 0.1 },
        { x: 12, y: 26.2, z: 34, width: 14, kind: 'bridge' },
        { x: 0, y: 26.5, z: 74, width: 14, kind: 'bridge', isProtected: true },
      ],
    },
    {
      id: 'lava_r2',
      progressStart: 0.50,
      progressEnd: 1.0,
      points: [
        { x: 0, y: 26.5, z: 122, width: 14, kind: 'bridge', isProtected: true },
        { x: 0, y: 25.0, z: 154, width: 14.5, kind: 'road' },
        { x: -34, y: 22.6, z: 176, width: 14, kind: 'road', bankAngle: -0.1 },
        { x: -64, y: 19.8, z: 144, width: 14, kind: 'road', bankAngle: -0.1 },
        { x: -58, y: 16.5, z: 100, width: 14, kind: 'road' },
        { x: -24, y: 15.0, z: 100, width: 15, kind: 'road', isProtected: true },
        { x: 0, y: 15.0, z: 124, width: 15, kind: 'road', isProtected: true },
        { x: 0, y: 16.8, z: 164, width: 15, kind: 'road' },
        { x: 0, y: 19.4, z: 190, width: 14, kind: 'ramp', isProtected: true },
        { x: 0, y: 16.5, z: 201, width: 16, kind: 'platform', isProtected: true },
        { x: 0, y: 16.5, z: 222, width: 17, kind: 'finish', guardRails: true, isProtected: true },
        { x: 0, y: 16.5, z: 242, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'lava_4way_cross',
      kind: 'cross',
      center: { x: 0, y: 15, z: 100 },
      radius: 17,
      width: 15,
      rotationY: 0,
      armAnglesRad: [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5],
      progress: 0.25,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'lava_r1', 0.38);
  const cp2 = findClosestSample(samples, 'lava_r2', 0.78);

  return finalizeMapMetadata({
    id: 'lava_factory',
    name: 'Magma Foundry Crossroads',
    description: '4-way foundry crossroads crossed twice via an elevated sky-overpass, center grates, and tilting steel gantry.',
    theme: 'lava_factory',
    difficulty: 'Hard',
    sizeCategory: 'medium',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    tiltingBridges: [
      {
        id: 'lava_tilt_gantry',
        center: { x: 0, y: 26.5, z: 100 },
        halfX: 6.5,
        halfZ: 12.0,
        rotationY: 0,
        axis: 'pitch',
        maxAngleRad: 0.14,
        speed: 1.4,
      },
    ],
    holes: [{ id: 'lava_grate_hole', center: { x: 3.4, y: 16.8, z: 158 }, radius: 2.1 }],
    checkpoints: [checkpointFromSample(1, cp1), checkpointFromSample(2, cp2)],
    powerUpSpawns: [
      { x: 78, y: 20.5, z: 82 },
      { x: -34, y: 24.0, z: 176 },
      { x: 0, y: 18.0, z: 215 },
    ],
    surfaceZones: [{ id: 'lava_metal_deck', surface: 'metal', center: { x: 0, y: 26.52, z: 68 }, halfX: 6, halfZ: 9, label: 'STEEL' }],
    conveyorZones: [{ id: 'lava_conv', center: { x: -58, y: 16.52, z: 100 }, halfX: 5, halfZ: 12, rotationY: Math.PI * 0.5, dirX: 1, dirZ: 0, force: 16 }],
    decorations: [
      { kind: 'gear', position: { x: 52, y: 10, z: 46 }, scale: 2.6, rotationY: 0.4, color: '#f97316' },
      { kind: 'gear', position: { x: -46, y: 14, z: 48 }, scale: 2.8, rotationY: 1.1, color: '#ef4444' },
      { kind: 'pipe', position: { x: 108, y: 18, z: 64 }, scale: 2.0, rotationY: 0.2, color: '#dc2626' },
    ],
  });
}

// =====================================================================
// LARGE MAPS (3) — Multi-level, branching grand circuits (~1,150–1,450m)
// =====================================================================

function createNeonHighwayMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'neon_r1',
      progressStart: 0,
      progressEnd: 0.28,
      points: [
        { x: 0, y: 18, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 18, z: 48, width: 17, kind: 'road' },
        { x: 26, y: 18.6, z: 96, width: 16, kind: 'road', bankAngle: 0.1 },
        { x: 64, y: 19.5, z: 130, width: 16, kind: 'platform', isProtected: true },
      ],
    },
    {
      id: 'neon_r2',
      progressStart: 0.28,
      progressEnd: 0.60,
      points: [
        { x: 64, y: 19.5, z: 130, width: 15, kind: 'road', isProtected: true },
        { x: 126, y: 20.5, z: 140, width: 14.5, kind: 'road', bankAngle: 0.14 },
        { x: 178, y: 21.8, z: 100, width: 14, kind: 'road', bankAngle: 0.14 },
        { x: 188, y: 22.5, z: 36, width: 15, kind: 'road' },
        { x: 160, y: 23.2, z: -26, width: 16, kind: 'platform', isProtected: true },
      ],
    },
    {
      id: 'neon_r3',
      progressStart: 0.60,
      progressEnd: 1.0,
      points: [
        { x: 160, y: 23.2, z: -26, width: 15, kind: 'road', isProtected: true },
        { x: 124, y: 25.5, z: -64, width: 14, kind: 'road', bankAngle: -0.14 },
        { x: 76, y: 28.5, z: -56, width: 13.5, kind: 'road', bankAngle: -0.14 },
        { x: 66, y: 31.2, z: -14, width: 13.5, kind: 'road', bankAngle: -0.12 },
        { x: 96, y: 33.0, z: 22, width: 14, kind: 'bridge', guardRails: true },
        { x: 46, y: 32.5, z: 54, width: 14, kind: 'bridge' },
        { x: -16, y: 30.8, z: 46, width: 14.5, kind: 'road' },
        { x: -64, y: 28.5, z: 10, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: -86, y: 30.4, z: -24, width: 14, kind: 'ramp', isProtected: true },
        { x: -86, y: 27.2, z: -36, width: 16, kind: 'platform', isProtected: true },
        { x: -80, y: 27.2, z: -78, width: 16, kind: 'finish', guardRails: true, isProtected: true },
        { x: -80, y: 27.2, z: -116, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'neon_express_cut',
      isAlternate: true,
      progressStart: 0.28,
      progressEnd: 0.60,
      points: [
        { x: 64, y: 19.5, z: 130, width: 13, kind: 'platform', isProtected: true },
        { x: 96, y: 21.0, z: 70, width: 10.5, kind: 'shortcut' },
        { x: 124, y: 22.4, z: 16, width: 10.5, kind: 'shortcut' },
        { x: 160, y: 23.2, z: -26, width: 14, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'neon_split',
      kind: 'y_split',
      center: { x: 64, y: 19.5, z: 130 },
      radius: 14,
      width: 15,
      rotationY: 1.15,
      armAnglesRad: [-2.3, 1.4, 2.55],
      progress: 0.28,
    },
    {
      id: 'neon_merge',
      kind: 'y_merge',
      center: { x: 160, y: 23.2, z: -26 },
      radius: 14,
      width: 15,
      rotationY: -2.4,
      armAnglesRad: [-2.4, 0.35, -0.75],
      progress: 0.6,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'neon_r2', 0.44);
  const cp2 = findClosestSample(samples, 'neon_r3', 0.74);
  const cp3 = findClosestSample(samples, 'neon_r3', 0.9);

  return finalizeMapMetadata({
    id: 'neon_highway',
    name: 'Neon Skyway',
    description: 'Multi-level cyber highway featuring split express lanes, an ascending corkscrew spiral bridge, and laser arches.',
    theme: 'neon_city',
    difficulty: 'Medium',
    sizeCategory: 'large',
    fallLimitY: -25,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
    ],
    powerUpSpawns: [
      { x: 178, y: 23.2, z: 100 },
      { x: 96, y: 22.4, z: 70 },
      { x: 96, y: 34.4, z: 22 },
      { x: -16, y: 32.2, z: 46 },
    ],
    tunnels: [{ id: 'neon_tunnel_1', center: { x: 188, y: 22.5, z: 36 }, length: 42, radius: 8.5, rotationY: 0, color: '#22d3ee' }],
    conveyorZones: [{ id: 'neon_turbo_lane', center: { x: 0, y: 18.02, z: 48 }, halfX: 5, halfZ: 15, rotationY: 0, dirX: 0, dirZ: 1, force: 18 }],
    decorations: [
      { kind: 'skyscraper', position: { x: -45, y: -6, z: 110 }, scale: 2.2, rotationY: 0.3, color: '#1e1b4b' },
      { kind: 'skyscraper', position: { x: 132, y: -8, z: -90 }, scale: 2.5, rotationY: 1.1, color: '#312e81' },
      { kind: 'neon_arch', position: { x: 160, y: 23.2, z: -26 }, scale: 1.4, rotationY: 0.5, color: '#f43f5e' },
      { kind: 'neon_arch', position: { x: -80, y: 27.2, z: -78 }, scale: 1.4, rotationY: 0, color: '#22d3ee' },
    ],
  });
}

function createToyRoomMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'toy_r1',
      progressStart: 0,
      progressEnd: 0.35,
      points: [
        { x: 0, y: 15, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 15, z: 42, width: 17, kind: 'road' },
        { x: 12, y: 15.0, z: 86, width: 16, kind: 'road' },
        { x: 56, y: 16.0, z: 122, width: 15, kind: 'road', bankAngle: 0.14 },
        { x: 112, y: 17.8, z: 118, width: 15, kind: 'road', bankAngle: 0.15 },
        { x: 138, y: 20.5, z: 72, width: 14.5, kind: 'road', bankAngle: 0.14 },
      ],
    },
    {
      id: 'toy_r2',
      progressStart: 0.35,
      progressEnd: 0.70,
      points: [
        { x: 138, y: 20.5, z: 72, width: 14.5, kind: 'road' },
        { x: 118, y: 24.0, z: 32, width: 14, kind: 'road', bankAngle: 0.12 },
        { x: 64, y: 26.0, z: 54, width: 14, kind: 'bridge' },
        { x: 12, y: 26.2, z: 86, width: 14, kind: 'bridge', guardRails: true },
        { x: -46, y: 25.0, z: 112, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: -94, y: 23.0, z: 84, width: 14.5, kind: 'road', bankAngle: -0.14 },
      ],
    },
    {
      id: 'toy_r3',
      progressStart: 0.70,
      progressEnd: 1.0,
      points: [
        { x: -94, y: 23.0, z: 84, width: 14.5, kind: 'road' },
        { x: -102, y: 21.0, z: 30, width: 14, kind: 'road', bankAngle: -0.12 },
        { x: -72, y: 20.0, z: -24, width: 14.5, kind: 'platform', isProtected: true },
        { x: -56, y: 22.4, z: -50, width: 14, kind: 'ramp', isProtected: true },
        { x: -48, y: 19.4, z: -61, width: 16, kind: 'platform', isProtected: true },
        { x: -24, y: 19.4, z: -92, width: 15, kind: 'road', bankAngle: -0.08 },
        { x: 18, y: 19.4, z: -96, width: 16, kind: 'finish', guardRails: true, isProtected: true },
        { x: 56, y: 19.4, z: -96, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
  ];

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, [], DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'toy_r1', 0.28);
  const cp2 = findClosestSample(samples, 'toy_r2', 0.54);
  const cp3 = findClosestSample(samples, 'toy_r3', 0.85);

  return finalizeMapMetadata({
    id: 'toy_room',
    name: 'Mega Playroom Loop',
    description: 'Giant figure-8 toy highway crossing high over the start avenue, banked plastic bowls, and ruler ramp.',
    theme: 'toy_room',
    difficulty: 'Medium',
    sizeCategory: 'large',
    fallLimitY: -25,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    holes: [{ id: 'toy_block_hole', center: { x: 115.2, y: 17.8, z: 121.2 }, radius: 2.1 }],
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
    ],
    powerUpSpawns: [
      { x: 56, y: 17.4, z: 122 },
      { x: 12, y: 27.6, z: 86 },
      { x: -102, y: 22.4, z: 30 },
    ],
    bounceZones: [{ id: 'toy_cushion', center: { x: -72, y: 20.1, z: -24 }, radius: 4.5, impulseY: 13 }],
    surfaceZones: [{ id: 'toy_slime', surface: 'slime', center: { x: -24, y: 19.42, z: -92 }, halfX: 6, halfZ: 7, rotationY: 0.4, label: 'PUTTY' }],
    decorations: [
      { kind: 'toy_block', position: { x: 48, y: 8, z: 34 }, scale: 2.8, rotationY: 0.3, color: '#ef4444' },
      { kind: 'toy_block', position: { x: -48, y: 14, z: 42 }, scale: 3.2, rotationY: 1.1, color: '#facc15' },
      { kind: 'book_stack', position: { x: 158, y: 14, z: 96 }, scale: 2.2, rotationY: 0.5, color: '#3b82f6' },
      { kind: 'pencil', position: { x: -94, y: 16, z: -38 }, scale: 2.4, rotationY: 0.9, color: '#f97316' },
    ],
  });
}

function createCosmicChaosMap(): TrackDefinition {
  const ribbons: TrackRibbon[] = [
    {
      id: 'space_r1',
      progressStart: 0,
      progressEnd: 0.30,
      points: [
        { x: 0, y: 20, z: 0, width: 18, kind: 'start', guardRails: true, isProtected: true },
        { x: 0, y: 20, z: 44, width: 17, kind: 'road' },
        { x: 0, y: 20, z: 80, width: 16, kind: 'road', isProtected: true },
      ],
    },
    {
      id: 'space_r2',
      progressStart: 0.30,
      progressEnd: 0.66,
      points: [
        { x: 28, y: 20, z: 112, width: 15, kind: 'road', isProtected: true },
        { x: 84, y: 21.0, z: 118, width: 14.5, kind: 'road', bankAngle: 0.12 },
        { x: 132, y: 22.8, z: 82, width: 14, kind: 'road', bankAngle: 0.14 },
        { x: 144, y: 24.4, z: 24, width: 14.5, kind: 'road' },
        { x: 120, y: 26.8, z: -12, width: 14, kind: 'ramp', isProtected: true },
        { x: 108, y: 23.8, z: -22, width: 16, kind: 'platform', isProtected: true },
        { x: 76, y: 23.8, z: -64, width: 14.5, kind: 'road', bankAngle: -0.1 },
        { x: 18, y: 24.0, z: -88, width: 15, kind: 'platform', isProtected: true },
      ],
    },
    {
      id: 'space_r3',
      progressStart: 0.66,
      progressEnd: 1.0,
      points: [
        { x: 18, y: 24.0, z: -88, width: 15, kind: 'road', isProtected: true },
        { x: -46, y: 24.5, z: -96, width: 14.5, kind: 'road', bankAngle: -0.11 },
        { x: -96, y: 25.4, z: -62, width: 14, kind: 'road', bankAngle: -0.12 },
        { x: -112, y: 26.4, z: -4, width: 14.5, kind: 'road' },
        { x: -88, y: 27.6, z: 48, width: 15, kind: 'finish', guardRails: true, isProtected: true },
        { x: -58, y: 27.6, z: 76, width: 18, kind: 'finish', guardRails: true, isProtected: true },
      ],
    },
    {
      id: 'space_wormhole',
      isAlternate: true,
      progressStart: 0.30,
      progressEnd: 0.68,
      points: [
        { x: -28, y: 20, z: 112, width: 13, kind: 'shortcut', isProtected: true },
        { x: -82, y: 21.5, z: 106, width: 10, kind: 'shortcut' },
        { x: -118, y: 23.5, z: 62, width: 10, kind: 'shortcut' },
        { x: -112, y: 26.4, z: -4, width: 14, kind: 'platform', isProtected: true },
      ],
    },
  ];

  const junctions: TrackJunctionDef[] = [
    {
      id: 'cosmic_hub_roundabout',
      kind: 'roundabout',
      center: { x: 0, y: 20, z: 112 },
      radius: 30,
      innerRadius: 13.5,
      width: 15,
      rotationY: 0,
      armAnglesRad: [Math.PI, Math.PI * 0.5, -Math.PI * 0.5],
      progress: 0.3,
    },
  ];
  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, junctions, DEFAULT_ROAD_THICKNESS);
  const cp1 = findClosestSample(samples, 'space_r2', 0.42);
  const cp2 = findClosestSample(samples, 'space_r2', 0.64);
  const cp3 = findClosestSample(samples, 'space_r3', 0.84);

  return finalizeMapMetadata({
    id: 'cosmic_chaos',
    name: 'Orbital Ring',
    description: 'Deep-space orbital roundabout hub connecting twin asteroid lanes, zero-G jumps, and tilting thruster catwalk.',
    theme: 'space_station',
    difficulty: 'Wild',
    sizeCategory: 'large',
    fallLimitY: -28,
    roadThickness: DEFAULT_ROAD_THICKNESS,
    ribbons,
    samples,
    segments,
    junctions,
    tiltingBridges: [
      {
        id: 'cosmic_tilt_beam',
        center: { x: -46, y: 24.5, z: -96 },
        halfX: 12,
        halfZ: 6.0,
        rotationY: 0,
        axis: 'roll',
        maxAngleRad: 0.14,
        speed: 1.35,
      },
    ],
    holes: [{ id: 'cosmic_crater_hole', center: { x: 84, y: 21.0, z: 121.6 }, radius: 2.1 }],
    checkpoints: [
      checkpointFromSample(1, cp1),
      checkpointFromSample(2, cp2),
      checkpointFromSample(3, cp3),
    ],
    powerUpSpawns: [
      { x: 0, y: 21.5, z: 134 },
      { x: 132, y: 24.2, z: 82 },
      { x: 18, y: 25.4, z: -88 },
      { x: -96, y: 26.8, z: -62 },
    ],
    lowGravZones: [
      { id: 'space_low_g_1', center: { x: 108, y: 23.8, z: -22 }, radius: 13 },
      { id: 'space_low_g_2', center: { x: -96, y: 25.4, z: -62 }, radius: 13 },
    ],
    conveyorZones: [{ id: 'space_ion_strip', center: { x: 0, y: 20.02, z: 44 }, halfX: 5, halfZ: 14, rotationY: 0, dirX: 0, dirZ: 1, force: 16 }],
    spectatorCameras: [
      { label: 'Orbital Hub', position: { x: 0, y: 54, z: 162 }, lookAt: { x: 0, y: 20, z: 112 } },
      { label: 'Zero-G Sector', position: { x: 160, y: 48, z: -60 }, lookAt: { x: 110, y: 24, z: -20 } },
    ],
    decorations: [
      { kind: 'planet', position: { x: 0, y: 26, z: 112 }, scale: 5.5, rotationY: 0.4, color: '#6366f1' },
      { kind: 'planet', position: { x: -135, y: 56, z: 45 }, scale: 11, rotationY: 1.2, color: '#ec4899' },
      { kind: 'planet', position: { x: 195, y: 42, z: 110 }, scale: 9, rotationY: 0.7, color: '#f59e0b' },
      { kind: 'asteroid', position: { x: 82, y: 18, z: 36 }, scale: 4.2, rotationY: 0.2 },
      { kind: 'asteroid', position: { x: -45, y: 18, z: -44 }, scale: 4.6, rotationY: 1.4 },
      { kind: 'neon_arch', position: { x: 0, y: 20, z: 42 }, scale: 1.4, rotationY: 0, color: '#818cf8' },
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

  const { samples, segments } = compileTrackRibbons(ribbons, 2.0, [], DEFAULT_ROAD_THICKNESS);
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
    roadThickness: DEFAULT_ROAD_THICKNESS,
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
