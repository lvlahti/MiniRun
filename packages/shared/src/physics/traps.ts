import { TRAP_REGISTRY } from '../data/traps.js';
import { samplePointAtProgress } from '../track/geometry.js';
import { TrackDefinition } from '../track/types.js';
import {
  TrapDynamicState,
  TrapId,
  TrapInstance,
  Vec3,
} from '../types/game.js';
import { VehicleSimContext } from './vehiclePhysics.js';

export interface TrapHitOutcome {
  trapInstanceId: string;
  trapId: TrapId;
  ownerId: string;
  ownerName: string;
  victimId: string;
  hitWord: string;
  position: Vec3;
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
 * Steps all 40 trap types deterministically and resolves physical collisions/effects
 * against active vehicles. Respects spawn protection & Trap Jammer Zones, and records
 * causal hit history for death/fall attribution.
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
  } = params;
  const hits: TrapHitOutcome[] = [];

  // Handle temporary pocket oil drops from power-ups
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
          v.state.eliminated
        ) {
          continue;
        }
        const d = Math.hypot(v.state.position.x - oil.position.x, v.state.position.z - oil.position.z);
        if (d < 3.4 && Math.abs(v.state.position.y - oil.position.y) < 2.2) {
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

    let hazardPos: Vec3 = { ...trap.position };
    let hazardActive = true;

    switch (trap.trapId) {
      case 'rotating_hammer': {
        const angle = dyn.timer * 2.4;
        const reach = 3.2;
        hazardPos = {
          x: trap.position.x + Math.sin(angle) * reach,
          y: trap.position.y + 1.2,
          z: trap.position.z + Math.cos(angle) * reach,
        };
        dyn.state = 'active';
        break;
      }
      case 'spinning_blade': {
        const slide = Math.sin(dyn.timer * 2.1) * 3.0;
        hazardPos = {
          x: trap.position.x + rightX * slide,
          y: trap.position.y + 0.9,
          z: trap.position.z + rightZ * slide,
        };
        dyn.state = 'active';
        break;
      }
      case 'wrecking_ball': {
        const swing = Math.sin(dyn.timer * 2.0) * 4.0;
        const arcLift = Math.abs(Math.sin(dyn.timer * 2.0)) * 1.4;
        hazardPos = {
          x: trap.position.x + rightX * swing,
          y: trap.position.y + 1.2 + arcLift,
          z: trap.position.z + rightZ * swing,
        };
        dyn.state = 'active';
        break;
      }
      case 'pendulum_arm': {
        const swingAng = Math.sin(dyn.timer * 1.9) * 1.15;
        const armLat = Math.sin(swingAng) * 3.6;
        hazardPos = {
          x: trap.position.x + rightX * armLat,
          y: trap.position.y + 1.1,
          z: trap.position.z + rightZ * armLat,
        };
        dyn.state = 'active';
        break;
      }
      case 'hydraulic_crusher': {
        const phase = dyn.timer % def.cycleSec;
        if (phase < 0.7) {
          dyn.state = 'warning';
          hazardActive = false;
        } else if (phase < 1.55) {
          dyn.state = 'active';
          hazardActive = true;
        } else {
          dyn.state = 'idle';
          hazardActive = false;
        }
        break;
      }
      case 'punching_floor': {
        const phase = dyn.timer % def.cycleSec;
        if (phase < 0.65) {
          dyn.state = 'warning';
          hazardActive = false;
        } else if (phase < 1.25) {
          dyn.state = 'active';
          hazardActive = true;
        } else {
          dyn.state = 'idle';
          hazardActive = false;
        }
        break;
      }
      case 'laser_barrier': {
        const phase = dyn.timer % def.cycleSec;
        const slide = Math.sin(dyn.timer * 2.2) * 2.8;
        hazardPos = {
          x: trap.position.x + rightX * slide,
          y: trap.position.y + 1.2,
          z: trap.position.z + rightZ * slide,
        };
        if (phase < 0.5) {
          dyn.state = 'warning';
          hazardActive = false;
        } else if (phase < 2.2) {
          dyn.state = 'active';
          hazardActive = true;
        } else {
          dyn.state = 'idle';
          hazardActive = false;
        }
        break;
      }
      case 'moving_wall': {
        const slide = Math.sin(dyn.timer * 1.95) * 3.1;
        hazardPos = {
          x: trap.position.x + rightX * slide,
          y: trap.position.y + 1.4,
          z: trap.position.z + rightZ * slide,
        };
        dyn.state = 'active';
        break;
      }
      case 'thunder_cloud': {
        const drift = Math.sin(dyn.timer * 1.6) * 3.0;
        hazardPos = {
          x: trap.position.x + rightX * drift,
          y: trap.position.y + 0.8,
          z: trap.position.z + rightZ * drift,
        };
        const phase = dyn.timer % def.cycleSec;
        if (phase < 0.8) {
          dyn.state = 'warning';
          hazardActive = false;
        } else if (phase < 1.6) {
          dyn.state = 'active';
          hazardActive = true;
        } else {
          dyn.state = 'idle';
          hazardActive = false;
        }
        break;
      }
      case 'popup_pillars': {
        const phase = dyn.timer % def.cycleSec;
        const idxOffset = phase < def.cycleSec * 0.5 ? -1.8 : 1.8;
        hazardPos = {
          x: trap.position.x + rightX * idxOffset,
          y: trap.position.y + 1.0,
          z: trap.position.z + rightZ * idxOffset,
        };
        dyn.state = 'active';
        break;
      }
      case 'disappearing_tiles': {
        const phase = dyn.timer % def.cycleSec;
        if (phase < 1.8) {
          dyn.state = 'idle';
          hazardActive = false;
        } else if (phase < 2.45) {
          dyn.state = 'warning';
          hazardActive = false;
        } else {
          dyn.state = 'cooldown';
          hazardActive = true;
        }
        break;
      }
      case 'moving_drawbridge': {
        const phase = dyn.timer % def.cycleSec;
        if (phase < 1.8) {
          dyn.state = 'idle';
          dyn.tiltAngle = 0;
          hazardActive = false;
        } else if (phase < 2.4) {
          dyn.state = 'warning';
          dyn.tiltAngle = ((phase - 1.8) / 0.6) * 0.25;
          hazardActive = false;
        } else if (phase < 3.7) {
          dyn.state = 'active';
          dyn.tiltAngle = 0.72;
          hazardActive = true;
        } else {
          dyn.state = 'idle';
          dyn.tiltAngle = Math.max(0, 0.72 * (1 - (phase - 3.7) / 0.5));
          hazardActive = false;
        }
        break;
      }
      case 'domino_chain': {
        if (dyn.state === 'warning' && dyn.timer >= 0.35) {
          dyn.state = 'active';
          dyn.timer = 0;
        } else if (dyn.state === 'active' && dyn.timer >= 1.1) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 3.2) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      }
      case 'collapsing_platform': {
        if (dyn.state === 'warning' && dyn.timer >= 0.45) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 2.6) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      }
      case 'explosive_mine': {
        if (dyn.state === 'warning' && dyn.timer >= 0.35) {
          dyn.state = 'active';
          dyn.timer = 0;
        } else if (dyn.state === 'active' && dyn.timer >= 0.25) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 4.5) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      }
      case 'boxing_glove': {
        if (dyn.state === 'warning' && dyn.timer >= 0.25) {
          dyn.state = 'active';
          dyn.timer = 0;
        } else if (dyn.state === 'active' && dyn.timer >= 0.35) {
          dyn.state = 'cooldown';
          dyn.timer = 0;
        } else if (dyn.state === 'cooldown' && dyn.timer >= 2.2) {
          dyn.state = 'idle';
          dyn.timer = 0;
        }
        break;
      }
      case 'rolling_boulder':
      case 'bowling_alley': {
        const cycle = dyn.timer % def.cycleSec;
        if (cycle < 0.7) {
          dyn.state = 'warning';
          dyn.projectileActive = false;
          dyn.projectilePos = { ...trap.position, y: trap.position.y + 1.5 };
        } else if (cycle < 3.5) {
          dyn.state = 'active';
          dyn.projectileActive = true;
          const travel = (cycle - 0.7) * 11.5;
          const lateralWobble = trap.trapId === 'bowling_alley' ? Math.sin(cycle * 2.2) * 0.7 : Math.sin(cycle * 3.0) * 1.1;
          dyn.projectilePos = {
            x: trap.position.x - fwdX * travel + rightX * lateralWobble,
            y: trap.position.y + 1.4,
            z: trap.position.z - fwdZ * travel + rightZ * lateralWobble,
          };
          hazardPos = { ...dyn.projectilePos };
        } else {
          dyn.state = 'cooldown';
          dyn.projectileActive = false;
        }
        hazardActive = !!dyn.projectileActive;
        break;
      }
      case 'color_ball_cannon': {
        const cycle = dyn.timer % def.cycleSec;
        if (cycle < 0.45) {
          dyn.state = 'warning';
          dyn.projectileActive = false;
          dyn.projectilePos = { ...trap.position, y: trap.position.y + 1.4 };
        } else if (cycle < 1.9) {
          dyn.state = 'active';
          dyn.projectileActive = true;
          const dist = (cycle - 0.45) * 14.0 - 4.0;
          dyn.projectilePos = {
            x: trap.position.x + rightX * dist,
            y: trap.position.y + 1.3 + Math.abs(Math.sin(cycle * 5)) * 0.5,
            z: trap.position.z + rightZ * dist,
          };
          hazardPos = { ...dyn.projectilePos };
        } else {
          dyn.state = 'cooldown';
          dyn.projectileActive = false;
        }
        hazardActive = !!dyn.projectileActive;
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
          hazardPos = { ...dyn.projectilePos };
        } else {
          dyn.state = 'cooldown';
          dyn.projectileActive = false;
        }
        hazardActive = !!dyn.projectileActive;
        break;
      }
      case 'mini_tornado': {
        const sway = Math.sin(dyn.timer * 1.7) * 2.6;
        hazardPos = {
          x: trap.position.x + rightX * sway,
          y: trap.position.y + 1.2,
          z: trap.position.z + rightZ * sway,
        };
        dyn.state = 'active';
        break;
      }
      default:
        dyn.state = 'active';
        break;
    }

    // Check every active vehicle against this trap
    for (const v of vehicles) {
      if (v.state.finished || v.state.respawnTimer > 0 || v.state.eliminated) continue;
      if (v.state.spawnProtectionTimer > 0) continue;
      if (friendlyTrapImmunity && v.playerId === trap.ownerId) continue;

      const dx = v.state.position.x - hazardPos.x;
      const dy = v.state.position.y - trap.position.y;
      const dz = v.state.position.z - hazardPos.z;
      if (dy < -1.0 || dy > 3.6) continue;

      const distXZ = Math.hypot(dx, dz);

      // Floor traps can be cleanly hopped over with Space!
      const isFloorTrap =
        trap.trapId === 'oil_spill' ||
        trap.trapId === 'ice_generator' ||
        trap.trapId === 'sticky_slime' ||
        trap.trapId === 'reverse_conveyor' ||
        trap.trapId === 'rotating_road' ||
        trap.trapId === 'rotating_turntable' ||
        trap.trapId === 'collapsing_platform' ||
        trap.trapId === 'disappearing_tiles' ||
        trap.trapId === 'seesaw_road' ||
        trap.trapId === 'bouncy_road_trap' ||
        trap.trapId === 'spring_launcher';
      const isLowHazard =
        trap.trapId === 'spinning_blade' ||
        trap.trapId === 'explosive_mine' ||
        trap.trapId === 'punching_floor';
      if (isFloorTrap && dy > 0.85) continue;
      if (isLowHazard && dy > 1.35) continue;

      const resistMul = v.state.activePowerUpEffect === 'trap_resist' ? 0.3 : 1.0;
      const giantMul = v.state.activePowerUpEffect === 'giant' ? 0.55 : 1.0;
      const knockScale = resistMul * giantMul;

      const recordHit = (applyShieldCheck = true): boolean => {
        if (v.hitCooldowns[trap.id]) return false;
        if (applyShieldCheck && v.state.activePowerUpEffect === 'shield') {
          v.state.activePowerUpEffect = null;
          v.state.effectTimer = 0;
          v.hitCooldowns[trap.id] = 1.5;
          return false;
        }
        v.hitCooldowns[trap.id] = 1.8;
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
        });
        return true;
      };

      // Near-miss bonus check for dodging moving hazards cleanly
      if (
        def.isMovingObstacle &&
        hazardActive &&
        distXZ > def.dangerRadius * 0.95 &&
        distXZ < def.dangerRadius + 1.8 &&
        v.state.speed > 14 &&
        !v.hitCooldowns[`nm_${trap.id}`]
      ) {
        v.hitCooldowns[`nm_${trap.id}`] = 3.0;
        v.state.nearMissCount += 1;
        v.state.nitro = Math.min(100, v.state.nitro + 8);
        v.events.push({ type: 'nearmiss', points: 2 });
      }

      switch (trap.trapId) {
        case 'rotating_hammer':
        case 'wrecking_ball':
        case 'pendulum_arm': {
          const hitR = trap.trapId === 'pendulum_arm' ? 2.5 : trap.trapId === 'wrecking_ball' ? 2.1 : 2.0;
          if (distXZ < hitR && recordHit()) {
            const nx = distXZ > 0.1 ? dx / distXZ : rightX;
            const nz = distXZ > 0.1 ? dz / distXZ : rightZ;
            v.state.velocity.x += nx * 24 * knockScale;
            v.state.velocity.z += nz * 24 * knockScale;
            v.state.velocity.y += 9 * knockScale;
            v.state.angularVelocity.y += (dx * nz - dz * nx) * 1.4 * knockScale;
            v.state.stunTimer = 0.35 * resistMul;
          }
          break;
        }

        case 'spinning_blade':
        case 'moving_wall':
        case 'popup_pillars': {
          const hitR = trap.trapId === 'popup_pillars' ? 1.85 : 1.9;
          if (distXZ < hitR && recordHit()) {
            const nx = distXZ > 0.1 ? dx / distXZ : -fwdX;
            const nz = distXZ > 0.1 ? dz / distXZ : -fwdZ;
            v.state.velocity.x = nx * 18 * knockScale;
            v.state.velocity.z = nz * 18 * knockScale;
            v.state.velocity.y += 5.5 * knockScale;
            v.state.stunTimer = 0.3 * resistMul;
          }
          break;
        }

        case 'hydraulic_crusher':
          if (hazardActive && distXZ < 2.9 && recordHit()) {
            v.state.squashTimer = 1.4 * resistMul;
            v.state.stunTimer = 0.55 * resistMul;
            v.state.velocity.x *= 0.2;
            v.state.velocity.z *= 0.2;
          }
          break;

        case 'laser_barrier':
          if (hazardActive && distXZ < 2.3 && recordHit()) {
            v.state.stunTimer = 0.65 * resistMul;
            v.state.velocity.x -= fwdX * 14 * knockScale;
            v.state.velocity.z -= fwdZ * 14 * knockScale;
          }
          break;

        case 'wind_fan':
        case 'water_cannon':
          if (distXZ < def.dangerRadius) {
            const forceScale = trap.trapId === 'water_cannon' ? 34 : 28;
            const strength = (1 - distXZ / def.dangerRadius) * forceScale * knockScale;
            v.externalForce.x += fwdX * strength;
            v.externalForce.z += fwdZ * strength;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
            if (trap.trapId === 'water_cannon' && distXZ < 3.6 && !v.hitCooldowns[trap.id]) {
              recordHit(false);
            }
          }
          break;

        case 'spring_launcher':
          if (distXZ < def.dangerRadius && v.state.isGrounded && recordHit(false)) {
            v.state.velocity.y = 21.5 * knockScale + 5;
            v.state.velocity.x += fwdX * 9;
            v.state.velocity.z += fwdZ * 9;
            v.state.isGrounded = false;
          }
          break;

        case 'collapsing_platform':
        case 'disappearing_tiles':
          if (distXZ < def.dangerRadius) {
            if (trap.trapId === 'collapsing_platform' && dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'cooldown') {
              v.state.isGrounded = false;
              v.state.position.y -= 1.2;
              v.state.velocity.y = Math.min(v.state.velocity.y, -12);
              recordHit(false);
            }
          }
          break;

        case 'oil_spill':
          if (distXZ < def.dangerRadius && v.state.gripBoostTimer <= 0) {
            v.onOil = true;
            if (!v.hitCooldowns[trap.id] && v.state.speed > 12) {
              v.hitCooldowns[trap.id] = 3.0;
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
              });
            }
          }
          break;

        case 'ice_generator':
          if (distXZ < def.dangerRadius && v.state.gripBoostTimer <= 0) {
            v.onIce = true;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
          }
          break;

        case 'sticky_slime':
          if (distXZ < def.dangerRadius) {
            v.onSlime = true;
            if (!v.hitCooldowns[trap.id] && v.state.speed > 10) {
              recordHit(false);
            }
          }
          break;

        case 'rolling_boulder':
        case 'color_ball_cannon':
        case 'railroad_crossing':
        case 'bowling_alley':
          if (hazardActive && distXZ < (trap.trapId === 'railroad_crossing' ? 3.2 : 2.6) && recordHit()) {
            const nx = distXZ > 0.1 ? dx / distXZ : rightX;
            const nz = distXZ > 0.1 ? dz / distXZ : rightZ;
            const push = trap.trapId === 'railroad_crossing' ? 28 : 24;
            v.state.velocity.x += nx * push * knockScale;
            v.state.velocity.z += nz * push * knockScale;
            v.state.velocity.y += 8.5 * knockScale;
            v.state.angularVelocity.y += 2.2 * knockScale;
            v.state.stunTimer = 0.4 * resistMul;
          }
          break;

        case 'boxing_glove':
        case 'punching_floor':
          if (distXZ < def.dangerRadius) {
            if (dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'active' && recordHit()) {
              if (trap.trapId === 'punching_floor') {
                v.state.velocity.y += 17 * knockScale;
                v.state.isGrounded = false;
              } else {
                v.state.velocity.x += fwdX * 26 * knockScale;
                v.state.velocity.z += fwdZ * 26 * knockScale;
                v.state.velocity.y += 7 * knockScale;
              }
              v.state.angularVelocity.y += (Math.random() > 0.5 ? 2.4 : -2.4) * knockScale;
              v.state.stunTimer = 0.3 * resistMul;
            }
          }
          break;

        case 'magnetic_pull':
        case 'giant_vacuum':
          if (distXZ < def.dangerRadius && distXZ > 1.2) {
            const pullStrength = trap.trapId === 'giant_vacuum' ? 36 : 32;
            const pull = (1 - distXZ / def.dangerRadius) * pullStrength * knockScale;
            v.externalForce.x -= (dx / distXZ) * pull;
            v.externalForce.z -= (dz / distXZ) * pull;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
          }
          break;

        case 'rotating_road':
        case 'rotating_turntable':
          if (distXZ < def.dangerRadius && v.state.isGrounded) {
            const spinRate = trap.trapId === 'rotating_turntable' ? 2.6 : 1.65;
            v.state.yaw += spinRate * dt * knockScale;
            v.externalForce.x += -dz * 3.5 * knockScale;
            v.externalForce.z += dx * 3.5 * knockScale;
            v.lastTrapHit = {
              trapId: trap.trapId,
              trapName: def.name,
              ownerId: trap.ownerId,
              ownerName: trap.ownerName,
              atMs: elapsedMs,
            };
          }
          break;

        case 'reverse_conveyor':
          if (distXZ < def.dangerRadius) {
            v.onConveyor = true;
            v.conveyorForce.x = -fwdX * 36 * knockScale;
            v.conveyorForce.z = -fwdZ * 36 * knockScale;
          }
          break;

        case 'anti_gravity':
          if (distXZ < def.dangerRadius) {
            v.onAntiGrav = true;
            v.externalForce.y += 6.5;
          }
          break;

        case 'explosive_mine':
          if (distXZ < def.dangerRadius) {
            if (dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'active' && recordHit()) {
              const nx = distXZ > 0.1 ? dx / distXZ : 0;
              const nz = distXZ > 0.1 ? dz / distXZ : 0;
              v.state.velocity.x += nx * 20 * knockScale;
              v.state.velocity.z += nz * 20 * knockScale;
              v.state.velocity.y += 19 * knockScale;
              v.state.angularVelocity.y += 3.2 * knockScale;
              v.state.isGrounded = false;
              v.state.stunTimer = 0.45 * resistMul;
            }
          }
          break;

        case 'teleport_portal':
          if (distXZ < def.dangerRadius && v.teleportImmunityTimer <= 0 && recordHit()) {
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

        case 'seesaw_road':
          if (distXZ < def.dangerRadius && v.state.isGrounded) {
            const along = dx * fwdX + dz * fwdZ;
            dyn.tiltAngle = Math.max(-0.35, Math.min(0.35, along * 0.09));
            v.state.pitch += dyn.tiltAngle * 1.4 * dt;
            v.externalForce.x -= fwdX * Math.sin(dyn.tiltAngle) * 24;
            v.externalForce.z -= fwdZ * Math.sin(dyn.tiltAngle) * 24;
          }
          break;

        case 'giant_bubble':
          if (distXZ < def.dangerRadius && !v.hitCooldowns[trap.id] && recordHit()) {
            v.state.bubbleTimer = 1.8 * resistMul;
            v.state.velocity.y = 7.5;
            v.state.isGrounded = false;
          }
          break;

        case 'reverse_controls':
          // Never stack repeatedly
          if (
            distXZ < def.dangerRadius &&
            v.state.reverseControlTimer <= 0 &&
            !v.hitCooldowns[`rev_${trap.id}`] &&
            recordHit()
          ) {
            v.state.reverseControlTimer = 3.2 * resistMul;
            v.hitCooldowns[`rev_${trap.id}`] = 6.5;
          }
          break;

        case 'thunder_cloud':
          if (hazardActive && distXZ < def.dangerRadius && recordHit()) {
            v.state.velocity.x *= 0.45;
            v.state.velocity.z *= 0.45;
            v.state.nitro = Math.max(0, v.state.nitro - 20);
            v.state.stunTimer = 0.35 * resistMul;
          }
          break;

        case 'domino_chain':
          if (distXZ < def.dangerRadius) {
            if (dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'active' && recordHit()) {
              v.state.velocity.x += rightX * 16 * knockScale;
              v.state.velocity.z += rightZ * 16 * knockScale;
              v.state.velocity.y += 4.5 * knockScale;
            }
          }
          break;

        case 'pinball_bumpers':
          if (distXZ < def.dangerRadius && recordHit()) {
            const nx = distXZ > 0.1 ? dx / distXZ : rightX;
            const nz = distXZ > 0.1 ? dz / distXZ : rightZ;
            v.state.velocity.x += nx * 21 * knockScale;
            v.state.velocity.z += nz * 21 * knockScale;
            v.state.velocity.y += 4.5 * knockScale;
          }
          break;

        case 'mini_tornado':
          if (distXZ < def.dangerRadius) {
            const strength = (1 - distXZ / def.dangerRadius) * knockScale;
            v.state.velocity.y = Math.max(v.state.velocity.y, 8.0 * strength);
            v.state.angularVelocity.y += 5.5 * strength * dt * 4;
            v.externalForce.x += -dz * 5.0 * strength;
            v.externalForce.z += dx * 5.0 * strength;
            if (!v.hitCooldowns[trap.id]) recordHit();
          }
          break;

        case 'bouncy_road_trap':
          if (distXZ < def.dangerRadius && v.state.isGrounded && !v.hitCooldowns[trap.id]) {
            v.state.velocity.y = Math.max(v.state.velocity.y, 7.2);
            v.state.isGrounded = false;
            v.hitCooldowns[trap.id] = 0.65;
          }
          break;

        case 'foam_blaster':
          if (distXZ < def.dangerRadius && !v.hitCooldowns[trap.id] && recordHit()) {
            v.state.foamTimer = 2.8 * resistMul;
          }
          break;

        case 'moving_drawbridge':
          if (hazardActive && distXZ < def.dangerRadius) {
            v.state.isGrounded = false;
            v.state.velocity.y = Math.max(v.state.velocity.y, 6.5);
            if (!v.hitCooldowns[trap.id]) recordHit(false);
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
      dyn.timer = 0.82;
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
