import { GADGET_REGISTRY } from '../data/gadgets.js';
import { clamp, samplePointAtProgress } from '../track/geometry.js';
import { TrackDefinition } from '../track/types.js';
import {
  GadgetDynamicState,
  GadgetId,
  GadgetInstance,
  Vec3,
} from '../types/game.js';
import { ColliderVolume, getVehicleOBBFromState, testOBBvsCylinder, testOBBvsOBB2D } from './colliders.js';
import { KMH_TO_MS } from './vehicleConfig.js';
import { VehicleSimContext } from './vehiclePhysics.js';

export interface GadgetHitOutcome {
  gadgetInstanceId: string;
  gadgetId: GadgetId;
  ownerId: string;
  userId: string;
  word: string;
  position: Vec3;
}

export function createGadgetRuntimeState(gadget: GadgetInstance): GadgetDynamicState {
  return {
    id: gadget.id,
    timer: gadget.phaseOffset,
    state: 'idle',
    cooldown: 0,
    offsetY: 0,
    offsetZ: 0,
  };
}

export interface GadgetSurfaceSample {
  gadget: GadgetInstance;
  surfaceY: number;
  normal: Vec3;
  isHighGrip: boolean;
  isTrampoline: boolean;
  isSafetyNet: boolean;
  carriedVelY: number;
  carriedVelX: number;
  carriedVelZ: number;
}

/**
 * Shared parabolic trajectory curve used by both Directional Launcher physics & visual placement preview.
 */
export function predictDirectionalLauncherTrajectory(
  forwardSpeed = 24,
  upwardVel = 11.5,
  gravity = -28.5,
  steps = 14
): Vec3[] {
  const pts: Vec3[] = [];
  const totalTime = Math.max(0.7, (-upwardVel - Math.sqrt(upwardVel * upwardVel + 2 * Math.abs(gravity) * 0.8)) / gravity);
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * totalTime;
    const y = 0.65 + upwardVel * t + 0.5 * gravity * t * t;
    const z = forwardSpeed * t;
    pts.push({ x: 0, y: Math.max(-1.5, y), z });
  }
  return pts;
}

/**
 * Returns exact physical collider / trigger / driveable volumes for any placed gadget.
 */
export function getGadgetColliders(
  g: GadgetInstance,
  dyn: GadgetDynamicState | undefined
): ColliderVolume[] {
  const def = GADGET_REGISTRY[g.gadgetId];
  if (!def) return [];
  const offY = dyn?.offsetY ?? 0;
  const offZ = dyn?.offsetZ ?? 0;
  const fwdX = Math.sin(g.rotationY);
  const fwdZ = Math.cos(g.rotationY);
  const pos: Vec3 = {
    x: g.position.x + fwdX * offZ,
    y: g.position.y + offY,
    z: g.position.z + fwdZ * offZ,
  };

  if (g.gadgetId === 'safety_barrier') {
    return [
      {
        id: `${g.id}_barrier`,
        kind: 'box',
        role: 'solid_base',
        active: true,
        label: def.name,
        position: { x: pos.x, y: pos.y + 0.75, z: pos.z },
        rotationY: g.rotationY,
        halfX: 0.75,
        halfY: 0.9,
        halfZ: def.length * 0.5,
      },
    ];
  }

  if (def.isDriveableSurface) {
    return [
      {
        id: `${g.id}_deck`,
        kind: 'box',
        role: 'driveable',
        active: true,
        label: def.name,
        position: { x: pos.x, y: pos.y + 0.15, z: pos.z },
        rotationY: g.rotationY,
        halfX: def.width * 0.5,
        halfY: 0.4,
        halfZ: def.length * 0.5,
      },
    ];
  }

  return [
    {
      id: `${g.id}_trigger`,
      kind: 'cylinder',
      role: 'trigger',
      active: true,
      label: def.name,
      position: { ...pos },
      radius: def.effectRadius,
      height: 2.8,
    },
  ];
}

/**
 * Evaluates whether point (x, y, z) lies over a solid driveable gadget
 * (ramps, bridges, platforms, elevators, shuttles, safety nets) with flush seams
 * matching visual meshes accurately.
 */
export function queryGadgetSurface(
  gadgets: GadgetInstance[] | undefined,
  gadgetStates: Map<string, GadgetDynamicState> | undefined,
  x: number,
  y: number,
  z: number,
  maxStepUp = 2.6
): GadgetSurfaceSample | null {
  if (!gadgets || gadgets.length === 0) return null;

  let best: GadgetSurfaceSample | null = null;
  let bestScore = Infinity;

  for (const g of gadgets) {
    const def = GADGET_REGISTRY[g.gadgetId];
    if (!def || !def.isDriveableSurface) continue;

    const dyn = gadgetStates?.get(g.id);
    const offY = dyn?.offsetY ?? 0;
    const offZ = dyn?.offsetZ ?? 0;
    const fwdX = Math.sin(g.rotationY);
    const fwdZ = Math.cos(g.rotationY);

    const cx = g.position.x + fwdX * offZ;
    const cy = g.position.y + offY;
    const cz = g.position.z + fwdZ * offZ;

    const dx = x - cx;
    const dz = z - cz;
    const rightX = Math.cos(g.rotationY);
    const rightZ = -Math.sin(g.rotationY);

    const localX = dx * rightX + dz * rightZ;
    const localZ = dx * fwdX + dz * fwdZ;

    const halfW = def.width * 0.5;
    const halfL = def.length * 0.5;
    if (Math.abs(localX) > halfW || Math.abs(localZ) > halfL) continue;

    let surfY = cy;
    let ny = 1;
    let nx = 0;
    let nz = 0;
    let carriedVelY = 0;
    let carriedVelX = 0;
    let carriedVelZ = 0;

    if (g.gadgetId === 'mini_ramp') {
      const u = clamp((localZ + halfL) / (halfL * 2), 0, 1);
      surfY = cy + u * 1.45;
      nx = -fwdX * 0.27;
      nz = -fwdZ * 0.27;
      ny = 0.96;
    } else if (g.gadgetId === 'mega_ramp') {
      const u = clamp((localZ + halfL) / (halfL * 2), 0, 1);
      surfY = cy + Math.pow(u, 1.15) * 3.2;
      nx = -fwdX * 0.37;
      nz = -fwdZ * 0.37;
      ny = 0.93;
    } else if (g.gadgetId === 'spring_step_platform') {
      const u = clamp((localZ + halfL) / (halfL * 2), 0, 1);
      // Smooth continuous step slope (no sudden invisible vertical wall!)
      surfY = cy + u * 1.15;
    } else if (g.gadgetId === 'banked_corner_module') {
      surfY = cy + Math.max(0, localX * 0.14);
    } else if (g.gadgetId === 'safety_net') {
      surfY = g.position.y - 2.6;
    } else if (g.gadgetId === 'traction_bridge') {
      surfY = cy + 0.22;
    } else if (g.gadgetId === 'vehicle_elevator' && dyn) {
      carriedVelY = Math.cos(dyn.timer * 1.35) * 2.2 * 1.35;
    } else if (g.gadgetId === 'moving_shuttle' && dyn) {
      const vMove = Math.cos(dyn.timer * 1.2) * 4.5 * 1.2;
      carriedVelX = fwdX * vMove;
      carriedVelZ = fwdZ * vMove;
    }

    if (surfY > y + maxStepUp) continue;
    const dy = Math.abs(y - surfY);
    if (dy < bestScore && y - surfY >= -0.85) {
      bestScore = dy;
      best = {
        gadget: g,
        surfaceY: surfY,
        normal: { x: nx, y: ny, z: nz },
        isHighGrip: g.gadgetId === 'traction_bridge',
        isTrampoline: g.gadgetId === 'trampoline_platform',
        isSafetyNet: g.gadgetId === 'safety_net',
        carriedVelY,
        carriedVelX,
        carriedVelZ,
      };
    }
  }

  return best;
}

/**
 * Steps all 40 helpful gadgets deterministically using accurate OBB & rotated directional forces.
 */
export function stepGadgetsAndApplyEffects(params: {
  gadgets: GadgetInstance[];
  gadgetStates: Map<string, GadgetDynamicState>;
  vehicles: VehicleSimContext[];
  track: TrackDefinition;
  dt: number;
  maxSpeedKmh?: number;
  turboSpeedBonusKmh?: number;
  turboRechargeEnabled?: boolean;
  jammedTrapIdsOut?: Set<string>;
  activeTrapPositions?: Array<{ id: string; position: Vec3 }>;
}): GadgetHitOutcome[] {
  const {
    gadgets,
    gadgetStates,
    vehicles,
    track,
    dt,
    maxSpeedKmh = 80,
    turboSpeedBonusKmh = 20,
    turboRechargeEnabled = false,
  } = params;
  const events: GadgetHitOutcome[] = [];
  const boostCapMs = (maxSpeedKmh + Math.max(20, turboSpeedBonusKmh)) * KMH_TO_MS;

  for (const g of gadgets) {
    const def = GADGET_REGISTRY[g.gadgetId];
    if (!def) continue;

    let dyn = gadgetStates.get(g.id);
    if (!dyn) {
      dyn = createGadgetRuntimeState(g);
      gadgetStates.set(g.id, dyn);
    }

    dyn.timer += dt;
    if (dyn.cooldown > 0) dyn.cooldown = Math.max(0, dyn.cooldown - dt);

    if (g.gadgetId === 'vehicle_elevator') {
      dyn.offsetY = (Math.sin(dyn.timer * 1.35) * 0.5 + 0.5) * 4.4;
      dyn.state = 'active';
    } else if (g.gadgetId === 'moving_shuttle') {
      dyn.offsetZ = Math.sin(dyn.timer * 1.2) * 4.5;
      dyn.state = 'active';
    } else {
      dyn.state = 'active';
    }

    if (g.gadgetId === 'trap_jammer_zone' && params.jammedTrapIdsOut && params.activeTrapPositions) {
      for (const tr of params.activeTrapPositions) {
        const d = Math.hypot(tr.position.x - g.position.x, tr.position.z - g.position.z);
        if (d <= def.effectRadius && Math.abs(tr.position.y - g.position.y) < 5) {
          params.jammedTrapIdsOut.add(tr.id);
        }
      }
      continue;
    }

    const fwdX = Math.sin(g.rotationY);
    const fwdZ = Math.cos(g.rotationY);

    for (const v of vehicles) {
      if (
        v.state.finished ||
        v.state.respawnTimer > 0 ||
        v.state.eliminated ||
        v.state.lifeState === 'destroyed'
      ) {
        continue;
      }

      const obb = getVehicleOBBFromState(v.state, v.customization.modelId);

      // Physical OBB wall for Safety Barrier
      if (g.gadgetId === 'safety_barrier') {
        const dy = Math.abs(obb.cy - (g.position.y + 0.75));
        if (dy < 1.6) {
          const sat = testOBBvsOBB2D(obb, {
            cx: g.position.x,
            cz: g.position.z,
            yaw: g.rotationY,
            halfX: 0.75,
            halfZ: def.length * 0.5,
          });
          if (sat.hit && sat.overlap > 0) {
            v.state.position.x -= sat.nx * sat.overlap;
            v.state.position.z -= sat.nz * sat.overlap;
            const vn = v.state.velocity.x * sat.nx + v.state.velocity.z * sat.nz;
            if (vn > 0) {
              v.state.velocity.x -= sat.nx * vn * 1.35;
              v.state.velocity.z -= sat.nz * vn * 1.35;
            }
          }
        }
        continue;
      }

      const dy = v.state.position.y - g.position.y;
      const targetY =
        g.gadgetId === 'air_booster_ring' ||
        g.gadgetId === 'low_gravity_ring' ||
        g.gadgetId === 'glider_gate'
          ? 2.2
          : 0.4;
      if (Math.abs(dy - targetY) > 3.6 && g.gadgetId !== 'safety_net') continue;
      if (g.gadgetId === 'safety_net' && Math.abs(dy + 2.4) > 3.0) continue;

      const cylHit = testOBBvsCylinder(
        obb,
        { x: g.position.x, y: g.position.y + targetY - 1.5, z: g.position.z },
        def.effectRadius,
        4.2
      );
      if (!cylHit.hit) continue;

      const key = `gad_${g.id}`;
      const canTrigger = !v.hitCooldowns[key];
      const markCooldown = (sec = 1.4) => {
        v.hitCooldowns[key] = sec;
        events.push({
          gadgetInstanceId: g.id,
          gadgetId: g.gadgetId,
          ownerId: g.ownerId,
          userId: v.playerId,
          word: def.word,
          position: { ...v.state.position },
        });
      };

      switch (g.gadgetId) {
        case 'vertical_launch_pad':
          // Strict world-up impulse ONLY (impulse.x = 0, impulse.z = 0): preserves existing horizontal momentum & yaw!
          if (canTrigger && (v.state.isGrounded || Math.abs(v.state.velocity.y) < 3.5)) {
            v.state.velocity.y = Math.max(v.state.velocity.y, 15.8);
            v.state.isGrounded = false;
            markCooldown(1.6);
          }
          break;

        case 'directional_launcher':
          // Launches accurately along g.rotationY matching predictDirectionalLauncherTrajectory()!
          if (canTrigger) {
            const currentAlong = v.state.velocity.x * fwdX + v.state.velocity.z * fwdZ;
            const targetForward = Math.min(boostCapMs + 6, Math.max(currentAlong + 10, 24));
            const rightX = Math.cos(g.rotationY);
            const rightZ = -Math.sin(g.rotationY);
            const currentLat = v.state.velocity.x * rightX + v.state.velocity.z * rightZ;
            v.state.velocity.x = fwdX * targetForward + rightX * (currentLat * 0.4);
            v.state.velocity.z = fwdZ * targetForward + rightZ * (currentLat * 0.4);
            v.state.velocity.y = Math.max(v.state.velocity.y, 11.5);
            v.state.isGrounded = false;
            markCooldown(1.8);
          }
          break;

        case 'trampoline_platform':
          if (canTrigger && v.state.velocity.y < 8) {
            v.state.velocity.y = 13.5;
            v.state.isGrounded = false;
            markCooldown(1.1);
          }
          break;

        case 'air_booster_ring':
          if (canTrigger) {
            const vAlong = v.state.velocity.x * fwdX + v.state.velocity.z * fwdZ;
            const headroom = Math.max(0, boostCapMs + 4 - vAlong);
            const kick = Math.min(headroom, 11);
            v.state.velocity.x += fwdX * kick;
            v.state.velocity.z += fwdZ * kick;
            v.state.velocity.y = Math.max(v.state.velocity.y, 3.5);
            markCooldown(1.5);
          }
          break;

        case 'double_jump_station':
          if (canTrigger) {
            v.state.extraAirJumps = 1;
            markCooldown(2.0);
          }
          break;

        case 'glider_gate':
          if (canTrigger) {
            v.state.gliderTimer = 4.2;
            markCooldown(2.5);
          }
          break;

        case 'speed_booster_pad': {
          // Controlled directional forward boost respecting room speed cap (no raw stacking spike)
          if (canTrigger) {
            const vAlong = v.state.velocity.x * fwdX + v.state.velocity.z * fwdZ;
            const add = clamp(boostCapMs - vAlong, 2.5, 9.5);
            v.state.velocity.x += fwdX * add;
            v.state.velocity.z += fwdZ * add;
            v.boostedEffectTimer = Math.max(v.boostedEffectTimer, 1.3);
            markCooldown(1.2);
          }
          break;
        }

        case 'turbo_strip': {
          const vAlong = v.state.velocity.x * fwdX + v.state.velocity.z * fwdZ;
          if (vAlong < boostCapMs) {
            v.externalForce.x += fwdX * 20;
            v.externalForce.z += fwdZ * 20;
          }
          v.boostedEffectTimer = Math.max(v.boostedEffectTimer, 0.5);
          if (canTrigger) markCooldown(2.2);
          break;
        }

        case 'nitro_refill_station':
          if (canTrigger) {
            if (turboRechargeEnabled && v.state.turboMaxSec > 0) {
              v.state.turboRemainingSec = Math.min(
                v.state.turboMaxSec,
                v.state.turboRemainingSec + 1.0
              );
              v.state.nitro = Math.min(
                100,
                (v.state.turboRemainingSec / v.state.turboMaxSec) * 100
              );
            } else {
              v.externalForce.x += fwdX * 16;
              v.externalForce.z += fwdZ * 16;
              v.boostedEffectTimer = Math.max(v.boostedEffectTimer, 0.5);
            }
            markCooldown(2.0);
          }
          break;

        case 'grip_pad':
          v.state.gripBoostTimer = Math.max(v.state.gripBoostTimer, 4.0);
          if (canTrigger) markCooldown(2.5);
          break;

        case 'drift_assist_pad':
          v.state.driftAssistTimer = Math.max(v.state.driftAssistTimer, 4.5);
          if (canTrigger) markCooldown(2.5);
          break;

        case 'brake_assist_zone':
          if (v.state.speed > 18) {
            v.state.velocity.x *= Math.max(0.7, 1 - 2.6 * dt);
            v.state.velocity.z *= Math.max(0.7, 1 - 2.6 * dt);
          }
          break;

        case 'tailwind_tunnel': {
          const vAlong = v.state.velocity.x * fwdX + v.state.velocity.z * fwdZ;
          if (vAlong < boostCapMs) {
            v.externalForce.x += fwdX * 24;
            v.externalForce.z += fwdZ * 24;
          }
          v.boostedEffectTimer = Math.max(v.boostedEffectTimer, 0.6);
          if (canTrigger) markCooldown(2.0);
          break;
        }

        case 'steering_assist_zone':
          v.state.steerAssistTimer = Math.max(v.state.steerAssistTimer, 4.0);
          if (canTrigger) markCooldown(2.5);
          break;

        case 'shield_station':
          if (canTrigger && v.state.activePowerUpEffect !== 'shield') {
            v.state.activePowerUpEffect = 'shield';
            v.state.effectTimer = 6.0;
            markCooldown(3.0);
          }
          break;

        case 'stability_pad':
          v.state.stabilityTimer = Math.max(v.state.stabilityTimer, 4.0);
          v.state.angularVelocity.y *= Math.max(0, 1 - 8 * dt);
          if (canTrigger) markCooldown(2.5);
          break;

        case 'recovery_pad':
          v.state.pitch *= Math.max(0, 1 - 12 * dt);
          v.state.roll *= Math.max(0, 1 - 12 * dt);
          v.state.reverseControlTimer = 0;
          v.state.foamTimer = 0;
          if (canTrigger) markCooldown(2.2);
          break;

        case 'anti_slip_mat':
          v.onOil = false;
          v.onIce = false;
          v.state.gripBoostTimer = Math.max(v.state.gripBoostTimer, 1.5);
          break;

        case 'shock_absorber_pad':
          if (v.state.velocity.y < -4) {
            v.state.velocity.y *= 0.3;
          }
          v.state.stabilityTimer = Math.max(v.state.stabilityTimer, 1.2);
          if (canTrigger) markCooldown(2.0);
          break;

        case 'shortcut_portal': {
          if (canTrigger && v.teleportImmunityTimer <= 0) {
            const nextCp = track.checkpoints[v.state.checkpointIndex];
            const maxAllowedProg = nextCp ? Math.max(g.trackProgress, nextCp.progress - 0.03) : 0.94;
            const targetProg = Math.min(maxAllowedProg, g.trackProgress + 0.12);
            if (targetProg > g.trackProgress + 0.02) {
              const dest = samplePointAtProgress(track, targetProg);
              v.state.position = {
                x: dest.position.x,
                y: dest.position.y + 0.75,
                z: dest.position.z,
              };
              v.state.yaw = dest.yaw;
              const keepSpd = Math.max(12, v.state.speed);
              v.state.velocity = {
                x: Math.sin(dest.yaw) * keepSpd,
                y: 0,
                z: Math.cos(dest.yaw) * keepSpd,
              };
              v.teleportImmunityTimer = 4.0;
              markCooldown(3.5);
            }
          }
          break;
        }

        case 'low_gravity_ring':
          if (canTrigger) {
            v.state.lowGravTimer = 3.5;
            markCooldown(2.5);
          }
          break;

        case 'upright_gate':
          if (canTrigger) {
            v.state.pitch = 0;
            v.state.roll = 0;
            v.state.angularVelocity.x = 0;
            v.state.angularVelocity.y *= 0.35;
            v.state.angularVelocity.z = 0;
            markCooldown(1.8);
          }
          break;

        case 'air_cushion_tunnel':
          if (v.state.velocity.y < -2.5) {
            v.state.velocity.y += (Math.min(-1.5, v.state.velocity.y * 0.4) - v.state.velocity.y) * Math.min(1, 10 * dt);
          }
          if (canTrigger) markCooldown(2.0);
          break;

        case 'ghost_gate':
          if (canTrigger) {
            v.state.ghostTimer = 4.0;
            markCooldown(2.5);
          }
          break;

        case 'rescue_beacon':
          if (canTrigger && v.state.remainingRespawns > 0) {
            v.respawnPos = { x: g.position.x, y: g.position.y + 0.6, z: g.position.z };
            v.respawnYaw = g.rotationY;
            markCooldown(3.5);
          }
          break;

        case 'safety_net':
          if (canTrigger && v.state.velocity.y < 2) {
            v.state.velocity.y = 12.5;
            v.state.isGrounded = false;
            markCooldown(1.5);
          }
          break;
      }
    }
  }

  return events;
}
