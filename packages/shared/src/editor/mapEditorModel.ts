import { MapTheme, Vec3 } from '../types/game.js';
import { clamp, normalizeAngle } from '../track/geometry.js';
import { compileTrackRibbons } from '../track/spline.js';
import { recommendRaceDurationSec } from '../physics/vehicleConfig.js';
import {
  DEFAULT_ROAD_THICKNESS,
  RoadConnector,
  RoadNetworkSummary,
  RoadValidationIssue,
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
  clampRoadThickness,
} from '../track/types.js';

export type EditorPieceCategory =
  | 'straight'
  | 'curves'
  | 'intersections'
  | 'ramps'
  | 'bridges'
  | 'start_finish'
  | 'checkpoints'
  | 'stunts'
  | 'gameplay'
  | 'decor';

export type ConnectedEditMode =
  | 'selected_only'
  | 'preserve_connected'
  | 'move_section';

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
  | 'powerup_pickup'
  | 'sign_arrow'
  | 'decor_tree';

export interface EditorPieceCatalogEntry {
  kind: EditorPieceKind;
  name: string;
  description: string;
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
  roadThickness?: number;
  curveControlOffset?: Vec3;
  isIntentionalJump?: boolean;
  isDecorative?: boolean;
  guardRails?: boolean;
  label?: string;
}

export interface CustomMapProject {
  schemaVersion?: number;
  id: string;
  name: string;
  theme: MapTheme;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Wild';
  fallLimitY: number;
  roadThickness?: number;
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
  targetKey?: string;
  snapKind?: 'endpoint' | 't_junction' | 'junction_arm';
}

export const EDITOR_PROJECT_SCHEMA_VERSION = 2;
export const EDITOR_MAX_PIECES = 180;
export const EDITOR_MAX_JSON_BYTES = 256 * 1024;

export const EDITOR_PIECE_CATALOG: Record<EditorPieceKind, EditorPieceCatalogEntry> = {
  start_platform: {
    kind: 'start_platform',
    name: 'Start Grid',
    description: '16-slot starting deck with animated launch arch.',
    category: 'start_finish',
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
    description: 'Checkered victory gate marking the end of the course.',
    category: 'start_finish',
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
    description: 'Progress & respawn anchor required along main route.',
    category: 'checkpoints',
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
    description: 'Compact 24m solid road segment for transitions.',
    category: 'straight',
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
    description: 'Standard 42m solid straight road with lane markings.',
    category: 'straight',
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
    description: 'High-speed 70m straightaway with repeated dashes.',
    category: 'straight',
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
    description: 'Smooth left-right flowing chicane.',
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
    description: 'Extended double-chicane rhythm section.',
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
    description: 'Smooth climbing spline ramp segment.',
    category: 'ramps',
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
    description: 'Smooth descending spline road segment.',
    category: 'ramps',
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
    description: 'Elevated helical climb with inward banking.',
    category: 'stunts',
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
    description: 'Suspended overpass bridge with guardrails.',
    category: 'bridges',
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
    description: 'Wide tilted stunt basin for high-speed carving.',
    category: 'stunts',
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
    description: 'Intentional stunt kicker ramp over void gaps.',
    category: 'ramps',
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
    description: 'Extra-wide catch platform after a stunt jump.',
    category: 'ramps',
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
    description: 'Road deck with circular cutout hazard.',
    category: 'stunts',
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
  moving_platform: makePropEntry('moving_platform', 'Moving Platform', 'bridges', 'Translating suspended bridge section.', '⇄', 14, 14),
  drawbridge: makePropEntry('drawbridge', 'Tilting Drawbridge', 'bridges', 'Animated seesaw bridge section.', '⚖️', 24, 13),
  elevator: makePropEntry('elevator', 'Lift Platform', 'bridges', 'Vertical oscillating lift deck.', '🛗', 14, 14),
  zone_boost: makePropEntry('zone_boost', 'Boost Pad Zone', 'gameplay', 'High-speed directional boost strip.', '⚡', 18, 10),
  zone_ice: makePropEntry('zone_ice', 'Ice Slick Zone', 'gameplay', 'Low-friction glossy ice surface.', '❄️', 22, 14),
  zone_oil: makePropEntry('zone_oil', 'Oil Spill Zone', 'gameplay', 'Slippery oil hazard surface.', '🛢️', 18, 12),
  zone_low_g: makePropEntry('zone_low_g', 'Low-Gravity Bubble', 'stunts', 'Reduced gravity dome for floaty stunts.', '🌙', 24, 24),
  zone_bounce: makePropEntry('zone_bounce', 'Bounce Pad', 'stunts', 'Elastic upward launch pad.', '🟣', 10, 10),
  zone_conveyor: makePropEntry('zone_conveyor', 'Conveyor Strip', 'gameplay', 'Directional belt propulsion zone.', '⏩', 24, 12),
  powerup_pickup: makePropEntry('powerup_pickup', 'Optional Power-Up Box', 'gameplay', 'Active only when room Power-up Pickups = ON.', '🎁', 4, 4),
  sign_arrow: makePropEntry('sign_arrow', 'Chevron Sign', 'decor', 'Trackside directional guide arch.', '🪧', 4, 4),
  decor_tree: makePropEntry('decor_tree', 'Floating Decor Tree', 'decor', 'Stylized low-poly scenery tree.', '🌲', 4, 4),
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
    description: `Smooth ${Math.abs(angleDeg)}° ${angleDeg < 0 ? 'left' : 'right'} spline curve (R=${radius}m).`,
    category: kind === 'banked_curve' ? 'stunts' : 'curves',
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
    description: `Volumetric seamless ${name.toLowerCase()} with open arm entrances.`,
    category: 'intersections',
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
  description: string,
  icon: string,
  defaultLength: number,
  defaultWidth: number
): EditorPieceCatalogEntry {
  return {
    kind,
    name,
    description,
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
    roadThickness:
      override?.roadThickness !== undefined ? clampRoadThickness(override.roadThickness) : DEFAULT_ROAD_THICKNESS,
    curveControlOffset: override?.curveControlOffset ? { ...override.curveControlOffset } : undefined,
    isIntentionalJump: override?.isIntentionalJump ?? (kind === 'jump_ramp'),
    isDecorative: override?.isDecorative ?? (cat.category === 'decor'),
    guardRails: override?.guardRails ?? (kind === 'start_platform' || kind === 'finish_line' || kind === 'arch_bridge'),
    label: override?.label,
  };
}

export function createEmptyMapProject(name = 'My Custom Sky Track', theme: MapTheme = 'sky_islands'): CustomMapProject {
  return {
    schemaVersion: EDITOR_PROJECT_SCHEMA_VERSION,
    id: `custom_${Date.now().toString(36)}`,
    name,
    theme,
    difficulty: 'Medium',
    fallLimitY: -22,
    roadThickness: DEFAULT_ROAD_THICKNESS,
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

/**
 * Safely migrates any legacy v1 or imported CustomMapProject to schemaVersion 2
 * without losing custom pieces, positions, themes, or spline points.
 */
export function migrateCustomMapProject(raw: CustomMapProject): CustomMapProject {
  const migratedPieces = (raw.pieces ?? []).map((p) => ({
    ...p,
    roadThickness: clampRoadThickness(p.roadThickness ?? raw.roadThickness),
    isIntentionalJump: p.isIntentionalJump ?? p.kind === 'jump_ramp',
    isDecorative: p.isDecorative ?? (EDITOR_PIECE_CATALOG[p.kind]?.category === 'decor'),
  }));
  return {
    ...raw,
    schemaVersion: EDITOR_PROJECT_SCHEMA_VERSION,
    roadThickness: clampRoadThickness(raw.roadThickness),
    pieces: migratedPieces,
    updatedAt: raw.updatedAt || Date.now(),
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
    const ctrlOff = piece.curveControlOffset ?? { x: 0, y: 0, z: 0 };
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const midWeight = Math.sin(t * Math.PI);
      const ang = startAng - sign * absTheta * t;
      pts.push({
        x: cx + Math.sin(ang) * r + ctrlOff.x * midWeight,
        y: p0.y + piece.elevationDelta * t + ctrlOff.y * midWeight,
        z: cz + Math.cos(ang) * r + ctrlOff.z * midWeight,
        width: w,
        bankAngle: t > 0 && t < 1 ? bankRad : bankRad * 0.4,
        roadThickness: clampRoadThickness(piece.roadThickness),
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
  const thick = clampRoadThickness(piece.roadThickness);
  const midY =
    piece.kind === 'jump_ramp'
      ? p0.y + piece.elevationDelta * 0.38
      : p0.y + piece.elevationDelta * 0.5;
  const midOff = piece.curveControlOffset ?? { x: 0, y: 0, z: 0 };
  return [
    {
      x: p0.x,
      y: p0.y,
      z: p0.z,
      width: w,
      bankAngle: bankRad,
      roadThickness: thick,
      kind: role,
      guardRails: piece.guardRails,
      isProtected: isProt,
    },
    {
      x: p0.x + fx * L * 0.5 + midOff.x,
      y: midY + midOff.y,
      z: p0.z + fz * L * 0.5 + midOff.z,
      width: w,
      bankAngle: bankRad,
      roadThickness: thick,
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
      roadThickness: thick,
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
  if (cat.category === 'intersections') {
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
 * Exposes all magnetic connection ports for a piece: endpoints, junction arms,
 * and mid-road side connectors (enabling T-junction snaps onto existing roads).
 */
export function getPieceConnectors(piece: EditorPieceInstance): RoadConnector[] {
  const cat = EDITOR_PIECE_CATALOG[piece.kind];
  if (!cat) return [];
  const ep = getPieceEndpoints(piece);
  const cType: RoadConnector['connectorType'] =
    piece.kind === 'start_platform'
      ? 'start'
      : piece.kind === 'finish_line'
      ? 'finish'
      : piece.kind === 'jump_ramp'
      ? 'ramp'
      : cat.category === 'intersections'
      ? 'junction'
      : 'road';

  const slopeY = piece.length > 0.1 ? Math.atan2(piece.elevationDelta, piece.length) : 0;
  const list: RoadConnector[] = [
    {
      id: `${piece.id}:entry`,
      ownerId: piece.id,
      role: 'entry',
      position: { ...ep.entry.position },
      yaw: ep.entry.yaw,
      normal: { x: 0, y: 1, z: 0 },
      slopeY,
      width: ep.entry.width,
      bankAngle: ep.entry.bankAngle,
      connectorType: cType,
    },
    {
      id: `${piece.id}:exit`,
      ownerId: piece.id,
      role: 'exit',
      position: { ...ep.exit.position },
      yaw: ep.exit.yaw,
      normal: { x: 0, y: 1, z: 0 },
      slopeY,
      width: ep.exit.width,
      bankAngle: ep.exit.bankAngle,
      connectorType: cType,
    },
    ...ep.branches.map((b, i) => ({
      id: `${piece.id}:branch_${i}`,
      ownerId: piece.id,
      role: 'branch' as const,
      position: { ...b.position },
      yaw: b.yaw,
      normal: { x: 0, y: 1, z: 0 },
      slopeY: 0,
      width: b.width,
      bankAngle: b.bankAngle,
      connectorType: cType,
    })),
  ];

  // Straight/medium/long roads also expose left/right T-junction side sockets at midpoint
  if (cat.isRoadPiece && piece.length >= 20 && !piece.kind.startsWith('curve_')) {
    const pts = getPieceSplinePoints(piece);
    const mid = pts[Math.floor(pts.length * 0.5)] ?? piece.position;
    const rx = Math.cos(piece.rotationY);
    const rz = -Math.sin(piece.rotationY);
    const halfW = piece.width * 0.5;
    list.push(
      {
        id: `${piece.id}:side_r`,
        ownerId: piece.id,
        role: 'side',
        position: { x: mid.x + rx * halfW, y: mid.y, z: mid.z + rz * halfW },
        yaw: normalizeAngle(piece.rotationY + Math.PI * 0.5),
        normal: { x: 0, y: 1, z: 0 },
        slopeY: 0,
        width: piece.width,
        bankAngle: 0,
        connectorType: 'road',
      },
      {
        id: `${piece.id}:side_l`,
        ownerId: piece.id,
        role: 'side',
        position: { x: mid.x - rx * halfW, y: mid.y, z: mid.z - rz * halfW },
        yaw: normalizeAngle(piece.rotationY - Math.PI * 0.5),
        normal: { x: 0, y: 1, z: 0 },
        slopeY: 0,
        width: piece.width,
        bankAngle: 0,
        connectorType: 'road',
      }
    );
  }
  return list;
}

/**
 * Magnetic snapping with hysteresis, endpoint/branch/side-T support, elevation transitions, and Alt bypass.
 */
export function findBestMagneticSnap(params: {
  candidatePos: Vec3;
  existingPieces: EditorPieceInstance[];
  excludeIds?: Set<string>;
  maxDist?: number;
  bypassSnap?: boolean;
  prevTargetKey?: string | null;
}): EndpointSnapResult {
  const {
    candidatePos,
    existingPieces,
    excludeIds,
    maxDist = 14,
    bypassSnap = false,
    prevTargetKey = null,
  } = params;

  if (bypassSnap) {
    return {
      snapped: false,
      position: { ...candidatePos },
      rotationY: 0,
      width: 15,
      bankingDeg: 0,
      distance: Infinity,
    };
  }

  let bestEffectiveScore = maxDist;
  let bestActualDist = Infinity;
  let bestTarget: RoadConnector | null = null;

  for (const p of existingPieces) {
    if (excludeIds?.has(p.id)) continue;
    const cat = EDITOR_PIECE_CATALOG[p.kind];
    if (!cat || (!cat.isRoadPiece && cat.category !== 'intersections')) continue;

    const conns = getPieceConnectors(p).filter((c) => c.role !== 'entry');
    for (const anchor of conns) {
      const dXZ = Math.hypot(
        candidatePos.x - anchor.position.x,
        candidatePos.z - anchor.position.z
      );
      const dy = Math.abs(candidatePos.y - anchor.position.y);
      if (dy > 9) continue;
      const d = Math.hypot(dXZ, dy * 0.5);
      // 18% hysteresis stickiness prevents flickering between equidistant connectors
      const eff = prevTargetKey && anchor.id === prevTargetKey ? d * 0.82 : d;
      if (eff < bestEffectiveScore) {
        bestEffectiveScore = eff;
        bestActualDist = d;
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

  const snapKind: EndpointSnapResult['snapKind'] =
    bestTarget.role === 'side'
      ? 't_junction'
      : bestTarget.connectorType === 'junction'
      ? 'junction_arm'
      : 'endpoint';

  return {
    snapped: true,
    position: { ...bestTarget.position },
    rotationY: bestTarget.yaw,
    width: bestTarget.width,
    bankingDeg: Math.round((bestTarget.bankAngle * 180) / Math.PI),
    distance: bestActualDist,
    targetPieceId: bestTarget.ownerId,
    targetKey: bestTarget.id,
    snapKind,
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
  return findBestMagneticSnap({
    candidatePos,
    existingPieces,
    excludeIds: excludePieceId ? new Set([excludePieceId]) : undefined,
    maxDist,
  });
}

export function findConnectedPieceChain(
  pieces: EditorPieceInstance[],
  startPieceId: string,
  toleranceM = 3.5
): string[] {
  const visited = new Set<string>([startPieceId]);
  const queue: string[] = [startPieceId];
  while (queue.length > 0) {
    const curId = queue.shift()!;
    const cur = pieces.find((p) => p.id === curId);
    if (!cur) continue;
    const ep = getPieceEndpoints(cur);
    const outs = [ep.exit, ...ep.branches];
    for (const candidate of pieces) {
      if (visited.has(candidate.id)) continue;
      const cIn = getPieceEndpoints(candidate).entry;
      for (const out of outs) {
        const d = Math.hypot(
          cIn.position.x - out.position.x,
          cIn.position.y - out.position.y,
          cIn.position.z - out.position.z
        );
        if (d <= toleranceM) {
          visited.add(candidate.id);
          queue.push(candidate.id);
          break;
        }
      }
    }
  }
  visited.delete(startPieceId);
  return Array.from(visited);
}

export function applyConnectedPieceEdit(
  pieces: EditorPieceInstance[],
  editedId: string,
  prevExitPos: Vec3,
  prevExitYaw: number,
  mode: ConnectedEditMode
): void {
  if (mode === 'selected_only') return;
  const edited = pieces.find((p) => p.id === editedId);
  if (!edited) return;
  const newExit = getPieceEndpoints(edited).exit;
  const dx = newExit.position.x - prevExitPos.x;
  const dy = newExit.position.y - prevExitPos.y;
  const dz = newExit.position.z - prevExitPos.z;
  const dYaw = normalizeAngle(newExit.yaw - prevExitYaw);

  // Discover downstream chain from the edited piece's PREVIOUS exit pose before resize/rotation
  const downstreamSet = new Set<string>();
  for (const candidate of pieces) {
    if (candidate.id === editedId) continue;
    const cIn = getPieceEndpoints(candidate).entry;
    const dPrev = Math.hypot(
      cIn.position.x - prevExitPos.x,
      cIn.position.y - prevExitPos.y,
      cIn.position.z - prevExitPos.z
    );
    if (dPrev <= 3.5) {
      downstreamSet.add(candidate.id);
      for (const subId of findConnectedPieceChain(pieces, candidate.id, 3.5)) {
        if (subId !== editedId) downstreamSet.add(subId);
      }
    }
  }
  const attachedIds = Array.from(downstreamSet);
  if (attachedIds.length === 0) return;

  if (mode === 'preserve_connected') {
    for (const cid of attachedIds) {
      const p = pieces.find((x) => x.id === cid);
      if (!p) continue;
      const relX = p.position.x - prevExitPos.x;
      const relZ = p.position.z - prevExitPos.z;
      const cosD = Math.cos(dYaw);
      const sinD = Math.sin(dYaw);
      p.position.x = newExit.position.x + (relX * cosD + relZ * sinD);
      p.position.y += dy;
      p.position.z = newExit.position.z + (-relX * sinD + relZ * cosD);
      p.rotationY = normalizeAngle(p.rotationY + dYaw);
    }
  } else if (mode === 'move_section') {
    for (const cid of attachedIds) {
      const p = pieces.find((x) => x.id === cid);
      if (!p) continue;
      p.position.x += dx;
      p.position.y += dy;
      p.position.z += dz;
    }
  }
}

export function translatePiecesGroup(
  pieces: EditorPieceInstance[],
  ids: Set<string>,
  dx: number,
  dy: number,
  dz: number
): void {
  for (const p of pieces) {
    if (!ids.has(p.id)) continue;
    p.position.x += dx;
    p.position.y += dy;
    p.position.z += dz;
  }
}

export function duplicatePiecesGroup(
  pieces: EditorPieceInstance[],
  ids: Set<string>,
  offset: Vec3 = { x: 0, y: 0, z: 18 }
): EditorPieceInstance[] {
  const created: EditorPieceInstance[] = [];
  for (const p of pieces) {
    if (!ids.has(p.id)) continue;
    created.push({
      ...p,
      id: `pc_${Math.random().toString(36).slice(2, 9)}`,
      position: {
        x: p.position.x + offset.x,
        y: p.position.y + offset.y,
        z: p.position.z + offset.z,
      },
      curveControlOffset: p.curveControlOffset ? { ...p.curveControlOffset } : undefined,
    });
  }
  pieces.push(...created);
  return created;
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

  const defaultThickness = clampRoadThickness(project.roadThickness);
  const powerUpSpawns: Vec3[] = [];

  for (const p of project.pieces) {
    const fx = Math.sin(p.rotationY);
    const fz = Math.cos(p.rotationY);
    const pThick = clampRoadThickness(p.roadThickness ?? defaultThickness);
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
          roadThickness: pThick,
        });
        break;
      case 'powerup_pickup':
        powerUpSpawns.push({ x: p.position.x, y: p.position.y + 1.2, z: p.position.z });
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

  // Auto-detect same-level T-junctions & crossings where roads join another road's side or cross closely (|dy| <= 1.35m)
  for (let i = 0; i < roadPieces.length; i++) {
    const pA = roadPieces[i];
    const epA = getPieceEndpoints(pA);
    const ptsA = getPieceSplinePoints(pA);
    const midA = ptsA[Math.floor(ptsA.length * 0.5)] ?? pA.position;
    for (let j = 0; j < roadPieces.length; j++) {
      if (i === j) continue;
      const pB = roadPieces[j];
      const epB = getPieceEndpoints(pB);
      const ptsB = getPieceSplinePoints(pB);
      const midB = ptsB[Math.floor(ptsB.length * 0.5)] ?? pB.position;

      // Side T-junction check (entry of pA snaps to side of pB)
      const dMidA = Math.hypot(epA.entry.position.x - midB.x, epA.entry.position.z - midB.z);
      const dyT = Math.abs(epA.entry.position.y - midB.y);
      const dToStartB = Math.hypot(epA.entry.position.x - epB.entry.position.x, epA.entry.position.z - epB.entry.position.z);
      const dToEndB = Math.hypot(epA.entry.position.x - epB.exit.position.x, epA.entry.position.z - epB.exit.position.z);
      if (dMidA <= Math.max(pB.width * 0.65, 9) && dToStartB > 6 && dToEndB > 6 && dyT <= 1.35) {
        const already = junctions.some(
          (jn) => Math.hypot(jn.center.x - midB.x, jn.center.z - midB.z) < 12 && Math.abs(jn.center.y - midB.y) <= 1.5
        );
        if (!already) {
          junctions.push({
            id: `auto_t_${pA.id}_${pB.id}`,
            kind: 't_junction',
            center: { x: midB.x, y: midB.y, z: midB.z },
            radius: Math.max(11, Math.max(pA.width, pB.width) * 0.8),
            rotationY: epA.entry.yaw,
            width: Math.max(pA.width, pB.width),
            roadThickness: clampRoadThickness(pB.roadThickness ?? defaultThickness),
            armAnglesRad: [pB.rotationY, normalizeAngle(pB.rotationY + Math.PI), epA.entry.yaw],
          });
        }
      }

      // Same-level 4-way cross check (distinct from elevated bridge overpasses where |dy| > 1.8m)
      if (i < j && pA.length >= 18 && pB.length >= 18) {
        const dCross = Math.hypot(midA.x - midB.x, midA.z - midB.z);
        const dyCross = Math.abs(midA.y - midB.y);
        if (dCross < Math.min(pA.width, pB.width) * 0.75 && dyCross <= 1.25) {
          const already = junctions.some(
            (jn) => Math.hypot(jn.center.x - midA.x, jn.center.z - midA.z) < 14 && Math.abs(jn.center.y - midA.y) <= 1.5
          );
          if (!already) {
            junctions.push({
              id: `auto_x_${pA.id}_${pB.id}`,
              kind: 'cross',
              center: { x: (midA.x + midB.x) * 0.5, y: (midA.y + midB.y) * 0.5, z: (midA.z + midB.z) * 0.5 },
              radius: Math.max(12, Math.max(pA.width, pB.width) * 0.85),
              rotationY: pA.rotationY,
              width: Math.max(pA.width, pB.width),
              roadThickness: defaultThickness,
              armAnglesRad: [
                pA.rotationY,
                normalizeAngle(pA.rotationY + Math.PI),
                pB.rotationY,
                normalizeAngle(pB.rotationY + Math.PI),
              ],
            });
          }
        }
      }
    }
  }

  const compiled = compileTrackRibbons(ribbons, 2.0, junctions, defaultThickness);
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
    roadThickness: defaultThickness,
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
    powerUpSpawns,
    decorations,
  };
}

export function validateCustomMapProject(rawProject: CustomMapProject): {
  status: 'ready' | 'warnings' | 'invalid';
  valid: boolean;
  reason?: string;
  warnings: string[];
  issues: RoadValidationIssue[];
  networkSummary?: RoadNetworkSummary;
  compiledTrack?: TrackDefinition;
} {
  const project = migrateCustomMapProject(rawProject);
  const warnings: string[] = [];
  const issues: RoadValidationIssue[] = [];

  if (!project || !Array.isArray(project.pieces)) {
    return {
      status: 'invalid',
      valid: false,
      reason: 'Invalid map project structure.',
      warnings,
      issues: [{ severity: 'error', code: 'BAD_SCHEMA', message: 'Invalid map project structure.' }],
    };
  }
  if (project.pieces.length > EDITOR_MAX_PIECES) {
    const msg = `Piece count ${project.pieces.length} exceeds limit of ${EDITOR_MAX_PIECES}.`;
    return {
      status: 'invalid',
      valid: false,
      reason: msg,
      warnings,
      issues: [{ severity: 'error', code: 'PIECE_LIMIT', message: msg }],
    };
  }
  const jsonBytes = JSON.stringify(project).length;
  if (jsonBytes > EDITOR_MAX_JSON_BYTES) {
    const msg = `Project size (${Math.round(jsonBytes / 1024)}KB) exceeds 256KB limit.`;
    return {
      status: 'invalid',
      valid: false,
      reason: msg,
      warnings,
      issues: [{ severity: 'error', code: 'JSON_SIZE', message: msg }],
    };
  }

  const startPiece = project.pieces.find((p) => p.kind === 'start_platform');
  const finishPieces = project.pieces.filter((p) => p.kind === 'finish_line');
  const hasStart =
    Boolean(startPiece) ||
    Boolean(project.advancedSplineMode && project.advancedSplinePoints?.some((pt) => pt.kind === 'start'));
  const hasFinish =
    finishPieces.length > 0 ||
    Boolean(project.advancedSplineMode && project.advancedSplinePoints?.some((pt) => pt.kind === 'finish'));

  if (!hasStart) {
    const msg = 'Add a Start Grid piece.';
    issues.push({ severity: 'error', code: 'NO_START', message: msg });
    return { status: 'invalid', valid: false, reason: msg, warnings, issues };
  }
  if (!hasFinish) {
    const msg = 'Add a Finish Gate piece.';
    issues.push({ severity: 'error', code: 'NO_FINISH', message: msg });
    return { status: 'invalid', valid: false, reason: msg, warnings, issues };
  }

  // Graph BFS connectivity over road + junction pieces when not in manual freehand spline mode
  const navPieces = project.pieces.filter((p) => {
    const cat = EDITOR_PIECE_CATALOG[p.kind];
    return cat && (cat.isRoadPiece || cat.category === 'intersections');
  });

  if (!project.advancedSplineMode && startPiece) {
    const adj = new Map<string, Set<string>>();
    for (const p of navPieces) adj.set(p.id, new Set());

    const areConnected = (a: EditorPieceInstance, b: EditorPieceInstance): boolean => {
      const ca = getPieceConnectors(a);
      const cb = getPieceConnectors(b);
      for (const ea of ca) {
        for (const eb of cb) {
          const dXZ = Math.hypot(ea.position.x - eb.position.x, ea.position.z - eb.position.z);
          const dy = Math.abs(ea.position.y - eb.position.y);
          if (dXZ <= 3.8 && dy <= 1.6) return true;
        }
      }
      // Intentional jump ramp -> gap landing / next road within feasible stunt arc (<= 34m)
      if ((a.kind === 'jump_ramp' || a.isIntentionalJump) && eaCanJumpTo(a, b)) return true;
      return false;
    };

    for (let i = 0; i < navPieces.length; i++) {
      for (let j = i + 1; j < navPieces.length; j++) {
        if (areConnected(navPieces[i], navPieces[j]) || areConnected(navPieces[j], navPieces[i])) {
          adj.get(navPieces[i].id)!.add(navPieces[j].id);
          adj.get(navPieces[j].id)!.add(navPieces[i].id);
        }
      }
    }

    const reachable = new Set<string>([startPiece.id]);
    const queue: string[] = [startPiece.id];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (!reachable.has(nxt)) {
          reachable.add(nxt);
          queue.push(nxt);
        }
      }
    }

    const finishReachable = finishPieces.some((f) => reachable.has(f.id));
    if (!finishReachable) {
      const fin = finishPieces[0];
      const msg = 'Finish Gate is disconnected from Start Grid across an unbridged gap.';
      issues.push({
        severity: 'error',
        code: 'DISCONNECTED_FINISH',
        message: msg,
        pieceId: fin?.id,
        position: fin?.position,
      });
      return { status: 'invalid', valid: false, reason: msg, warnings, issues };
    }

    for (const cp of project.pieces.filter((p) => p.kind === 'checkpoint')) {
      if (!reachable.has(cp.id)) {
        const msg = 'A Checkpoint is unreachable from Start Grid.';
        issues.push({
          severity: 'error',
          code: 'UNREACHABLE_CHECKPOINT',
          message: msg,
          pieceId: cp.id,
          position: cp.position,
        });
        return { status: 'invalid', valid: false, reason: msg, warnings, issues };
      }
    }

    // Distinguish disconnected decorative pieces (warning) vs disconnected race pieces
    for (const p of navPieces) {
      if (!reachable.has(p.id)) {
        const label = EDITOR_PIECE_CATALOG[p.kind]?.name ?? p.kind;
        const msg = p.isDecorative
          ? `Decorative road "${label}" is detached from the main route.`
          : `Road piece "${label}" is disconnected from the Start-to-Finish route.`;
        warnings.push(msg);
        issues.push({
          severity: 'warning',
          code: p.isDecorative ? 'DECOR_DISCONNECTED' : 'ISLAND_ROAD',
          message: msg,
          pieceId: p.id,
          position: p.position,
        });
      }
    }
  }

  // Slope, width transition & intentional jump checks
  for (const p of navPieces) {
    const slopeDeg = p.length > 0.5 ? (Math.atan2(Math.abs(p.elevationDelta), p.length) * 180) / Math.PI : 0;
    if (slopeDeg > 36) {
      const msg = `"${EDITOR_PIECE_CATALOG[p.kind]?.name ?? p.kind}" has an extreme ${Math.round(slopeDeg)}° slope.`;
      warnings.push(msg);
      issues.push({
        severity: 'warning',
        code: 'STEEP_SLOPE',
        message: msg,
        pieceId: p.id,
        position: p.position,
      });
    }
  }

  const compiled = compileCustomMapProject(project);
  if (compiled.segments.length < 2) {
    const msg = 'Place at least 2 connected road pieces.';
    issues.push({ severity: 'error', code: 'TOO_SHORT', message: msg });
    return { status: 'invalid', valid: false, reason: msg, warnings, issues };
  }
  if (compiled.checkpoints.length < 1) {
    const msg = 'Add at least 1 Checkpoint piece.';
    issues.push({ severity: 'error', code: 'NO_CHECKPOINT', message: msg });
    return { status: 'invalid', valid: false, reason: msg, warnings, issues };
  }

  const netSummary = compileTrackRibbons(
    compiled.ribbons ?? [],
    2.0,
    compiled.junctions ?? [],
    project.roadThickness
  ).networkSummary;

  const status: 'ready' | 'warnings' | 'invalid' = warnings.length > 0 ? 'warnings' : 'ready';
  return { status, valid: true, warnings, issues, networkSummary: netSummary, compiledTrack: compiled };
}

function eaCanJumpTo(ramp: EditorPieceInstance, target: EditorPieceInstance): boolean {
  const rEnd = getPieceEndpoints(ramp).exit;
  const tStart = getPieceEndpoints(target).entry;
  const dx = tStart.position.x - rEnd.position.x;
  const dz = tStart.position.z - rEnd.position.z;
  const horiz = Math.hypot(dx, dz);
  if (horiz > 34 || horiz < 1) return false;
  const fx = Math.sin(rEnd.yaw);
  const fz = Math.cos(rEnd.yaw);
  const dot = (dx / horiz) * fx + (dz / horiz) * fz;
  return dot >= 0.45 && tStart.position.y <= rEnd.position.y + 4.5;
}
