import { MapTheme, Vec3 } from '../types/game.js';

export type SegmentKind =
  | 'start'
  | 'road'
  | 'ramp'
  | 'bridge'
  | 'platform'
  | 'shortcut'
  | 'finish';

export const DEFAULT_ROAD_THICKNESS = 0.6;
export const MIN_ROAD_THICKNESS = 0.25;
export const MAX_ROAD_THICKNESS = 2.5;

export function clampRoadThickness(v?: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_ROAD_THICKNESS;
  return Math.max(MIN_ROAD_THICKNESS, Math.min(MAX_ROAD_THICKNESS, v));
}

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
  width: number;
  bankAngle?: number;
  roadThickness?: number;
  kind?: SegmentKind;
  guardRails?: boolean;
  isProtected?: boolean;
}

export interface TrackRibbon {
  id: string;
  points: TrackControlPoint[];
  roadThickness?: number;
  isAlternate?: boolean;
  progressStart: number;
  progressEnd: number;
}

export interface TrackSample {
  ribbonId: string;
  index: number;
  position: Vec3;
  tangent: Vec3;
  right: Vec3;
  normal: Vec3;
  width: number;
  bankAngle: number;
  roadThickness?: number;
  kind: SegmentKind;
  guardRails: boolean;
  isProtected: boolean;
  suppressLeftCurb?: boolean;
  suppressRightCurb?: boolean;
  suppressStartCap?: boolean;
  suppressEndCap?: boolean;
  inJunctionMask?: boolean;
  sectionIndex: number;
  progress: number;
  arcLength: number;
  isAlternate: boolean;
}

export interface TrackSegment {
  id: string;
  kind: SegmentKind;
  start: Vec3;
  end: Vec3;
  width: number;
  /** Roll bank in radians around forward axis */
  bankAngle?: number;
  /** If true, traps cannot be placed on this segment */
  isProtected?: boolean;
  /** Logical section index for density limits (0..N) */
  sectionIndex: number;
  /** Optional guardrail on left/right edges */
  guardRails?: boolean;
  /** Progress range along main route [startProg, endProg] 0..1 */
  progressStart: number;
  progressEnd: number;
  /** Whether this is an optional shortcut/alternate branch */
  isAlternate?: boolean;
  /** Optional parent ribbon id from spline compilation */
  ribbonId?: string;
}

export interface TrackCheckpoint {
  index: number;
  position: Vec3;
  yaw: number;
  width: number;
  progress: number;
}

export interface TrackDecoration {
  kind:
    | 'island'
    | 'cloud'
    | 'balloon'
    | 'windmill'
    | 'donut'
    | 'lollipop'
    | 'candy_cane'
    | 'pipe'
    | 'gear'
    | 'crystal'
    | 'arch'
    | 'tree'
    | 'house'
    | 'pirate_ship'
    | 'palm'
    | 'cabin'
    | 'pine'
    | 'skyscraper'
    | 'neon_arch'
    | 'toy_block'
    | 'book_stack'
    | 'pencil'
    | 'planet'
    | 'asteroid';
  position: Vec3;
  scale: number;
  rotationY: number;
  color?: string;
}

export interface TrackSurfaceZone {
  id: string;
  surface: 'asphalt' | 'ice' | 'oil' | 'grass' | 'sand' | 'metal' | 'slime';
  center: Vec3;
  halfX: number;
  halfZ: number;
  rotationY?: number;
  label?: string;
}

export interface TrackMovingPlatform {
  id: string;
  center: Vec3;
  halfX: number;
  halfZ: number;
  axis: 'x' | 'y' | 'z';
  amplitude: number;
  speed: number;
  phaseOffset?: number;
  color?: string;
}

export interface TrackTunnel {
  id: string;
  center: Vec3;
  length: number;
  radius: number;
  rotationY: number;
  color?: string;
}

export interface TrackBounceZone {
  id: string;
  center: Vec3;
  radius: number;
  impulseY: number;
}

export interface TrackLowGravZone {
  id: string;
  center: Vec3;
  radius: number;
}

export interface TrackConveyorZone {
  id: string;
  center: Vec3;
  halfX: number;
  halfZ: number;
  rotationY: number;
  dirX: number;
  dirZ: number;
  force: number;
}

export interface TrackSpeedBump {
  id: string;
  center: Vec3;
  width: number;
  length: number;
  height: number;
  rotationY: number;
}

export interface TrackBarrier {
  id: string;
  center: Vec3;
  halfX: number;
  halfY: number;
  halfZ: number;
  rotationY: number;
  color?: string;
}

export interface TrackJunctionDef {
  id: string;
  kind: 'y_split' | 'y_merge' | 't_junction' | 'cross' | 'roundabout';
  center: Vec3;
  radius: number;
  innerRadius?: number;
  rotationY: number;
  width: number;
  roadThickness?: number;
  armAnglesRad?: number[];
  progress?: number;
}

export interface RoadConnector {
  id: string;
  ownerId: string;
  role: 'entry' | 'exit' | 'branch' | 'side';
  position: Vec3;
  yaw: number;
  normal: Vec3;
  slopeY: number;
  width: number;
  bankAngle: number;
  connectorType: 'road' | 'junction' | 'start' | 'finish' | 'ramp';
}

export interface RoadConnectionEdge {
  fromOwnerId: string;
  toOwnerId: string;
  fromConnectorId: string;
  toConnectorId: string;
  gapMeters: number;
  elevationDiffMeters: number;
  isBridgeOverpass: boolean;
}

export interface RoadValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  pieceId?: string;
  position?: Vec3;
}

export interface RoadNetworkSummary {
  nodeCount: number;
  edgeCount: number;
  suppressedCaps: number;
  suppressedCurbSamples: number;
  overpassCrossings: number;
}

export interface TrackHoleDef {
  id: string;
  center: Vec3;
  radius: number;
  shape?: 'circle' | 'rect';
  halfX?: number;
  halfZ?: number;
  rotationY?: number;
}

export interface TrackTiltBridgeDef {
  id: string;
  center: Vec3;
  halfX: number;
  halfZ: number;
  rotationY: number;
  axis: 'pitch' | 'roll';
  maxAngleRad: number;
  speed: number;
  phaseOffset?: number;
}

export interface TrackDefinition {
  id: string;
  name: string;
  description: string;
  theme: MapTheme;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Wild';
  sizeCategory?: 'small' | 'medium' | 'large';
  routeLengthMeters?: number;
  estimatedDurationSec?: number;
  fallLimitY: number;
  roadThickness?: number;
  isDevOnly?: boolean;
  ribbons?: TrackRibbon[];
  samples?: TrackSample[];
  segments: TrackSegment[];
  junctions?: TrackJunctionDef[];
  holes?: TrackHoleDef[];
  tiltingBridges?: TrackTiltBridgeDef[];
  checkpoints: TrackCheckpoint[];
  powerUpSpawns: Vec3[];
  decorations: TrackDecoration[];
  surfaceZones?: TrackSurfaceZone[];
  speedBumps?: TrackSpeedBump[];
  barriers?: TrackBarrier[];
  movingPlatforms?: TrackMovingPlatform[];
  tunnels?: TrackTunnel[];
  bounceZones?: TrackBounceZone[];
  lowGravZones?: TrackLowGravZone[];
  conveyorZones?: TrackConveyorZone[];
  spectatorCameras?: Array<{ position: Vec3; lookAt: Vec3; label: string }>;
}

export interface SurfaceHit {
  segment: TrackSegment;
  surfaceY: number;
  normal: Vec3;
  forward: Vec3;
  right: Vec3;
  /** Longitudinal position 0..length */
  localZ: number;
  /** Lateral offset from center (-width/2 .. +width/2) */
  localX: number;
  /** Distance from nearest side edge (>= 0 inside) */
  edgeMargin: number;
  /** Normalized progress along track 0..1 */
  progress: number;
  /** Optional surface override from TrackSurfaceZone */
  surfaceOverride?: 'asphalt' | 'ice' | 'oil' | 'grass' | 'sand' | 'metal' | 'slime';
}
