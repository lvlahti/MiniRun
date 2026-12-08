import { VEHICLE_CATALOG } from '../data/vehicles.js';
import { Vec3 } from '../types/game.js';

export type ColliderRole = 'lethal' | 'solid_base' | 'trigger' | 'driveable';
export type ColliderKind = 'box' | 'sphere' | 'cylinder' | 'segment' | 'cone';

export interface ColliderVolume {
  id: string;
  kind: ColliderKind;
  role: ColliderRole;
  active: boolean;
  label?: string;
  position: Vec3;
  rotationY?: number;
  halfX?: number;
  halfY?: number;
  halfZ?: number;
  radius?: number;
  height?: number;
  p1?: Vec3;
  dirX?: number;
  dirZ?: number;
  range?: number;
  halfAngle?: number;
}

export interface VehicleOBB {
  cx: number;
  cy: number;
  cz: number;
  yaw: number;
  halfX: number;
  halfY: number;
  halfZ: number;
}

/**
 * Returns the physical Oriented Bounding Box matching the chassis of the vehicle
 * (strictly excluding flags, license plates, antennas, or floating accessories).
 */
export function getVehicleOBBFromState(state: {
  position: Vec3;
  yaw: number;
  activePowerUpEffect?: string | null;
}, modelId: keyof typeof VEHICLE_CATALOG = 'sports'): VehicleOBB {
  const model = VEHICLE_CATALOG[modelId] ?? VEHICLE_CATALOG.sports;
  const scale =
    state.activePowerUpEffect === 'giant'
      ? 1.38
      : state.activePowerUpEffect === 'shrink'
      ? 0.68
      : 1.0;
  // Slightly tighter chassis core vs visual bumper extremities for fair collisions
  const halfX = model.width * 0.48 * scale;
  const halfY = model.height * 0.5 * scale;
  const halfZ = model.length * 0.48 * scale;
  return {
    cx: state.position.x,
    cy: state.position.y + halfY,
    cz: state.position.z,
    yaw: state.yaw,
    halfX,
    halfY,
    halfZ,
  };
}

/**
 * 2D Separating Axis Theorem test between two oriented boxes on the XZ plane.
 * Returns minimum translation vector `(nx, nz)` pushing `a -> b`.
 */
export function testOBBvsOBB2D(
  a: VehicleOBB,
  b: { cx: number; cz: number; yaw: number; halfX: number; halfZ: number }
): { hit: boolean; nx: number; nz: number; overlap: number } {
  const aFx = Math.sin(a.yaw);
  const aFz = Math.cos(a.yaw);
  const aRx = Math.cos(a.yaw);
  const aRz = -Math.sin(a.yaw);

  const bFx = Math.sin(b.yaw);
  const bFz = Math.cos(b.yaw);
  const bRx = Math.cos(b.yaw);
  const bRz = -Math.sin(b.yaw);

  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;

  const axes = [
    [aRx, aRz],
    [aFx, aFz],
    [bRx, bRz],
    [bFx, bFz],
  ];

  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  for (const [ax, az] of axes) {
    const projA =
      a.halfX * Math.abs(ax * aRx + az * aRz) + a.halfZ * Math.abs(ax * aFx + az * aFz);
    const projB =
      b.halfX * Math.abs(ax * bRx + az * bRz) + b.halfZ * Math.abs(ax * bFx + az * bFz);
    const dist = dx * ax + dz * az;
    const overlap = projA + projB - Math.abs(dist);
    if (overlap <= 0) {
      return { hit: false, nx: 0, nz: 0, overlap: 0 };
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = dist >= 0 ? 1 : -1;
      bestNx = ax * sign;
      bestNz = az * sign;
    }
  }

  return { hit: true, nx: bestNx, nz: bestNz, overlap: minOverlap };
}

/**
 * Accurate closest-point test between a 3D oriented box and a sphere.
 */
export function testOBBvsSphere(
  obb: VehicleOBB,
  center: Vec3,
  radius: number
): { hit: boolean; nx: number; nz: number; penetration: number } {
  const dy = center.y - obb.cy;
  const clampedY = Math.max(-obb.halfY, Math.min(obb.halfY, dy));

  const dx = center.x - obb.cx;
  const dz = center.z - obb.cz;

  const fx = Math.sin(obb.yaw);
  const fz = Math.cos(obb.yaw);
  const rx = Math.cos(obb.yaw);
  const rz = -Math.sin(obb.yaw);

  const localX = dx * rx + dz * rz;
  const localZ = dx * fx + dz * fz;

  const cxLocal = Math.max(-obb.halfX, Math.min(obb.halfX, localX));
  const czLocal = Math.max(-obb.halfZ, Math.min(obb.halfZ, localZ));

  const diffX = localX - cxLocal;
  const diffY = dy - clampedY;
  const diffZ = localZ - czLocal;
  const distSq = diffX * diffX + diffY * diffY + diffZ * diffZ;
  if (distSq > radius * radius) {
    return { hit: false, nx: 0, nz: 0, penetration: 0 };
  }

  const worldDx = rx * diffX + fx * diffZ;
  const worldDz = rz * diffX + fz * diffZ;
  const horizDist = Math.hypot(worldDx, worldDz);
  const nx = horizDist > 0.001 ? -worldDx / horizDist : rx;
  const nz = horizDist > 0.001 ? -worldDz / horizDist : rz;
  return { hit: true, nx, nz, penetration: radius - Math.sqrt(distSq) };
}

/**
 * Continuous swept sphere check along vehicle step segment to prevent high-speed tunneling.
 */
export function sweptTestOBBvsSphere(
  prevPos: Vec3,
  currPos: Vec3,
  obb: VehicleOBB,
  center: Vec3,
  radius: number
): boolean {
  if (testOBBvsSphere(obb, center, radius).hit) return true;
  const moveDist = Math.hypot(currPos.x - prevPos.x, currPos.y - prevPos.y, currPos.z - prevPos.z);
  if (moveDist < Math.max(0.35, radius * 0.5)) return false;

  const steps = Math.min(6, Math.ceil(moveDist / Math.max(0.35, radius * 0.5)));
  const yOffset = obb.cy - currPos.y;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const mid: VehicleOBB = {
      ...obb,
      cx: prevPos.x + (currPos.x - prevPos.x) * t,
      cy: prevPos.y + (currPos.y - prevPos.y) * t + yOffset,
      cz: prevPos.z + (currPos.z - prevPos.z) * t,
    };
    if (testOBBvsSphere(mid, center, radius).hit) return true;
  }
  return false;
}

/**
 * Tests OBB against a 3D thick capsule/segment (e.g. active laser beam or swinging arm).
 */
export function testOBBvsSegment2D(
  obb: VehicleOBB,
  p0: Vec3,
  p1: Vec3,
  radius: number
): boolean {
  const vx = p1.x - p0.x;
  const vy = p1.y - p0.y;
  const vz = p1.z - p0.z;
  const lenSq = vx * vx + vy * vy + vz * vz;
  if (lenSq < 1e-5) return testOBBvsSphere(obb, p0, radius).hit;

  const t = Math.max(
    0,
    Math.min(
      1,
      ((obb.cx - p0.x) * vx + (obb.cy - p0.y) * vy + (obb.cz - p0.z) * vz) / lenSq
    )
  );
  const closest: Vec3 = {
    x: p0.x + vx * t,
    y: p0.y + vy * t,
    z: p0.z + vz * t,
  };
  return testOBBvsSphere(obb, closest, radius).hit;
}

/**
 * Tests OBB against a directional airflow / water jet cone aligned along (dirX, dirZ).
 */
export function testOBBvsCone2D(
  obb: VehicleOBB,
  origin: Vec3,
  dirX: number,
  dirZ: number,
  range: number,
  halfAngleRad: number
): { hit: boolean; forwardDist: number; strengthFactor: number } {
  const yDiff = obb.cy - origin.y;
  if (yDiff < -1.2 || yDiff > 3.6) return { hit: false, forwardDist: 0, strengthFactor: 0 };

  const dx = obb.cx - origin.x;
  const dz = obb.cz - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > range + obb.halfZ) return { hit: false, forwardDist: 0, strengthFactor: 0 };

  const along = dx * dirX + dz * dirZ;
  if (along < -0.5) return { hit: false, forwardDist: 0, strengthFactor: 0 };

  if (dist < 1.3) {
    return { hit: true, forwardDist: Math.max(0, along), strengthFactor: 1.0 };
  }
  const cosAng = Math.max(-1, Math.min(1, along / dist));
  const ang = Math.acos(cosAng);
  const coneRadiusMargin = Math.atan2(obb.halfX * 0.9, Math.max(1.2, dist));
  if (ang > halfAngleRad + coneRadiusMargin) {
    return { hit: false, forwardDist: 0, strengthFactor: 0 };
  }
  const factor = Math.max(0.15, 1 - Math.max(0, along) / range);
  return { hit: true, forwardDist: along, strengthFactor: factor };
}

/**
 * Tests against an axis-height-bounded cylinder on XZ plane using accurate OBB bounds.
 */
export function testOBBvsCylinder(
  obb: VehicleOBB,
  center: Vec3,
  radius: number,
  height: number
): { hit: boolean; nx: number; nz: number; penetration: number } {
  if (obb.cy - obb.halfY > center.y + height || obb.cy + obb.halfY < center.y) {
    return { hit: false, nx: 0, nz: 0, penetration: 0 };
  }
  return testOBBvsSphere(
    obb,
    { x: center.x, y: obb.cy, z: center.z },
    radius
  );
}
