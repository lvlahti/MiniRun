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
  };
}

/**
 * Steps all 20 trap types deterministically and resolves collisions/effects
 * against active vehicles. Returns trap hit events for scoring & visual popups.
 */
export function stepTrapsAndResolveHits(params: {
  traps: TrapInstance[];
  trapStates: Map<string, TrapDynamicState>;
  vehicles: VehicleSimContext[];
  track: TrackDefinition;
  dt: number;
  friendlyTrapImmunity: boolean;
  tempOils?: TemporaryOilPatch[];
}): TrapHitOutcome[] {
  const { traps, trapStates, vehicles, track, dt, friendlyTrapImmunity, tempOils } = params;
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
        if (v.playerId === oil.ownerId || v.state.respawnTimer > 0 || v.state.finished) continue;
        const d = Math.hypot(v.state.position.x - oil.position.x, v.state.position.z - oil.position.z);
        if (d < 3.4 && Math.abs(v.state.position.y - oil.position.y) < 2.2) {
          v.onOil = true;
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

    const fwdX = Math.sin(trap.rotationY);
    const fwdZ = Math.cos(trap.rotationY);
    const rightX = Math.cos(trap.rotationY);
    const rightZ = -Math.sin(trap.rotationY);

    // Advance trap state machine
    dyn.timer += dt;

    // Precompute dynamic obstacle world position where applicable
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
      case 'collapsing_platform': {
        // State machine: idle -> warning (0.45s) -> cooldown/collapsed (2.5s) -> idle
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
      case 'rolling_boulder': {
        const cycle = dyn.timer % def.cycleSec;
        if (cycle < 0.7) {
          dyn.state = 'warning';
          dyn.projectileActive = false;
          dyn.projectilePos = { ...trap.position, y: trap.position.y + 1.5 };
        } else if (cycle < 3.5) {
          dyn.state = 'active';
          dyn.projectileActive = true;
          const travel = (cycle - 0.7) * 11.5;
          const lateralWobble = Math.sin(cycle * 3.0) * 1.1;
          dyn.projectilePos = {
            x: trap.position.x - fwdX * travel + rightX * lateralWobble,
            y: trap.position.y + 1.5,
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
      default:
        dyn.state = 'active';
        break;
    }

    // Check every vehicle against this trap
    for (const v of vehicles) {
      if (v.state.finished || v.state.respawnTimer > 0) continue;
      if (friendlyTrapImmunity && v.playerId === trap.ownerId) continue;

      const dx = v.state.position.x - hazardPos.x;
      const dy = v.state.position.y - trap.position.y;
      const dz = v.state.position.z - hazardPos.z;
      if (dy < -1.0 || dy > 3.6) continue;

      const distXZ = Math.hypot(dx, dz);
      // Height-aware clearance for jumping: floor traps can be hopped over cleanly!
      const isFloorTrap =
        trap.trapId === 'oil_spill' ||
        trap.trapId === 'ice_generator' ||
        trap.trapId === 'reverse_conveyor' ||
        trap.trapId === 'rotating_road' ||
        trap.trapId === 'collapsing_platform' ||
        trap.trapId === 'spring_launcher';
      const isLowHazard =
        trap.trapId === 'spinning_blade' || trap.trapId === 'explosive_mine';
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

      // Near-miss check for dodging close to dangerous moving traps
      if (
        def.isMovingObstacle &&
        hazardActive &&
        distXZ > def.dangerRadius * 0.95 &&
        distXZ < def.dangerRadius + 1.8 &&
        v.state.speed > 16 &&
        !v.hitCooldowns[`nm_${trap.id}`]
      ) {
        v.hitCooldowns[`nm_${trap.id}`] = 3.0;
        v.state.nearMissCount += 1;
        v.state.nitro = Math.min(100, v.state.nitro + 8);
        v.events.push({ type: 'nearmiss', points: 2 });
      }

      switch (trap.trapId) {
        case 'rotating_hammer':
        case 'wrecking_ball': {
          const hitR = trap.trapId === 'wrecking_ball' ? 2.1 : 2.0;
          if (distXZ < hitR && recordHit()) {
            const nx = distXZ > 0.1 ? dx / distXZ : rightX;
            const nz = distXZ > 0.1 ? dz / distXZ : rightZ;
            v.state.velocity.x += nx * 24 * knockScale;
            v.state.velocity.z += nz * 24 * knockScale;
            v.state.velocity.y += 9 * knockScale;
            v.state.stunTimer = 0.35 * resistMul;
          }
          break;
        }

        case 'spinning_blade':
        case 'moving_wall': {
          const hitR = 1.9;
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

        case 'hydraulic_crusher': {
          if (hazardActive && distXZ < 2.9 && recordHit()) {
            v.state.squashTimer = 1.4 * resistMul;
            v.state.stunTimer = 0.55 * resistMul;
            v.state.velocity.x *= 0.2;
            v.state.velocity.z *= 0.2;
          }
          break;
        }

        case 'laser_barrier': {
          if (hazardActive && distXZ < 2.3 && recordHit()) {
            v.state.stunTimer = 0.65 * resistMul;
            v.state.velocity.x -= fwdX * 14 * knockScale;
            v.state.velocity.z -= fwdZ * 14 * knockScale;
          }
          break;
        }

        case 'wind_fan': {
          if (distXZ < def.dangerRadius) {
            // Blow along fan facing (fwdX, fwdZ)
            const strength = (1 - distXZ / def.dangerRadius) * 28 * knockScale;
            v.externalForce.x += fwdX * strength;
            v.externalForce.z += fwdZ * strength;
          }
          break;
        }

        case 'spring_launcher': {
          if (distXZ < def.dangerRadius && v.state.isGrounded && recordHit(false)) {
            v.state.velocity.y = 21.5 * knockScale + 5;
            v.state.velocity.x += fwdX * 9;
            v.state.velocity.z += fwdZ * 9;
            v.state.isGrounded = false;
          }
          break;
        }

        case 'collapsing_platform': {
          if (distXZ < def.dangerRadius) {
            if (dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'cooldown') {
              // Platform is missing! Force car to drop through pit
              v.state.isGrounded = false;
              v.state.position.y -= 1.2;
              v.state.velocity.y = Math.min(v.state.velocity.y, -12);
              recordHit(false);
            }
          }
          break;
        }

        case 'oil_spill': {
          if (distXZ < def.dangerRadius) {
            v.onOil = true;
            if (!v.hitCooldowns[trap.id] && v.state.speed > 14) {
              v.hitCooldowns[trap.id] = 3.0;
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
        }

        case 'ice_generator': {
          if (distXZ < def.dangerRadius) {
            v.onIce = true;
          }
          break;
        }

        case 'rolling_boulder':
        case 'color_ball_cannon': {
          if (hazardActive && distXZ < 2.6 && recordHit()) {
            const nx = distXZ > 0.1 ? dx / distXZ : rightX;
            const nz = distXZ > 0.1 ? dz / distXZ : rightZ;
            v.state.velocity.x += nx * 24 * knockScale;
            v.state.velocity.z += nz * 24 * knockScale;
            v.state.velocity.y += 8 * knockScale;
            v.state.stunTimer = 0.4 * resistMul;
          }
          break;
        }

        case 'boxing_glove': {
          if (distXZ < def.dangerRadius) {
            if (dyn.state === 'idle') {
              dyn.state = 'warning';
              dyn.timer = 0;
            } else if (dyn.state === 'active' && recordHit()) {
              v.state.velocity.x += fwdX * 26 * knockScale;
              v.state.velocity.z += fwdZ * 26 * knockScale;
              v.state.velocity.y += 7 * knockScale;
              v.state.stunTimer = 0.3 * resistMul;
            }
          }
          break;
        }

        case 'magnetic_pull': {
          if (distXZ < def.dangerRadius && distXZ > 1.2) {
            const pull = (1 - distXZ / def.dangerRadius) * 32 * knockScale;
            v.externalForce.x -= (dx / distXZ) * pull;
            v.externalForce.z -= (dz / distXZ) * pull;
          }
          break;
        }

        case 'rotating_road': {
          if (distXZ < def.dangerRadius && v.state.isGrounded) {
            v.state.yaw += 1.65 * dt * knockScale;
            // Tangential spin push
            v.externalForce.x += -dz * 3.5 * knockScale;
            v.externalForce.z += dx * 3.5 * knockScale;
          }
          break;
        }

        case 'reverse_conveyor': {
          if (distXZ < def.dangerRadius) {
            v.onConveyor = true;
            v.conveyorForce.x = -fwdX * 36 * knockScale;
            v.conveyorForce.z = -fwdZ * 36 * knockScale;
          }
          break;
        }

        case 'anti_gravity': {
          if (distXZ < def.dangerRadius) {
            v.onAntiGrav = true;
            v.externalForce.y += 6.5;
          }
          break;
        }

        case 'explosive_mine': {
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
              v.state.isGrounded = false;
              v.state.stunTimer = 0.45 * resistMul;
            }
          }
          break;
        }

        case 'teleport_portal': {
          if (
            distXZ < def.dangerRadius &&
            v.teleportImmunityTimer <= 0 &&
            recordHit()
          ) {
            // Compute safe warp target ~18% progress back, strictly >= current checkpoint progress
            const minCpProg =
              v.state.checkpointIndex > 0
                ? track.checkpoints[v.state.checkpointIndex - 1]?.progress ?? 0
                : 0.03;
            const targetProg = Math.max(
              minCpProg + 0.02,
              trap.trackProgress - 0.14
            );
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
        }
      }
    }
  }

  return hits;
}

/**
 * Allows an owner to manually trigger supported traps (crusher, boulder, glove, mine, cannon)
 * with server-enforced cooldown.
 */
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
      dyn.timer = 0.72; // jump straight to active slam
      dyn.state = 'active';
      break;
    case 'rolling_boulder':
    case 'color_ball_cannon':
      dyn.timer = 0.46; // launch immediately
      dyn.state = 'active';
      dyn.projectileActive = true;
      break;
    case 'boxing_glove':
    case 'explosive_mine':
      dyn.state = 'warning';
      dyn.timer = 0.1;
      break;
    default:
      return false;
  }
  return true;
}
