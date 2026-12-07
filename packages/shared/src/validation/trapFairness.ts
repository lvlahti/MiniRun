import { TRAP_REGISTRY } from '../data/traps.js';
import { queryTrackSurface, segmentLengthXZ } from '../track/geometry.js';
import { TrackDefinition, TrackSegment } from '../track/types.js';
import { RoomSettings, TrapId, TrapInstance, Vec3 } from '../types/game.js';

export interface FairnessValidationResult {
  valid: boolean;
  reason?: string;
  code?:
    | 'TRAP_DISABLED'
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
}

const MAX_GLOBAL_TRAPS = 80;
const VEHICLE_CLEARANCE_WIDTH = 3.4; // Matches 65% scaled vehicle width with margin

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function dist3D(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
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
  settings: RoomSettings;
  playerCredits: number;
}): FairnessValidationResult {
  const { trapId, position, track, existingTraps, settings, playerCredits } = params;
  const def = TRAP_REGISTRY[trapId];
  if (!def) {
    return { valid: false, reason: 'Unknown trap type.', code: 'TRAP_DISABLED' };
  }

  if (!settings.enabledTraps.includes(trapId)) {
    return {
      valid: false,
      reason: `${def.name} is disabled in room settings.`,
      code: 'TRAP_DISABLED',
    };
  }

  if (!settings.unlimitedBudget && playerCredits < def.cost) {
    return {
      valid: false,
      reason: `Need ${def.cost} credits (you have ${playerCredits}).`,
      code: 'NO_CREDITS',
    };
  }

  if (existingTraps.length >= MAX_GLOBAL_TRAPS) {
    return {
      valid: false,
      reason: `Maximum ${MAX_GLOBAL_TRAPS} traps reached on this track.`,
      code: 'GLOBAL_CAP',
    };
  }

  // 1. Must be on a valid buildable track surface
  const hit = queryTrackSurface(track, position.x, position.y + 1.0, position.z, 3.0, -0.4);
  if (!hit) {
    return {
      valid: false,
      reason: 'Trap must be placed firmly on the racing track surface.',
      code: 'OFF_TRACK',
    };
  }

  const seg = hit.segment;

  // Must fit comfortably inside segment width
  const marginNeeded = Math.min(def.footprintRadius * 0.65, 1.4);
  if (hit.edgeMargin < marginNeeded) {
    return {
      valid: false,
      reason: 'Too close to the edge of the road.',
      code: 'OFF_TRACK',
    };
  }

  // 2. Protect Start, Finish, Platforms, and Ramps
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

  // Also check proximity to start/finish/ramp endpoints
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

  // 3. Protect Checkpoints & Respawn points (14m radius)
  for (const cp of track.checkpoints) {
    if (dist3D(position, cp.position) < 14) {
      return {
        valid: false,
        reason: `Too close to Checkpoint ${cp.index} (14m spawn-trap protection).`,
        code: 'CHECKPOINT_PROTECTED',
      };
    }
  }

  // 4. Section density cap
  const sectionCount = existingTraps.filter((t) => t.sectionIndex === seg.sectionIndex).length;
  if (sectionCount >= settings.maxTrapsPerSection) {
    return {
      valid: false,
      reason: `Section ${seg.sectionIndex + 1} already has the max ${settings.maxTrapsPerSection} traps.`,
      code: 'SECTION_CAP',
    };
  }

  // 5. Overlap & Powerful/Extreme/Portal spacing checks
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

    // Prevent placing another hard knock trap right at a portal's warp landing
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

  // 6. Vehicle-aware corridor reachability check on the target segment/ribbon neighborhood:
  // Check traps within 7m along the road so compiled spline micro-segments still prevent lane blocking.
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
  };
}

/**
 * Checks longitudinal stations along a segment to verify a 4.6m-wide vehicle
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

  for (let i = 0; i <= steps; i++) {
    const along = (i / steps) * len;
    const cx = seg.start.x + fx * along;
    const cz = seg.start.z + fz * along;

    // Test candidate lateral lane positions across the road
    let hasClearLane = false;
    for (let lat = -halfW + carHalfW * 0.75; lat <= halfW - carHalfW * 0.75; lat += laneStep) {
      const px = cx + rx * lat;
      const pz = cz + rz * lat;
      let laneBlockedHard = false;
      let combinedDutyBlock = 0;

      for (const trap of trapsOnSegment) {
        const def = TRAP_REGISTRY[trap.trapId];
        if (!def) continue;
        // Soft surface modifiers (oil/ice/wind/conveyor/antigrav/spring) slow or push
        // but never make a corridor impassable.
        const isHardBlocker =
          def.id === 'moving_wall' ||
          def.id === 'hydraulic_crusher' ||
          def.id === 'wrecking_ball' ||
          def.id === 'spinning_blade' ||
          def.id === 'rotating_hammer' ||
          def.id === 'collapsing_platform' ||
          def.id === 'rolling_boulder' ||
          def.id === 'teleport_portal' ||
          def.id === 'explosive_mine';

        if (!isHardBlocker) continue;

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

/**
 * If nobody finishes a round, automatically selects up to 2 highest-impact traps
 * near crash hotspots or narrow segments to remove before the next round.
 */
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
