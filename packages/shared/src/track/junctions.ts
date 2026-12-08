import { Vec3 } from '../types/game.js';
import {
  SurfaceHit,
  TrackDefinition,
  TrackJunctionDef,
  TrackSegment,
  clampRoadThickness,
} from './types.js';

export interface VolumetricSubMeshData {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export interface JunctionMeshGeometryData {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  top: VolumetricSubMeshData;
  sides: VolumetricSubMeshData;
  bottom: VolumetricSubMeshData;
  thickness: number;
  curbRuns: Array<Array<{ x: number; y: number; z: number }>>;
}

function getDefaultArmAngles(j: TrackJunctionDef): number[] {
  if (j.armAnglesRad && j.armAnglesRad.length > 0) return j.armAnglesRad;
  const r = j.rotationY;
  switch (j.kind) {
    case 'cross':
    case 'roundabout':
      return [r, r + Math.PI * 0.5, r + Math.PI, r - Math.PI * 0.5];
    case 't_junction':
      return [r - Math.PI * 0.5, r, r + Math.PI * 0.5];
    case 'y_split':
      return [r + Math.PI, r - 0.58, r + 0.58];
    case 'y_merge':
      return [r, r + Math.PI - 0.58, r + Math.PI + 0.58];
  }
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Generates a volumetric 3D unified, triangulated road deck mesh (top asphalt, solid side walls,
 * solid underside hull, and curb arcs ONLY between connecting road arms) for intersections,
 * roundabouts, and Y splits with upward +Y top normals and downward -Y bottom normals.
 */
export function generateJunctionMeshData(j: TrackJunctionDef): JunctionMeshGeometryData {
  const top: VolumetricSubMeshData = { positions: [], normals: [], uvs: [], indices: [] };
  const sides: VolumetricSubMeshData = { positions: [], normals: [], uvs: [], indices: [] };
  const bottom: VolumetricSubMeshData = { positions: [], normals: [], uvs: [], indices: [] };
  const thickness = clampRoadThickness(j.roadThickness);
  const topY = j.center.y;
  const botY = j.center.y - thickness;

  const armAngles = getDefaultArmAngles(j);
  const armHalfAng = Math.atan2(j.width * 0.54, Math.max(4, j.radius));

  const ringSteps = j.kind === 'roundabout' ? 48 : 40;
  const outerPts: Array<{ x: number; z: number; angle: number; isArmOpening: boolean }> = [];

  for (let i = 0; i < ringSteps; i++) {
    const a = (i / ringSteps) * Math.PI * 2;
    let flare = 0;
    let isArmOpening = false;
    for (const armA of armAngles) {
      const diff = angleDiff(a, armA);
      if (diff <= armHalfAng) {
        isArmOpening = true;
        const t = 1 - diff / armHalfAng;
        const smooth = t * t * (3 - 2 * t);
        flare = Math.max(flare, smooth * j.width * 0.34);
      }
    }
    const r = j.radius + flare;
    outerPts.push({
      x: j.center.x + Math.sin(a) * r,
      z: j.center.z + Math.cos(a) * r,
      angle: a,
      isArmOpening,
    });
  }

  const pushSideQuad = (
    p0: { x: number; z: number },
    p1: { x: number; z: number },
    flipNormal = false
  ) => {
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.hypot(dx, dz) || 1;
    // Outward normal for clockwise XZ perimeter (p(a) = (sin a, cos a))
    const sign = flipNormal ? -1 : 1;
    const nx = (dz / len) * sign;
    const nz = (-dx / len) * sign;

    const base = sides.positions.length / 3;
    sides.positions.push(
      p0.x, topY, p0.z,
      p0.x, botY, p0.z,
      p1.x, topY, p1.z,
      p1.x, botY, p1.z
    );
    sides.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    sides.uvs.push(0, 0, 0, thickness, len * 0.25, 0, len * 0.25, thickness);
    if (!flipNormal) {
      sides.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    } else {
      sides.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  };

  if (j.kind === 'roundabout') {
    const innerR = Math.max(3.5, j.innerRadius ?? j.radius * 0.42);
    for (let i = 0; i < ringSteps; i++) {
      const a = outerPts[i].angle;
      const ix = j.center.x + Math.sin(a) * innerR;
      const iz = j.center.z + Math.cos(a) * innerR;
      const ox = outerPts[i].x;
      const oz = outerPts[i].z;

      top.positions.push(ix, topY, iz, ox, topY, oz);
      top.normals.push(0, 1, 0, 0, 1, 0);
      top.uvs.push(ix * 0.08, iz * 0.08, ox * 0.08, oz * 0.08);

      bottom.positions.push(ix, botY, iz, ox, botY, oz);
      bottom.normals.push(0, -1, 0, 0, -1, 0);
      bottom.uvs.push(ix * 0.08, iz * 0.08, ox * 0.08, oz * 0.08);

      const next = (i + 1) % ringSteps;
      const b0 = i * 2;
      const b1 = next * 2;
      // Upward +Y normal for top ring, downward -Y normal for bottom ring
      top.indices.push(b0, b0 + 1, b1, b0 + 1, b1 + 1, b1);
      bottom.indices.push(b0, b1, b0 + 1, b0 + 1, b1, b1 + 1);
    }

    // Inner & outer side walls
    for (let i = 0; i < ringSteps; i++) {
      const next = (i + 1) % ringSteps;
      const a0 = outerPts[i].angle;
      const a1 = outerPts[next].angle;
      pushSideQuad(
        { x: j.center.x + Math.sin(a0) * innerR, z: j.center.z + Math.cos(a0) * innerR },
        { x: j.center.x + Math.sin(a1) * innerR, z: j.center.z + Math.cos(a1) * innerR },
        true
      );
      if (!outerPts[i].isArmOpening || !outerPts[next].isArmOpening) {
        pushSideQuad(outerPts[i], outerPts[next], false);
      }
    }
  } else {
    // Center hub + volumetric outer fan (CCW upward normal: (0, i+1, next))
    top.positions.push(j.center.x, topY, j.center.z);
    top.normals.push(0, 1, 0);
    top.uvs.push(j.center.x * 0.08, j.center.z * 0.08);

    bottom.positions.push(j.center.x, botY, j.center.z);
    bottom.normals.push(0, -1, 0);
    bottom.uvs.push(j.center.x * 0.08, j.center.z * 0.08);

    for (let i = 0; i < ringSteps; i++) {
      const p = outerPts[i];
      top.positions.push(p.x, topY, p.z);
      top.normals.push(0, 1, 0);
      top.uvs.push(p.x * 0.08, p.z * 0.08);

      bottom.positions.push(p.x, botY, p.z);
      bottom.normals.push(0, -1, 0);
      bottom.uvs.push(p.x * 0.08, p.z * 0.08);

      const next = ((i + 1) % ringSteps) + 1;
      top.indices.push(0, i + 1, next);
      bottom.indices.push(0, next, i + 1);
    }

    // Add volumetric arm aprons extending cleanly out along each branch (top + underside + left/right walls)
    for (const armA of armAngles) {
      const fx = Math.sin(armA);
      const fz = Math.cos(armA);
      const rx = fz;
      const rz = -fx;
      const baseDist = j.radius * 0.62;
      const tipDist = j.radius * 1.24;
      const hw = j.width * 0.51;
      const tBase = top.positions.length / 3;
      const bBase = bottom.positions.length / 3;

      const corners = [
        { x: j.center.x + fx * baseDist - rx * hw, z: j.center.z + fz * baseDist - rz * hw },
        { x: j.center.x + fx * baseDist + rx * hw, z: j.center.z + fz * baseDist + rz * hw },
        { x: j.center.x + fx * tipDist - rx * hw, z: j.center.z + fz * tipDist - rz * hw },
        { x: j.center.x + fx * tipDist + rx * hw, z: j.center.z + fz * tipDist + rz * hw },
      ];
      for (const c of corners) {
        top.positions.push(c.x, topY, c.z);
        top.normals.push(0, 1, 0);
        top.uvs.push(c.x * 0.08, c.z * 0.08);

        bottom.positions.push(c.x, botY, c.z);
        bottom.normals.push(0, -1, 0);
        bottom.uvs.push(c.x * 0.08, c.z * 0.08);
      }
      top.indices.push(tBase, tBase + 1, tBase + 2, tBase + 1, tBase + 3, tBase + 2);
      bottom.indices.push(bBase, bBase + 2, bBase + 1, bBase + 1, bBase + 2, bBase + 3);

      // Side walls on arm left & right edges (no tip end-cap because road connects there)
      pushSideQuad(corners[0], corners[2], true);
      pushSideQuad(corners[1], corners[3], false);
    }

    // Perimeter side walls ONLY between connecting arms
    for (let i = 0; i < ringSteps; i++) {
      const next = (i + 1) % ringSteps;
      if (!outerPts[i].isArmOpening || !outerPts[next].isArmOpening) {
        pushSideQuad(outerPts[i], outerPts[next], false);
      }
    }
  }

  // Extract continuous curb runs along non-arm arc boundaries
  const curbRuns: Array<Array<{ x: number; y: number; z: number }>> = [];
  let curRun: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i <= ringSteps; i++) {
    const p = outerPts[i % ringSteps];
    if (!p.isArmOpening) {
      curRun.push({ x: p.x, y: topY + 0.06, z: p.z });
    } else if (curRun.length >= 2) {
      curbRuns.push(curRun);
      curRun = [];
    } else {
      curRun = [];
    }
  }
  if (curRun.length >= 2) curbRuns.push(curRun);

  return {
    positions: top.positions,
    normals: top.normals,
    uvs: top.uvs,
    indices: top.indices,
    top,
    sides,
    bottom,
    thickness,
    curbRuns,
  };
}

export function isPointInTrackHole(
  track: TrackDefinition,
  x: number,
  y: number,
  z: number
): boolean {
  if (!track.holes || track.holes.length === 0) return false;
  for (const h of track.holes) {
    if (Math.abs(y - h.center.y) > 3.2) continue;
    const dx = x - h.center.x;
    const dz = z - h.center.z;
    if (h.shape === 'rect' && h.halfX && h.halfZ) {
      const rot = h.rotationY ?? 0;
      const cosR = Math.cos(-rot);
      const sinR = Math.sin(-rot);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      if (Math.abs(lx) < h.halfX && Math.abs(lz) < h.halfZ) {
        return true;
      }
    } else {
      if (Math.hypot(dx, dz) < h.radius) {
        return true;
      }
    }
  }
  return false;
}

export function queryJunctionSurface(
  track: TrackDefinition,
  x: number,
  y: number,
  z: number,
  maxStepUp: number
): SurfaceHit | null {
  if (!track.junctions || track.junctions.length === 0) return null;

  let best: SurfaceHit | null = null;
  let bestScore = Infinity;

  for (const j of track.junctions) {
    if (j.center.y > y + maxStepUp) continue;
    const dx = x - j.center.x;
    const dz = z - j.center.z;
    const dist = Math.hypot(dx, dz);

    let onSurface = false;
    let edgeMargin = 0;

    if (j.kind === 'roundabout') {
      const innerR = Math.max(3.5, j.innerRadius ?? j.radius * 0.42);
      const outerR = j.radius + j.width * 0.35;
      if (dist >= innerR && dist <= outerR) {
        onSurface = true;
        edgeMargin = Math.min(dist - innerR, outerR - dist);
      }
    } else {
      if (dist <= j.radius + 0.5) {
        onSurface = true;
        edgeMargin = j.radius + 0.5 - dist;
      }
      if (!onSurface) {
        const armAngles = getDefaultArmAngles(j);
        const halfW = j.width * 0.54;
        for (const armA of armAngles) {
          const fx = Math.sin(armA);
          const fz = Math.cos(armA);
          const rx = fz;
          const rz = -fx;
          const along = dx * fx + dz * fz;
          const lat = Math.abs(dx * rx + dz * rz);
          if (along >= 0 && along <= j.radius * 1.4 && lat <= halfW) {
            onSurface = true;
            edgeMargin = halfW - lat;
            break;
          }
        }
      }
    }

    if (!onSurface) continue;

    const dy = y - j.center.y;
    const verticalPenalty = dy >= -0.35 ? Math.abs(dy) : Math.abs(dy) * 3.0;
    const score = verticalPenalty;
    if (score < bestScore) {
      bestScore = score;
      const syntheticSeg: TrackSegment = {
        id: `junction_${j.id}`,
        kind: 'platform',
        start: { ...j.center },
        end: {
          x: j.center.x + Math.sin(j.rotationY) * j.radius,
          y: j.center.y,
          z: j.center.z + Math.cos(j.rotationY) * j.radius,
        },
        width: j.width,
        isProtected: true,
        sectionIndex: 0,
        progressStart: j.progress ?? 0.5,
        progressEnd: j.progress ?? 0.5,
      };
      best = {
        segment: syntheticSeg,
        surfaceY: j.center.y,
        normal: { x: 0, y: 1, z: 0 },
        forward: { x: Math.sin(j.rotationY), y: 0, z: Math.cos(j.rotationY) },
        right: { x: Math.cos(j.rotationY), y: 0, z: -Math.sin(j.rotationY) },
        localZ: dist,
        localX: dx,
        edgeMargin,
        progress: j.progress ?? 0.5,
      };
    }
  }

  return best;
}

export function queryTiltBridgeSurface(
  track: TrackDefinition,
  x: number,
  y: number,
  z: number,
  raceElapsedMs: number,
  maxStepUp: number
): SurfaceHit | null {
  if (!track.tiltingBridges || track.tiltingBridges.length === 0) return null;
  const tSec = raceElapsedMs * 0.001;

  let best: SurfaceHit | null = null;
  let bestScore = Infinity;

  for (const b of track.tiltingBridges) {
    const dx = x - b.center.x;
    const dz = z - b.center.z;
    const cosR = Math.cos(-b.rotationY);
    const sinR = Math.sin(-b.rotationY);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    if (Math.abs(lx) > b.halfX || Math.abs(lz) > b.halfZ) continue;

    const tilt = Math.sin(tSec * b.speed + (b.phaseOffset ?? 0)) * b.maxAngleRad;
    const surfY = b.center.y + Math.sin(tilt) * (b.axis === 'pitch' ? -lz : lx);
    if (surfY > y + maxStepUp) continue;

    const dy = y - surfY;
    const score = dy >= -0.35 ? Math.abs(dy) : Math.abs(dy) * 3.0;
    if (score < bestScore) {
      bestScore = score;
      const fwdY = b.axis === 'pitch' ? -Math.sin(tilt) : 0;
      const rightY = b.axis === 'roll' ? Math.sin(tilt) : 0;
      const sinY = Math.sin(b.rotationY);
      const cosY = Math.cos(b.rotationY);
      const normalLocal =
        b.axis === 'pitch'
          ? { x: 0, y: Math.cos(tilt), z: Math.sin(tilt) }
          : { x: -Math.sin(tilt), y: Math.cos(tilt), z: 0 };
      const nx = normalLocal.x * cosY + normalLocal.z * sinY;
      const nz = -normalLocal.x * sinY + normalLocal.z * cosY;

      const syntheticSeg: TrackSegment = {
        id: `tilt_${b.id}`,
        kind: 'bridge',
        start: { ...b.center },
        end: { x: b.center.x + sinY * b.halfZ, y: b.center.y + fwdY, z: b.center.z + cosY * b.halfZ },
        width: b.halfX * 2,
        isProtected: true,
        sectionIndex: 0,
        progressStart: 0.5,
        progressEnd: 0.5,
      };
      best = {
        segment: syntheticSeg,
        surfaceY: surfY,
        normal: { x: nx, y: normalLocal.y, z: nz },
        forward: { x: sinY, y: fwdY, z: cosY },
        right: { x: cosY, y: rightY, z: -sinY },
        localZ: lz + b.halfZ,
        localX: lx,
        edgeMargin: b.halfX - Math.abs(lx),
        progress: 0.5,
      };
    }
  }

  return best;
}
