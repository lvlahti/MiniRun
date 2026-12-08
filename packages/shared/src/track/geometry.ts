import { Vec3 } from '../types/game.js';
import {
  isPointInTrackHole,
  queryJunctionSurface,
  queryTiltBridgeSurface,
} from './junctions.js';
import { compileTrackRibbons } from './spline.js';
import { SurfaceHit, TrackDefinition, TrackSample, TrackSegment } from './types.js';

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function normalizeAngle(a: number): number {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

export function segmentLengthXZ(seg: TrackSegment): number {
  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.z - seg.start.z;
  return Math.hypot(dx, dz) || 0.001;
}

export function segmentLength3D(seg: TrackSegment): number {
  const dx = seg.end.x - seg.start.x;
  const dy = seg.end.y - seg.start.y;
  const dz = seg.end.z - seg.start.z;
  return Math.hypot(dx, dy, dz) || 0.001;
}

export function segmentYaw(seg: TrackSegment): number {
  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.z - seg.start.z;
  return Math.atan2(dx, dz);
}

function normalizeVec3(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function querySplineSurface(
  samples: TrackSample[],
  segments: TrackSegment[],
  x: number,
  y: number,
  z: number,
  maxStepUp: number,
  marginPad: number
): SurfaceHit | null {
  let best: SurfaceHit | null = null;
  let bestScore = Infinity;

  let segIdx = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    const s0 = samples[i];
    const s1 = samples[i + 1];
    if (s0.ribbonId !== s1.ribbonId) continue;
    const seg = segments[segIdx++];
    if (!seg) continue;

    // Quick bounding reject before projection
    const midX = (s0.position.x + s1.position.x) * 0.5;
    const midZ = (s0.position.z + s1.position.z) * 0.5;
    const maxW = Math.max(s0.width, s1.width) * 0.5 + marginPad + 4;
    if (Math.abs(x - midX) > maxW || Math.abs(z - midZ) > maxW) continue;

    // Signed longitudinal distance to cross-section planes at s0 and s1 (small seam margin prevents drop-outs)
    const d0 = (x - s0.position.x) * s0.tangent.x + (z - s0.position.z) * s0.tangent.z;
    const d1 = (s1.position.x - x) * s1.tangent.x + (s1.position.z - z) * s1.tangent.z;

    if (d0 < -0.55 || d1 < -0.55) continue;

    const totalD = d0 + d1;
    const u = totalD > 0.0001 ? clamp(d0 / totalD, 0, 1) : 0.5;

    const cx = lerp(s0.position.x, s1.position.x, u);
    const cy = lerp(s0.position.y, s1.position.y, u);
    const cz = lerp(s0.position.z, s1.position.z, u);

    const width = lerp(s0.width, s1.width, u);
    const right = normalizeVec3({
      x: lerp(s0.right.x, s1.right.x, u),
      y: lerp(s0.right.y, s1.right.y, u),
      z: lerp(s0.right.z, s1.right.z, u),
    });
    const rHorizSq = right.x * right.x + right.z * right.z;
    const lateral =
      rHorizSq > 0.001
        ? ((x - cx) * right.x + (z - cz) * right.z) / rHorizSq
        : 0;

    const halfW = width * 0.5 + marginPad;
    if (Math.abs(lateral) > halfW) continue;

    const baseSurfY = cy + lateral * right.y;
    if (baseSurfY > y + maxStepUp) continue;

    const dy = y - baseSurfY;
    const verticalPenalty = dy >= -0.35 ? Math.abs(dy) : Math.abs(dy) * 3.0;
    const edgeDist = Math.abs(lateral) / halfW;
    const score = verticalPenalty + edgeDist * 0.12;

    if (score < bestScore) {
      bestScore = score;
      const forward = normalizeVec3({
        x: lerp(s0.tangent.x, s1.tangent.x, u),
        y: lerp(s0.tangent.y, s1.tangent.y, u),
        z: lerp(s0.tangent.z, s1.tangent.z, u),
      });
      const normal = normalizeVec3({
        x: lerp(s0.normal.x, s1.normal.x, u),
        y: lerp(s0.normal.y, s1.normal.y, u),
        z: lerp(s0.normal.z, s1.normal.z, u),
      });

      best = {
        segment: seg,
        surfaceY: baseSurfY,
        normal,
        forward,
        right,
        localZ: u * Math.hypot(s1.position.x - s0.position.x, s1.position.z - s0.position.z),
        localX: lateral,
        edgeMargin: width * 0.5 - Math.abs(lateral),
        progress: lerp(s0.progress, s1.progress, u),
      };
    }
  }

  return best;
}

function applyExtraTrackFeatures(track: TrackDefinition, hit: SurfaceHit | null, x: number, z: number): SurfaceHit | null {
  if (!hit) return null;

  // Apply surface zones (ice, oil, grass, sand, metal, asphalt)
  if (track.surfaceZones && track.surfaceZones.length > 0) {
    for (const zone of track.surfaceZones) {
      const rot = zone.rotationY ?? 0;
      const cosR = Math.cos(-rot);
      const sinR = Math.sin(-rot);
      const dx = x - zone.center.x;
      const dz = z - zone.center.z;
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      if (Math.abs(lx) <= zone.halfX && Math.abs(lz) <= zone.halfZ) {
        hit.surfaceOverride = zone.surface;
        break;
      }
    }
  }

  // Apply sinusoidal speed bumps so suspension compresses & rebounds naturally over them
  if (track.speedBumps && track.speedBumps.length > 0) {
    for (const bump of track.speedBumps) {
      const rot = bump.rotationY;
      const cosR = Math.cos(-rot);
      const sinR = Math.sin(-rot);
      const dx = x - bump.center.x;
      const dz = z - bump.center.z;
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const halfW = bump.width * 0.5;
      const halfL = bump.length * 0.5;
      if (Math.abs(lx) <= halfW && Math.abs(lz) <= halfL) {
        const u = (lz + halfL) / Math.max(0.01, bump.length); // 0..1 across bump length
        const s = Math.sin(u * Math.PI);
        const hOffset = bump.height * s * s;
        // Derivative dh/dlz = height * 2*sin(pi*u)*cos(pi*u) * pi/length
        const dhdlz = bump.height * Math.sin(2 * u * Math.PI) * (Math.PI / Math.max(0.01, bump.length));
        hit.surfaceY += hOffset;
        // Tilt normal along bump direction
        const sinRot = Math.sin(rot);
        const cosRot = Math.cos(rot);
        hit.normal = normalizeVec3({
          x: hit.normal.x - sinRot * dhdlz * 0.85,
          y: hit.normal.y,
          z: hit.normal.z - cosRot * dhdlz * 0.85,
        });
      }
    }
  }

  return hit;
}

/**
 * Evaluates whether point (x, y, z) lies over/on a track surface (smooth spline quad strips
 * when track.samples is present, or fallback legacy segments) and returns the best match.
 */
export function queryTrackSurface(
  track: TrackDefinition,
  x: number,
  y: number,
  z: number,
  maxStepUp = 2.4,
  marginPad = 0.25,
  raceElapsedMs = 0
): SurfaceHit | null {
  let bestHit: SurfaceHit | null = null;
  let bestDyScore = Infinity;

  const consider = (cand: SurfaceHit | null, preferOnTie = false) => {
    if (!cand) return;
    if (isPointInTrackHole(track, x, cand.surfaceY, z)) return;
    const dy = y - cand.surfaceY;
    const score = (dy >= -0.35 ? Math.abs(dy) : Math.abs(dy) * 3.0) - (preferOnTie ? 0.08 : 0);
    if (score < bestDyScore) {
      bestDyScore = score;
      bestHit = cand;
    }
  };

  if (track.samples && track.samples.length >= 2) {
    consider(
      querySplineSurface(track.samples, track.segments, x, y, z, maxStepUp, marginPad)
    );
  } else {
    let best: SurfaceHit | null = null;
    let bestScore = Infinity;
    for (const seg of track.segments) {
      const dx = seg.end.x - seg.start.x;
      const dz = seg.end.z - seg.start.z;
      const lenXZ = Math.hypot(dx, dz);
      if (lenXZ < 0.01) continue;

      const fx = dx / lenXZ;
      const fz = dz / lenXZ;
      const rx = fz;
      const rz = -fx;

      const relX = x - seg.start.x;
      const relZ = z - seg.start.z;

      const along = relX * fx + relZ * fz;
      const lateral = relX * rx + relZ * rz;

      const longPad = 0.85;
      if (along < -longPad || along > lenXZ + longPad) continue;

      const halfW = seg.width * 0.5 + marginPad;
      if (Math.abs(lateral) > halfW) continue;

      const t = clamp(along / lenXZ, 0, 1);
      const bank = seg.bankAngle ?? 0;
      const baseSurfY = lerp(seg.start.y, seg.end.y, t) + Math.sin(bank) * lateral;

      if (baseSurfY > y + maxStepUp) continue;

      const dy = y - baseSurfY;
      const verticalPenalty = dy >= -0.35 ? Math.abs(dy) : Math.abs(dy) * 3.0;
      const edgeDist = Math.abs(lateral) / halfW;
      const score = verticalPenalty + edgeDist * 0.15;

      if (score < bestScore) {
        bestScore = score;
        const len3 = segmentLength3D(seg);
        const slopeY = (seg.end.y - seg.start.y) / len3;
        const horizScale = Math.sqrt(Math.max(0.01, 1 - slopeY * slopeY));
        const fwd3: Vec3 = {
          x: fx * horizScale,
          y: slopeY,
          z: fz * horizScale,
        };
        const right3: Vec3 = {
          x: rx * Math.cos(bank),
          y: Math.sin(bank),
          z: rz * Math.cos(bank),
        };
        const nx = fwd3.y * right3.z - fwd3.z * right3.y;
        const ny = fwd3.z * right3.x - fwd3.x * right3.z;
        const nz = fwd3.x * right3.y - fwd3.y * right3.x;
        const nLen = Math.hypot(nx, ny, nz) || 1;

        best = {
          segment: seg,
          surfaceY: baseSurfY,
          normal: { x: nx / nLen, y: ny / nLen, z: nz / nLen },
          forward: fwd3,
          right: right3,
          localZ: along,
          localX: lateral,
          edgeMargin: seg.width * 0.5 - Math.abs(lateral),
          progress: lerp(seg.progressStart, seg.progressEnd, t),
        };
      }
    }
    consider(best);
  }

  consider(queryJunctionSurface(track, x, y, z, maxStepUp), true);
  consider(queryTiltBridgeSurface(track, x, y, z, raceElapsedMs, maxStepUp), true);

  return applyExtraTrackFeatures(track, bestHit, x, z);
}

/**
 * Finds the nearest point along the main track route for progress estimation,
 * AI steering, or safe teleport destination lookup.
 */
export function samplePointAtProgress(
  track: TrackDefinition,
  targetProgress: number
): { position: Vec3; yaw: number; width: number; segment: TrackSegment } {
  const p = clamp(targetProgress, 0, 1);

  let chosen = track.segments.find(
    (s) => !s.isAlternate && p >= s.progressStart && p <= s.progressEnd
  );
  if (!chosen) {
    chosen = track.segments[0];
    let bestDiff = Infinity;
    for (const s of track.segments) {
      if (s.isAlternate) continue;
      const mid = (s.progressStart + s.progressEnd) * 0.5;
      const d = Math.abs(mid - p);
      if (d < bestDiff) {
        bestDiff = d;
        chosen = s;
      }
    }
  }
  const span = Math.max(0.0001, chosen.progressEnd - chosen.progressStart);
  const t = clamp((p - chosen.progressStart) / span, 0, 1);
  return {
    position: {
      x: lerp(chosen.start.x, chosen.end.x, t),
      y: lerp(chosen.start.y, chosen.end.y, t),
      z: lerp(chosen.start.z, chosen.end.z, t),
    },
    yaw: segmentYaw(chosen),
    width: chosen.width,
    segment: chosen,
  };
}

/**
 * Returns starting grid slot (position + yaw) for player index 0..15,
 * tuned for 65%-scale vehicles so 4 cars fit comfortably side-by-side.
 */
export function getStartGridTransform(
  track: TrackDefinition,
  slotIndex: number
): { position: Vec3; yaw: number } {
  const startSamples = track.samples?.filter((s) => s.kind === 'start' && !s.isAlternate);
  const col = slotIndex % 4;
  const row = Math.floor(slotIndex / 4);
  const lateralOffsets = [-4.5, -1.5, 1.5, 4.5];

  if (startSamples && startSamples.length >= 2) {
    const maxArc = startSamples[startSamples.length - 1].arcLength;
    const targetArc = clamp(maxArc - 5.0 - row * 4.0, 2.5, maxArc - 2.0);
    let sample = startSamples[0];
    for (const s of startSamples) {
      if (s.arcLength >= targetArc) {
        sample = s;
        break;
      }
      sample = s;
    }
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    const lateral = lateralOffsets[col] * Math.min(1, sample.width / 14);
    return {
      position: {
        x: sample.position.x + sample.right.x * lateral,
        y: sample.position.y + sample.right.y * lateral + 0.42,
        z: sample.position.z + sample.right.z * lateral,
      },
      yaw,
    };
  }

  const startSeg = track.segments.find((s) => s.kind === 'start') ?? track.segments[0];
  const yaw = segmentYaw(startSeg);
  const dx = startSeg.end.x - startSeg.start.x;
  const dz = startSeg.end.z - startSeg.start.z;
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len;
  const fz = dz / len;
  const rx = fz;
  const rz = -fx;

  const lateral = lateralOffsets[col] * Math.min(1, startSeg.width / 14);
  const along = Math.max(2.5, len - 4.5 - row * 4.0);
  const t = clamp(along / len, 0.1, 0.9);

  return {
    position: {
      x: startSeg.start.x + fx * along + rx * lateral,
      y: lerp(startSeg.start.y, startSeg.end.y, t) + 0.42,
      z: startSeg.start.z + fz * along + rz * lateral,
    },
    yaw,
  };
}

/**
 * Computes total primary centerline length in meters from track samples or segments.
 */
export function computeTrackRouteLength(track: Pick<TrackDefinition, 'samples' | 'segments'>): number {
  const primarySamples = track.samples?.filter((s) => !s.isAlternate) ?? [];
  if (primarySamples.length >= 2) {
    let total = 0;
    for (let i = 1; i < primarySamples.length; i++) {
      const a = primarySamples[i - 1];
      const b = primarySamples[i];
      if (a.ribbonId !== b.ribbonId) continue;
      total += Math.hypot(
        b.position.x - a.position.x,
        b.position.y - a.position.y,
        b.position.z - a.position.z
      );
    }
    return Math.round(total);
  }
  let total = 0;
  for (const seg of track.segments ?? []) {
    if (seg.isAlternate) continue;
    total += Math.hypot(seg.end.x - seg.start.x, seg.end.z - seg.start.z);
  }
  return Math.round(total);
}

/**
 * Validates whether a custom or built-in track definition is playable.
 * Automatically compiles ribbons into samples/segments if needed.
 */
export function validateTrackDefinition(track: TrackDefinition): {
  valid: boolean;
  reason?: string;
} {
  if (track.ribbons && track.ribbons.length > 0 && (!track.samples || track.samples.length === 0)) {
    const compiled = compileTrackRibbons(track.ribbons);
    track.samples = compiled.samples;
    track.segments = compiled.segments;
  }
  if (!track.routeLengthMeters) {
    track.routeLengthMeters = computeTrackRouteLength(track);
  }

  if (!track.segments || track.segments.length < 2) {
    return { valid: false, reason: 'Track must have at least 2 segments.' };
  }
  const hasStart = track.segments.some((s) => s.kind === 'start');
  const hasFinish = track.segments.some((s) => s.kind === 'finish');
  if (!hasStart) return { valid: false, reason: 'Track is missing a Start segment.' };
  if (!hasFinish) return { valid: false, reason: 'Track is missing a Finish segment.' };
  if (!track.checkpoints || track.checkpoints.length < 1) {
    return { valid: false, reason: 'Track must have at least 1 Checkpoint.' };
  }
  for (const s of track.segments) {
    if (s.width < 4) {
      return { valid: false, reason: `Segment ${s.id} is narrower than 4m.` };
    }
    if (!track.samples && segmentLengthXZ(s) < 4) {
      return { valid: false, reason: `Segment ${s.id} is shorter than 4m.` };
    }
  }
  return { valid: true };
}
