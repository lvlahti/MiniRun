import { MapTheme, Vec3 } from '../types/game.js';

export type SegmentKind =
  | 'start'
  | 'road'
  | 'ramp'
  | 'bridge'
  | 'platform'
  | 'shortcut'
  | 'finish';

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
  width: number;
  bankAngle?: number;
  kind?: SegmentKind;
  guardRails?: boolean;
  isProtected?: boolean;
}

export interface TrackRibbon {
  id: string;
  points: TrackControlPoint[];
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
  kind: SegmentKind;
  guardRails: boolean;
  isProtected: boolean;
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
    | 'tree';
  position: Vec3;
  scale: number;
  rotationY: number;
  color?: string;
}

export interface TrackDefinition {
  id: string;
  name: string;
  description: string;
  theme: MapTheme;
  difficulty: 'Easy' | 'Medium' | 'Wild';
  fallLimitY: number;
  ribbons?: TrackRibbon[];
  samples?: TrackSample[];
  segments: TrackSegment[];
  checkpoints: TrackCheckpoint[];
  powerUpSpawns: Vec3[];
  decorations: TrackDecoration[];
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
}
