import { TRAP_REGISTRY } from '../data/traps.js';
import { samplePointAtProgress } from '../track/geometry.js';
import { TrackDefinition } from '../track/types.js';
import {
  TrapDynamicState,
  TrapId,
  TrapInstance,
  Vec3,
} from '../types/game.js';
import {
  ColliderVolume,
  getVehicleOBBFromState,
  sweptTestOBBvsSphere,
  testOBBvsCone2D,
  testOBBvsCylinder,
  testOBBvsOBB2D,
  testOBBvsSegment2D,
  testOBBvsSphere,
} from './colliders.js';
import { VehicleSimContext, destroyVehicle } from './vehiclePhysics.js';

export interface TrapHitOutcome {
  trapInstanceId: string;
  trapId: TrapId;
  ownerId: string;
  ownerName: string;
  victimId: string;
  hitWord: string;
  position: Vec3;
  destroyed?: boolean;
  lethalComponent?: string;
}

export interface TemporaryOilPatch {
  id: string;
  position: Vec3;
  ownerId: string;
  ttl: number;
}

export function createTrapRuntimeState(trap: TrapInstance): TrapDynamicState {
  return {
    id: trap.id,
    timer: trap.phaseOffset,
    state: 'idle',
    manualCooldown: 0,
    projectileActive: false,
    projectilePos: { ...trap.position },
    tiltAngle: 0,
  };
}

/**
 * Returns exact collider volumes for a trap in its current dynamic state, separating
 * harmless structural bases (`solid_base`) from active `lethal` danger parts and `trigger` zones.
 */
export function getTrapColliders(
  trap: TrapInstance,
  dyn: TrapDynamicState | undefined
): ColliderVolume[] {
  const def = TRAP_REGISTRY[trap.trapId];
  if (!def) return [];
  const t = dyn?.timer ?? trap.phaseOffset;
  const st = dyn?.state ?? 'idle';
  const fwdX = Math.sin(trap.rotationY);
  const fwdZ = Math.cos(trap.rotationY);
  const rightX = Math.cos(trap.rotationY);
  const rightZ = -Math.sin(trap.rotationY);
  const p = trap.position;
  const vols: ColliderVolume[] = [];

  switch (trap.trapId) {
    case 'rotating_hammer': {
      vols.push({
        id: `${trap.id}_base`,
        kind: 'cylinder',
        role: 'solid_base',
        active: true,
        label: 'Center Support Post',
        position: { ...p },
        radius: 0.62,
        height: 2.2,
      });
      const angle = trap.rotationY + t * 2.4;
      vols.push({
        id: `${trap.id}_head`,
        kind: 'sphere',
        role: 'lethal',
        active: true,
        label: 'Rotating Mallet Head',
        position: {
          x: p.x + Math.sin(angle) * 3.2,
          y: p.y + 1.25,
          z: p.z + Math.cos(angle) * 3.2,
        },
        radius: 1.25,
      });
      break;
    }

    case 'spinning_blade': {
      const slide = Math.sin(t * 2.1) * 2.9;
      vols.push({
        id: `${trap.id}_rail`,
        kind: 'box',
        role: 'solid_base',
        active: false,
        label: 'Safe Floor Rail',
        position: { x: p.x, y: p.y + 0.08, z: p.z },
        rotationY: trap.rotationY,
        halfX: 3.3,
        halfY: 0.1,
        halfZ: 0.35,
      });
      vols.push({
        id: `${trap.id}_disc`,
        kind: 'sphere',
        role: 'lethal',
        active: true,
        label: 'Spinning Saw Disc',
        position: {
          x: p.x + rightX * slide,
          y: p.y + 0.9,
          z: p.z + rightZ * slide,
        },
        radius: 1.28,
      });
      break;
    }

    case 'wrecking_ball': {
      for (const side of [-1, 1]) {
        vols.push({
          id: `${trap.id}_post_${side}`,
          kind: 'cylinder',
          role: 'solid_base',
          active: true,
          label: 'Gantry Pillar',
          position: { x: p.x + rightX * side * 4.0, y: p.y, z: p.z + rightZ * side * 4.0 },
          radius: 0.36,
          height: 6.2,
        });
      }
      const swing = Math.sin(t * 2.0) * 3.85;
      const arcLift = Math.abs(Math.sin(t * 2.0)) * 1.45;
      vols.push({
        id: `${trap.id}_ball`,
        kind: 'sphere',
        role: 'lethal',
        active: true,
        label: 'Iron Wrecking Ball',
        position: {
          x: p.x + rightX * swing,
          y: p.y + 1.3 + arcLift,
          z: p.z + rightZ * swing,
        },
        radius: 1.32,
      });
      break;
    }

    case 'pendulum_arm': {
      const swingAng = Math.sin(t * 1.9) * 1.1;
      const armLat = Math.sin(swingAng) * 3.7;
      const arcLift = (1 - Math.cos(swingAng)) * 2.1;
      vols.push({
        id: `${trap.id}_axe`,
        kind: 'sphere',
        role: 'lethal',
        active: true,
        label: 'Pendulum Axe Head',
        position: {
          x: p.x + rightX * armLat,
          y: p.y + 1.1 + arcLift,
          z: p.z + rightZ * armLat,
        },
        radius: 1.35,
      });
      break;
    }

    case 'hydraulic_crusher': {
      for (const [sx, sz] of [
        [-2.1, -2.1],
        [2.1, -2.1],
        [-2.1, 2.1],
        [2.1, 2.1],
      ]) {
        vols.push({
          id: `${trap.id}_col_${sx}_${sz}`,
          kind: 'cylinder',
          role: 'solid_base',
          active: true,
          label: 'Crusher Frame Pillar',
          position: {
            x: p.x + rightX * sx + fwdX * sz,
            y: p.y,
            z: p.z + rightZ * sx + fwdZ * sz,
          },
          radius: 0.25,
          height: 4.8,
        });
      }
      vols.push({
        id: `${trap.id}_press`,
        kind: 'box',
        role: 'lethal',
        active: st === 'active',
        label: 'Hydraulic Smash Head',
        position: { x: p.x, y: p.y + (st === 'active' ? 0.9 : 3.4), z: p.z },
        rotationY: trap.rotationY,
        halfX: 1.95,
        halfY: 0.95,
        halfZ: 1.95,
      });
      break;
    }

    case 'punching_floor':
      vols.push({
        id: `${trap.id}_piston`,
        kind: 'box',
        role: 'lethal',
        active: st === 'active',
        label: 'Floor Crusher Piston',
        position: { x: p.x, y: p.y + (st === 'active' ? 1.1 : 0.1), z: p.z },
        rotationY: trap.rotationY,
        halfX: 2.05,
        halfY: 1.1,
        halfZ: 2.05,
      });
      break;

    case 'laser_barrier': {
      const slide = Math.sin(t * 2.2) * 2.4;
      const cx = p.x + rightX * slide;
      const cz = p.z + rightZ * slide;
      for (const side of [-1, 1]) {
        vols.push({
          id: `${trap.id}_emit_${side}`,
          kind: 'cylinder',
          role: 'solid_base',
          active: true,
          label: 'Laser Emitter Post',
          position: { x: cx + rightX * side * 1.65, y: p.y, z: cz + rightZ * side * 1.65 },
          radius: 0.3,
          height: 2.4,
        });
      }
      vols.push({
        id: `${trap.id}_beam`,
        kind: 'segment',
        role: 'lethal',
        active: st === 'active',
        label: 'Active Laser Beam',
        position: { x: cx - rightX * 1.55, y: p.y + 1.0, z: cz - rightZ * 1.55 },
        p1: { x: cx + rightX * 1.55, y: p.y + 1.0, z: cz + rightZ * 1.55 },
        radius: 0.48,
      });
      break;
    }

    case 'explosive_mine':
      vols.push({
        id: `${trap.id}_fuse`,
        kind: 'sphere',
        role: st === 'active' ? 'lethal' : 'trigger',
        active: st !== 'cooldown',
        label: st === 'active' ? 'Detonation Blast Sphere' : 'Mine Proximity Trigger',
        position: { x: p.x, y: p.y + 0.55, z: p.z },
        radius: st === 'active' ? 3.25 : 2.85,
      });
      break;

    case 'thunder_cloud': {
      const drift = Math.sin(t * 1.6) * 2.8;
      vols.push({
        id: `${trap.id}_bolt`,
        kind: 'cylinder',
        role: 'lethal',
        active: st === 'active',
        label: 'High-Voltage Strike Column',
        position: { x: p.x + rightX * drift, y: p.y, z: p.z + rightZ * drift },
        radius: 2.35,
        height: 4.5,
      });
      break;
    }

    case 'railroad_crossing': {
      for (const side of [-1, 1]) {
        vols.push({
          id: `${trap.id}_gate_${side}`,
          kind: 'cylinder',
          role: 'solid_base',
          active: true,
          label: 'Crossing Gate Signal Post',
          position: { x: p.x + rightX * side * 4.4, y: p.y, z: p.z + rightZ * side * 4.4 },
          radius: 0.35,
          height: 3.0,
        });
      }
      const pos = dyn?.projectilePos ?? p;
      vols.push({
        id: `${trap.id}_train`,
        kind: 'box',
        role: 'lethal',
        active: Boolean(dyn?.projectileActive),
        label: 'Express Locomotive',
        position: { x: pos.x, y: p.y + 1.1, z: pos.z },
        rotationY: trap.rotationY + Math.PI / 2,
        halfX: 1.35,
        halfY: 1.15,
        halfZ: 2.85,
      });
      break;
    }

    case 'rolling_boulder':
    case 'bowling_alley':
    case 'color_ball_cannon': {
      vols.push({
        id: `${trap.id}_mount`,
        kind: 'cylinder',
        role: 'solid_base',
        active: true,
        label: 'Trap Spawner Stand',
        position: { x: p.x + fwdX * 1.6, y: p.y, z: p.z + fwdZ * 1.6 },
        radius: 0.85,
        height: 1.8,
      });
      const proj = dyn?.projectilePos ?? p;
      vols.push({
        id: `${trap.id}_proj`,
        kind: 'sphere',
        role: 'lethal',
        active: Boolean(dyn?.projectileActive),
        label: 'Active Heavy Projectile',
        position: { ...proj },
        radius: trap.trapId === 'color_ball_cannon' ? 1.12 : 1.42,
      });
      break;
    }

    case 'popup_pillars': {
      const phase = t % def.cycleSec;
      const offset = phase < def.cycleSec * 0.5 ? -1.85 : 1.85;
      for (const sub of [-0.65, 0.65]) {
        vols.push({
          id: `${trap.id}_pil_${sub}`,
          kind: 'cylinder',
          role: 'lethal',
          active: true,
          label: 'Spike Pillar',
          position: {
            x: p.x + rightX * (offset + sub),
            y: p.y,
            z: p.z + rightZ * (offset + sub),
          },
          radius: 0.85,
          height: 2.3,
        });
      }
      break;
    }

    case 'collapsing_platform':
    case 'disappearing_tiles':
      vols.push({
        id: `${trap.id}_pit`,
        kind: 'box',
        role: 'lethal',
        active: st === 'cooldown',
        label: trap.trapId === 'collapsing_platform' ? 'Open Magma Pit' : 'Exposed Laser Pit',
        position: { x: p.x, y: p.y + 0.35, z: p.z },
        rotationY: trap.rotationY,
        halfX: def.width * 0.44,
        halfY: 0.9,
        halfZ: def.length * 0.44,
      });
      break;

    case 'moving_drawbridge':
      vols.push({
        id: `${trap.id}_jaws`,
        kind: 'box',
        role: 'lethal',
        active: st === 'active',
        label: 'Razor Jaw Blades',
        position: { x: p.x, y: p.y + 0.9, z: p.z },
        rotationY: trap.rotationY,
        halfX: def.width * 0.46,
        halfY: 1.0,
        halfZ: 2.1,
      });
      break;

    case 'seesaw_road':
      for (const side of [-1, 1]) {
        vols.push({
          id: `${trap.id}_saw_${side}`,
          kind: 'sphere',
          role: 'lethal',
          active: true,
          label: 'Edge Trench Saw',
          position: {
            x: p.x + rightX * side * (def.width * 0.46),
            y: p.y + 0.8,
            z: p.z + rightZ * side * (def.width * 0.46),
          },
          radius: 1.15,
        });
      }
      break;

    case 'domino_chain':
      vols.push({
        id: `${trap.id}_slab`,
        kind: 'box',
        role: 'lethal',
        active: st === 'active',
        label: 'Falling Stone Slabs',
        position: { x: p.x, y: p.y + 1.0, z: p.z },
        rotationY: trap.rotationY,
        halfX: def.width * 0.45,
        halfY: 1.2,
        halfZ: def.length * 0.42,
      });
      break;

    case 'pinball_bumpers':
      for (const [bx, bz] of [
        [-1.85, 0],
        [0, 0.9],
        [1.85, 0],
      ]) {
        vols.push({
          id: `${trap.id}_core_${bx}`,
          kind: 'cylinder',
          role: 'lethal',
          active: true,
          label: 'Tesla Arc Core',
          position: {
            x: p.x + rightX * bx + fwdX * bz,
            y: p.y,
            z: p.z + rightZ * bx + fwdZ * bz,
          },
          radius: 0.95,
          height: 2.2,
        });
      }
      break;

    case 'wind_fan':
    case 'water_cannon':
      vols.push({
        id: `${trap.id}_cone`,
        kind: 'cone',
        role: 'trigger',
        active: true,
        label: trap.trapId === 'wind_fan' ? 'Directional Airflow Cone' : 'Water Jet Stream',
        position: { ...p },
        dirX: fwdX,
        dirZ: fwdZ,
        range: trap.trapId === 'water_cannon' ? 10.5 : 9.5,
        halfAngle: trap.trapId === 'water_cannon' ? 0.38 : 0.46,
      });
      break;

    case 'boxing_glove': {
      const punchReach = st === 'active' ? 2.6 : 0.5;
      vols.push({
        id: `${trap.id}_glove`,
        kind: 'box',
        role: 'trigger',
        active: st === 'active' || st === 'idle',
        label: 'Punching Glove Head',
        position: { x: p.x + fwdX * punchReach, y: p.y + 1.0, z: p.z + fwdZ * punchReach },
        rotationY: trap.rotationY,
        halfX: 1.35,
        halfY: 1.1,
        halfZ: st === 'active' ? 1.8 : 1.4,
      });
      break;
    }

    case 'moving_wall': {
      const slide = Math.sin(t * 1.95) * 3.1;
      vols.push({
        id: `${trap.id}_wall`,
        kind: 'box',
        role: 'trigger',
        active: true,
        label: 'Sliding Bumper Wall',
        position: { x: p.x + rightX * slide, y: p.y + 1.2, z: p.z + rightZ * slide },
        rotationY: trap.rotationY,
        halfX: 2.15,
        halfY: 1.25,
        halfZ: 0.95,
      });
      break;
    }

    case 'giant_vacuum':
      vols.push({
        id: `${trap.id}_vac`,
        kind: 'cone',
        role: 'trigger',
        active: true,
        label: 'Vacuum Suction Cone',
        position: { ...p },
        dirX: fwdX,
        dirZ: fwdZ,
        range: 9.5,
        halfAngle: 0.56,
      });
      break;

    default:
      vols.push({
        id: `${trap.id}_zone`,
        kind: 'cylinder',
        role: 'trigger',
        active: true,
        label: def.name,
        position: { ...p },
        radius: def.dangerRadius,
        height: 2.6,
      });
      break;
  }

  return vols;
}

/**
 * Steps all 40 remastered traps deterministically (exactly 20 deadly traps triggering
 * `destroyVehicle` on active lethal hitbox contact, and 20 unique disruption traps applying
 * directional, traction, spin, or displacement effects).
 */
export function stepTrapsAndResolveHits(params: {
  traps: TrapInstance[];
  trapStates: Map<string, TrapDynamicState>;
  vehicles: VehicleSimContext[];
  track: TrackDefinition;
  dt: number;
  friendlyTrapImmunity: boolean;
  tempOils?: TemporaryOilPatch[];
  jammedTrapIds?: Set<string>;
  elapsedMs?: number;
  respawnPenaltySec?: number;
  unlimitedRespawns?: boolean;
}): TrapHitOutcome[] {
  const {
    traps,
    trapStates,
    vehicles,
    track,
    dt,
    friendlyTrapImmunity,
    tempOils,
    jammedTrapIds,
    elapsedMs = 0,
    respawnPenaltySec = 1.15,
    unlimitedRespawns = false,
  } = params;
  const hits: TrapHitOutcome[] = [];

  // Handle temporary pocket oil drops from power-ups (pure traction loss)
  if (tempOils && tempOils.length > 0) {
    for (let i = tempOils.length - 1; i >= 0; i--) {
      const oil = tempOils[i];
      oil.ttl -= dt;
      if (oil.ttl <= 0) {
        tempOils.splice(i, 1);
        continue;
      }
      for (const v of vehicles) {
        if (
          v.playerId === oil.ownerId ||
          v.state.respawnTimer > 0 ||
          v.state.finished ||
          v.state.eliminated ||
          v.state.lifeState === 'destroyed'
        ) {
          continue;
        }
        const obb = getVehicleOBBFromState(v.state, v.customization.modelId);
        if (testOBBvsCylinder(obb, oil.position, 3.1, 1.5).hit) {
          v.onOil = true;
          v.lastTrapHit = {
            trapId: 'oil_spill',
            trapName: 'Pocket Oil',
            ownerId: oil.ownerId,
            ownerName: 'Racer',
            atMs: elapsedMs,
          };
        }
      }
    }
  }

  for (const trap of traps) {
    const def = TRAP_REGISTRY[trap.trapId];
    if (!def) continue;

    let dyn = trapStates.get(trap.id);
    if (!dyn) {
      dyn = createTrapRuntimeState(trap);
      trapStates.set(trap.id, dyn);
    }

    if (dyn.manualCooldown > 0) {
      dyn.manualCooldown = Math.max(0, dyn.manualCooldown - dt);
    }

    if (jammedTrapIds?.has(trap.id)) {
      dyn.state = 'cooldown';
      continue;
    }

    const fwdX = Math.sin(trap.rotationY);
    const fwdZ = Math.cos(trap.rotationY);
    const rightX = Math.cos(trap.rotationY);
    const rightZ = -Math.sin(trap.rotationY);

    dyn.timer += dt;

    // Update phase state machine for timed & projectile traps
    switch (trap.trapId) {
      case 'hydraulic_crusher': {
        const phase = dyn.timer % def.cycleSec;
        dyn.state = phase < 0.7 ? 'warning' : phase < 1.55 ? 'active' : 'idle';
        break;
      }
      case 'punching_floor': {
        const phase = dyn.timer % def.cycleSec;
        dyn.state = phase < 0.65 ? 'warning' : phase < 1.3 ? 'active' : 'idle';
        break;
      }
      case 'laser_barrier': {
        const phase = dyn.timer % def.cycleSec;
        dyn.state = phase < 0.65 ? 'warning' : phase < 2.2 ? 'active' : 'idle';
        break;
      }
      case 'thunder_cloud': {
        const phase = dyn.timer % def.cycleSec;
        dyn.state = phase < 0.85 ? 'warning' : phase < 1.55 ? 'active' : 'idle';
        break;
      }
      case 'disappearing_tiles': {
        const phase = dyn.timer % def.cycleSec;
        dyn.state = phase < 1.8 ? 'idle' : phase < 2.45 ? 'warning' : 'cooldown';
        break;
      }
      case 'moving_drawbridge': {
        const phase = dyn.timer % def.cycleSec;
        if (phase < 1.8) {
          dyn.state = 'idle';
          dyn.tiltAngle = 0;
        } else if (phase < 2.4) {
          dyn.state = 'warning';
          dyn.tiltAngle = ((phase - 1.8) / 0.6) * 0.25;
        } else if (phase < 3.7) {
          dyn.state = 'active';
          dyn.tiltAngle = 0.72;
        } else {
          dyn.state = 'idle';
          dyn.tiltAngle = Math.max(0, 0.72 * (1 - (phase - 3.7) / 0.5));
        }
        break;
      }
      case 'domino_chain':
        if (dyn.state === 'warning' && dyn.timer >= 0.35) {
          dyn.state = 'active';
          dyn.timer = 0;
        } else if (dyn.state === 'active' && dyn.timer >= 1.1) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 3.0) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      case 'collapsing_platform':
        if (dyn.state === 'warning' && dyn.timer >= 0.45) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 2.4) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      case 'explosive_mine':
        if (dyn.state === 'warning' && dyn.timer >= 0.35) {
          dyn.state = 'active';
          dyn.timer = 0;
        } else if (dyn.state === 'active' && dyn.timer >= 0.35) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 4.2) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      case 'boxing_glove':
        if (dyn.state === 'warning' && dyn.timer >= 0.25) {
          dyn.state = 'active';
          dyn.timer = 0;
        } else if (dyn.state === 'active' && dyn.timer >= 0.35) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 2.0) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      case 'rolling_boulder':
      case 'bowling_alley': {
        const cycle = dyn.timer % def.cycleSec;
        if (cycle < 0.7) {
          dyn.state = 'warning';
          dyn.projectileActive = false;
          dyn.projectilePos = { ...trap.position, y: trap.position.y + 1.4 };
        } else if (cycle < 3.5) {
          dyn.state = 'active';
          dyn.projectileActive = true;
          const travel = (cycle - 0.7) * 11.5;
          const lateralWobble =
            trap.trapId === 'bowling_alley'
              ? Math.sin(cycle * 2.2) * 0.6
              : Math.sin(cycle * 3.0) * 1.0;
          dyn.projectilePos = {
            x: trap.position.x - fwdX * travel + rightX * lateralWobble,
            y: trap.position.y + 1.4,
            z: trap.position.z - fwdZ * travel + rightZ * lateralWobble,
          };
        } else {
          dyn.state = 'cooldown';
          dyn.projectileActive = false;
        }
        break;
      }
      case 'color_ball_cannon': {
        const cycle = dyn.timer % def.cycleSec;
        if (cycle < 0.45) {
          dyn.state = 'warning';
          dyn.projectileActive = false;
          dyn.projectilePos = { ...trap.position, y: trap.position.y + 1.25 };
        } else if (cycle < 1.9) {
          dyn.state = 'active';
          dyn.projectileActive = true;
          const dist = (cycle - 0.45) * 14.0 - 4.0;
          dyn.projectilePos = {
            x: trap.position.x + rightX * dist,
            y: trap.position.y + 1.2 + Math.abs(Math.sin(cycle * 5)) * 0.4,
            z: trap.position.z + rightZ * dist,
          };
        } else {
          dyn.state = 'cooldown';
          dyn.projectileActive = false;
        }
        break;
      }
      case 'railroad_crossing': {
        const cycle = dyn.timer % def.cycleSec;
        if (cycle < 1.0) {
          dyn.state = 'warning';
          dyn.projectileActive = false;
          dyn.projectilePos = { ...trap.position, y: trap.position.y + 1.2 };
        } else if (cycle < 2.6) {
          dyn.state = 'active';
          dyn.projectileActive = true;
          const trainX = ((cycle - 1.0) / 1.6 - 0.5) * 16.0;
          dyn.projectilePos = {
            x: trap.position.x + rightX * trainX,
            y: trap.position.y + 1.2,
            z: trap.position.z + rightZ * trainX,
          };
        } else {
          dyn.state = 'cooldown';
          dyn.projectileActive = false;
        }
        break;
      }
      default:
        dyn.state = 'active';
        break;
    }

    const volumes = getTrapColliders(trap, dyn);

    for (const v of vehicles) {
      if (
        v.state.finished ||
        v.state.respawnTimer > 0 ||
        v.state.eliminated ||
        v.state.lifeState === 'destroyed' ||
        v.state.spawnProtectionTimer > 0
      ) {
        continue;
      }
      if (friendlyTrapImmunity && v.playerId === trap.ownerId) continue;

      const obb = getVehicleOBBFromState(v.state, v.customization.modelId);
      const resistMul = v.state.activePowerUpEffect === 'trap_resist' ? 0.35 : 1.0;
      const giantMul = v.state.activePowerUpEffect === 'giant' ? 0.6 : 1.0;
      const knockScale = resistMul * giantMul;

      // 1. Solid harmless supporting bases gently bounce/separate without destroying or counting as trap hits
      for (const vol of volumes) {
        if (vol.role !== 'solid_base' || !vol.active) continue;
        if (vol.kind === 'cylinder') {
          const hit = testOBBvsCylinder(obb, vol.position, vol.radius ?? 0.4, vol.height ?? 2);
          if (hit.hit && hit.penetration > 0) {
            v.state.position.x += hit.nx * hit.penetration;
            v.state.position.z += hit.nz * hit.penetration;
            const vn = v.state.velocity.x * hit.nx + v.state.velocity.z * hit.nz;
            if (vn < 0) {
              v.state.velocity.x -= hit.nx * vn * 1.25;
              v.state.velocity.z -= hit.nz * vn * 1.25;
            }
          }
        }
      }

      const emitDisruptionHit = (cooldownSec = 1.6, applyShieldCheck = true): boolean => {
        if (v.hitCooldowns[trap.id]) return false;
        if (applyShieldCheck && v.state.activePowerUpEffect === 'shield') {
          v.state.activePowerUpEffect = null;
          v.state.effectTimer = 0;
          v.hitCooldowns[trap.id] = 1.5;
          v.events.push({ type: 'shield_block', trapId: trap.trapId });
          return false;
        }
        v.hitCooldowns[trap.id] = cooldownSec;
        v.state.crashesCount += 1;
        v.lastTrapHit = {
          trapId: trap.trapId,
          trapName: def.name,
          ownerId: trap.ownerId,
          ownerName: trap.ownerName,
          atMs: elapsedMs,
        };
        hits.push({
          trapInstanceId: trap.id,
          trapId: trap.trapId,
          ownerId: trap.ownerId,
          ownerName: trap.ownerName,
          victimId: v.playerId,
          hitWord: def.hitWord,
          position: { ...v.state.position },
          destroyed: false,
        });
        return true;
      };

      // Near-miss bonus for dodging active moving lethal obstacles
      const distToCenter = Math.hypot(v.state.position.x - trap.position.x, v.state.position.z - trap.position.z);
      if (
        def.isMovingObstacle &&
        distToCenter > def.dangerRadius * 0.95 &&
        distToCenter < def.dangerRadius + 2.0 &&
        Math.abs(v.state.position.y - trap.position.y) < 3.5 &&
        v.state.speed > 14 &&
        !v.hitCooldowns[`nm_${trap.id}`]
      ) {
        v.hitCooldowns[`nm_${trap.id}`] = 3.0;
        v.state.nearMissCount += 1;
        v.events.push({ type: 'nearmiss', points: 2 });
      }

      // 2. DEADLY TRAPS (Exact 20): destroy via destroyVehicle on active lethal volume hit!
      if (def.lethality === 'deadly') {
        // State triggers for traps that arm on entry (explosive_mine, collapsing_platform, domino_chain)
        if (trap.trapId === 'explosive_mine' && dyn.state === 'idle') {
          const trig = volumes.find((x) => x.role === 'trigger');
          if (trig && testOBBvsSphere(obb, trig.position, trig.radius ?? 2.85).hit) {
            dyn.state = 'warning';
            dyn.timer = 0;
          }
          continue;
        }
        if (trap.trapId === 'collapsing_platform' && dyn.state === 'idle') {
          if (
            Math.abs(v.state.position.y - trap.position.y) < 1.2 &&
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.45,
              halfZ: def.length * 0.45,
            }).hit
          ) {
            dyn.state = 'warning';
            dyn.timer = 0;
          }
          continue;
        }
        if (trap.trapId === 'domino_chain' && dyn.state === 'idle') {
          if (
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.45,
              halfZ: def.length * 0.45,
            }).hit
          ) {
            dyn.state = 'warning';
            dyn.timer = 0;
          }
          continue;
        }

        // Seesaw tilts smoothly under car before outer edge saws can reach vehicle
        if (trap.trapId === 'seesaw_road' && v.state.isGrounded) {
          const dx = v.state.position.x - trap.position.x;
          const dz = v.state.position.z - trap.position.z;
          if (Math.hypot(dx, dz) < def.dangerRadius && Math.abs(v.state.position.y - trap.position.y) < 1.6) {
            const lat = dx * rightX + dz * rightZ;
            dyn.tiltAngle = Math.max(-0.32, Math.min(0.32, lat * 0.08));
            v.externalForce.x += rightX * Math.sin(dyn.tiltAngle) * 14;
            v.externalForce.z += rightZ * Math.sin(dyn.tiltAngle) * 14;
          }
        }

        let matchedLethal: ColliderVolume | null = null;
        for (const vol of volumes) {
          if (vol.role !== 'lethal' || !vol.active) continue;
          let hit = false;
          if (vol.kind === 'sphere') {
            hit = sweptTestOBBvsSphere(
              v.prevPosition,
              v.state.position,
              obb,
              vol.position,
              vol.radius ?? 1.2
            );
          } else if (vol.kind === 'box') {
            const dyOk = Math.abs(obb.cy - vol.position.y) <= obb.halfY + (vol.halfY ?? 1.0);
            if (dyOk) {
              hit = testOBBvsOBB2D(obb, {
                cx: vol.position.x,
                cz: vol.position.z,
                yaw: vol.rotationY ?? 0,
                halfX: vol.halfX ?? 1.5,
                halfZ: vol.halfZ ?? 1.5,
              }).hit;
            }
          } else if (vol.kind === 'cylinder') {
            hit = testOBBvsCylinder(obb, vol.position, vol.radius ?? 1.2, vol.height ?? 2.2).hit;
          } else if (vol.kind === 'segment' && vol.p1) {
            hit = testOBBvsSegment2D(obb, vol.position, vol.p1, vol.radius ?? 0.45);
          }

          if (hit) {
            matchedLethal = vol;
            break;
          }
        }

        if (matchedLethal) {
          const didDestroy = destroyVehicle(
            v,
            { respawnPenaltySec, unlimitedRespawns, raceElapsedMs: elapsedMs },
            {
              trapId: trap.trapId,
              trapName: def.name,
              trapInstanceId: trap.id,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              lethalComponent: matchedLethal.label ?? def.lethalComponent,
            }
          );
          if (didDestroy) {
            hits.push({
              trapInstanceId: trap.id,
              trapId: trap.trapId,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              victimId: v.playerId,
              hitWord: def.hitWord,
              position: { ...v.state.position },
              destroyed: true,
              lethalComponent: matchedLethal.label ?? def.lethalComponent,
            });
          }
        }
        continue;
      }

      // 3. DISRUPTION TRAPS (Exact 20): NEVER destroy vehicles; accurate forces & unique effects
      switch (trap.trapId) {
        case 'wind_fan':
        case 'water_cannon': {
          const cone = volumes[0];
          const cHit = testOBBvsCone2D(
            obb,
            cone.position,
            cone.dirX ?? fwdX,
            cone.dirZ ?? fwdZ,
            cone.range ?? 9.5,
            cone.halfAngle ?? 0.45
          );
          if (cHit.hit) {
            const pushMag = (trap.trapId === 'water_cannon' ? 28 : 24) * cHit.strengthFactor * knockScale;
            v.externalForce.x += fwdX * pushMag;
            v.externalForce.z += fwdZ * pushMag;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
            if (!v.hitCooldowns[trap.id]) emitDisruptionHit(1.8, false);
          }
          break;
        }

        case 'boxing_glove': {
          const gloveBox = volumes[0];
          const hit = testOBBvsOBB2D(obb, {
            cx: gloveBox.position.x,
            cz: gloveBox.position.z,
            yaw: trap.rotationY,
            halfX: gloveBox.halfX ?? 1.35,
            halfZ: gloveBox.halfZ ?? 1.5,
          });
          if (hit.hit && Math.abs(obb.cy - gloveBox.position.y) < 2.2) {
            if (dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'active' && emitDisruptionHit(1.5)) {
              v.state.velocity.x += fwdX * 22 * knockScale;
              v.state.velocity.z += fwdZ * 22 * knockScale;
              v.state.velocity.y += 5.5 * knockScale;
              v.state.angularVelocity.y += 1.4 * knockScale;
              v.state.stunTimer = 0.28 * resistMul;
            }
          }
          break;
        }

        case 'spring_launcher': {
          // Strict pure vertical launch: preserves horizontal velocity (vx, vz) & yaw cleanly!
          const trig = volumes[0];
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.1 &&
            testOBBvsCylinder(obb, trig.position, def.dangerRadius, 1.5).hit &&
            (v.state.isGrounded || Math.abs(v.state.velocity.y) < 3.0) &&
            emitDisruptionHit(1.2, false)
          ) {
            v.state.velocity.y = Math.max(v.state.velocity.y, 21.5 * Math.max(0.85, knockScale));
            v.state.isGrounded = false;
          }
          break;
        }

        case 'oil_spill':
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.0 &&
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.48,
              halfZ: def.length * 0.48,
            }).hit &&
            v.state.gripBoostTimer <= 0
          ) {
            v.onOil = true;
            if (!v.hitCooldowns[trap.id] && v.state.speed > 10) {
              emitDisruptionHit(2.8, false);
            }
          }
          break;

        case 'ice_generator':
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.0 &&
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.48,
              halfZ: def.length * 0.48,
            }).hit &&
            v.state.gripBoostTimer <= 0
          ) {
            v.onIce = true;
            if (!v.hitCooldowns[trap.id] && v.state.speed > 10) {
              emitDisruptionHit(2.8, false);
            }
          }
          break;

        case 'sticky_slime':
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.0 &&
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.48,
              halfZ: def.length * 0.48,
            }).hit
          ) {
            v.onSlime = true;
            if (!v.hitCooldowns[trap.id] && v.state.speed > 8) {
              emitDisruptionHit(2.4, false);
            }
          }
          break;

        case 'magnetic_pull': {
          const dx = v.state.position.x - trap.position.x;
          const dz = v.state.position.z - trap.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < def.dangerRadius && dist > 1.2 && Math.abs(v.state.position.y - trap.position.y) < 3.0) {
            const pull = (1 - dist / def.dangerRadius) * 24 * knockScale;
            v.externalForce.x -= (dx / dist) * pull;
            v.externalForce.z -= (dz / dist) * pull;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
          }
          break;
        }

        case 'giant_vacuum': {
          const cone = volumes[0];
          const vHit = testOBBvsCone2D(
            obb,
            cone.position,
            cone.dirX ?? fwdX,
            cone.dirZ ?? fwdZ,
            cone.range ?? 9.5,
            cone.halfAngle ?? 0.56
          );
          if (vHit.hit) {
            const dx = v.state.position.x - trap.position.x;
            const dz = v.state.position.z - trap.position.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 1.1) {
              const suction = 26 * vHit.strengthFactor * knockScale;
              v.externalForce.x -= (dx / dist) * suction;
              v.externalForce.z -= (dz / dist) * suction;
              v.lastTrapHit = {
                trapId: trap.trapId,
                trapName: def.name,
                ownerId: trap.ownerId,
                ownerName: trap.ownerName,
                atMs: elapsedMs,
              };
            }
          }
          break;
        }

        case 'mini_tornado': {
          const sway = Math.sin(dyn.timer * 1.7) * 2.4;
          const tx = trap.position.x + rightX * sway;
          const tz = trap.position.z + rightZ * sway;
          const dx = v.state.position.x - tx;
          const dz = v.state.position.z - tz;
          const dist = Math.hypot(dx, dz);
          if (dist < def.dangerRadius && Math.abs(v.state.position.y - trap.position.y) < 3.2) {
            const s = (1 - dist / def.dangerRadius) * knockScale;
            v.state.velocity.y = Math.max(v.state.velocity.y, 7.2 * s);
            v.state.angularVelocity.y += 4.2 * s * dt * 3;
            v.externalForce.x += -dz * 4.5 * s;
            v.externalForce.z += dx * 4.5 * s;
            if (!v.hitCooldowns[trap.id]) emitDisruptionHit(2.0);
          }
          break;
        }

        case 'reverse_controls':
          if (
            testOBBvsCylinder(obb, trap.position, def.dangerRadius, 2.5).hit &&
            v.state.reverseControlTimer <= 0 &&
            !v.hitCooldowns[`rev_${trap.id}`] &&
            emitDisruptionHit(2.0)
          ) {
            v.state.reverseControlTimer = 3.2 * resistMul;
            v.hitCooldowns[`rev_${trap.id}`] = 6.5;
          }
          break;

        case 'rotating_turntable':
        case 'rotating_road':
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.2 &&
            testOBBvsCylinder(obb, trap.position, def.dangerRadius, 1.5).hit &&
            v.state.isGrounded
          ) {
            const dx = v.state.position.x - trap.position.x;
            const dz = v.state.position.z - trap.position.z;
            const spinRate = trap.trapId === 'rotating_turntable' ? 2.4 : 1.6;
            v.state.yaw += spinRate * dt * knockScale;
            v.externalForce.x += -dz * 3.2 * knockScale;
            v.externalForce.z += dx * 3.2 * knockScale;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
          }
          break;

        case 'bouncy_road_trap':
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.0 &&
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.48,
              halfZ: def.length * 0.48,
            }).hit &&
            v.state.isGrounded &&
            !v.hitCooldowns[trap.id]
          ) {
            v.state.velocity.y = Math.max(v.state.velocity.y, 7.2);
            v.state.isGrounded = false;
            emitDisruptionHit(0.75, false);
          }
          break;

        case 'moving_wall': {
          const wallBox = volumes[0];
          if (Math.abs(obb.cy - wallBox.position.y) <= obb.halfY + (wallBox.halfY ?? 1.2)) {
            const sat = testOBBvsOBB2D(obb, {
              cx: wallBox.position.x,
              cz: wallBox.position.z,
              yaw: trap.rotationY,
              halfX: wallBox.halfX ?? 2.15,
              halfZ: wallBox.halfZ ?? 0.95,
            });
            if (sat.hit && sat.overlap > 0) {
              v.state.position.x -= sat.nx * sat.overlap;
              v.state.position.z -= sat.nz * sat.overlap;
              const vn = v.state.velocity.x * sat.nx + v.state.velocity.z * sat.nz;
              if (vn > 0) {
                v.state.velocity.x -= sat.nx * vn * 1.4;
                v.state.velocity.z -= sat.nz * vn * 1.4;
              }
              if (!v.hitCooldowns[trap.id]) emitDisruptionHit(1.2);
            }
          }
          break;
        }

        case 'reverse_conveyor':
          if (
            Math.abs(v.state.position.y - trap.position.y) <= 1.0 &&
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.48,
              halfZ: def.length * 0.48,
            }).hit
          ) {
            v.onConveyor = true;
            v.conveyorForce.x = -fwdX * 32 * knockScale;
            v.conveyorForce.z = -fwdZ * 32 * knockScale;
          }
          break;

        case 'anti_gravity':
          if (testOBBvsCylinder(obb, trap.position, def.dangerRadius, 3.5).hit) {
            v.onAntiGrav = true;
            v.externalForce.y += 5.8;
          }
          break;

        case 'teleport_portal':
          if (
            testOBBvsOBB2D(obb, {
              cx: trap.position.x,
              cz: trap.position.z,
              yaw: trap.rotationY,
              halfX: def.width * 0.48,
              halfZ: 1.2,
            }).hit &&
            v.teleportImmunityTimer <= 0 &&
            emitDisruptionHit(2.0)
          ) {
            const minCpProg =
              v.state.checkpointIndex > 0
                ? track.checkpoints[v.state.checkpointIndex - 1]?.progress ?? 0
                : 0.03;
            const targetProg = Math.max(minCpProg + 0.02, trap.trackProgress - 0.14);
            const dest = samplePointAtProgress(track, targetProg);
            v.state.position = {
              x: dest.position.x,
              y: dest.position.y + 0.9,
              z: dest.position.z,
            };
            v.state.yaw = dest.yaw;
            v.state.velocity = {
              x: Math.sin(dest.yaw) * 10,
              y: 0,
              z: Math.cos(dest.yaw) * 10,
            };
            v.teleportImmunityTimer = 4.5;
          }
          break;

        case 'giant_bubble':
          if (
            testOBBvsCylinder(obb, trap.position, def.dangerRadius, 2.8).hit &&
            emitDisruptionHit(2.2)
          ) {
            v.state.bubbleTimer = 1.65 * resistMul;
            v.state.velocity.y = 6.8;
            v.state.isGrounded = false;
          }
          break;

        case 'foam_blaster':
          if (
            testOBBvsCylinder(obb, trap.position, def.dangerRadius, 2.5).hit &&
            emitDisruptionHit(2.5)
          ) {
            v.state.foamTimer = 2.6 * resistMul;
          }
          break;
      }
    }
  }

  return hits;
}

export function triggerTrapManually(
  trap: TrapInstance,
  dyn: TrapDynamicState
): boolean {
  const def = TRAP_REGISTRY[trap.trapId];
  if (!def || !def.supportsManualTrigger) return false;
  if (dyn.manualCooldown > 0) return false;

  dyn.manualCooldown = def.manualCooldownSec;
  switch (trap.trapId) {
    case 'hydraulic_crusher':
      dyn.timer = 0.72;
      dyn.state = 'active';
      break;
    case 'punching_floor':
      dyn.timer = 0.66;
      dyn.state = 'active';
      break;
    case 'thunder_cloud':
      dyn.timer = 0.86;
      dyn.state = 'active';
      break;
    case 'rolling_boulder':
    case 'color_ball_cannon':
    case 'bowling_alley':
    case 'railroad_crossing':
      dyn.timer = 1.02;
      dyn.state = 'active';
      dyn.projectileActive = true;
      break;
    case 'boxing_glove':
    case 'explosive_mine':
    case 'domino_chain':
      dyn.state = 'warning';
      dyn.timer = 0.1;
      break;
    case 'water_cannon':
      dyn.timer = 0.2;
      dyn.state = 'active';
      break;
    default:
      return false;
  }
  return true;
}
