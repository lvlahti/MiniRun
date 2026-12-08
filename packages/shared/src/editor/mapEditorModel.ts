import { MapTheme, Vec3 } from '../types/game.js';
import { clamp, normalizeAngle } from '../track/geometry.js';
import { compileTrackRibbons } from '../track/spline.js';
import { recommendRaceDurationSec } from '../physics/vehicleConfig.js';
import {
  SegmentKind,
  TrackBarrier,
  TrackBounceZone,
  TrackCheckpoint,
  TrackControlPoint,
  TrackConveyorZone,
  TrackDecoration,
  TrackDefinition,
  TrackHoleDef,
  TrackJunctionDef,
  TrackLowGravZone,
  TrackMovingPlatform,
  TrackRibbon,
  TrackSurfaceZone,
  TrackTiltBridgeDef,
} from '../track/types.js';

export type EditorPieceCategory =
  | 'roads'
  | 'curves'
  | 'junctions'
  | 'elevation'
  | 'hazards'
  | 'special';

export type EditorPieceKind =
  | 'start_platform'
  | 'finish_line'
  | 'checkpoint'
  | 'straight_short'
  | 'straight_med'
  | 'straight_long'
  | 'curve_15_l'
  | 'curve_15_r'
  | 'curve_30_l'
  | 'curve_30_r'
  | 'curve_45_l'
  | 'curve_45_r'
  | 'curve_60_l'
  | 'curve_60_r'
  | 'curve_90_l'
  | 'curve_90_r'
  | 'curve_135_l'
  | 'curve_135_r'
  | 'curve_180_l'
  | 'curve_180_r'
  | 's_curve'
  | 'double_s'
  | 'y_split'
  | 'y_merge'
  | 't_junction'
  | 'cross_4way'
  | 'roundabout'
  | 'uphill'
  | 'downhill'
  | 'spiral_climb'
  | 'arch_bridge'
  | 'banked_curve'
  | 'half_pipe'
  | 'jump_ramp'
  | 'gap_landing'
  | 'road_hole'
  | 'moving_platform'
  | 'drawbridge'
  | 'elevator'
  | 'zone_boost'
  | 'zone_ice'
  | 'zone_oil'
  | 'zone_low_g'
  | 'zone_bounce'
  | 'zone_conveyor'
  | 'sign_arrow'
  | 'decor_tree';

export interface EditorPieceCatalogEntry {
  kind: EditorPieceKind;
  name: string;
  category: EditorPieceCategory;
  icon: string;
  defaultLength: number;
  defaultWidth: number;
  defaultRadius: number;
  defaultAngleDeg: number;
  defaultElevationDelta: number;
  defaultBankingDeg: number;
  isRoadPiece: boolean;
  supportsStretch: boolean;
}

export interface EditorPieceInstance {
  id: string;
  kind: EditorPieceKind;
  position: Vec3;
  rotationY: number;
  length: number;
  width: number;
  radius: number;
  angleDeg: number;
  elevationDelta: number;
  bankingDeg: number;
  guardRails?: boolean;
  label?: string;
}

export interface CustomMapProject {
  id: string;
  name: string;
  theme: MapTheme;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Wild';
  fallLimitY: number;
  pieces: EditorPieceInstance[];
  advancedSplineMode?: boolean;
  advancedSplinePoints?: TrackControlPoint[];
  updatedAt: number;
}

export interface PieceEndpoint {
  pieceId: string;
  role: 'entry' | 'exit' | 'branch';
  position: Vec3;
  yaw: number;
  width: number;
  bankAngle: number;
}

export interface EndpointSnapResult {
  snapped: boolean;
  position: Vec3;
  rotationY: number;
  width: number;
  bankingDeg: number;
  distance: number;
  targetPieceId?: string;
}

export const EDITOR_MAX_PIECES = 180;
export const EDITOR_MAX_JSON_BYTES = 256 * 1024;

export const EDITOR_PIECE_CATALOG: Record<EditorPieceKind, EditorPieceCatalogEntry> = {
  start_platform: {
    kind: 'start_platform',
    name: 'Start Grid',
    category: 'special',
    icon: '🚦',
    defaultLength: 32,
    defaultWidth: 18,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  finish_line: {
    kind: 'finish_line',
    name: 'Finish Gate',
    category: 'special',
    icon: '🏁',
    defaultLength: 34,
    defaultWidth: 18,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  checkpoint: {
    kind: 'checkpoint',
    name: 'Checkpoint Arch',
    category: 'special',
    icon: '🚩',
    defaultLength: 20,
    defaultWidth: 16,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  straight_short: {
    kind: 'straight_short',
    name: 'Straight Short',
    category: 'roads',
    icon: '🛣️',
    defaultLength: 24,
    defaultWidth: 15,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  straight_med: {
    kind: 'straight_med',
    name: 'Straight Medium',
    category: 'roads',
    icon: '🛣️',
    defaultLength: 42,
    defaultWidth: 15,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  straight_long: {
    kind: 'straight_long',
    name: 'Straight Long',
    category: 'roads',
    icon: '🛣️',
    defaultLength: 70,
    defaultWidth: 16,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  curve_15_l: makeCurveEntry('curve_15_l', 'Curve 15° Left', -15, 48),
  curve_15_r: makeCurveEntry('curve_15_r', 'Curve 15° Right', 15, 48),
  curve_30_l: makeCurveEntry('curve_30_l', 'Curve 30° Left', -30, 42),
  curve_30_r: makeCurveEntry('curve_30_r', 'Curve 30° Right', 30, 42),
  curve_45_l: makeCurveEntry('curve_45_l', 'Curve 45° Left', -45, 38),
  curve_45_r: makeCurveEntry('curve_45_r', 'Curve 45° Right', 45, 38),
  curve_60_l: makeCurveEntry('curve_60_l', 'Curve 60° Left', -60, 36),
  curve_60_r: makeCurveEntry('curve_60_r', 'Curve 60° Right', 60, 36),
  curve_90_l: makeCurveEntry('curve_90_l', 'Curve 90° Left', -90, 34),
  curve_90_r: makeCurveEntry('curve_90_r', 'Curve 90° Right', 90, 34),
  curve_135_l: makeCurveEntry('curve_135_l', 'Hairpin 135° L', -135, 30),
  curve_135_r: makeCurveEntry('curve_135_r', 'Hairpin 135° R', 135, 30),
  curve_180_l: makeCurveEntry('curve_180_l', 'U-Turn 180° L', -180, 26),
  curve_180_r: makeCurveEntry('curve_180_r', 'U-Turn 180° R', 180, 26),
  s_curve: {
    kind: 's_curve',
    name: 'S-Curve Chicane',
    category: 'curves',
    icon: '〰️',
    defaultLength: 58,
    defaultWidth: 15,
    defaultRadius: 22,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  double_s: {
    kind: 'double_s',
    name: 'Double S-Slalom',
    category: 'curves',
    icon: '🐍',
    defaultLength: 88,
    defaultWidth: 15,
    defaultRadius: 24,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  y_split: makeJunctionEntry('y_split', 'Y-Split Branch', '🔀', 14),
  y_merge: makeJunctionEntry('y_merge', 'Y-Merge Hub', '🔁', 14),
  t_junction: makeJunctionEntry('t_junction', 'T-Junction', '┻', 15),
  cross_4way: makeJunctionEntry('cross_4way', '4-Way Cross', '➕', 17),
  roundabout: makeJunctionEntry('roundabout', 'Roundabout Hub', '⭕', 26),
  uphill: {
    kind: 'uphill',
    name: 'Uphill Climb',
    category: 'elevation',
    icon: '📈',
    defaultLength: 48,
    defaultWidth: 15,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 6.5,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  downhill: {
    kind: 'downhill',
    name: 'Downhill Drop',
    category: 'elevation',
    icon: '📉',
    defaultLength: 48,
    defaultWidth: 15,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: -6.5,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  spiral_climb: {
    kind: 'spiral_climb',
    name: 'Spiral Climb 270°',
    category: 'elevation',
    icon: '🌀',
    defaultLength: 110,
    defaultWidth: 14.5,
    defaultRadius: 34,
    defaultAngleDeg: 270,
    defaultElevationDelta: 12,
    defaultBankingDeg: 8,
    isRoadPiece: true,
    supportsStretch: true,
  },
  arch_bridge: {
    kind: 'arch_bridge',
    name: 'Arch Overpass',
    category: 'elevation',
    icon: '🌉',
    defaultLength: 54,
    defaultWidth: 14,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  banked_curve: makeCurveEntry('banked_curve', 'Banked Sweeper', 90, 38, 10),
  half_pipe: {
    kind: 'half_pipe',
    name: 'Half-Pipe Basin',
    category: 'elevation',
    icon: '🛹',
    defaultLength: 46,
    defaultWidth: 19,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 9,
    isRoadPiece: true,
    supportsStretch: true,
  },
  jump_ramp: {
    kind: 'jump_ramp',
    name: 'Launch Ramp',
    category: 'hazards',
    icon: '🛫',
    defaultLength: 26,
    defaultWidth: 15,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 3.4,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  gap_landing: {
    kind: 'gap_landing',
    name: 'Gap Landing Deck',
    category: 'hazards',
    icon: '🛬',
    defaultLength: 32,
    defaultWidth: 17,
    defaultRadius: 0,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  road_hole: {
    kind: 'road_hole',
    name: 'Void Hole Section',
    category: 'hazards',
    icon: '🕳️',
    defaultLength: 34,
    defaultWidth: 17,
    defaultRadius: 2.3,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: true,
    supportsStretch: true,
  },
  moving_platform: makePropEntry('moving_platform', 'Moving Platform', 'hazards', 'Moving ⇄', 14, 14),
  drawbridge: makePropEntry('drawbridge', 'Tilting Drawbridge', 'hazards', '⚖️', 24, 13),
  elevator: makePropEntry('elevator', 'Lift Platform', 'hazards', '🛗', 14, 14),
  zone_boost: makePropEntry('zone_boost', 'Boost Pad Zone', 'special', '⚡', 18, 10),
  zone_ice: makePropEntry('zone_ice', 'Ice Slick Zone', 'hazards', '❄️', 22, 14),
  zone_oil: makePropEntry('zone_oil', 'Oil Spill Zone', 'hazards', '🛢️', 18, 12),
  zone_low_g: makePropEntry('zone_low_g', 'Low-Gravity Bubble', 'special', '🌙', 24, 24),
  zone_bounce: makePropEntry('zone_bounce', 'Bounce Pad', 'hazards', '🟣', 10, 10),
  zone_conveyor: makePropEntry('zone_conveyor', 'Conveyor Strip', 'hazards', '⏩', 24, 12),
  sign_arrow: makePropEntry('sign_arrow', 'Chevron Sign', 'special', '🪧', 4, 4),
  decor_tree: makePropEntry('decor_tree', 'Floating Decor Tree', 'special', '🌲', 4, 4),
};

function makeCurveEntry(
  kind: EditorPieceKind,
  name: string,
  angleDeg: number,
  radius: number,
  bankingDeg = 4
): EditorPieceCatalogEntry {
  return {
    kind,
    name,
    category: 'curves',
    icon: angleDeg < 0 ? '↰' : '↱',
    defaultLength: Math.round((Math.abs(angleDeg) * Math.PI) / 180 * radius),
    defaultWidth: 15,
    defaultRadius: radius,
    defaultAngleDeg: angleDeg,
    defaultElevationDelta: 0,
    defaultBankingDeg: angleDeg < 0 ? -bankingDeg : bankingDeg,
    isRoadPiece: true,
    supportsStretch: true,
  };
}

function makeJunctionEntry(
  kind: EditorPieceKind,
  name: string,
  icon: string,
  radius: number
): EditorPieceCatalogEntry {
  return {
    kind,
    name,
    category: 'junctions',
    icon,
    defaultLength: radius * 2,
    defaultWidth: 15,
    defaultRadius: radius,
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: false,
    supportsStretch: false,
  };
}

function makePropEntry(
  kind: EditorPieceKind,
  name: string,
  category: EditorPieceCategory,
  icon: string,
  defaultLength: number,
  defaultWidth: number
): EditorPieceCatalogEntry {
  return {
    kind,
    name,
    category,
    icon,
    defaultLength,
    defaultWidth,
    defaultRadius: Math.max(4, defaultWidth * 0.5),
    defaultAngleDeg: 0,
    defaultElevationDelta: 0,
    defaultBankingDeg: 0,
    isRoadPiece: false,
    supportsStretch: true,
  };
}

export function createDefaultEditorPiece(
  kind: EditorPieceKind,
  override?: Partial<EditorPieceInstance>
): EditorPieceInstance {
  const cat = EDITOR_PIECE_CATALOG[kind];
  return {
    id: override?.id ?? `pc_${Math.random().toString(36).slice(2, 9)}`,
    kind,
    position: override?.position ? { ...override.position } : { x: 0, y: 14, z: 0 },
    rotationY: override?.rotationY ?? 0,
    length: override?.length ?? cat.defaultLength,
    width: override?.width ?? cat.defaultWidth,
    radius: override?.radius ?? cat.defaultRadius,
    angleDeg: override?.angleDeg ?? cat.defaultAngleDeg,
    elevationDelta: override?.elevationDelta ?? cat.defaultElevationDelta,
    bankingDeg: override?.bankingDeg ?? cat.defaultBankingDeg,
    guardRails: override?.guardRails ?? (kind === 'start_platform' || kind === 'finish_line' || kind === 'arch_bridge'),
    label: override?.label,
  };
}

export function createEmptyMapProject(name = 'My Custom Sky Track', theme: MapTheme = 'sky_islands'): CustomMapProject {
  return {
    id: `custom_${Date.now().toString(36)}`,
    name,
    theme,
    difficulty: 'Medium',
    fallLimitY: -22,
    pieces: [
      createDefaultEditorPiece('start_platform', {
        id: 'pc_start',
        position: { x: 0, y: 14, z: 0 },
        rotationY: 0,
        guardRails: true,
      }),
    ],
    advancedSplineMode: false,
    advancedSplinePoints: [],
    updatedAt: Date.now(),
  };
}

function getKindSegmentRole(kind: EditorPieceKind): SegmentKind {
  if (kind === 'start_platform') return 'start';
  if (kind === 'finish_line') return 'finish';
  if (kind === 'jump_ramp') return 'ramp';
  if (kind === 'arch_bridge') return 'bridge';
  if (kind === 'checkpoint' || kind === 'gap_landing') return 'platform';
  return 'road';
}

/**
 * Generates spline control points in world space for any road/curve/stunt piece.
 */
export function getPieceSplinePoints(piece: EditorPieceInstance): TrackControlPoint[] {
  const role = getKindSegmentRole(piece.kind);
  const bankRad = (piece.bankingDeg * Math.PI) / 180;
  const fx = Math.sin(piece.rotationY);
  const fz = Math.cos(piece.rotationY);
  const rx = Math.cos(piece.rotationY);
  const rz = -Math.sin(piece.rotationY);
  const p0 = piece.position;
  const w = Math.max(4, piece.width);
  const isProt = role === 'start' || role === 'finish' || role === 'platform' || role === 'ramp';

  // Curved arc pieces (15..180 deg, banked curve, spiral climb)
  if (
    piece.kind.startsWith('curve_') ||
    piece.kind === 'banked_curve' ||
    piece.kind === 'spiral_climb'
  ) {
    const thetaRad = (piece.angleDeg * Math.PI) / 180;
    const sign = thetaRad >= 0 ? 1 : -1;
    const absTheta = Math.max(0.1, Math.abs(thetaRad));
    const r = Math.max(10, piece.radius || 32);
    const steps = Math.max(3, Math.ceil((absTheta * 180) / Math.PI / 22));
    // Center of curvature sits along +/- right vector
    const cx = p0.x + rx * sign * r;
    const cz = p0.z + rz * sign * r;
    const startAng = Math.atan2(p0.x - cx, p0.z - cz);

    const pts: TrackControlPoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = startAng - sign * absTheta * t;
      pts.push({
        x: cx + Math.sin(ang) * r,
        y: p0.y + piece.elevationDelta * t,
        z: cz + Math.cos(ang) * r,
        width: w,
        bankAngle: t > 0 && t < 1 ? bankRad : bankRad * 0.4,
        kind: role,
        guardRails: piece.guardRails,
        isProtected: isProt,
      });
    }
    return pts;
  }

  // S-Curve & Double S
  if (piece.kind === 's_curve' || piece.kind === 'double_s') {
    const L = Math.max(24, piece.length);
    const amp = Math.max(6, piece.radius * 0.48);
    const cycles = piece.kind === 'double_s' ? 2 : 1;
    const count = cycles === 2 ? 7 : 5;
    const pts: TrackControlPoint[] = [];
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const lat = Math.sin(t * Math.PI * 2 * cycles) * amp;
      const bank = Math.cos(t * Math.PI * 2 * cycles) * 0.08;
      pts.push({
        x: p0.x + fx * L * t + rx * lat,
        y: p0.y + piece.elevationDelta * t,
        z: p0.z + fz * L * t + rz * lat,
        width: w,
        bankAngle: bankRad + bank,
        kind: role,
        guardRails: piece.guardRails,
        isProtected: isProt,
      });
    }
    return pts;
  }

  // Arch bridge (smooth parabola hump)
  if (piece.kind === 'arch_bridge') {
    const L = Math.max(20, piece.length);
    const hump = Math.max(3.5, L * 0.11);
    const pts: TrackControlPoint[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const arch = Math.sin(t * Math.PI) * hump;
      pts.push({
        x: p0.x + fx * L * t,
        y: p0.y + piece.elevationDelta * t + arch,
        z: p0.z + fz * L * t,
        width: w,
        bankAngle: bankRad,
        kind: 'bridge',
        guardRails: piece.guardRails ?? true,
        isProtected: false,
      });
    }
    return pts;
  }

  // Default straight / uphill / downhill / jump_ramp / start / finish / hole / checkpoint
  const L = Math.max(10, piece.length);
  const midY =
    piece.kind === 'jump_ramp'
      ? p0.y + piece.elevationDelta * 0.38
      : p0.y + piece.elevationDelta * 0.5;
  return [
    {
      x: p0.x,
      y: p0.y,
      z: p0.z,
      width: w,
      bankAngle: bankRad,
      kind: role,
      guardRails: piece.guardRails,
      isProtected: isProt,
    },
    {
      x: p0.x + fx * L * 0.5,
      y: midY,
      z: p0.z + fz * L * 0.5,
      width: w,
      bankAngle: bankRad,
      kind: role,
      guardRails: piece.guardRails,
      isProtected: isProt,
    },
    {
      x: p0.x + fx * L,
      y: p0.y + piece.elevationDelta,
      z: p0.z + fz * L,
      width: w,
      bankAngle: bankRad,
      kind: role,
      guardRails: piece.guardRails,
      isProtected: isProt,
    },
  ];
}

export function getPieceEndpoints(piece: EditorPieceInstance): {
  entry: PieceEndpoint;
  exit: PieceEndpoint;
  branches: PieceEndpoint[];
} {
  const cat = EDITOR_PIECE_CATALOG[piece.kind];
  const bankRad = (piece.bankingDeg * Math.PI) / 180;

  if (cat.isRoadPiece) {
    const pts = getPieceSplinePoints(piece);
    const first = pts[0];
    const last = pts[pts.length - 1];
    let exitYaw = piece.rotationY;
    if (
      piece.kind.startsWith('curve_') ||
      piece.kind === 'banked_curve' ||
      piece.kind === 'spiral_climb'
    ) {
      exitYaw = normalizeAngle(piece.rotationY + (piece.angleDeg * Math.PI) / 180);
    }
    return {
      entry: {
        pieceId: piece.id,
        role: 'entry',
        position: { x: first.x, y: first.y, z: first.z },
        yaw: piece.rotationY,
        width: piece.width,
        bankAngle: bankRad,
      },
      exit: {
        pieceId: piece.id,
        role: 'exit',
        position: { x: last.x, y: last.y, z: last.z },
        yaw: exitYaw,
        width: piece.width,
        bankAngle: bankRad,
      },
      branches: [],
    };
  }

  // Junction hubs expose arms around perimeter
  if (cat.category === 'junctions') {
    const r = Math.max(8, piece.radius);
    const fx = Math.sin(piece.rotationY);
    const fz = Math.cos(piece.rotationY);
    const entry: PieceEndpoint = {
      pieceId: piece.id,
      role: 'entry',
      position: { x: piece.position.x - fx * r, y: piece.position.y, z: piece.position.z - fz * r },
      yaw: piece.rotationY,
      width: piece.width,
      bankAngle: 0,
    };
    const exit: PieceEndpoint = {
      pieceId: piece.id,
      role: 'exit',
      position: { x: piece.position.x + fx * r, y: piece.position.y, z: piece.position.z + fz * r },
      yaw: piece.rotationY,
      width: piece.width,
      bankAngle: 0,
    };
    const rx = Math.cos(piece.rotationY);
    const rz = -Math.sin(piece.rotationY);
    const branches: PieceEndpoint[] = [
      {
        pieceId: piece.id,
        role: 'branch',
        position: { x: piece.position.x + rx * r, y: piece.position.y, z: piece.position.z + rz * r },
        yaw: normalizeAngle(piece.rotationY + Math.PI * 0.5),
        width: piece.width,
        bankAngle: 0,
      },
      {
        pieceId: piece.id,
        role: 'branch',
        position: { x: piece.position.x - rx * r, y: piece.position.y, z: piece.position.z - rz * r },
        yaw: normalizeAngle(piece.rotationY - Math.PI * 0.5),
        width: piece.width,
        bankAngle: 0,
      },
    ];
    return { entry, exit, branches };
  }

  // Props/zones fallback
  return {
    entry: {
      pieceId: piece.id,
      role: 'entry',
      position: { ...piece.position },
      yaw: piece.rotationY,
      width: piece.width,
      bankAngle: 0,
    },
    exit: {
      pieceId: piece.id,
      role: 'exit',
      position: { ...piece.position },
      yaw: piece.rotationY,
      width: piece.width,
      bankAngle: 0,
    },
    branches: [],
  };
}

/**
 * Finds nearest exit/branch connector on existing pieces to snap a new or dragged piece seamlessly.
 */
export function findBestEndpointSnap(
  candidatePos: Vec3,
  existingPieces: EditorPieceInstance[],
  excludePieceId?: string,
  maxDist = 14
): EndpointSnapResult {
  let bestDist = maxDist;
  let bestTarget: PieceEndpoint | null = null;

  for (const p of existingPieces) {
    if (p.id === excludePieceId) continue;
    const cat = EDITOR_PIECE_CATALOG[p.kind];
    if (!cat.isRoadPiece && cat.category !== 'junctions') continue;
    const eps = getPieceEndpoints(p);
    const anchors = [eps.exit, ...eps.branches];
    for (const anchor of anchors) {
      const d = Math.hypot(
        candidatePos.x - anchor.position.x,
        candidatePos.y - anchor.position.y,
        candidatePos.z - anchor.position.z
      );
      if (d < bestDist) {
        bestDist = d;
        bestTarget = anchor;
      }
    }
  }

  if (!bestTarget) {
    return {
      snapped: false,
      position: { ...candidatePos },
      rotationY: 0,
      width: 15,
      bankingDeg: 0,
      distance: Infinity,
    };
  }

  return {
    snapped: true,
    position: { ...bestTarget.position },
    rotationY: bestTarget.yaw,
    width: bestTarget.width,
    bankingDeg: Math.round((bestTarget.bankAngle * 180) / Math.PI),
    distance: bestDist,
    targetPieceId: bestTarget.pieceId,
  };
}

/**
 * Compiles a CustomMapProject (modular pieces + optional freehand spline points)
 * into a unified playable TrackDefinition with smooth Catmull-Rom ribbons & junctions.
 */
export function compileCustomMapProject(project: CustomMapProject): TrackDefinition {
  const roadPieces = project.pieces.filter((p) => EDITOR_PIECE_CATALOG[p.kind]?.isRoadPiece);
  const ribbons: TrackRibbon[] = [];
  const junctions: TrackJunctionDef[] = [];
  const holes: TrackHoleDef[] = [];
  const tiltingBridges: TrackTiltBridgeDef[] = [];
  const surfaceZones: TrackSurfaceZone[] = [];
  const movingPlatforms: TrackMovingPlatform[] = [];
  const bounceZones: TrackBounceZone[] = [];
  const lowGravZones: TrackLowGravZone[] = [];
  const conveyorZones: TrackConveyorZone[] = [];
  const decorations: TrackDecoration[] = [];
  const explicitCheckpointPositions: Array<{ pos: Vec3; yaw: number; width: number }> = [];

  if (project.advancedSplineMode && project.advancedSplinePoints && project.advancedSplinePoints.length >= 3) {
    ribbons.push({
      id: 'adv_main',
      progressStart: 0,
      progressEnd: 1.0,
      points: project.advancedSplinePoints,
    });
  } else {
    // Group connected road pieces into continuous spline ribbons (breaking only at gaps > 3m!)
    const groups: TrackControlPoint[][] = [];
    let currentPts: TrackControlPoint[] = [];
    let lastEnd: { x: number; y: number; z: number } | null = null;

    for (const p of roadPieces) {
      const pts = getPieceSplinePoints(p);
      if (pts.length === 0) continue;
      const startPt = pts[0];
      const gap = lastEnd
        ? Math.hypot(startPt.x - lastEnd.x, startPt.y - lastEnd.y, startPt.z - lastEnd.z)
        : 0;
      if (currentPts.length > 0 && gap > 3.2) {
        groups.push(currentPts);
        currentPts = [...pts];
      } else {
        if (currentPts.length > 0) {
          // Avoid duplicate overlap point at exact snapped seam
          currentPts.push(...pts.slice(1));
        } else {
          currentPts.push(...pts);
        }
      }
      const endPt = pts[pts.length - 1];
      lastEnd = { x: endPt.x, y: endPt.y, z: endPt.z };

      if (p.kind === 'checkpoint') {
        const mid = pts[Math.floor(pts.length / 2)];
        explicitCheckpointPositions.push({ pos: { x: mid.x, y: mid.y, z: mid.z }, yaw: p.rotationY, width: p.width });
      }
      if (p.kind === 'road_hole') {
        const fx = Math.sin(p.rotationY);
        const fz = Math.cos(p.rotationY);
        const rx = Math.cos(p.rotationY);
        const rz = -Math.sin(p.rotationY);
        holes.push({
          id: `hole_${p.id}`,
          center: {
            x: p.position.x + fx * (p.length * 0.5) + rx * 2.8,
            y: p.position.y + p.elevationDelta * 0.5,
            z: p.position.z + fz * (p.length * 0.5) + rz * 2.8,
          },
          radius: Math.max(1.8, Math.min(4.0, p.radius || 2.3)),
        });
      }
    }
    if (currentPts.length >= 2) groups.push(currentPts);

    const totalGroups = Math.max(1, groups.length);
    for (let i = 0; i < groups.length; i++) {
      ribbons.push({
        id: `ed_r${i + 1}`,
        progressStart: i / totalGroups,
        progressEnd: (i + 1) / totalGroups,
        points: groups[i],
      });
    }
  }

  for (const p of project.pieces) {
    const fx = Math.sin(p.rotationY);
    const fz = Math.cos(p.rotationY);
    switch (p.kind) {
      case 'y_split':
      case 'y_merge':
      case 't_junction':
      case 'cross_4way':
      case 'roundabout':
        junctions.push({
          id: p.id,
          kind: p.kind === 'cross_4way' ? 'cross' : p.kind,
          center: { ...p.position },
          radius: Math.max(10, p.radius || 15),
          innerRadius: p.kind === 'roundabout' ? Math.max(4.5, (p.radius || 26) * 0.42) : undefined,
          rotationY: p.rotationY,
          width: p.width,
        });
        break;
      case 'moving_platform':
      case 'elevator':
        movingPlatforms.push({
          id: p.id,
          center: { ...p.position },
          halfX: Math.max(3, p.width * 0.5),
          halfZ: Math.max(3, p.length * 0.5),
          axis: p.kind === 'elevator' ? 'y' : 'x',
          amplitude: p.kind === 'elevator' ? 4.5 : 5.5,
          speed: 1.4,
          color: '#38bdf8',
        });
        break;
      case 'drawbridge':
        tiltingBridges.push({
          id: p.id,
          center: { ...p.position },
          halfX: Math.max(3, p.width * 0.5),
          halfZ: Math.max(5, p.length * 0.5),
          rotationY: p.rotationY,
          axis: 'pitch',
          maxAngleRad: 0.16,
          speed: 1.4,
        });
        break;
      case 'zone_ice':
        surfaceZones.push({
          id: p.id,
          surface: 'ice',
          center: { ...p.position },
          halfX: Math.max(3, p.width * 0.5),
          halfZ: Math.max(4, p.length * 0.5),
          rotationY: p.rotationY,
        });
        break;
      case 'zone_oil':
        surfaceZones.push({
          id: p.id,
          surface: 'oil',
          center: { ...p.position },
          halfX: Math.max(3, p.width * 0.5),
          halfZ: Math.max(4, p.length * 0.5),
          rotationY: p.rotationY,
        });
        break;
      case 'zone_boost':
      case 'zone_conveyor':
        conveyorZones.push({
          id: p.id,
          center: { ...p.position },
          halfX: Math.max(3, p.width * 0.45),
          halfZ: Math.max(4, p.length * 0.5),
          rotationY: p.rotationY,
          dirX: fx,
          dirZ: fz,
          force: p.kind === 'zone_boost' ? 22 : 14,
        });
        break;
      case 'zone_low_g':
        lowGravZones.push({
          id: p.id,
          center: { ...p.position },
          radius: Math.max(6, p.radius || 12),
        });
        break;
      case 'zone_bounce':
        bounceZones.push({
          id: p.id,
          center: { ...p.position },
          radius: Math.max(3, p.radius || 5),
          impulseY: 13.5,
        });
        break;
      case 'decor_tree':
        decorations.push({
          kind: 'tree',
          position: { ...p.position },
          scale: 1.6,
          rotationY: p.rotationY,
        });
        break;
      case 'sign_arrow':
        decorations.push({
          kind: 'arch',
          position: { ...p.position },
          scale: 0.9,
          rotationY: p.rotationY,
          color: '#facc15',
        });
        break;
    }
  }

  const compiled = compileTrackRibbons(ribbons, 2.0);
  const checkpoints: TrackCheckpoint[] = [];
  if (explicitCheckpointPositions.length > 0) {
    explicitCheckpointPositions.forEach((cp, idx) => {
      checkpoints.push({
        index: idx + 1,
        position: cp.pos,
        yaw: cp.yaw,
        width: cp.width,
        progress: clamp((idx + 1) / (explicitCheckpointPositions.length + 1), 0.1, 0.9),
      });
    });
  } else if (compiled.samples.length >= 6) {
    const mid = compiled.samples[Math.floor(compiled.samples.length * 0.5)];
    checkpoints.push({
      index: 1,
      position: { ...mid.position },
      yaw: Math.atan2(mid.tangent.x, mid.tangent.z),
      width: mid.width,
      progress: mid.progress || 0.5,
    });
  }

  let routeLen = 0;
  for (let i = 1; i < compiled.samples.length; i++) {
    const a = compiled.samples[i - 1];
    const b = compiled.samples[i];
    if (a.ribbonId !== b.ribbonId) continue;
    routeLen += Math.hypot(b.position.x - a.position.x, b.position.y - a.position.y, b.position.z - a.position.z);
  }
  routeLen = Math.round(routeLen);

  return {
    id: project.id,
    name: project.name.trim() || 'Custom Sky Track',
    description: `Custom map (${project.pieces.length} pieces)`,
    theme: project.theme,
    difficulty: project.difficulty,
    sizeCategory: routeLen > 1050 ? 'large' : routeLen > 700 ? 'medium' : 'small',
    routeLengthMeters: routeLen,
    estimatedDurationSec: Math.max(25, Math.round(recommendRaceDurationSec(routeLen, 80) * 0.6)),
    fallLimitY: project.fallLimitY,
    ribbons,
    samples: compiled.samples,
    segments: compiled.segments,
    junctions,
    holes,
    tiltingBridges,
    surfaceZones,
    movingPlatforms,
    bounceZones,
    lowGravZones,
    conveyorZones,
    checkpoints,
    powerUpSpawns: [],
    decorations,
  };
}

export function validateCustomMapProject(project: CustomMapProject): {
  valid: boolean;
  reason?: string;
  warnings: string[];
  compiledTrack?: TrackDefinition;
} {
  const warnings: string[] = [];
  if (!project || !Array.isArray(project.pieces)) {
    return { valid: false, reason: 'Invalid map project structure.', warnings };
  }
  if (project.pieces.length > EDITOR_MAX_PIECES) {
    return {
      valid: false,
      reason: `Piece count ${project.pieces.length} exceeds limit of ${EDITOR_MAX_PIECES}.`,
      warnings,
    };
  }
  const jsonBytes = JSON.stringify(project).length;
  if (jsonBytes > EDITOR_MAX_JSON_BYTES) {
    return {
      valid: false,
      reason: `Project size (${Math.round(jsonBytes / 1024)}KB) exceeds 256KB limit.`,
      warnings,
    };
  }

  const hasStart =
    project.pieces.some((p) => p.kind === 'start_platform') ||
    Boolean(project.advancedSplineMode && project.advancedSplinePoints?.some((pt) => pt.kind === 'start'));
  const hasFinish =
    project.pieces.some((p) => p.kind === 'finish_line') ||
    Boolean(project.advancedSplineMode && project.advancedSplinePoints?.some((pt) => pt.kind === 'finish'));

  if (!hasStart) return { valid: false, reason: 'Add a Start Grid piece.', warnings };
  if (!hasFinish) return { valid: false, reason: 'Add a Finish Gate piece.', warnings };

  // Check gap lengths between disconnected road ribbons for jump feasibility at 50 km/h
  const roadPieces = project.pieces.filter((p) => EDITOR_PIECE_CATALOG[p.kind]?.isRoadPiece);
  for (let i = 1; i < roadPieces.length; i++) {
    const prev = getPieceEndpoints(roadPieces[i - 1]).exit;
    const cur = getPieceEndpoints(roadPieces[i]).entry;
    const gap = Math.hypot(cur.position.x - prev.position.x, cur.position.z - prev.position.z);
    if (gap > 16) {
      warnings.push(
        `Large gap (${Math.round(gap)}m) between piece ${i} and ${i + 1} may require 80+ km/h or Turbo.`
      );
    }
  }

  const compiled = compileCustomMapProject(project);
  if (compiled.segments.length < 2) {
    return { valid: false, reason: 'Place at least 2 connected road pieces.', warnings };
  }
  if (compiled.checkpoints.length < 1) {
    return { valid: false, reason: 'Add at least 1 Checkpoint piece.', warnings };
  }

  return { valid: true, warnings, compiledTrack: compiled };
}
