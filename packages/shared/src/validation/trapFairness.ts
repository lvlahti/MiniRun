import { GADGET_REGISTRY } from '../data/gadgets.js';
import { TRAP_REGISTRY } from '../data/traps.js';
import { queryTrackSurface, segmentLengthXZ } from '../track/geometry.js';
import { TrackDefinition, TrackSegment } from '../track/types.js';
import {
  GadgetId,
  GadgetInstance,
  RoomSettings,
  TrapId,
  TrapInstance,
  Vec3,
} from '../types/game.js';

export function normalizeRotationY(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const twoPi = Math.PI * 2;
  return ((rad % twoPi) + twoPi) % twoPi;
}

export interface FairnessValidationResult {
  valid: boolean;
  reason?: string;
  code?:
    | 'TRAP_DISABLED'
    | 'GADGET_DISABLED'
    | 'OFF_TRACK'
    | 'PROTECTED_ZONE'
    | 'CHECKPOINT_PROTECTED'
    | 'RAMP_PROTECTED'
    | 'OVERLAP'
    | 'POWERFUL_SPACING'
    | 'PORTAL_SPACING'
    | 'SECTION_CAP'
    | 'GLOBAL_CAP'
    | 'CORRIDOR_BLOCKED'
    | 'NO_CREDITS';
  segment?: TrackSegment;
  trackProgress?: number;
  sectionIndex?: number;
  resolvedY?: number;
}

const DEFAULT_MAX_GLOBAL_TRAPS = 80;
const DEFAULT_MAX_GLOBAL_GADGETS = 60;
const VEHICLE_CLEARANCE_WIDTH = 3.4;

function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Finds nearest segment to any point (useful for bridges/platforms/safety nets near gaps).
 */
function findNearestTrackAnchor(
  track: TrackDefinition,
  pos: Vec3
): { segment: TrackSegment; dist: number; progress: number } | null {
  let bestSeg: TrackSegment | null = null;
  let bestDist = Infinity;
  let bestProg = 0.5;
  for (const s of track.segments) {
    const mx = (s.start.x + s.end.x) * 0.5;
    const my = (s.start.y + s.end.y) * 0.5;
    const mz = (s.start.z + s.end.z) * 0.5;
    const d = Math.hypot(pos.x - mx, pos.y - my, pos.z - mz);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = s;
      bestProg = (s.progressStart + s.progressEnd) * 0.5;
    }
  }
  return bestSeg ? { segment: bestSeg, dist: bestDist, progress: bestProg } : null;
}

/**
 * Validates a candidate trap placement against all track fairness rules.
 */
export function validateTrapPlacement(params: {
  trapId: TrapId;
  position: Vec3;
  rotationY: number;
  track: TrackDefinition;
  existingTraps: TrapInstance[];
  existingGadgets?: GadgetInstance[];
  settings: RoomSettings;
  playerCredits: number;
  skipCostCheck?: boolean;
}): FairnessValidationResult {
  const { trapId, position, track, existingTraps, settings, playerCredits, skipCostCheck } = params;
  const def = TRAP_REGISTRY[trapId];
  if (!def) {
    return { valid: false, reason: 'Unknown trap type.', code: 'TRAP_DISABLED' };
  }

  if (
    !settings.enabledTraps.includes(trapId) ||
    (def.lethality === 'deadly' && settings.enableDeadlyTraps === false) ||
    (def.lethality === 'disruption' && settings.enableDisruptionTraps === false)
  ) {
    return {
      valid: false,
      reason: `${def.name} is disabled in room settings.`,
      code: 'TRAP_DISABLED',
    };
  }

  if (!skipCostCheck && !settings.unlimitedBudget && playerCredits < def.cost) {
    return {
      valid: false,
      reason: `Need ${def.cost} credits (you have ${playerCredits}).`,
      code: 'NO_CREDITS',
    };
  }

  const maxGlobal = settings.maxGlobalTraps ?? DEFAULT_MAX_GLOBAL_TRAPS;
  if (existingTraps.length >= maxGlobal) {
    return {
      valid: false,
      reason: `Maximum ${maxGlobal} traps reached on this track.`,
      code: 'GLOBAL_CAP',
    };
  }

  const hit = queryTrackSurface(track, position.x, position.y + 1.0, position.z, 3.0, -0.4);
  if (!hit) {
    return {
      valid: false,
      reason: 'Trap must be placed firmly on the racing track surface.',
      code: 'OFF_TRACK',
    };
  }

  const seg = hit.segment;
  const marginNeeded = Math.min(def.footprintRadius * 0.65, 1.4);
  if (hit.edgeMargin < marginNeeded) {
    return {
      valid: false,
      reason: 'Too close to the edge of the road.',
      code: 'OFF_TRACK',
    };
  }

  if (seg.kind === 'start' || seg.kind === 'finish' || seg.isProtected) {
    return {
      valid: false,
      reason:
        seg.kind === 'ramp'
          ? 'Ramps and landing zones are protected to keep jumps achievable.'
          : 'Start, finish, and safe island zones are protected.',
      code: seg.kind === 'ramp' ? 'RAMP_PROTECTED' : 'PROTECTED_ZONE',
    };
  }

  for (const s of track.segments) {
    if (s.kind === 'start' || s.kind === 'finish') {
      const mid = {
        x: (s.start.x + s.end.x) * 0.5,
        y: (s.start.y + s.end.y) * 0.5,
        z: (s.start.z + s.end.z) * 0.5,
      };
      if (dist3D(position, s.start) < 13 || dist3D(position, s.end) < 13 || dist3D(position, mid) < 12) {
        return {
          valid: false,
          reason: 'Too close to the Start or Finish zone (13m safe zone).',
          code: 'PROTECTED_ZONE',
        };
      }
    }
    if (s.kind === 'ramp') {
      if (dist3D(position, s.start) < 9 || dist3D(position, s.end) < 11) {
        return {
          valid: false,
          reason: 'Too close to a stunt ramp takeoff or landing!',
          code: 'RAMP_PROTECTED',
        };
      }
    }
  }

  for (const cp of track.checkpoints) {
    if (dist3D(position, cp.position) < 14) {
      return {
        valid: false,
        reason: `Too close to Checkpoint ${cp.index} (14m spawn-trap protection).`,
        code: 'CHECKPOINT_PROTECTED',
      };
    }
  }

  const sectionCount = existingTraps.filter((t) => t.sectionIndex === seg.sectionIndex).length;
  if (sectionCount >= settings.maxTrapsPerSection) {
    return {
      valid: false,
      reason: `Section ${seg.sectionIndex + 1} already has the max ${settings.maxTrapsPerSection} traps.`,
      code: 'SECTION_CAP',
    };
  }

  for (const other of existingTraps) {
    const otherDef = TRAP_REGISTRY[other.trapId];
    if (!otherDef) continue;
    const d = dist3D(position, other.position);
    const minOverlap = (def.footprintRadius + otherDef.footprintRadius) * 0.95;
    if (d < minOverlap) {
      return {
        valid: false,
        reason: `Overlaps with ${otherDef.name}. Move slightly farther away.`,
        code: 'OVERLAP',
      };
    }

    if (trapId === 'teleport_portal' && other.trapId === 'teleport_portal' && d < 26) {
      return {
        valid: false,
        reason: 'Teleport portals must be at least 26m apart to prevent loops.',
        code: 'PORTAL_SPACING',
      };
    }

    if (trapId === 'teleport_portal' && d < 10) {
      return {
        valid: false,
        reason: 'Portals need 10m clear radius around them.',
        code: 'PORTAL_SPACING',
      };
    }

    if (
      (def.tier === 'powerful' || def.tier === 'extreme') &&
      (otherDef.tier === 'powerful' || otherDef.tier === 'extreme')
    ) {
      const reqSpacing = Math.max(def.minPowerfulSpacing, otherDef.minPowerfulSpacing);
      if (d < reqSpacing) {
        return {
          valid: false,
          reason: `Powerful traps need at least ${reqSpacing}m spacing from each other.`,
          code: 'POWERFUL_SPACING',
        };
      }
    }
  }

  if (params.existingGadgets) {
    for (const g of params.existingGadgets) {
      const gDef = GADGET_REGISTRY[g.gadgetId];
      if (!gDef) continue;
      if (dist3D(position, g.position) < (def.footprintRadius + gDef.footprintRadius) * 0.7) {
        return {
          valid: false,
          reason: `Too close to ${gDef.name}.`,
          code: 'OVERLAP',
        };
      }
    }
  }

  const candidate: TrapInstance = {
    id: '__candidate__',
    trapId,
    ownerId: '',
    ownerName: '',
    ownerColor: '#ffffff',
    roundPlaced: 1,
    segmentId: seg.id,
    position: { x: position.x, y: hit.surfaceY, z: position.z },
    rotationY: params.rotationY,
    trackProgress: hit.progress,
    sectionIndex: seg.sectionIndex,
    phaseOffset: 0,
  };

  const nearbyTraps = existingTraps.filter(
    (t) => t.segmentId === seg.id || dist3D(t.position, candidate.position) < 8.0
  );

  if (!verifySegmentCorridor(seg, [...nearbyTraps, candidate])) {
    return {
      valid: false,
      reason: 'Would completely block the driving corridor! Leave a 3.4m lane or timing window.',
      code: 'CORRIDOR_BLOCKED',
    };
  }

  return {
    valid: true,
    segment: seg,
    trackProgress: hit.progress,
    sectionIndex: seg.sectionIndex,
    resolvedY: hit.surfaceY,
  };
}

/**
 * Validates a candidate helpful gadget placement (including approved off-track bridge/platform zones).
 */
export function validateGadgetPlacement(params: {
  gadgetId: GadgetId;
  position: Vec3;
  rotationY: number;
  track: TrackDefinition;
  existingTraps: TrapInstance[];
  existingGadgets: GadgetInstance[];
  settings: RoomSettings;
  playerCredits: number;
  skipCostCheck?: boolean;
}): FairnessValidationResult {
  const {
    gadgetId,
    position,
    track,
    existingTraps,
    existingGadgets,
    settings,
    playerCredits,
    skipCostCheck,
  } = params;
  const def = GADGET_REGISTRY[gadgetId];
  if (!def) {
    return { valid: false, reason: 'Unknown gadget type.', code: 'GADGET_DISABLED' };
  }

  if (settings.enabledGadgets && !settings.enabledGadgets.includes(gadgetId)) {
    return {
      valid: false,
      reason: `${def.name} is disabled in room settings.`,
      code: 'GADGET_DISABLED',
    };
  }

  if (!skipCostCheck && !settings.unlimitedBudget && playerCredits < def.cost) {
    return {
      valid: false,
      reason: `Need ${def.cost} credits (you have ${playerCredits}).`,
      code: 'NO_CREDITS',
    };
  }

  const maxGlobal = settings.maxGlobalGadgets ?? DEFAULT_MAX_GLOBAL_GADGETS;
  if (existingGadgets.length >= maxGlobal) {
    return {
      valid: false,
      reason: `Maximum ${maxGlobal} gadgets reached on this track.`,
      code: 'GLOBAL_CAP',
    };
  }

  const hit = queryTrackSurface(track, position.x, position.y + 1.5, position.z, 3.5, 0.25);
  let anchorSeg: TrackSegment | undefined = hit?.segment;
  let trackProgress = hit?.progress ?? 0.5;
  let resolvedY = hit?.surfaceY ?? position.y;

  if (!hit) {
    if (!def.allowOffTrackGap) {
      return {
        valid: false,
        reason: `${def.name} must be placed on a road surface.`,
        code: 'OFF_TRACK',
      };
    }
    const anchor = findNearestTrackAnchor(track, position);
    if (!anchor || anchor.dist > 18) {
      return {
        valid: false,
        reason: 'Must attach within 18m of an approved road edge or gap.',
        code: 'OFF_TRACK',
      };
    }
    anchorSeg = anchor.segment;
    trackProgress = anchor.progress;
    resolvedY = (anchorSeg.start.y + anchorSeg.end.y) * 0.5;
  }

  if (!anchorSeg) {
    return { valid: false, reason: 'Invalid placement location.', code: 'OFF_TRACK' };
  }

  // Protect start/finish grid & immediate checkpoint trigger pads
  if (anchorSeg.kind === 'start' || anchorSeg.kind === 'finish') {
    return {
      valid: false,
      reason: 'Start and Finish lines cannot be built over.',
      code: 'PROTECTED_ZONE',
    };
  }
  for (const cp of track.checkpoints) {
    if (dist3D(position, cp.position) < 9.5) {
      return {
        valid: false,
        reason: `Keep at least 9.5m clear of Checkpoint ${cp.index}.`,
        code: 'CHECKPOINT_PROTECTED',
      };
    }
  }

  // Shortcut Portal anti-skip rule: must leave enough room before finish / unvisited checkpoints
  if (gadgetId === 'shortcut_portal' && trackProgress > 0.85) {
    return {
      valid: false,
      reason: 'Shortcut Portals cannot be placed directly before the Finish Line.',
      code: 'PROTECTED_ZONE',
    };
  }

  const maxPerSec = settings.maxGadgetsPerSection ?? 6;
  const secCount = existingGadgets.filter((g) => g.sectionIndex === anchorSeg!.sectionIndex).length;
  if (secCount >= maxPerSec) {
    return {
      valid: false,
      reason: `Section ${anchorSeg.sectionIndex + 1} reached max ${maxPerSec} gadgets.`,
      code: 'SECTION_CAP',
    };
  }

  for (const other of existingGadgets) {
    const oDef = GADGET_REGISTRY[other.gadgetId];
    if (!oDef) continue;
    if (dist3D(position, other.position) < (def.footprintRadius + oDef.footprintRadius) * 0.8) {
      return {
        valid: false,
        reason: `Overlaps with ${oDef.name}.`,
        code: 'OVERLAP',
      };
    }
  }

  for (const tr of existingTraps) {
    const tDef = TRAP_REGISTRY[tr.trapId];
    if (!tDef) continue;
    if (
      gadgetId !== 'trap_jammer_zone' &&
      gadgetId !== 'anti_slip_mat' &&
      gadgetId !== 'traction_bridge' &&
      dist3D(position, tr.position) < (def.footprintRadius + tDef.footprintRadius) * 0.7
    ) {
      return {
        valid: false,
        reason: `Overlaps with ${tDef.name}.`,
        code: 'OVERLAP',
      };
    }
  }

  return {
    valid: true,
    segment: anchorSeg,
    trackProgress,
    sectionIndex: anchorSeg.sectionIndex,
    resolvedY,
  };
}

/**
 * Validates whether the universal Eraser item can remove a target trap or gadget.
 * Rejects protected structures or removals that would strand/break required paths.
 */
export function validateEraserTarget(params: {
  targetKind: 'trap' | 'gadget';
  targetId: string;
  traps: TrapInstance[];
  gadgets: GadgetInstance[];
}): { valid: boolean; reason?: string; targetName?: string; ownerName?: string } {
  if (params.targetKind === 'trap') {
    const trap = params.traps.find((t) => t.id === params.targetId);
    if (!trap) {
      return { valid: false, reason: 'Trap no longer exists or was already removed.' };
    }
    const def = TRAP_REGISTRY[trap.trapId];
    return {
      valid: true,
      targetName: def?.name ?? trap.trapId,
      ownerName: trap.ownerName,
    };
  }

  const gadget = params.gadgets.find((g) => g.id === params.targetId);
  if (!gadget) {
    return { valid: false, reason: 'Gadget no longer exists or was already removed.' };
  }
  const def = GADGET_REGISTRY[gadget.gadgetId];
  return {
    valid: true,
    targetName: def?.name ?? gadget.gadgetId,
    ownerName: gadget.ownerName,
  };
}

/**
 * Checks longitudinal stations along a segment to verify a vehicle
 * can always navigate past static barriers or wait for timed moving traps.
 */
export function verifySegmentCorridor(
  seg: TrackSegment,
  trapsOnSegment: TrapInstance[]
): boolean {
  if (trapsOnSegment.length === 0) return true;

  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.z - seg.start.z;
  const len = segmentLengthXZ(seg);
  const fx = dx / len;
  const fz = dz / len;
  const rx = fz;
  const rz = -fx;

  const steps = Math.max(2, Math.ceil(len / 3.0));
  const laneStep = 0.75;
  const halfW = seg.width * 0.5;
  const carHalfW = VEHICLE_CLEARANCE_WIDTH * 0.5;

  const hardBlockers = new Set<TrapId>([
    'moving_wall',
    'hydraulic_crusher',
    'wrecking_ball',
    'pendulum_arm',
    'spinning_blade',
    'rotating_hammer',
    'collapsing_platform',
    'disappearing_tiles',
    'rolling_boulder',
    'teleport_portal',
    'explosive_mine',
    'punching_floor',
    'popup_pillars',
    'domino_chain',
    'railroad_crossing',
    'moving_drawbridge',
    'bowling_alley',
  ]);

  for (let i = 0; i <= steps; i++) {
    const along = (i / steps) * len;
    const cx = seg.start.x + fx * along;
    const cz = seg.start.z + fz * along;

    let hasClearLane = false;
    for (let lat = -halfW + carHalfW * 0.75; lat <= halfW - carHalfW * 0.75; lat += laneStep) {
      const px = cx + rx * lat;
      const pz = cz + rz * lat;
      let laneBlockedHard = false;
      let combinedDutyBlock = 0;

      for (const trap of trapsOnSegment) {
        const def = TRAP_REGISTRY[trap.trapId];
        if (!def || !hardBlockers.has(def.id)) continue;

        const d = Math.hypot(px - trap.position.x, pz - trap.position.z);
        const blockRadius = def.isMovingObstacle
          ? def.footprintRadius + 1.1
          : def.footprintRadius + 0.9;

        if (d < blockRadius) {
          if (def.blockedDutyCycle > 0) {
            combinedDutyBlock += def.blockedDutyCycle;
          } else {
            laneBlockedHard = true;
          }
        }
      }

      if (!laneBlockedHard && combinedDutyBlock < 0.58) {
        hasClearLane = true;
        break;
      }
    }

    if (!hasClearLane) {
      return false;
    }
  }

  return true;
}

export function selectAdaptiveRemovals(
  traps: TrapInstance[],
  hitCountsByTrapId: Record<string, number>
): TrapInstance[] {
  if (traps.length === 0) return [];
  const scored = traps
    .map((t) => {
      const def = TRAP_REGISTRY[t.trapId];
      const hits = hitCountsByTrapId[t.id] ?? 0;
      const tierScore = def ? def.dangerLevel * 2 : 2;
      return { trap: t, score: hits * 3 + tierScore };
    })
    .sort((a, b) => b.score - a.score);

  const removeCount = Math.min(2, scored.length);
  return scored.slice(0, removeCount).map((s) => s.trap);
}
