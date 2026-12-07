import { VEHICLE_CATALOG } from '../data/vehicles.js';
import {
  clamp,
  getStartGridTransform,
  lerp,
  normalizeAngle,
  queryTrackSurface,
} from '../track/geometry.js';
import { TrackDefinition } from '../track/types.js';
import { InputFrame, PowerUpId, Vec3, VehicleCustomization, VehicleNetState } from '../types/game.js';

export const FIXED_DT = 1 / 60;

export interface VehicleSimContext {
  playerId: string;
  customization: VehicleCustomization;
  state: VehicleNetState;
  respawnPos: Vec3;
  respawnYaw: number;
  lastValidProgress: number;
  airTimeSec: number;
  coyoteTimer: number;
  wasGrounded: boolean;
  /** Temporary surface flags set by traps each tick */
  onOil: boolean;
  onIce: boolean;
  onConveyor: boolean;
  onAntiGrav: boolean;
  conveyorForce: Vec3;
  externalForce: Vec3;
  teleportImmunityTimer: number;
  hitCooldowns: Record<string, number>;
  /** Populated during physics step for audio/particle feedback */
  events: VehicleStepEvent[];
}

export type VehicleStepEvent =
  | { type: 'jump' }
  | { type: 'landed'; intensity: number; stunt: boolean }
  | { type: 'checkpoint'; index: number }
  | { type: 'finish'; timeMs: number }
  | { type: 'fall' }
  | { type: 'stunt'; points: number }
  | { type: 'nearmiss'; points: number }
  | { type: 'collision'; intensity: number; otherId: string };

export function createInitialVehicleContext(
  playerId: string,
  slotIndex: number,
  track: TrackDefinition,
  customization: VehicleCustomization
): VehicleSimContext {
  const start = getStartGridTransform(track, slotIndex);
  return {
    playerId,
    customization,
    state: {
      playerId,
      position: { ...start.position },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: start.yaw,
      pitch: 0,
      roll: 0,
      steerAngle: 0,
      wheelSpin: 0,
      speed: 0,
      nitro: 75,
      isDrifting: false,
      isBoosting: false,
      isGrounded: true,
      surfaceType: 'normal',
      checkpointIndex: 0,
      lapProgress: 0,
      racePosition: slotIndex + 1,
      finished: false,
      finishTimeMs: 0,
      respawnTimer: 0,
      stunTimer: 0,
      squashTimer: 0,
      activePowerUp: null,
      activePowerUpEffect: null,
      effectTimer: 0,
      lastProcessedInputSeq: 0,
      jumpCooldown: 0,
      jumpAnimTimer: 0,
      landAnimTimer: 0,
      jumpCount: 0,
      fallsCount: 0,
      crashesCount: 0,
      stuntsCount: 0,
      nearMissCount: 0,
    },
    respawnPos: { ...start.position },
    respawnYaw: start.yaw,
    lastValidProgress: 0,
    airTimeSec: 0,
    coyoteTimer: 0,
    wasGrounded: true,
    onOil: false,
    onIce: false,
    onConveyor: false,
    onAntiGrav: false,
    conveyorForce: { x: 0, y: 0, z: 0 },
    externalForce: { x: 0, y: 0, z: 0 },
    teleportImmunityTimer: 0,
    hitCooldowns: {},
    events: [],
  };
}

export function stepVehiclePhysics(
  ctx: VehicleSimContext,
  input: InputFrame,
  track: TrackDefinition,
  options: {
    dt?: number;
    nitroStrength?: number;
    jumpForce?: number;
    jumpCooldownSec?: number;
    respawnPenaltySec?: number;
    raceElapsedMs: number;
    allowControl: boolean;
  }
): void {
  const dt = options.dt ?? FIXED_DT;
  const s = ctx.state;
  ctx.events = [];

  // Tick cooldowns & jump/land timers
  if (ctx.teleportImmunityTimer > 0) ctx.teleportImmunityTimer = Math.max(0, ctx.teleportImmunityTimer - dt);
  if (ctx.coyoteTimer > 0) ctx.coyoteTimer = Math.max(0, ctx.coyoteTimer - dt);
  if (s.jumpCooldown > 0) s.jumpCooldown = Math.max(0, s.jumpCooldown - dt);
  if (s.jumpAnimTimer > 0) s.jumpAnimTimer = Math.max(0, s.jumpAnimTimer - dt);
  if (s.landAnimTimer > 0) s.landAnimTimer = Math.max(0, s.landAnimTimer - dt);
  if (s.stunTimer > 0) s.stunTimer = Math.max(0, s.stunTimer - dt);
  if (s.squashTimer > 0) s.squashTimer = Math.max(0, s.squashTimer - dt);
  if (s.effectTimer > 0) {
    s.effectTimer = Math.max(0, s.effectTimer - dt);
    if (s.effectTimer === 0) s.activePowerUpEffect = null;
  }
  for (const key of Object.keys(ctx.hitCooldowns)) {
    ctx.hitCooldowns[key] -= dt;
    if (ctx.hitCooldowns[key] <= 0) delete ctx.hitCooldowns[key];
  }

  s.lastProcessedInputSeq = Math.max(s.lastProcessedInputSeq, input.seq);

  // Handle respawning state
  if (s.respawnTimer > 0) {
    s.respawnTimer = Math.max(0, s.respawnTimer - dt);
    s.velocity.x = 0;
    s.velocity.y = 0;
    s.velocity.z = 0;
    if (s.respawnTimer === 0) {
      s.position = { ...ctx.respawnPos, y: ctx.respawnPos.y + 0.8 };
      s.yaw = ctx.respawnYaw;
      s.pitch = 0;
      s.roll = 0;
      s.stunTimer = 0;
      s.isGrounded = true;
    }
    return;
  }

  // Manual reset (R)
  if (options.allowControl && input.reset && !s.finished) {
    s.fallsCount += 1;
    s.respawnTimer = Math.max(0.4, (options.respawnPenaltySec ?? 1.4) * 0.65);
    s.velocity = { x: 0, y: 0, z: 0 };
    ctx.events.push({ type: 'fall' });
    return;
  }

  const model = VEHICLE_CATALOG[ctx.customization.modelId] ?? VEHICLE_CATALOG.sports;
  const nitroMul = options.nitroStrength ?? 1.0;

  // Power-up stat modifiers
  const isGiant = s.activePowerUpEffect === 'giant';
  const isShrink = s.activePowerUpEffect === 'shrink';

  const maxSpeed =
    38 *
    model.topSpeedBias *
    (isGiant ? 1.04 : isShrink ? 1.03 : 1.0);
  const accelRate = 33 * model.accelBias * (isShrink ? 1.08 : 1.0);
  const reverseMax = 15;
  const brakeDecel = 40;

  const throttle = options.allowControl && s.stunTimer <= 0 && !s.finished ? clamp(input.throttle, -1, 1) : 0;
  const steerInput = options.allowControl && s.stunTimer <= 0 && !s.finished ? clamp(input.steer, -1, 1) : 0;
  const handbrake = options.allowControl && s.stunTimer <= 0 && !s.finished ? input.handbrake : false;
  const wantNitro = options.allowControl && s.stunTimer <= 0 && !s.finished ? input.nitro : false;
  const wantJump = options.allowControl && s.stunTimer <= 0 && !s.finished ? Boolean(input.jump) : false;

  // Forward / Right unit vectors on XZ plane from yaw
  const fwdX = Math.sin(s.yaw);
  const fwdZ = Math.cos(s.yaw);
  const rightX = Math.cos(s.yaw);
  const rightZ = -Math.sin(s.yaw);

  let vFwd = s.velocity.x * fwdX + s.velocity.z * fwdZ;
  let vLat = s.velocity.x * rightX + s.velocity.z * rightZ;

  // Determine surface type
  if (ctx.onOil) s.surfaceType = 'oil';
  else if (ctx.onIce) s.surfaceType = 'ice';
  else if (ctx.onAntiGrav) s.surfaceType = 'antigrav';
  else if (ctx.onConveyor) s.surfaceType = 'conveyor';
  else s.surfaceType = 'normal';

  const gripMultiplier =
    s.surfaceType === 'oil' ? 0.22 : s.surfaceType === 'ice' ? 0.32 : 1.0;

  // Nitro boost
  const canBoost = wantNitro && s.nitro > 1.5;
  s.isBoosting = canBoost;
  if (canBoost) {
    s.nitro = Math.max(0, s.nitro - 28 * dt);
  } else {
    s.nitro = Math.min(100, s.nitro + 3.5 * dt);
  }

  // Smooth steering visual angle
  s.steerAngle = lerp(s.steerAngle, steerInput * 0.55, clamp(dt * 12, 0, 1));

  // Drifting state
  const drifting =
    s.isGrounded &&
    handbrake &&
    Math.abs(vFwd) > 10 &&
    Math.abs(steerInput) > 0.15;
  s.isDrifting = drifting;

  if (drifting) {
    s.nitro = Math.min(100, s.nitro + 14 * dt);
  }

  if (s.isGrounded) {
    // Steering rate scales cleanly with forward speed and flips in reverse
    const speedFactor = clamp(Math.abs(vFwd) / 14, 0.22, 1.0);
    const dirSign = vFwd >= -0.5 ? 1 : -1;
    const baseTurnRate = 2.68 * model.handlingBias * (isShrink ? 1.15 : 1.0);
    const driftTurnBoost = drifting ? 1.32 : 1.0;
    const surfaceTurnMul = s.surfaceType === 'ice' ? 0.58 : s.surfaceType === 'oil' ? 0.5 : 1.0;

    // A/Left (steerInput < 0) should turn left (+yaw in right-handed +Z forward, +X left? Wait:)
    // Check yaw direction: fwdX = sin(yaw), fwdZ = cos(yaw).
    // If yaw=0 -> fwd=(0,0,1). Increasing yaw (+delta) gives fwd=(+sin, 0, cos) -> turns toward +X!
    // Look from +Y down onto XZ with camera behind car at -Z looking toward +Z:
    // Forward is +Z. Right-hand rule: +X is to the LEFT of +Z! Wait:
    // Cross(up(0,1,0), fwd(0,0,1)) = (1, 0, 0). Wait: in Three.js standard right-handed coords:
    // Up is +Y, Forward is +Z -> Left is +X, Right is -X!
    // Wait let's double check! Point your right fingers +Z, curl toward +Y -> thumb points +X? No:
    // +X = (1,0,0), +Y = (0,1,0), +Z = (0,0,1).
    // Stand at (0,0,-5) looking at (0,0,0) with head at +Y:
    // +X is to your LEFT! -X is to your RIGHT!
    // Let's verify: standard camera looking along +Z with up=+Y:
    // right = normalize(forward x up) = (0,0,1) x (0,1,0) = (-1, 0, 0)!
    // YES! +X is LEFT when facing +Z!
    // Therefore:
    // - Steer LEFT (steerInput = -1) => want to turn toward +X => yaw must INCREASE => -steerInput!
    // - Steer RIGHT (steerInput = +1) => want to turn toward -X => yaw must DECREASE => -steerInput!
    s.yaw = normalizeAngle(
      s.yaw - steerInput * baseTurnRate * driftTurnBoost * surfaceTurnMul * speedFactor * dirSign * dt
    );

    // Acceleration / Braking
    if (throttle > 0) {
      const boostAdd = canBoost ? 24 * nitroMul : 0;
      const targetTop = maxSpeed + (canBoost ? 14 * nitroMul : 0);
      if (vFwd < targetTop) {
        vFwd += (accelRate * throttle + boostAdd) * dt;
      }
    } else if (throttle < 0) {
      if (vFwd > 1.0) {
        vFwd = Math.max(0, vFwd + throttle * brakeDecel * dt);
      } else {
        vFwd = Math.max(-reverseMax, vFwd + throttle * (accelRate * 0.65) * dt);
      }
    } else {
      // Rolling drag
      const drag = s.surfaceType === 'ice' ? 2.2 : 6.5;
      if (Math.abs(vFwd) < drag * dt) vFwd = 0;
      else vFwd -= Math.sign(vFwd) * drag * dt;
    }

    if (handbrake && !drifting) {
      vFwd *= Math.max(0, 1 - 3.0 * dt);
    }

    // Lateral tire grip (lower during drift/oil/ice for fun slide!)
    const latGrip = (drifting ? 3.2 : 11.5) * gripMultiplier;
    vLat *= Math.max(0, 1 - latGrip * dt);

    // Subtle oil wobble
    if (s.surfaceType === 'oil' && Math.abs(vFwd) > 8) {
      s.yaw = normalizeAngle(s.yaw + Math.sin(options.raceElapsedMs * 0.015) * 0.9 * dt);
    }
  } else {
    // Mid-air steering & slight pitch trim
    s.yaw = normalizeAngle(s.yaw - steerInput * 1.15 * dt);
    if (canBoost) {
      vFwd += 8 * nitroMul * dt;
    }
    ctx.airTimeSec += dt;
  }

  // Reconstruct horizontal velocity from updated yaw
  const nFwdX = Math.sin(s.yaw);
  const nFwdZ = Math.cos(s.yaw);
  const nRightX = Math.cos(s.yaw);
  const nRightZ = -Math.sin(s.yaw);

  s.velocity.x = nFwdX * vFwd + nRightX * vLat;
  s.velocity.z = nFwdZ * vFwd + nRightZ * vLat;

  // Apply conveyor & trap external forces
  if (ctx.onConveyor) {
    s.velocity.x += ctx.conveyorForce.x * dt;
    s.velocity.z += ctx.conveyorForce.z * dt;
  }
  s.velocity.x += ctx.externalForce.x * dt;
  s.velocity.y += ctx.externalForce.y * dt;
  s.velocity.z += ctx.externalForce.z * dt;
  ctx.externalForce.x = 0;
  ctx.externalForce.y = 0;
  ctx.externalForce.z = 0;

  // Jump impulse when grounded (or brief coyote grace) with server-validated cooldown
  const jumpForce = options.jumpForce ?? 9.2;
  const jumpCooldownSec = options.jumpCooldownSec ?? 0.85;
  if (wantJump && s.jumpCooldown <= 0 && (s.isGrounded || ctx.coyoteTimer > 0)) {
    s.velocity.y = Math.max(s.velocity.y, jumpForce);
    s.isGrounded = false;
    ctx.wasGrounded = false;
    ctx.coyoteTimer = 0;
    s.jumpCooldown = jumpCooldownSec;
    s.jumpAnimTimer = 0.25;
    s.jumpCount += 1;
    ctx.events.push({ type: 'jump' });
  }

  // Gravity
  const gravity = ctx.onAntiGrav ? -10.5 : -29.0;
  s.velocity.y += gravity * dt;

  // Cap extreme speeds
  const horizSpeed = Math.hypot(s.velocity.x, s.velocity.z);
  const absCap = 68;
  if (horizSpeed > absCap) {
    const scale = absCap / horizSpeed;
    s.velocity.x *= scale;
    s.velocity.z *= scale;
  }
  s.speed = horizSpeed;
  s.wheelSpin += vFwd * dt * 2.1;

  // Integrate position
  const prevX = s.position.x;
  const prevY = s.position.y;
  const prevZ = s.position.z;
  s.position.x += s.velocity.x * dt;
  s.position.y += s.velocity.y * dt;
  s.position.z += s.velocity.z * dt;

  // Surface collision & ramp launch (rideHeight scaled to 65% vehicle dimensions)
  const hit = queryTrackSurface(track, s.position.x, s.position.y, s.position.z, 2.0, 0.2);
  const rideHeight = 0.36;

  if (hit && s.position.y <= hit.surfaceY + rideHeight + 0.32 && s.velocity.y <= 5.5) {
    const wasAir = !ctx.wasGrounded && ctx.airTimeSec > 0.22;
    s.position.y = hit.surfaceY + rideHeight;

    // Slope vertical velocity transfer for smooth ramp climbs & launches!
    const segSlopeSpeed =
      s.velocity.x * hit.forward.x + s.velocity.z * hit.forward.z;
    const slopeVelY = segSlopeSpeed * (hit.forward.y / Math.max(0.2, Math.hypot(hit.forward.x, hit.forward.z)));

    if (s.velocity.y < slopeVelY) {
      s.velocity.y = slopeVelY;
    }

    // Guardrail bounce on start/finish/flagged segments
    if (hit.segment.guardRails && hit.edgeMargin < 0.7) {
      const pushDir = hit.localX > 0 ? -1 : 1;
      s.position.x += hit.right.x * pushDir * (0.75 - hit.edgeMargin);
      s.position.z += hit.right.z * pushDir * (0.75 - hit.edgeMargin);
      const latOut = s.velocity.x * hit.right.x + s.velocity.z * hit.right.z;
      if (latOut * (-pushDir) > 0) {
        s.velocity.x -= hit.right.x * latOut * 1.35;
        s.velocity.z -= hit.right.z * latOut * 1.35;
      }
    }

    // Visual pitch & roll align gently to track normal + weight transfer
    const targetPitch = -Math.asin(clamp(hit.forward.y, -0.6, 0.6)) + (throttle * -0.05);
    const targetRoll = (hit.segment.bankAngle ?? 0) + steerInput * clamp(vFwd / 30, 0, 1) * 0.08;
    s.pitch = lerp(s.pitch, targetPitch, clamp(dt * 12, 0, 1));
    s.roll = lerp(s.roll, targetRoll, clamp(dt * 10, 0, 1));

    if (wasAir) {
      s.landAnimTimer = 0.22;
      const isStunt = ctx.airTimeSec >= 0.9;
      if (isStunt && !s.finished) {
        s.stuntsCount += 1;
        s.nitro = Math.min(100, s.nitro + 18);
        ctx.events.push({ type: 'stunt', points: 5 });
      }
      ctx.events.push({ type: 'landed', intensity: clamp(ctx.airTimeSec, 0.25, 2), stunt: isStunt });
    }

    s.isGrounded = true;
    ctx.coyoteTimer = 0.1;
    ctx.wasGrounded = true;
    ctx.airTimeSec = 0;

    // Update lap progress monotonically-ish
    if (hit.progress >= s.lapProgress - 0.12) {
      s.lapProgress = Math.max(s.lapProgress, hit.progress);
      ctx.lastValidProgress = s.lapProgress;
    }

    // Checkpoint progression
    if (!s.finished && s.checkpointIndex < track.checkpoints.length) {
      const nextCp = track.checkpoints[s.checkpointIndex];
      const dCp = Math.hypot(
        s.position.x - nextCp.position.x,
        s.position.y - nextCp.position.y,
        s.position.z - nextCp.position.z
      );
      if (dCp < Math.max(7.0, nextCp.width * 0.58)) {
        s.checkpointIndex += 1;
        ctx.respawnPos = { ...nextCp.position, y: nextCp.position.y + 0.7 };
        ctx.respawnYaw = nextCp.yaw;
        ctx.events.push({ type: 'checkpoint', index: s.checkpointIndex });
      }
    }

    // Finish line detection (must pass all checkpoints or be on finish segment with progress > 0.94)
    if (
      !s.finished &&
      hit.segment.kind === 'finish' &&
      s.checkpointIndex >= track.checkpoints.length &&
      hit.progress >= 0.92
    ) {
      s.finished = true;
      s.lapProgress = 1.0;
      s.finishTimeMs = Math.round(options.raceElapsedMs);
      ctx.events.push({ type: 'finish', timeMs: s.finishTimeMs });
    }
  } else {
    // Airborne!
    // Give small launch kick when leaving a ramp lip
    if (ctx.wasGrounded) {
      const prevHit = queryTrackSurface(track, prevX, prevY, prevZ, 2.2, 0.35);
      if (prevHit && prevHit.segment.kind === 'ramp' && horizSpeed > 14) {
        s.velocity.y = Math.max(s.velocity.y, horizSpeed * 0.36 + 3.5);
      }
    }
    s.isGrounded = false;
    ctx.wasGrounded = false;
    s.pitch = lerp(s.pitch, clamp(-s.velocity.y * 0.03, -0.35, 0.35), clamp(dt * 4, 0, 1));
    s.roll = lerp(s.roll, steerInput * 0.15, clamp(dt * 4, 0, 1));
  }

  // Fall off the track check
  if (s.position.y < track.fallLimitY && !s.finished) {
    s.fallsCount += 1;
    s.respawnTimer = options.respawnPenaltySec ?? 1.4;
    s.velocity = { x: 0, y: 0, z: 0 };
    ctx.events.push({ type: 'fall' });
  }

  // Clear one-tick surface flags for next frame's trap pass
  ctx.onOil = false;
  ctx.onIce = false;
  ctx.onConveyor = false;
  ctx.onAntiGrav = false;
}

/**
 * Resolves arcade elastic bumper collisions between all active vehicles.
 */
export function resolveVehicleCollisions(
  contexts: VehicleSimContext[],
  enabled: boolean
): void {
  if (!enabled || contexts.length < 2) return;

  for (let i = 0; i < contexts.length; i++) {
    const a = contexts[i];
    if (a.state.respawnTimer > 0 || a.state.finished) continue;
    const radA = a.state.activePowerUpEffect === 'giant' ? 1.38 : a.state.activePowerUpEffect === 'shrink' ? 0.62 : 0.95;

    for (let j = i + 1; j < contexts.length; j++) {
      const b = contexts[j];
      if (b.state.respawnTimer > 0 || b.state.finished) continue;
      const radB = b.state.activePowerUpEffect === 'giant' ? 1.38 : b.state.activePowerUpEffect === 'shrink' ? 0.62 : 0.95;

      const dx = b.state.position.x - a.state.position.x;
      const dy = b.state.position.y - a.state.position.y;
      const dz = b.state.position.z - a.state.position.z;
      if (Math.abs(dy) > 1.55) continue;

      const dist = Math.hypot(dx, dz);
      const minDist = radA + radB;
      if (dist > 0.001 && dist < minDist) {
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;

        const massA = a.state.activePowerUpEffect === 'giant' ? 2.4 : a.state.activePowerUpEffect === 'shrink' ? 0.6 : 1.0;
        const massB = b.state.activePowerUpEffect === 'giant' ? 2.4 : b.state.activePowerUpEffect === 'shrink' ? 0.6 : 1.0;
        const totalMass = massA + massB;

        a.state.position.x -= nx * overlap * (massB / totalMass);
        a.state.position.z -= nz * overlap * (massB / totalMass);
        b.state.position.x += nx * overlap * (massA / totalMass);
        b.state.position.z += nz * overlap * (massA / totalMass);

        const relVx = b.state.velocity.x - a.state.velocity.x;
        const relVz = b.state.velocity.z - a.state.velocity.z;
        const sepVel = relVx * nx + relVz * nz;
        if (sepVel < 0) {
          const restitution = 1.25;
          const jImpulse = (-(1 + restitution) * sepVel) / (1 / massA + 1 / massB);
          a.state.velocity.x -= (jImpulse / massA) * nx;
          a.state.velocity.z -= (jImpulse / massA) * nz;
          b.state.velocity.x += (jImpulse / massB) * nx;
          b.state.velocity.z += (jImpulse / massB) * nz;

          const intensity = clamp(-sepVel / 18, 0.15, 1.0);
          a.events.push({ type: 'collision', intensity, otherId: b.playerId });
          b.events.push({ type: 'collision', intensity, otherId: a.playerId });
        }
      }
    }
  }
}

/**
 * Activates a held power-up on a vehicle.
 */
export function activateVehiclePowerUp(
  ctx: VehicleSimContext,
  allContexts: VehicleSimContext[],
  dropPocketOil?: (pos: Vec3, ownerId: string) => void
): PowerUpId | null {
  const pid = ctx.state.activePowerUp;
  if (!pid || ctx.state.finished || ctx.state.respawnTimer > 0) return null;

  ctx.state.activePowerUp = null;
  switch (pid) {
    case 'nitro_refill': {
      ctx.state.nitro = 100;
      const fx = Math.sin(ctx.state.yaw);
      const fz = Math.cos(ctx.state.yaw);
      ctx.state.velocity.x += fx * 14;
      ctx.state.velocity.z += fz * 14;
      break;
    }
    case 'shield':
      ctx.state.activePowerUpEffect = 'shield';
      ctx.state.effectTimer = 6.0;
      break;
    case 'shrink':
      ctx.state.activePowerUpEffect = 'shrink';
      ctx.state.effectTimer = 5.5;
      break;
    case 'giant':
      ctx.state.activePowerUpEffect = 'giant';
      ctx.state.effectTimer = 5.0;
      break;
    case 'trap_resist':
      ctx.state.activePowerUpEffect = 'trap_resist';
      ctx.state.effectTimer = 5.0;
      break;
    case 'extra_jump':
      ctx.state.velocity.y = Math.max(ctx.state.velocity.y + 13.5, 13.5);
      ctx.state.isGrounded = false;
      break;
    case 'shockwave': {
      for (const other of allContexts) {
        if (other.playerId === ctx.playerId || other.state.finished) continue;
        const dx = other.state.position.x - ctx.state.position.x;
        const dz = other.state.position.z - ctx.state.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1 && d < 12) {
          if (other.state.activePowerUpEffect === 'shield') {
            other.state.activePowerUpEffect = null;
            other.state.effectTimer = 0;
            continue;
          }
          const force = (1 - d / 12) * 24;
          other.state.velocity.x += (dx / d) * force;
          other.state.velocity.z += (dz / d) * force;
          other.state.velocity.y += 5.5;
        }
      }
      break;
    }
    case 'oil_drop': {
      if (dropPocketOil) {
        const bx = ctx.state.position.x - Math.sin(ctx.state.yaw) * 4.0;
        const bz = ctx.state.position.z - Math.cos(ctx.state.yaw) * 4.0;
        dropPocketOil({ x: bx, y: ctx.state.position.y - 0.4, z: bz }, ctx.playerId);
      }
      break;
    }
  }
  return pid;
}
