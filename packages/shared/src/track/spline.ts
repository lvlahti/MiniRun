import { Vec3 } from '../types/game.js';
import { analyzeTrackConnectivity } from './roadNetwork.js';
import {
  RoadNetworkSummary,
  SegmentKind,
  TrackControlPoint,
  TrackJunctionDef,
  TrackRibbon,
  TrackSample,
  TrackSegment,
  clampRoadThickness,
} from './types.js';

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Centripetal Catmull-Rom spline (alpha = 0.5) using Barry-Goldman's pyramid.
 * Eliminates cusps and self-intersections even with varying control-point spans.
 */
function evalCentripetalCatmullRom(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  u: number
): Vec3 {
  const alpha = 0.5;
  const dt01 = Math.max(0.05, Math.pow(Math.max(0.001, dist3(p0, p1)), alpha));
  const dt12 = Math.max(0.05, Math.pow(Math.max(0.001, dist3(p1, p2)), alpha));
  const dt23 = Math.max(0.05, Math.pow(Math.max(0.001, dist3(p2, p3)), alpha));

  const t0 = 0;
  const t1 = t0 + dt01;
  const t2 = t1 + dt12;
  const t3 = t2 + dt23;

  const t = t1 + u * (t2 - t1);

  const a1 = lerpVec3(p0, p1, (t - t0) / (t1 - t0));
  const a2 = lerpVec3(p1, p2, (t - t1) / (t2 - t1));
  const a3 = lerpVec3(p2, p3, (t - t2) / (t3 - t2));

  const b1 = lerpVec3(a1, a2, (t - t0) / (t2 - t0));
  const b2 = lerpVec3(a2, a3, (t - t1) / (t3 - t1));

  return lerpVec3(b1, b2, (t - t1) / (t2 - t1));
}

function buildFrame(tangent: Vec3, bankAngle: number): {
  tangent: Vec3;
  right: Vec3;
  normal: Vec3;
} {
  const t = normalizeVec3(tangent);
  // Horizontal right vector in XZ plane: cross(up(0,1,0), t) = (t.z, 0, -t.x)
  let rx = t.z;
  let rz = -t.x;
  const rLen = Math.hypot(rx, rz);
  if (rLen < 0.0001) {
    rx = 1;
    rz = 0;
  } else {
    rx /= rLen;
    rz /= rLen;
  }
  const flatRight: Vec3 = { x: rx, y: 0, z: rz };
  // Base normal = t x flatRight
  const baseNormal = normalizeVec3({
    x: t.y * flatRight.z - t.z * flatRight.y,
    y: t.z * flatRight.x - t.x * flatRight.z,
    z: t.x * flatRight.y - t.y * flatRight.x,
  });

  // Apply road banking rotation around tangent axis
  const cosB = Math.cos(bankAngle);
  const sinB = Math.sin(bankAngle);
  const right = normalizeVec3({
    x: flatRight.x * cosB + baseNormal.x * sinB,
    y: flatRight.y * cosB + baseNormal.y * sinB,
    z: flatRight.z * cosB + baseNormal.z * sinB,
  });
  const normal = normalizeVec3({
    x: t.y * right.z - t.z * right.y,
    y: t.z * right.x - t.x * right.z,
    z: t.x * right.y - t.y * right.x,
  });

  return { tangent: t, right, normal };
}

function sampleRawRibbon(ribbon: TrackRibbon, targetStepMeters = 2.0): TrackSample[] {
  const pts = ribbon.points;
  if (pts.length < 2) return [];

  // Create phantom reflection endpoints for smooth start/end tangents
  const ext: TrackControlPoint[] = [
    {
      ...pts[0],
      x: pts[0].x * 2 - pts[1].x,
      y: pts[0].y * 2 - pts[1].y,
      z: pts[0].z * 2 - pts[1].z,
    },
    ...pts,
    {
      ...pts[pts.length - 1],
      x: pts[pts.length - 1].x * 2 - pts[pts.length - 2].x,
      y: pts[pts.length - 1].y * 2 - pts[pts.length - 2].y,
      z: pts[pts.length - 1].z * 2 - pts[pts.length - 2].z,
    },
  ];

  // Dense oversampling first, then resample at uniform arc-length steps
  const dense: Array<{
    pos: Vec3;
    width: number;
    bank: number;
    thickness: number;
    kind: SegmentKind;
    guardRails: boolean;
    isProtected: boolean;
    cumLen: number;
  }> = [];

  let totalLen = 0;
  let prevPos: Vec3 | null = null;

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = ext[i];
    const p1 = ext[i + 1];
    const p2 = ext[i + 2];
    const p3 = ext[i + 3];

    const chord = dist3(p1, p2);
    const subSteps = Math.max(14, Math.ceil(chord / 0.8));
    const spanKind: SegmentKind = p1.kind ?? 'road';
    const spanGuard = Boolean(p1.guardRails);
    const spanProt = Boolean(
      p1.isProtected ?? (spanKind === 'start' || spanKind === 'finish' || spanKind === 'ramp')
    );

    const startJ = i === 0 ? 0 : 1;
    for (let j = startJ; j <= subSteps; j++) {
      const u = j / subSteps;
      const pos = evalCentripetalCatmullRom(p0, p1, p2, p3, u);
      const s = smoothstep(u);
      const width = p1.width + (p2.width - p1.width) * s;
    const bank = (p1.bankAngle ?? 0) + ((p2.bankAngle ?? 0) - (p1.bankAngle ?? 0)) * s;
    const thickA = clampRoadThickness(p1.roadThickness ?? ribbon.roadThickness);
    const thickB = clampRoadThickness(p2.roadThickness ?? ribbon.roadThickness);
    const thickness = thickA + (thickB - thickA) * s;

      if (prevPos) {
        totalLen += dist3(prevPos, pos);
      }
      prevPos = pos;

      dense.push({
        pos,
        width,
        bank,
        thickness,
        kind: spanKind,
        guardRails: spanGuard,
        isProtected: spanProt,
        cumLen: totalLen,
      });
    }
  }

  if (dense.length < 2 || totalLen < 0.1) return [];

  const count = Math.max(8, Math.round(totalLen / targetStepMeters));
  const samples: TrackSample[] = [];
  let cursor = 0;

  for (let k = 0; k <= count; k++) {
    const targetArc = (k / count) * totalLen;
    while (cursor < dense.length - 2 && dense[cursor + 1].cumLen < targetArc) {
      cursor += 1;
    }
    const d0 = dense[cursor];
    const d1 = dense[cursor + 1];
    const spanLen = Math.max(0.0001, d1.cumLen - d0.cumLen);
    const alpha = Math.max(0, Math.min(1, (targetArc - d0.cumLen) / spanLen));

    const pos = lerpVec3(d0.pos, d1.pos, alpha);
    const width = d0.width + (d1.width - d0.width) * alpha;
    const bank = d0.bank + (d1.bank - d0.bank) * alpha;
    const roadThickness = d0.thickness + (d1.thickness - d0.thickness) * alpha;
    const prog =
      ribbon.progressStart +
      (k / count) * (ribbon.progressEnd - ribbon.progressStart);
    const sectionIndex = Math.min(7, Math.floor(prog * 8));

    samples.push({
      ribbonId: ribbon.id,
      index: k,
      position: pos,
      tangent: { x: 0, y: 0, z: 1 },
      right: { x: 1, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      width,
      bankAngle: bank,
      roadThickness,
      kind: alpha < 0.5 ? d0.kind : d1.kind,
      guardRails: d0.guardRails || d1.guardRails,
      isProtected: d0.isProtected || d1.isProtected,
      sectionIndex,
      progress: prog,
      arcLength: targetArc,
      isAlternate: Boolean(ribbon.isAlternate),
    });
  }

  // Compute smooth central-difference tangents & orthonormal banked frames
  for (let k = 0; k < samples.length; k++) {
    const prev = samples[Math.max(0, k - 1)].position;
    const next = samples[Math.min(samples.length - 1, k + 1)].position;
    const tang = {
      x: next.x - prev.x,
      y: next.y - prev.y,
      z: next.z - prev.z,
    };
    const frame = buildFrame(tang, samples[k].bankAngle);
    samples[k].tangent = frame.tangent;
    samples[k].right = frame.right;
    samples[k].normal = frame.normal;
  }

  return samples;
}

/**
 * Compiles smooth TrackRibbons into dense uniform samples AND compatible TrackSegments.
 */
export function compileTrackRibbons(
  ribbons: TrackRibbon[],
  stepMeters = 2.0,
  junctions: TrackJunctionDef[] = [],
  defaultThickness?: number
): { samples: TrackSample[]; segments: TrackSegment[]; networkSummary: RoadNetworkSummary } {
  const allSamples: TrackSample[] = [];
  const allSegments: TrackSegment[] = [];

  for (const ribbon of ribbons) {
    const rSamples = sampleRawRibbon(ribbon, stepMeters);
    allSamples.push(...rSamples);

    for (let i = 0; i < rSamples.length - 1; i++) {
      const a = rSamples[i];
      const b = rSamples[i + 1];
      allSegments.push({
        id: `${ribbon.id}_q${i}`,
        ribbonId: ribbon.id,
        kind: a.kind,
        start: { ...a.position },
        end: { ...b.position },
        width: (a.width + b.width) * 0.5,
        bankAngle: (a.bankAngle + b.bankAngle) * 0.5,
        guardRails: a.guardRails,
        isProtected: a.isProtected,
        sectionIndex: a.sectionIndex,
        progressStart: a.progress,
        progressEnd: b.progress,
        isAlternate: ribbon.isAlternate,
      });
    }
  }

  const networkSummary = analyzeTrackConnectivity({
    ribbons,
    samples: allSamples,
    junctions,
    defaultThickness,
  });

  return { samples: allSamples, segments: allSegments, networkSummary };
}
