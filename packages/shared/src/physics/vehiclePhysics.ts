import { VEHICLE_CATALOG } from '../data/vehicles.js';
import {
  clamp,
  getStartGridTransform,
  lerp,
  normalizeAngle,
  queryTrackSurface,
} from '../track/geometry.js';
import { TrackDefinition } from '../track/types.js';
import {
  DeathCause,
  GadgetDynamicState,
  GadgetInstance,
  InputFrame,
  LIGHT_BRAKE,
  LIGHT_HAZARD,
  LIGHT_HEADLIGHTS,
  LIGHT_LEFT,
  LIGHT_REVERSE,
  LIGHT_RIGHT,
  PowerUpId,
  TrapId,
  Vec3,
  VehicleCustomization,
  VehicleNetState,
} from '../types/game.js';
import { getVehicleOBBFromState, testOBBvsOBB2D } from './colliders.js';
import { queryGadgetSurface } from './gadgets.js';
import {
  KMH_TO_MS,
  SURFACE_PHYSICS,
  SurfaceKind,
  VehiclePhysicsConfig,
  resolveVehiclePhysicsConfig,
  sampleTorqueCurve,
} from './vehicleConfig.js';

export const FIXED_DT = 1 / 60;

export interface TrapAttributionRecord {
  trapId: TrapId;
  trapName: string;
  ownerId: string;
  ownerName: string;
  atMs: number;
}

export interface VehicleAttributionRecord {
  attackerId: string;
  attackerName: string;
  atMs: number;
}

export interface VehicleSimContext {
  playerId: string;
  playerName?: string;
  customization: VehicleCustomization;
  state: VehicleNetState;
  respawnPos: Vec3;
  respawnYaw: number;
  lastValidProgress: number;
  airTimeSec: number;
  coyoteTimer: number;
  wasGrounded: boolean;
  /** Temporary surface flags set by traps/track each tick */
  onOil: boolean;
  onIce: boolean;
  onSlime: boolean;
  onConveyor: boolean;
  onAntiGrav: boolean;
  conveyorForce: Vec3;
  externalForce: Vec3;
  boostedEffectTimer: number;
  teleportImmunityTimer: number;
  hitCooldowns: Record<string, number>;
  /** Previous step world position for swept CCD hazard checks */
  prevPosition: Vec3;
  /** True once a destroyed vehicle is slated to enter eliminated/spectator after explosion FX */
  pendingElimination?: boolean;
  /** Causal attribution history (4.5s window) */
  lastTrapHit?: TrapAttributionRecord;
  lastVehicleHit?: VehicleAttributionRecord;
  lastSurfaceHazard?: { kind: 'ice' | 'oil'; atMs: number };
  /** Continuous powertrain & suspension internal state */
  throttleSmoothed: number;
  brakeSmoothed: number;
  steerSmoothed: number;
  nitroBlend: number;
  reverseHoldTimer: number;
  shiftTimer: number;
  shiftCooldown: number;
  prevWheelCompression: [number, number, number, number];
  /** World-space raycast & contact telemetry for F3 debug visualizers */
  wheelWorldPoints: [Vec3, Vec3, Vec3, Vec3];
  wheelContactPoints: [Vec3 | null, Vec3 | null, Vec3 | null, Vec3 | null];
  wheelGrounded: [boolean, boolean, boolean, boolean];
  prevSurface: SurfaceKind;
  /** Populated during physics step for audio/particle/HUD feedback */
  events: VehicleStepEvent[];
}

export type VehicleStepEvent =
  | { type: 'jump' }
  | { type: 'landed'; intensity: number; stunt: boolean }
  | { type: 'checkpoint'; index: number }
  | { type: 'finish'; timeMs: number }
  | {
      type: 'fall';
      cause: DeathCause;
      eliminated: boolean;
      remainingRespawns: number;
      trapId?: TrapId;
      trapName?: string;
      attackerId?: string;
      attackerName?: string;
    }
  | { type: 'stunt'; points: number }
  | { type: 'nearmiss'; points: number }
  | { type: 'collision'; intensity: number; otherId: string }
  | { type: 'gear_shift'; fromGear: number; toGear: number; upshift: boolean }
  | { type: 'exhaust_pop'; intensity: number }
  | { type: 'suspension_thump'; intensity: number }
  | { type: 'barrier_hit'; intensity: number }
  | { type: 'shield_block'; trapId?: TrapId }
  | {
      type: 'destroyed';
      reason: string;
      trapId?: TrapId;
      trapName?: string;
      attackerId?: string;
      attackerName?: string;
      eliminated: boolean;
      remainingRespawns: number;
    };

function zeroVec(): Vec3 {
  return { x: 0, y: 0, z: 0 };
}

export function createInitialVehicleContext(
  playerId: string,
  slotIndex: number,
  track: TrackDefinition,
  customization: VehicleCustomization,
  options?: {
    maxRespawns?: number;
    spawnProtectionSec?: number;
    playerName?: string;
    turboDurationSec?: number;
    turboRemainingSec?: number;
    turboBonusKmh?: number;
  }
): VehicleSimContext {
  const start = getStartGridTransform(track, slotIndex);
  const maxRespawns = options?.maxRespawns ?? 99;
  const spawnProt = options?.spawnProtectionSec ?? 0;
  const turboMaxSec = clamp(options?.turboDurationSec ?? 3, 0, 30);
  const turboRemainingSec = clamp(options?.turboRemainingSec ?? turboMaxSec, 0, turboMaxSec);
  const turboBonusKmh = clamp(options?.turboBonusKmh ?? 20, 0, 100);
  const initialNitroPct = turboMaxSec > 0 ? clamp((turboRemainingSec / turboMaxSec) * 100, 0, 100) : 0;
  return {
    playerId,
    playerName: options?.playerName,
    customization,
    state: {
      playerId,
      position: { ...start.position },
      velocity: { x: 0, y: 0, z: 0 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      yaw: start.yaw,
      pitch: 0,
      roll: 0,
      steerAngle: 0,
      wheelSpin: 0,
      speed: 0,
      rpm: 900,
      gear: 1,
      throttle: 0,
      brake: 0,
      isBraking: false,
      tireSlip: 0,
      driftAngle: 0,
      groundedWheels: 4,
      wheelCompression: [0.35, 0.35, 0.35, 0.35],
      nitro: initialNitroPct,
      turboRemainingSec,
      turboMaxSec,
      turboBonusKmh,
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
      remainingRespawns: maxRespawns,
      maxRespawns,
      eliminated: false,
      lifeState: 'active',
      destroyedTimer: 0,
      lightFlags: 0,
      spawnProtectionTimer: spawnProt,
      stunTimer: 0,
      squashTimer: 0,
      reverseControlTimer: 0,
      foamTimer: 0,
      bubbleTimer: 0,
      gliderTimer: 0,
      extraAirJumps: 0,
      ghostTimer: 0,
      gripBoostTimer: 0,
      driftAssistTimer: 0,
      steerAssistTimer: 0,
      stabilityTimer: 0,
      lowGravTimer: 0,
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
    onSlime: false,
    onConveyor: false,
    onAntiGrav: false,
    conveyorForce: zeroVec(),
    externalForce: zeroVec(),
    boostedEffectTimer: 0,
    teleportImmunityTimer: 0,
    hitCooldowns: {},
    prevPosition: { ...start.position },
    pendingElimination: false,
    throttleSmoothed: 0,
    brakeSmoothed: 0,
    steerSmoothed: 0,
    nitroBlend: 0,
    reverseHoldTimer: 0,
    shiftTimer: 0,
    shiftCooldown: 0,
    prevWheelCompression: [0.35, 0.35, 0.35, 0.35],
    wheelWorldPoints: [zeroVec(), zeroVec(), zeroVec(), zeroVec()],
    wheelContactPoints: [null, null, null, null],
    wheelGrounded: [true, true, true, true],
    prevSurface: 'normal',
    events: [],
  };
}

/**
 * Copies simulation state without unnecessary allocations when `dst` is provided.
 */
export function cloneVehicleSimContext(src: VehicleSimContext, dst?: VehicleSimContext): VehicleSimContext {
  const s = src.state;
  if (!dst) {
    return {
      ...src,
      state: {
        ...s,
        position: { ...s.position },
        velocity: { ...s.velocity },
        angularVelocity: { ...s.angularVelocity },
        wheelCompression: [...s.wheelCompression] as [number, number, number, number],
      },
      respawnPos: { ...src.respawnPos },
      conveyorForce: { ...src.conveyorForce },
      externalForce: { ...src.externalForce },
      hitCooldowns: { ...src.hitCooldowns },
      prevPosition: { ...src.prevPosition },
      pendingElimination: src.pendingElimination,
      prevWheelCompression: [...src.prevWheelCompression] as [number, number, number, number],
      wheelWorldPoints: [
        { ...src.wheelWorldPoints[0] },
        { ...src.wheelWorldPoints[1] },
        { ...src.wheelWorldPoints[2] },
        { ...src.wheelWorldPoints[3] },
      ],
      wheelContactPoints: [
        src.wheelContactPoints[0] ? { ...src.wheelContactPoints[0] } : null,
        src.wheelContactPoints[1] ? { ...src.wheelContactPoints[1] } : null,
        src.wheelContactPoints[2] ? { ...src.wheelContactPoints[2] } : null,
        src.wheelContactPoints[3] ? { ...src.wheelContactPoints[3] } : null,
      ],
      wheelGrounded: [...src.wheelGrounded] as [boolean, boolean, boolean, boolean],
      events: [],
    };
  }

  dst.playerId = src.playerId;
  dst.playerName = src.playerName;
  dst.customization = src.customization;

  const ds = dst.state;
  ds.playerId = s.playerId;
  ds.position.x = s.position.x;
  ds.position.y = s.position.y;
  ds.position.z = s.position.z;
  ds.velocity.x = s.velocity.x;
  ds.velocity.y = s.velocity.y;
  ds.velocity.z = s.velocity.z;
  ds.angularVelocity.x = s.angularVelocity.x;
  ds.angularVelocity.y = s.angularVelocity.y;
  ds.angularVelocity.z = s.angularVelocity.z;
  ds.yaw = s.yaw;
  ds.pitch = s.pitch;
  ds.roll = s.roll;
  ds.steerAngle = s.steerAngle;
  ds.wheelSpin = s.wheelSpin;
  ds.speed = s.speed;
  ds.rpm = s.rpm;
  ds.gear = s.gear;
  ds.throttle = s.throttle;
  ds.brake = s.brake;
  ds.isBraking = s.isBraking;
  ds.tireSlip = s.tireSlip;
  ds.driftAngle = s.driftAngle;
  ds.groundedWheels = s.groundedWheels;
  for (let i = 0; i < 4; i++) ds.wheelCompression[i] = s.wheelCompression[i];
  ds.nitro = s.nitro;
  ds.turboRemainingSec = s.turboRemainingSec;
  ds.turboMaxSec = s.turboMaxSec;
  ds.turboBonusKmh = s.turboBonusKmh;
  ds.isDrifting = s.isDrifting;
  ds.isBoosting = s.isBoosting;
  ds.isGrounded = s.isGrounded;
  ds.surfaceType = s.surfaceType;
  ds.checkpointIndex = s.checkpointIndex;
  ds.lapProgress = s.lapProgress;
  ds.racePosition = s.racePosition;
  ds.finished = s.finished;
  ds.finishTimeMs = s.finishTimeMs;
  ds.respawnTimer = s.respawnTimer;
  ds.remainingRespawns = s.remainingRespawns;
  ds.maxRespawns = s.maxRespawns;
  ds.eliminated = s.eliminated;
  ds.lifeState = s.lifeState ?? 'active';
  ds.destroyedTimer = s.destroyedTimer ?? 0;
  ds.lightFlags = s.lightFlags ?? 0;
  ds.lastDestructionReason = s.lastDestructionReason;
  ds.spawnProtectionTimer = s.spawnProtectionTimer;
  ds.stunTimer = s.stunTimer;
  ds.squashTimer = s.squashTimer;
  ds.reverseControlTimer = s.reverseControlTimer;
  ds.foamTimer = s.foamTimer;
  ds.bubbleTimer = s.bubbleTimer;
  ds.gliderTimer = s.gliderTimer;
  ds.extraAirJumps = s.extraAirJumps;
  ds.ghostTimer = s.ghostTimer;
  ds.gripBoostTimer = s.gripBoostTimer;
  ds.driftAssistTimer = s.driftAssistTimer;
  ds.steerAssistTimer = s.steerAssistTimer;
  ds.stabilityTimer = s.stabilityTimer;
  ds.lowGravTimer = s.lowGravTimer;
  ds.activePowerUp = s.activePowerUp;
  ds.activePowerUpEffect = s.activePowerUpEffect;
  ds.effectTimer = s.effectTimer;
  ds.lastProcessedInputSeq = s.lastProcessedInputSeq;
  ds.jumpCooldown = s.jumpCooldown;
  ds.jumpAnimTimer = s.jumpAnimTimer;
  ds.landAnimTimer = s.landAnimTimer;
  ds.jumpCount = s.jumpCount;
  ds.fallsCount = s.fallsCount;
  ds.crashesCount = s.crashesCount;
  ds.stuntsCount = s.stuntsCount;
  ds.nearMissCount = s.nearMissCount;

  dst.respawnPos.x = src.respawnPos.x;
  dst.respawnPos.y = src.respawnPos.y;
  dst.respawnPos.z = src.respawnPos.z;
  dst.respawnYaw = src.respawnYaw;
  dst.lastValidProgress = src.lastValidProgress;
  dst.airTimeSec = src.airTimeSec;
  dst.coyoteTimer = src.coyoteTimer;
  dst.wasGrounded = src.wasGrounded;
  dst.onOil = src.onOil;
  dst.onIce = src.onIce;
  dst.onSlime = src.onSlime;
  dst.onConveyor = src.onConveyor;
  dst.onAntiGrav = src.onAntiGrav;
  dst.conveyorForce.x = src.conveyorForce.x;
  dst.conveyorForce.y = src.conveyorForce.y;
  dst.conveyorForce.z = src.conveyorForce.z;
  dst.externalForce.x = src.externalForce.x;
  dst.externalForce.y = src.externalForce.y;
  dst.externalForce.z = src.externalForce.z;
  dst.boostedEffectTimer = src.boostedEffectTimer;
  dst.teleportImmunityTimer = src.teleportImmunityTimer;
  dst.prevPosition.x = src.prevPosition.x;
  dst.prevPosition.y = src.prevPosition.y;
  dst.prevPosition.z = src.prevPosition.z;
  dst.pendingElimination = src.pendingElimination;
  dst.throttleSmoothed = src.throttleSmoothed;
  dst.brakeSmoothed = src.brakeSmoothed;
  dst.steerSmoothed = src.steerSmoothed;
  dst.nitroBlend = src.nitroBlend;
  dst.reverseHoldTimer = src.reverseHoldTimer;
  dst.shiftTimer = src.shiftTimer;
  dst.shiftCooldown = src.shiftCooldown;
  dst.prevSurface = src.prevSurface;
  for (let i = 0; i < 4; i++) {
    dst.prevWheelCompression[i] = src.prevWheelCompression[i];
    dst.wheelGrounded[i] = src.wheelGrounded[i];
  }
  dst.hitCooldowns = { ...src.hitCooldowns };
  dst.events.length = 0;
  return dst;
}

function resolveFallAttribution(
  ctx: VehicleSimContext,
  nowMs: number,
  explicitManual: boolean
): {
  cause: DeathCause;
  trapId?: TrapId;
  trapName?: string;
  attackerId?: string;
  attackerName?: string;
} {
  if (explicitManual) return { cause: 'manual_reset' };

  const windowMs = 4500;
  const trapAge = ctx.lastTrapHit ? nowMs - ctx.lastTrapHit.atMs : Infinity;
  const vehAge = ctx.lastVehicleHit ? nowMs - ctx.lastVehicleHit.atMs : Infinity;

  if (trapAge <= windowMs && trapAge <= vehAge && ctx.lastTrapHit) {
    return {
      cause: 'trap',
      trapId: ctx.lastTrapHit.trapId,
      trapName: ctx.lastTrapHit.trapName,
      attackerId: ctx.lastTrapHit.ownerId,
      attackerName: ctx.lastTrapHit.ownerName,
    };
  }
  if (vehAge <= windowMs && ctx.lastVehicleHit) {
    return {
      cause: 'vehicle',
      attackerId: ctx.lastVehicleHit.attackerId,
      attackerName: ctx.lastVehicleHit.attackerName,
    };
  }
  if (ctx.lastSurfaceHazard && nowMs - ctx.lastSurfaceHazard.atMs <= 3000) {
    return { cause: ctx.lastSurfaceHazard.kind };
  }
  return { cause: 'fall' };
}

export function destroyVehicle(
  ctx: VehicleSimContext,
  options: {
    respawnPenaltySec?: number;
    unlimitedRespawns?: boolean;
    raceElapsedMs: number;
  },
  attribution: {
    trapId?: TrapId;
    trapName: string;
    trapInstanceId?: string;
    ownerId?: string;
    ownerName?: string;
    lethalComponent?: string;
  }
): boolean {
  const s = ctx.state;
  const life = s.lifeState ?? 'active';
  if (s.finished || s.eliminated || life !== 'active' || s.spawnProtectionTimer > 0) {
    return false;
  }

  // Active shield absorbs one eligible lethal impact safely
  if (s.activePowerUpEffect === 'shield') {
    s.activePowerUpEffect = null;
    s.effectTimer = 0;
    const key = attribution.trapInstanceId ?? attribution.trapId ?? 'shield_hit';
    ctx.hitCooldowns[key] = 1.6;
    ctx.hitCooldowns['shield_grace'] = 0.75;
    s.velocity.y = Math.max(s.velocity.y, 6.0);
    s.isGrounded = false;
    ctx.events.push({ type: 'shield_block', trapId: attribution.trapId });
    return false;
  }

  if (ctx.hitCooldowns['shield_grace']) return false;

  s.crashesCount += 1;
  s.velocity = zeroVec();
  s.angularVelocity = zeroVec();
  s.speed = 0;
  s.rpm = 900;
  s.bubbleTimer = 0;
  s.gliderTimer = 0;
  s.foamTimer = 0;
  s.reverseControlTimer = 0;

  if (attribution.trapId && attribution.ownerId) {
    ctx.lastTrapHit = {
      trapId: attribution.trapId,
      trapName: attribution.trapName,
      ownerId: attribution.ownerId,
      ownerName: attribution.ownerName ?? 'Racer',
      atMs: options.raceElapsedMs,
    };
  }

  const hasRemaining = Boolean(options.unlimitedRespawns) || s.remainingRespawns > 0;
  if (!hasRemaining) {
    s.lifeState = 'destroyed';
    s.destroyedTimer = 0.55;
    s.respawnTimer = 0;
    ctx.pendingElimination = true;
    s.lastDestructionReason = attribution.trapName;
    ctx.events.push({
      type: 'destroyed',
      reason: attribution.trapName,
      trapId: attribution.trapId,
      trapName: attribution.trapName,
      attackerId: attribution.ownerId,
      attackerName: attribution.ownerName,
      eliminated: true,
      remainingRespawns: 0,
    });
    ctx.events.push({
      type: 'fall',
      cause: 'destroyed',
      eliminated: true,
      remainingRespawns: 0,
      trapId: attribution.trapId,
      trapName: attribution.trapName,
      attackerId: attribution.ownerId,
      attackerName: attribution.ownerName,
    });
    return true;
  }

  if (!options.unlimitedRespawns) {
    s.remainingRespawns = Math.max(0, s.remainingRespawns - 1);
  }
  s.lifeState = 'destroyed';
  s.destroyedTimer = 0.55;
  s.respawnTimer = Math.max(0.55, options.respawnPenaltySec ?? 1.15);
  ctx.pendingElimination = false;
  s.lastDestructionReason = attribution.trapName;

  ctx.events.push({
    type: 'destroyed',
    reason: attribution.trapName,
    trapId: attribution.trapId,
    trapName: attribution.trapName,
    attackerId: attribution.ownerId,
    attackerName: attribution.ownerName,
    eliminated: false,
    remainingRespawns: s.remainingRespawns,
  });
  ctx.events.push({
    type: 'fall',
    cause: 'destroyed',
    eliminated: false,
    remainingRespawns: s.remainingRespawns,
    trapId: attribution.trapId,
    trapName: attribution.trapName,
    attackerId: attribution.ownerId,
    attackerName: attribution.ownerName,
  });
  return true;
}

function handleVehicleFallOut(
  ctx: VehicleSimContext,
  options: {
    respawnPenaltySec?: number;
    unlimitedRespawns?: boolean;
    raceElapsedMs: number;
  },
  explicitManual: boolean
): void {
  const s = ctx.state;
  if (s.eliminated || s.lifeState === 'destroyed' || s.respawnTimer > 0) return;
  s.fallsCount += 1;
  s.velocity = zeroVec();
  s.angularVelocity = zeroVec();
  s.bubbleTimer = 0;
  s.gliderTimer = 0;

  const attr = resolveFallAttribution(ctx, options.raceElapsedMs, explicitManual);

  if (!options.unlimitedRespawns && s.remainingRespawns <= 0) {
    s.eliminated = true;
    s.lifeState = 'eliminated';
    s.respawnTimer = 0;
    s.destroyedTimer = 0;
    ctx.pendingElimination = false;
    ctx.events.push({
      type: 'fall',
      cause: attr.cause === 'manual_reset' ? 'eliminated' : attr.cause,
      eliminated: true,
      remainingRespawns: 0,
      trapId: attr.trapId,
      trapName: attr.trapName,
      attackerId: attr.attackerId,
      attackerName: attr.attackerName,
    });
    return;
  }

  if (!options.unlimitedRespawns) {
    s.remainingRespawns = Math.max(0, s.remainingRespawns - 1);
  }
  s.lifeState = 'respawning';
  s.destroyedTimer = 0;
  ctx.pendingElimination = false;
  s.respawnTimer = explicitManual
    ? Math.max(0.4, (options.respawnPenaltySec ?? 1.4) * 0.65)
    : options.respawnPenaltySec ?? 1.4;

  ctx.events.push({
    type: 'fall',
    cause: attr.cause,
    eliminated: false,
    remainingRespawns: s.remainingRespawns,
    trapId: attr.trapId,
    trapName: attr.trapName,
    attackerId: attr.attackerId,
    attackerName: attr.attackerName,
  });
}

/**
 * Steps a single vehicle using physical forces, 4-wheel raycast suspension,
 * 6-speed automatic transmission, Pacejka-style tire grip, rear-slip drifting,
 * host max-speed enforcement, respawn tracking, gadget surfaces, and sub-stepped collisions.
 */
export function stepVehiclePhysics(
  ctx: VehicleSimContext,
  input: InputFrame,
  track: TrackDefinition,
  options: {
    dt?: number;
    nitroStrength?: number;
    nitroEnabled?: boolean;
    maxSpeedKmh?: number;
    turboSpeedBonusKmh?: number;
    turboDurationSec?: number;
    turboRechargeEnabled?: boolean;
    maxBoostedSpeedKmh?: number;
    jumpForce?: number;
    jumpCooldownSec?: number;
    respawnPenaltySec?: number;
    spawnProtectionSec?: number;
    unlimitedRespawns?: boolean;
    raceElapsedMs: number;
    allowControl: boolean;
    gadgets?: GadgetInstance[];
    gadgetStates?: Map<string, GadgetDynamicState>;
    physicsOverrides?: Partial<VehiclePhysicsConfig>;
    weatherTractionMul?: number;
    weatherBrakeMul?: number;
  }
): void {
  const dt = clamp(options.dt ?? FIXED_DT, 0.001, 0.05);
  const s = ctx.state;
  ctx.events = [];
  ctx.prevPosition.x = s.position.x;
  ctx.prevPosition.y = s.position.y;
  ctx.prevPosition.z = s.position.z;

  if (s.eliminated || s.lifeState === 'eliminated') {
    s.eliminated = true;
    s.lifeState = 'eliminated';
    s.speed = 0;
    s.rpm = 900;
    s.velocity = zeroVec();
    s.lastProcessedInputSeq = Math.max(s.lastProcessedInputSeq, input.seq);
    return;
  }

  // Handle destroyed explosion window before entering respawning/eliminated
  if (s.lifeState === 'destroyed') {
    s.destroyedTimer = Math.max(0, (s.destroyedTimer ?? 0) - dt);
    s.velocity = zeroVec();
    s.angularVelocity = zeroVec();
    s.speed = 0;
    s.rpm = 900;
    s.lightFlags = LIGHT_HAZARD;
    s.lastProcessedInputSeq = Math.max(s.lastProcessedInputSeq, input.seq);
    if (s.destroyedTimer === 0) {
      if (ctx.pendingElimination) {
        ctx.pendingElimination = false;
        s.eliminated = true;
        s.lifeState = 'eliminated';
        s.respawnTimer = 0;
      } else {
        s.lifeState = 'respawning';
        s.respawnTimer = Math.max(0.2, s.respawnTimer);
      }
    }
    return;
  }

  // Tick cooldowns & status timers
  if (ctx.teleportImmunityTimer > 0) ctx.teleportImmunityTimer = Math.max(0, ctx.teleportImmunityTimer - dt);
  if (ctx.boostedEffectTimer > 0) ctx.boostedEffectTimer = Math.max(0, ctx.boostedEffectTimer - dt);
  if (ctx.coyoteTimer > 0) ctx.coyoteTimer = Math.max(0, ctx.coyoteTimer - dt);
  if (ctx.shiftTimer > 0) ctx.shiftTimer = Math.max(0, ctx.shiftTimer - dt);
  if (ctx.shiftCooldown > 0) ctx.shiftCooldown = Math.max(0, ctx.shiftCooldown - dt);
  if (s.spawnProtectionTimer > 0) s.spawnProtectionTimer = Math.max(0, s.spawnProtectionTimer - dt);
  if (s.jumpCooldown > 0) s.jumpCooldown = Math.max(0, s.jumpCooldown - dt);
  if (s.jumpAnimTimer > 0) s.jumpAnimTimer = Math.max(0, s.jumpAnimTimer - dt);
  if (s.landAnimTimer > 0) s.landAnimTimer = Math.max(0, s.landAnimTimer - dt);
  if (s.stunTimer > 0) s.stunTimer = Math.max(0, s.stunTimer - dt);
  if (s.squashTimer > 0) s.squashTimer = Math.max(0, s.squashTimer - dt);
  if (s.reverseControlTimer > 0) s.reverseControlTimer = Math.max(0, s.reverseControlTimer - dt);
  if (s.foamTimer > 0) s.foamTimer = Math.max(0, s.foamTimer - dt);
  if (s.bubbleTimer > 0) s.bubbleTimer = Math.max(0, s.bubbleTimer - dt);
  if (s.gliderTimer > 0) s.gliderTimer = Math.max(0, s.gliderTimer - dt);
  if (s.ghostTimer > 0) s.ghostTimer = Math.max(0, s.ghostTimer - dt);
  if (s.gripBoostTimer > 0) s.gripBoostTimer = Math.max(0, s.gripBoostTimer - dt);
  if (s.driftAssistTimer > 0) s.driftAssistTimer = Math.max(0, s.driftAssistTimer - dt);
  if (s.steerAssistTimer > 0) s.steerAssistTimer = Math.max(0, s.steerAssistTimer - dt);
  if (s.stabilityTimer > 0) s.stabilityTimer = Math.max(0, s.stabilityTimer - dt);
  if (s.lowGravTimer > 0) s.lowGravTimer = Math.max(0, s.lowGravTimer - dt);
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
    s.lifeState = 'respawning';
    s.respawnTimer = Math.max(0, s.respawnTimer - dt);
    s.velocity.x = 0;
    s.velocity.y = 0;
    s.velocity.z = 0;
    s.angularVelocity.x = 0;
    s.angularVelocity.y = 0;
    s.angularVelocity.z = 0;
    s.speed = 0;
    s.rpm = 900;
    if (s.respawnTimer === 0) {
      s.position = { ...ctx.respawnPos, y: ctx.respawnPos.y + 0.55 };
      s.yaw = ctx.respawnYaw;
      s.pitch = 0;
      s.roll = 0;
      s.stunTimer = 0;
      s.reverseControlTimer = 0;
      s.foamTimer = 0;
      s.spawnProtectionTimer = options.spawnProtectionSec ?? 2.0;
      s.isGrounded = true;
      s.groundedWheels = 4;
      s.gear = 1;
      s.lifeState = 'active';
      s.destroyedTimer = 0;
      s.lastDestructionReason = undefined;
      ctx.wasGrounded = true;
      ctx.lastTrapHit = undefined;
      ctx.lastVehicleHit = undefined;
      ctx.lastSurfaceHazard = undefined;
    }
    return;
  }

  // Manual reset (R) consumes an available respawn cleanly
  if (options.allowControl && input.reset && !s.finished) {
    handleVehicleFallOut(ctx, options, true);
    return;
  }

  const model = VEHICLE_CATALOG[ctx.customization.modelId] ?? VEHICLE_CATALOG.sports;
  const cfg = resolveVehiclePhysicsConfig(ctx.customization.modelId, options.physicsOverrides);
  const nitroEnabled = options.nitroEnabled ?? true;
  const nitroMul = options.nitroStrength ?? 1.0;

  // Power-up & Host Max Speed configuration
  const isGiant = s.activePowerUpEffect === 'giant';
  const isShrink = s.activePowerUpEffect === 'shrink';
  const scaleFactor = isGiant ? 1.38 : isShrink ? 0.68 : 1.0;
  const effMass = cfg.mass * (isGiant ? 1.7 : isShrink ? 0.72 : 1.0);

  const hasHostLimit = typeof options.maxSpeedKmh === 'number';
  const configuredMaxMs = hasHostLimit
    ? clamp(options.maxSpeedKmh!, 30, 180) * KMH_TO_MS
    : cfg.maxSpeed;
  const maxSpeed = configuredMaxMs * (isGiant ? 1.04 : isShrink ? 1.03 : 1.0);
  const resolvedBonusKmh = clamp(
    options.turboSpeedBonusKmh ??
      (typeof options.maxBoostedSpeedKmh === 'number'
        ? Math.max(0, options.maxBoostedSpeedKmh - (options.maxSpeedKmh ?? maxSpeed / KMH_TO_MS))
        : 20),
    0,
    100
  );
  const resolvedTurboMaxSec = clamp(options.turboDurationSec ?? s.turboMaxSec ?? 3, 0, 30);
  const turboRechargeEnabled = options.turboRechargeEnabled ?? false;
  s.turboMaxSec = resolvedTurboMaxSec;
  s.turboBonusKmh = resolvedBonusKmh;
  if (resolvedTurboMaxSec <= 0) {
    s.turboRemainingSec = 0;
  } else {
    s.turboRemainingSec = clamp(s.turboRemainingSec, 0, resolvedTurboMaxSec);
  }
  const boostHeadroomMs = resolvedBonusKmh * KMH_TO_MS;

  const canControl = options.allowControl && s.stunTimer <= 0 && !s.finished && s.bubbleTimer <= 0;
  const rawThrottleCmd = canControl ? clamp(input.throttle, -1, 1) : 0;
  const rawSteerInput = canControl ? clamp(input.steer, -1, 1) : 0;
  const rawSteerCmd = s.reverseControlTimer > 0 ? -rawSteerInput : rawSteerInput;
  const handbrake = canControl ? input.handbrake : false;
  const wantNitro = nitroEnabled && canControl ? input.nitro : false;
  const wantJump = canControl ? Boolean(input.jump) : false;

  const fwdX = Math.sin(s.yaw);
  const fwdZ = Math.cos(s.yaw);
  const rightX = Math.cos(s.yaw);
  const rightZ = -Math.sin(s.yaw);

  let vFwd = s.velocity.x * fwdX + s.velocity.z * fwdZ;
  let vLat = s.velocity.x * rightX + s.velocity.z * rightZ;

  // 1. Frame-rate-independent digital input conditioning
  let desiredGas = 0;
  let desiredBrake = 0;
  let wantsReverseDrive = false;
  if (rawThrottleCmd > 0.02) {
    desiredGas = rawThrottleCmd;
    ctx.reverseHoldTimer = 0;
  } else if (rawThrottleCmd < -0.02) {
    if (vFwd > 1.2) {
      desiredBrake = -rawThrottleCmd;
      ctx.reverseHoldTimer = 0;
    } else if (vFwd > -0.4 && ctx.reverseHoldTimer < 0.14) {
      desiredBrake = -rawThrottleCmd;
      ctx.reverseHoldTimer += dt;
    } else {
      wantsReverseDrive = true;
      desiredGas = -rawThrottleCmd;
    }
  } else {
    ctx.reverseHoldTimer = 0;
  }

  ctx.throttleSmoothed = lerp(
    ctx.throttleSmoothed,
    desiredGas,
    1 - Math.exp(-cfg.throttleResponseRate * dt)
  );
  ctx.brakeSmoothed = lerp(
    ctx.brakeSmoothed,
    desiredBrake,
    1 - Math.exp(-cfg.brakeResponseRate * dt)
  );
  s.throttle = ctx.throttleSmoothed;
  s.brake = ctx.brakeSmoothed;
  s.isBraking = ctx.brakeSmoothed > 0.1 || (handbrake && Math.abs(vFwd) > 1.0);

  const steerRate =
    Math.abs(rawSteerCmd) > Math.abs(ctx.steerSmoothed) ? cfg.steerInputRate : cfg.steerReturnRate;
  ctx.steerSmoothed = lerp(ctx.steerSmoothed, rawSteerCmd, 1 - Math.exp(-steerRate * dt));

  const speedNorm = clamp(Math.abs(vFwd) / Math.max(10, maxSpeed * 0.9), 0, 1);
  const maxSteerAngle = lerp(cfg.maxSteerAngleLowSpeed, cfg.maxSteerAngleHighSpeed, speedNorm);
  s.steerAngle = lerp(
    s.steerAngle,
    ctx.steerSmoothed * maxSteerAngle,
    1 - Math.exp(-16 * dt)
  );

  // Authoritative relative Turbo reserve management (never refills unless explicitly enabled)
  const turboActiveAllowed = nitroEnabled && resolvedTurboMaxSec > 0 && resolvedBonusKmh > 0;
  const canBoost = turboActiveAllowed && wantNitro && s.turboRemainingSec > 0.001;
  s.isBoosting = canBoost || ctx.boostedEffectTimer > 0;
  ctx.nitroBlend = lerp(
    ctx.nitroBlend,
    s.isBoosting ? 1 : 0,
    1 - Math.exp(-cfg.nitroRampRate * dt)
  );
  if (canBoost) {
    s.turboRemainingSec = Math.max(0, s.turboRemainingSec - dt);
    if (s.turboRemainingSec < 1e-6) s.turboRemainingSec = 0;
  } else if (turboRechargeEnabled && resolvedTurboMaxSec > 0 && nitroEnabled) {
    s.turboRemainingSec = Math.min(resolvedTurboMaxSec, s.turboRemainingSec + 0.12 * dt);
  }
  s.nitro =
    resolvedTurboMaxSec > 0
      ? clamp((s.turboRemainingSec / resolvedTurboMaxSec) * 100, 0, 100)
      : 0;

  // Apply track conveyor/bounce/lowGrav zones at elapsedMs
  const tSec = options.raceElapsedMs * 0.001;
  if (track.conveyorZones) {
    for (const cz of track.conveyorZones) {
      if (Math.abs(s.position.y - cz.center.y) > 2.5) continue;
      const dx = s.position.x - cz.center.x;
      const dz = s.position.z - cz.center.z;
      const cosR = Math.cos(-cz.rotationY);
      const sinR = Math.sin(-cz.rotationY);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      if (Math.abs(lx) <= cz.halfX && Math.abs(lz) <= cz.halfZ) {
        ctx.onConveyor = true;
        ctx.conveyorForce.x = cz.dirX * cz.force;
        ctx.conveyorForce.z = cz.dirZ * cz.force;
      }
    }
  }
  if (track.bounceZones && s.isGrounded) {
    for (const bz of track.bounceZones) {
      if (
        Math.hypot(s.position.x - bz.center.x, s.position.z - bz.center.z) <= bz.radius &&
        Math.abs(s.position.y - bz.center.y) < 2.2
      ) {
        s.velocity.y = Math.max(s.velocity.y, bz.impulseY);
        s.isGrounded = false;
      }
    }
  }
  if (track.lowGravZones) {
    for (const lg of track.lowGravZones) {
      if (
        Math.hypot(s.position.x - lg.center.x, s.position.z - lg.center.z) <= lg.radius &&
        Math.abs(s.position.y - lg.center.y) < 16
      ) {
        ctx.onAntiGrav = true;
      }
    }
  }

  // Check moving track platforms + driveable gadgets as valid surfaces
  const sampleAllSurfaces = (px: number, py: number, pz: number, maxStepUp: number) => {
    const roadHit = queryTrackSurface(track, px, py, pz, maxStepUp, 0.25, options.raceElapsedMs);
    const gadHit = queryGadgetSurface(options.gadgets, options.gadgetStates, px, py, pz, maxStepUp);

    let platHitY = -Infinity;
    let platVelX = 0;
    let platVelY = 0;
    let platVelZ = 0;
    if (track.movingPlatforms) {
      for (const mp of track.movingPlatforms) {
        const osc = Math.sin(tSec * mp.speed + (mp.phaseOffset ?? 0)) * mp.amplitude;
        const dOsc = Math.cos(tSec * mp.speed + (mp.phaseOffset ?? 0)) * mp.amplitude * mp.speed;
        const mx = mp.center.x + (mp.axis === 'x' ? osc : 0);
        const my = mp.center.y + (mp.axis === 'y' ? osc : 0);
        const mz = mp.center.z + (mp.axis === 'z' ? osc : 0);
        if (Math.abs(px - mx) <= mp.halfX + 0.3 && Math.abs(pz - mz) <= mp.halfZ + 0.3 && my <= py + maxStepUp) {
          if (my > platHitY) {
            platHitY = my;
            platVelX = mp.axis === 'x' ? dOsc : 0;
            platVelY = mp.axis === 'y' ? dOsc : 0;
            platVelZ = mp.axis === 'z' ? dOsc : 0;
          }
        }
      }
    }

    let chosenY = roadHit ? roadHit.surfaceY : -Infinity;
    let chosenNormal = roadHit ? roadHit.normal : { x: 0, y: 1, z: 0 };
    let source: 'road' | 'gadget' | 'platform' | 'none' = roadHit ? 'road' : 'none';
    let carryX = 0;
    let carryY = 0;
    let carryZ = 0;

    if (gadHit && gadHit.surfaceY > chosenY) {
      chosenY = gadHit.surfaceY;
      chosenNormal = gadHit.normal;
      source = 'gadget';
      carryX = gadHit.carriedVelX;
      carryY = gadHit.carriedVelY;
      carryZ = gadHit.carriedVelZ;
    }
    if (platHitY > chosenY) {
      chosenY = platHitY;
      chosenNormal = { x: 0, y: 1, z: 0 };
      source = 'platform';
      carryX = platVelX;
      carryY = platVelY;
      carryZ = platVelZ;
    }

    return {
      roadHit,
      gadHit,
      source,
      surfaceY: chosenY,
      normal: chosenNormal,
      carryX,
      carryY,
      carryZ,
    };
  };

  // 2. 4-Wheel Independent Raycast Suspension Probe
  const halfTrack = model.width * 0.48 * scaleFactor;
  const halfWheelbase = model.length * 0.35 * scaleFactor;
  const wheelOffX = [-halfTrack, halfTrack, -halfTrack, halfTrack];
  const wheelOffZ = [halfWheelbase, halfWheelbase, -halfWheelbase, -halfWheelbase];
  const restLen = cfg.suspensionRestLength * scaleFactor;
  const rideHeight = 0.36 * scaleFactor;

  let centerProbe = sampleAllSurfaces(s.position.x, s.position.y, s.position.z, 2.2);

  let groundedCount = 0;
  let highestWheelSurfaceY = -Infinity;
  let detectedZoneSurface: SurfaceKind | null = null;
  let bankAngleSum = 0;

  for (let i = 0; i < 4; i++) {
    const wx = s.position.x + rightX * wheelOffX[i] + fwdX * wheelOffZ[i];
    const wz = s.position.z + rightZ * wheelOffX[i] + fwdZ * wheelOffZ[i];
    const pitchDrop = -wheelOffZ[i] * Math.sin(s.pitch);
    const rollDrop = wheelOffX[i] * Math.sin(s.roll);
    const wy = s.position.y + pitchDrop + rollDrop;

    ctx.wheelWorldPoints[i].x = wx;
    ctx.wheelWorldPoints[i].y = wy;
    ctx.wheelWorldPoints[i].z = wz;

    const wp = sampleAllSurfaces(wx, wy + 0.35, wz, 2.0);
    if (wp.source !== 'none') {
      const clearance = wy - wp.surfaceY;
      if (clearance <= rideHeight + restLen * 0.72 && clearance >= -1.2 && s.velocity.y <= 5.5) {
        groundedCount += 1;
        ctx.wheelGrounded[i] = true;
        ctx.wheelContactPoints[i] = { x: wx, y: wp.surfaceY, z: wz };

        const targetComp = clamp(
          (rideHeight + restLen * 0.45 - clearance) / cfg.suspensionMaxTravel,
          0,
          1
        );
        ctx.prevWheelCompression[i] = s.wheelCompression[i];
        s.wheelCompression[i] = lerp(s.wheelCompression[i], targetComp, 1 - Math.exp(-22 * dt));

        if (wp.roadHit) {
          bankAngleSum += wp.roadHit.segment.bankAngle ?? 0;
          if (wp.roadHit.surfaceOverride) detectedZoneSurface = wp.roadHit.surfaceOverride;
        }
        if (wp.surfaceY > highestWheelSurfaceY) highestWheelSurfaceY = wp.surfaceY;
      } else {
        ctx.wheelGrounded[i] = false;
        ctx.wheelContactPoints[i] = null;
        ctx.prevWheelCompression[i] = s.wheelCompression[i];
        s.wheelCompression[i] = lerp(s.wheelCompression[i], 0, 1 - Math.exp(-12 * dt));
      }
    } else {
      ctx.wheelGrounded[i] = false;
      ctx.wheelContactPoints[i] = null;
      ctx.prevWheelCompression[i] = s.wheelCompression[i];
      s.wheelCompression[i] = lerp(s.wheelCompression[i], 0, 1 - Math.exp(-12 * dt));
    }
  }

  const frontRollDelta = s.wheelCompression[0] - s.wheelCompression[1];
  const rearRollDelta = s.wheelCompression[2] - s.wheelCompression[3];
  const antiRollTorqueX = (frontRollDelta + rearRollDelta) * cfg.antiRollStiffness * 0.0005;

  const avgCompJump =
    (Math.max(0, s.wheelCompression[0] - ctx.prevWheelCompression[0]) +
      Math.max(0, s.wheelCompression[1] - ctx.prevWheelCompression[1]) +
      Math.max(0, s.wheelCompression[2] - ctx.prevWheelCompression[2]) +
      Math.max(0, s.wheelCompression[3] - ctx.prevWheelCompression[3])) *
    0.25;
  if (groundedCount >= 2 && avgCompJump > 0.16 && ctx.wasGrounded) {
    ctx.events.push({ type: 'suspension_thump', intensity: clamp(avgCompJump * 2.5, 0.2, 1.0) });
  }

  s.groundedWheels = groundedCount;

  // Resolve effective surface type
  if (ctx.onSlime) s.surfaceType = 'slime';
  else if (ctx.onOil) s.surfaceType = 'oil';
  else if (ctx.onIce) s.surfaceType = 'ice';
  else if (ctx.onAntiGrav) s.surfaceType = 'antigrav';
  else if (ctx.onConveyor) s.surfaceType = 'conveyor';
  else if (centerProbe.gadHit?.isHighGrip) s.surfaceType = 'asphalt';
  else if (detectedZoneSurface) s.surfaceType = detectedZoneSurface;
  else if (centerProbe.roadHit?.surfaceOverride) s.surfaceType = centerProbe.roadHit.surfaceOverride;
  else s.surfaceType = 'normal';
  ctx.prevSurface = s.surfaceType;

  if (s.surfaceType === 'ice' || s.surfaceType === 'oil') {
    ctx.lastSurfaceHazard = { kind: s.surfaceType, atMs: options.raceElapsedMs };
  }

  const surfSpec = SURFACE_PHYSICS[s.surfaceType] ?? SURFACE_PHYSICS.normal;
  const gripBuffMul = s.gripBoostTimer > 0 ? 1.45 : 1.0;
  const weatherTractMul = clamp(options.weatherTractionMul ?? 1.0, 0.58, 1.0);
  const weatherBrakeMul = clamp(options.weatherBrakeMul ?? 1.0, 0.7, 1.0);
  // Anti-stacking traction floor guarantees drivable recovery even in Snow + Oil/Ice
  const effLongGripFloor = Math.max(0.28, surfSpec.longitudinalGrip * weatherTractMul) * gripBuffMul;
  const effLatGripFloor = Math.max(0.24, surfSpec.lateralGrip * weatherTractMul) * gripBuffMul;
  const effAccelMul = surfSpec.accelMultiplier * Math.max(0.86, weatherTractMul);

  const nearSurface =
    centerProbe.source !== 'none' &&
    s.position.y <= centerProbe.surfaceY + rideHeight + 0.34 &&
    s.velocity.y <= 5.5;
  const groundedNow = nearSurface || (groundedCount >= 2 && s.velocity.y <= 5.5);

  // 3. Transmission & RPM (automatically adapts cleanly to configured host maxSpeedKmh!)
  const effWheelRadius = Math.max(0.28, model.wheelRadius);
  const wheelOmega = Math.abs(vFwd) / effWheelRadius;
  const wheelRpm = (wheelOmega * 60) / (2 * Math.PI);
  const rpmSpeedNormScale = clamp(40 / Math.max(10, maxSpeed), 0.75, 2.2);

  if (wantsReverseDrive) {
    if (s.gear !== -1) {
      ctx.events.push({ type: 'gear_shift', fromGear: s.gear, toGear: -1, upshift: false });
      s.gear = -1;
      ctx.shiftTimer = cfg.shiftDurationSec;
    }
  } else {
    if (s.gear < 1) {
      s.gear = 1;
      ctx.shiftCooldown = cfg.shiftCooldownSec;
    }
    const gearRatio = cfg.gearRatios[s.gear + 1] ?? 1.0;
    const coupledRpm = wheelRpm * Math.abs(gearRatio) * cfg.finalDrive * rpmSpeedNormScale;

    if (groundedNow && ctx.shiftCooldown <= 0) {
      if (coupledRpm > cfg.shiftUpRpm && s.gear < 6 && ctx.throttleSmoothed > 0.2) {
        const prevG = s.gear;
        s.gear += 1;
        ctx.shiftTimer = cfg.shiftDurationSec;
        ctx.shiftCooldown = cfg.shiftCooldownSec;
        ctx.events.push({ type: 'gear_shift', fromGear: prevG, toGear: s.gear, upshift: true });
      } else if (coupledRpm < cfg.shiftDownRpm && s.gear > 1) {
        const prevG = s.gear;
        s.gear -= 1;
        ctx.shiftTimer = cfg.shiftDurationSec * 0.85;
        ctx.shiftCooldown = cfg.shiftCooldownSec;
        ctx.events.push({ type: 'gear_shift', fromGear: prevG, toGear: s.gear, upshift: false });
      }
    }
  }

  const activeGearIndex = s.gear === -1 ? 0 : clamp(s.gear + 1, 2, cfg.gearRatios.length - 1);
  const activeGearRatio = Math.abs(cfg.gearRatios[activeGearIndex] ?? 1.2);
  const driveWheelRpm = (Math.abs(vFwd) / effWheelRadius) * (60 / (2 * Math.PI));
  const mechanicalRpm = driveWheelRpm * activeGearRatio * cfg.finalDrive * rpmSpeedNormScale;
  const clutchSlipRpm =
    cfg.idleRpm +
    ctx.throttleSmoothed * 2400 * (1 - clamp(Math.abs(vFwd) / 6.5, 0, 1)) +
    (canBoost ? 480 : 0);
  const freeRevTarget =
    groundedNow
      ? Math.max(mechanicalRpm, clutchSlipRpm)
      : cfg.idleRpm + ctx.throttleSmoothed * (cfg.redlineRpm - cfg.idleRpm) * 0.92;
  const clampedTargetRpm = clamp(
    ctx.shiftTimer > 0 ? freeRevTarget * 0.86 : freeRevTarget,
    cfg.idleRpm,
    cfg.maxRpm
  );
  const prevRpm = s.rpm;
  s.rpm = lerp(s.rpm, clampedTargetRpm, 1 - Math.exp(-(clampedTargetRpm > s.rpm ? 14 : 9.5) * dt));

  if (prevRpm > 5400 && rawThrottleCmd <= 0.05 && ctx.throttleSmoothed > 0.4 && Math.random() < 0.35) {
    ctx.events.push({ type: 'exhaust_pop', intensity: clamp((prevRpm - 4500) / 3000, 0.3, 1.0) });
  }

  // 4. Longitudinal & Lateral Forces
  let longForce = 0;
  let longAccelApplied = 0;
  let driftSlipScore = 0;

  const drifting =
    groundedNow &&
    handbrake &&
    Math.abs(vFwd) > Math.min(cfg.driftEntrySpeed, maxSpeed * 0.45) &&
    Math.abs(ctx.steerSmoothed) > 0.12;
  s.isDrifting = drifting;

  if (groundedNow) {
    const torqueFactor = sampleTorqueCurve(s.rpm, cfg.torqueCurve);
    const relativeBoostTarget = Math.min(
      maxSpeed + boostHeadroomMs,
      Math.max(0, vFwd) + boostHeadroomMs
    );
    const topTarget = canBoost
      ? relativeBoostTarget
      : maxSpeed + (ctx.boostedEffectTimer > 0 ? ctx.nitroBlend * boostHeadroomMs : 0);
    const effReverseMax = Math.min(cfg.reverseMaxSpeed, maxSpeed * 0.65);

    if (wantsReverseDrive) {
      if (vFwd > -effReverseMax) {
        const revFactor = clamp(1 - Math.max(0, -vFwd) / Math.max(4, effReverseMax), 0.15, 1);
        const rawForce =
          (cfg.enginePeakTorque *
            Math.abs(cfg.gearRatios[0]) *
            cfg.finalDrive *
            0.42 *
            ctx.throttleSmoothed *
            revFactor) /
          effWheelRadius;
        longForce -= rawForce * effAccelMul;
      }
    } else if (ctx.throttleSmoothed > 0.02 || canBoost) {
      const shiftCut = ctx.shiftTimer > 0 ? 0.35 : 1.0;
      const throttleOrBoost = Math.max(ctx.throttleSmoothed, canBoost ? 0.85 : 0);
      // Regulate propulsion smoothly as forward speed approaches host topTarget (without clipping external forces!)
      const taperSpan = canBoost
        ? Math.max(3.5, Math.min(6.0, Math.max(4.0, boostHeadroomMs * 0.75)))
        : Math.max(5.5, topTarget * 0.36);
      const speedTaper = clamp((topTarget - vFwd) / taperSpan, 0, 1.05);
      const bonusForceScale = clamp(boostHeadroomMs / 8, 0.5, 1.35);
      const gearTorque =
        (cfg.enginePeakTorque *
          torqueFactor *
          activeGearRatio *
          cfg.finalDrive *
          (1 + ctx.nitroBlend * (cfg.nitroTorqueMultiplier - 1) * bonusForceScale * nitroMul)) /
        effWheelRadius;
      const nitroPush = canBoost ? ctx.nitroBlend * cfg.nitroExtraForce * 0.96 * bonusForceScale * nitroMul : 0;
      longForce +=
        (gearTorque * throttleOrBoost + nitroPush) *
        shiftCut *
        speedTaper *
        effAccelMul;
    }

    if (ctx.brakeSmoothed > 0.02) {
      const absPulse = vFwd > 6 ? 1 - (1 - cfg.absAssist) * 0.18 : 1;
      longForce -=
        Math.sign(vFwd) *
        cfg.brakeForce *
        ctx.brakeSmoothed *
        absPulse *
        effLongGripFloor *
        weatherBrakeMul;
    }

    if (handbrake && !drifting && Math.abs(vFwd) > 0.2) {
      longForce -=
        Math.sign(vFwd) * cfg.handbrakeForce * effLongGripFloor * weatherBrakeMul;
    }

    if (!canBoost && ctx.boostedEffectTimer <= 0 && vFwd > maxSpeed + 0.12) {
      // Smooth aerodynamic return toward maxSpeed when turbo ends/expires
      longForce -= (vFwd - maxSpeed) * effMass * 0.72;
    }

    if (ctx.throttleSmoothed <= 0.05 && ctx.brakeSmoothed <= 0.05) {
      const engBrake =
        -Math.sign(vFwd) *
        cfg.engineBrakingCoeff *
        activeGearRatio *
        clamp(Math.abs(vFwd) / 6, 0, 1);
      longForce += engBrake;
    }

    const normalLoad = effMass * Math.abs(cfg.gravity) + cfg.downforceCoeff * vFwd * vFwd;
    const rollResist =
      -Math.sign(vFwd) *
      normalLoad *
      cfg.rollingResistanceCoeff *
      surfSpec.rollingResistance *
      clamp(Math.abs(vFwd) / 1.5, 0, 1);
    const aeroDrag = -0.5 * 1.225 * cfg.aeroDragCoeff * vFwd * Math.abs(vFwd);

    // Gentle aerodynamic limiter ONLY when gently above topTarget while not hit by a big external impulse
    let overspeedDrag = 0;
    if (vFwd > topTarget && ctx.throttleSmoothed > 0.05) {
      overspeedDrag = -(vFwd - topTarget) * effMass * 2.1;
    }

    longForce += rollResist + aeroDrag + overspeedDrag;
    longAccelApplied = longForce / effMass;
    const prevVFwd = vFwd;
    vFwd += longAccelApplied * dt;
    if (ctx.throttleSmoothed <= 0.05 && ctx.brakeSmoothed <= 0.05 && prevVFwd * vFwd < 0) {
      vFwd = 0;
    }
    if (ctx.brakeSmoothed > 0.05 && prevVFwd > 0 && vFwd < 0) {
      vFwd = 0;
    }

    // 5. Lateral Tire Physics, Steering & Real Rear-Slip Drifting
    const dirSign = vFwd >= -0.4 ? 1 : -1;
    const steerAngleActual = -ctx.steerSmoothed * maxSteerAngle * dirSign;

    const effLatGrip = effLatGripFloor * (s.steerAssistTimer > 0 ? 1.25 : 1.0);
    const frontLatGrip =
      cfg.lateralTireGrip *
      effLatGrip *
      (1 - clamp(speedNorm * cfg.understeerFactor, 0, 0.35));
    const rearLatGrip =
      cfg.lateralTireGrip *
      effLatGrip *
      (drifting
        ? cfg.driftRearGripFactor * (s.driftAssistTimer > 0 ? 1.35 : 1.0)
        : 1 - clamp(speedNorm * cfg.oversteerFactor, 0, 0.2));

    const speedTurnScale = clamp(Math.abs(vFwd) / 6.5, 0.25, 1.0);
    const idealYawRate =
      (Math.abs(vFwd) / Math.max(2.2, halfWheelbase * 2)) *
      Math.tan(steerAngleActual) *
      (drifting ? 1.28 : 1.06) *
      speedTurnScale;

    const yawDiff = idealYawRate - s.angularVelocity.y;
    const yawResp = (drifting ? 9.5 : 13.5) * effLatGrip;
    s.angularVelocity.y += yawDiff * (1 - Math.exp(-yawResp * dt));

    if (s.stabilityTimer > 0) {
      s.angularVelocity.y *= Math.exp(-6 * dt);
    }

    if (surfSpec.stabilityWobble > 0 && s.gripBoostTimer <= 0 && Math.abs(vFwd) > 7) {
      s.angularVelocity.y +=
        Math.sin(options.raceElapsedMs * 0.015) * surfSpec.stabilityWobble * 2.4 * dt;
    }

    if (drifting) {
      if (turboRechargeEnabled && nitroEnabled && resolvedTurboMaxSec > 0) {
        s.turboRemainingSec = Math.min(resolvedTurboMaxSec, s.turboRemainingSec + 0.25 * dt);
      }
      const targetSlideVel =
        -Math.sign(ctx.steerSmoothed) * clamp(Math.abs(vFwd) * 0.3, 2.5, 11.5);
      vLat = lerp(vLat, targetSlideVel, 1 - Math.exp(-5.2 * dt));
      vFwd *= Math.max(0.95, 1 - 0.16 * dt);
    }

    s.yaw = normalizeAngle(s.yaw + s.angularVelocity.y * dt);

    const latDamping = (frontLatGrip * 0.45 + rearLatGrip * 0.55) * (drifting ? 3.2 : 8.8);
    vLat *= Math.exp(-latDamping * dt);

    const totalHoriz = Math.hypot(vFwd, vLat);
    s.driftAngle = totalHoriz > 1.5 ? Math.atan2(vLat, Math.abs(vFwd)) : 0;
    const maxDriftRad = (cfg.driftMaxAngleDeg * Math.PI) / 180;
    if (drifting && Math.abs(s.driftAngle) > maxDriftRad) {
      vLat = Math.sign(vLat) * Math.abs(vFwd) * Math.tan(maxDriftRad);
      s.driftAngle = Math.sign(s.driftAngle) * maxDriftRad;
    }
    driftSlipScore = clamp(
      Math.abs(s.driftAngle) / 0.55 + (ctx.brakeSmoothed * surfSpec.lateralGrip < 0.4 ? 0.3 : 0),
      0,
      1
    );
  } else {
    // Airborne physics (supports Glider Gate & Low-Gravity)
    ctx.airTimeSec += dt;
    const airSteerAuthority = s.gliderTimer > 0 ? cfg.airYawControl * 1.9 : cfg.airYawControl;
    const yawAirTarget = -ctx.steerSmoothed * airSteerAuthority;
    s.angularVelocity.y = lerp(s.angularVelocity.y, yawAirTarget, 1 - Math.exp(-5.5 * dt));
    s.yaw = normalizeAngle(s.yaw + s.angularVelocity.y * dt);

    if (canBoost) {
      vFwd += (cfg.nitroExtraForce / effMass) * 0.42 * nitroMul * dt;
    }
    if (s.gliderTimer > 0 && ctx.throttleSmoothed > 0.1 && vFwd < maxSpeed) {
      vFwd += 8.0 * dt;
    }
    vFwd *= Math.exp(-cfg.airDragCoeff * dt);
    vLat *= Math.exp(-cfg.airDragCoeff * 0.6 * dt);
    s.driftAngle = Math.hypot(vFwd, vLat) > 1.5 ? Math.atan2(vLat, Math.abs(vFwd)) : 0;
    driftSlipScore = 0;
  }

  s.tireSlip = lerp(s.tireSlip, driftSlipScore, 1 - Math.exp(-12 * dt));

  const nFwdX = Math.sin(s.yaw);
  const nFwdZ = Math.cos(s.yaw);
  const nRightX = Math.cos(s.yaw);
  const nRightZ = -Math.sin(s.yaw);

  s.velocity.x = nFwdX * vFwd + nRightX * vLat;
  s.velocity.z = nFwdZ * vFwd + nRightZ * vLat;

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

  // 6. Jumping (Space) with coyote time + optional 1 Double Jump Station charge
  const jumpForce = options.jumpForce ?? cfg.jumpImpulse;
  const jumpCooldownSec = options.jumpCooldownSec ?? cfg.jumpCooldownSec;
  if (wantJump && s.jumpCooldown <= 0 && (groundedNow || ctx.coyoteTimer > 0)) {
    s.velocity.y = Math.max(s.velocity.y, jumpForce);
    s.isGrounded = false;
    ctx.wasGrounded = false;
    ctx.coyoteTimer = 0;
    s.jumpCooldown = jumpCooldownSec;
    s.jumpAnimTimer = 0.25;
    s.jumpCount += 1;
    s.wheelCompression[0] = 0.05;
    s.wheelCompression[1] = 0.05;
    ctx.events.push({ type: 'jump' });
  } else if (wantJump && !groundedNow && s.extraAirJumps > 0 && s.jumpCooldown <= 0.35) {
    s.extraAirJumps -= 1;
    s.velocity.y = Math.max(s.velocity.y, jumpForce * 0.95);
    s.jumpCooldown = 0.45;
    s.jumpAnimTimer = 0.25;
    s.jumpCount += 1;
    ctx.events.push({ type: 'jump' });
  }

  // Gravity & Glider/Bubble vertical suspension
  if (s.bubbleTimer > 0) {
    s.velocity.y = lerp(s.velocity.y, 4.2, 1 - Math.exp(-5 * dt));
    s.velocity.x *= Math.exp(-1.5 * dt);
    s.velocity.z *= Math.exp(-1.5 * dt);
  } else {
    const grav =
      ctx.onAntiGrav || s.lowGravTimer > 0 ? cfg.antiGravGravity : cfg.gravity;
    s.velocity.y += grav * dt;
    if (s.gliderTimer > 0 && s.velocity.y < -5.5) {
      s.velocity.y = lerp(s.velocity.y, -5.5, 1 - Math.exp(-8 * dt));
    }
  }

  const horizSpeed = Math.hypot(s.velocity.x, s.velocity.z);
  if (horizSpeed > cfg.absoluteSpeedCap) {
    const sc = cfg.absoluteSpeedCap / horizSpeed;
    s.velocity.x *= sc;
    s.velocity.z *= sc;
  }
  s.speed = Math.hypot(s.velocity.x, s.velocity.z);
  s.wheelSpin += vFwd * dt * (1 / Math.max(0.26, effWheelRadius));

  // Authoritative vehicle light state (manual toggles + automatic brake/reverse/hazard)
  const manualLights =
    (typeof input.lightFlags === 'number'
      ? input.lightFlags
      : s.lightFlags ?? 0) &
    (LIGHT_HEADLIGHTS | LIGHT_LEFT | LIGHT_RIGHT | LIGHT_HAZARD);
  const autoBrake =
    ctx.brakeSmoothed > 0.08 || (s.isBraking && s.speed > 1.2) || longAccelApplied < -6.5;
  const autoReverse = s.gear === -1;
  const autoHazard = s.stunTimer > 0.25;
  s.lightFlags =
    manualLights |
    (autoBrake ? LIGHT_BRAKE : 0) |
    (autoReverse ? LIGHT_REVERSE : 0) |
    (autoHazard ? LIGHT_HAZARD : 0);

  // 7. Sub-stepped CCD Integration & Barriers
  const prevX = s.position.x;
  const prevY = s.position.y;
  const prevZ = s.position.z;
  const stepDist = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) * dt;
  const subSteps = stepDist > 0.45 ? 2 : 1;
  const subDt = dt / subSteps;

  for (let sub = 0; sub < subSteps; sub++) {
    s.position.x += s.velocity.x * subDt;
    s.position.y += s.velocity.y * subDt;
    s.position.z += s.velocity.z * subDt;

    if (track.barriers && track.barriers.length > 0) {
      const carRadius = 0.85 * scaleFactor;
      for (const b of track.barriers) {
        if (Math.abs(s.position.y - b.center.y) > b.halfY + 0.9) continue;
        const cosR = Math.cos(-b.rotationY);
        const sinR = Math.sin(-b.rotationY);
        const dx = s.position.x - b.center.x;
        const dz = s.position.z - b.center.z;
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        const penX = b.halfX + carRadius - Math.abs(lx);
        const penZ = b.halfZ + carRadius - Math.abs(lz);
        if (penX > 0 && penZ > 0) {
          let nLocalX = 0;
          let nLocalZ = 0;
          let pen = 0;
          if (penX < penZ) {
            nLocalX = lx >= 0 ? 1 : -1;
            pen = penX;
          } else {
            nLocalZ = lz >= 0 ? 1 : -1;
            pen = penZ;
          }
          const sinP = Math.sin(b.rotationY);
          const cosP = Math.cos(b.rotationY);
          const nx = nLocalX * cosP + nLocalZ * sinP;
          const nz = -nLocalX * sinP + nLocalZ * cosP;

          s.position.x += nx * pen;
          s.position.z += nz * pen;

          const vn = s.velocity.x * nx + s.velocity.z * nz;
          if (vn < 0) {
            const tx = -nz;
            const tz = nx;
            const vt = s.velocity.x * tx + s.velocity.z * tz;
            const vnAfter = -vn * cfg.collisionRestitution;
            const vtAfter = vt * (1 - cfg.collisionFriction * 0.4);
            s.velocity.x = nx * vnAfter + tx * vtAfter;
            s.velocity.z = nz * vnAfter + tz * vtAfter;
            s.angularVelocity.y += clamp(vt * 0.08, -2.5, 2.5);
            const impact = clamp(-vn / 22, 0.15, 1.0);
            if (impact > 0.2) ctx.events.push({ type: 'barrier_hit', intensity: impact });
          }
        }
      }
    }
  }

  // 8. Surface Contact (Road, Solid Gadgets, Moving Platforms) & Checkpoints
  centerProbe = sampleAllSurfaces(s.position.x, s.position.y, s.position.z, 2.2);
  const effectiveSurfY =
    centerProbe.source !== 'none'
      ? centerProbe.surfaceY
      : highestWheelSurfaceY > -Infinity
      ? highestWheelSurfaceY
      : -Infinity;

  if (
    centerProbe.source !== 'none' &&
    s.position.y <= effectiveSurfY + rideHeight + 0.34 &&
    s.velocity.y <= 5.5
  ) {
    const impactDownSpeed = Math.max(0, -s.velocity.y);
    const wasAir = !ctx.wasGrounded && ctx.airTimeSec > 0.22;
    s.position.y = effectiveSurfY + rideHeight;
    s.position.x += centerProbe.carryX * dt;
    s.position.z += centerProbe.carryZ * dt;

    if (centerProbe.roadHit) {
      const hit = centerProbe.roadHit;
      const segSlopeSpeed = s.velocity.x * hit.forward.x + s.velocity.z * hit.forward.z;
      const slopeVelY =
        segSlopeSpeed * (hit.forward.y / Math.max(0.2, Math.hypot(hit.forward.x, hit.forward.z)));
      if (s.velocity.y < slopeVelY) s.velocity.y = slopeVelY;

      if (hit.segment.guardRails && hit.edgeMargin < 0.72) {
        const pushDir = hit.localX > 0 ? -1 : 1;
        s.position.x += hit.right.x * pushDir * (0.76 - hit.edgeMargin);
        s.position.z += hit.right.z * pushDir * (0.76 - hit.edgeMargin);
        const latOut = s.velocity.x * hit.right.x + s.velocity.z * hit.right.z;
        if (latOut * -pushDir > 0) {
          s.velocity.x -= hit.right.x * latOut * (1 + cfg.guardRailRestitution);
          s.velocity.z -= hit.right.z * latOut * (1 + cfg.guardRailRestitution);
          s.velocity.x *= 0.96;
          s.velocity.z *= 0.96;
        }
      }

      const slopePitch = -Math.asin(clamp(hit.forward.y, -0.65, 0.65));
      const accelSquatPitch = clamp(-longAccelApplied * cfg.pitchTransferScale * 0.22, -0.09, 0.09);
      const targetPitch = slopePitch + accelSquatPitch;
      const avgBank = groundedCount > 0 ? bankAngleSum / groundedCount : hit.segment.bankAngle ?? 0;
      const latG = s.angularVelocity.y * vFwd;
      const cornerRoll = clamp(latG * cfg.rollTransferScale * 0.14 - antiRollTorqueX * 0.04, -0.14, 0.14);
      s.pitch = lerp(s.pitch, targetPitch, 1 - Math.exp(-13 * dt));
      s.roll = lerp(s.roll, avgBank + cornerRoll, 1 - Math.exp(-11 * dt));

      if (hit.progress >= s.lapProgress - 0.12) {
        s.lapProgress = Math.max(s.lapProgress, hit.progress);
        ctx.lastValidProgress = s.lapProgress;
      }

      if (!s.finished && s.checkpointIndex < track.checkpoints.length) {
        const nextCp = track.checkpoints[s.checkpointIndex];
        const dCp = Math.hypot(
          s.position.x - nextCp.position.x,
          s.position.y - nextCp.position.y,
          s.position.z - nextCp.position.z
        );
        if (dCp < Math.max(7.2, nextCp.width * 0.6)) {
          s.checkpointIndex += 1;
          ctx.respawnPos = { ...nextCp.position, y: nextCp.position.y + 0.55 };
          ctx.respawnYaw = nextCp.yaw;
          ctx.events.push({ type: 'checkpoint', index: s.checkpointIndex });
        }
      }

      if (
        !s.finished &&
        hit.segment.kind === 'finish' &&
        s.checkpointIndex >= track.checkpoints.length &&
        hit.progress >= 0.9
      ) {
        s.finished = true;
        s.lapProgress = 1.0;
        s.finishTimeMs = Math.round(options.raceElapsedMs);
        ctx.events.push({ type: 'finish', timeMs: s.finishTimeMs });
      }
    } else {
      if (s.velocity.y < centerProbe.carryY) s.velocity.y = centerProbe.carryY;
      s.pitch = lerp(s.pitch, 0, 1 - Math.exp(-10 * dt));
      s.roll = lerp(s.roll, 0, 1 - Math.exp(-10 * dt));
    }

    if (wasAir) {
      s.landAnimTimer = 0.22;
      const landCompression = clamp(impactDownSpeed / 16, 0.25, 0.95);
      for (let i = 0; i < 4; i++) {
        s.wheelCompression[i] = Math.max(s.wheelCompression[i], landCompression);
      }
      const isStunt = ctx.airTimeSec >= 0.9;
      if (isStunt && !s.finished) {
        s.stuntsCount += 1;
        if (turboRechargeEnabled && nitroEnabled && resolvedTurboMaxSec > 0) {
          s.turboRemainingSec = Math.min(resolvedTurboMaxSec, s.turboRemainingSec + 0.4);
        }
        ctx.events.push({ type: 'stunt', points: 5 });
      }
      ctx.events.push({
        type: 'landed',
        intensity: clamp(Math.max(ctx.airTimeSec, impactDownSpeed / 14), 0.25, 1.5),
        stunt: isStunt,
      });
    }

    s.isGrounded = true;
    ctx.coyoteTimer = cfg.coyoteTimeSec;
    ctx.wasGrounded = true;
    ctx.airTimeSec = 0;
  } else {
    if (ctx.wasGrounded) {
      const prevHit = queryTrackSurface(track, prevX, prevY, prevZ, 2.2, 0.35);
      if (prevHit && prevHit.segment.kind === 'ramp' && horizSpeed > 11) {
        s.velocity.y = Math.max(s.velocity.y, horizSpeed * 0.36 + 3.5);
      }
    }
    s.isGrounded = false;
    ctx.wasGrounded = false;
    const airPitchTarget = clamp(-s.velocity.y * 0.026 + rawThrottleCmd * -0.08, -0.35, 0.35);
    const airRollTarget = clamp(ctx.steerSmoothed * 0.14, -0.25, 0.25);
    s.pitch = lerp(s.pitch, airPitchTarget, 1 - Math.exp(-5 * dt));
    s.roll = lerp(s.roll, airRollTarget, 1 - Math.exp(-5 * dt));
  }

  if (Math.abs(s.pitch) > 0.7 || Math.abs(s.roll) > 0.7) {
    s.pitch = lerp(s.pitch, 0, 1 - Math.exp(-cfg.flipRecoveryRate * dt));
    s.roll = lerp(s.roll, 0, 1 - Math.exp(-cfg.flipRecoveryRate * dt));
  }

  // Authoritative out-of-bounds void check -> triggers respawn limit & causal fall attribution
  if (s.position.y < track.fallLimitY && !s.finished) {
    handleVehicleFallOut(ctx, options, false);
  }

  ctx.onOil = false;
  ctx.onIce = false;
  ctx.onSlime = false;
  ctx.onConveyor = false;
  ctx.onAntiGrav = false;
}

/**
 * Resolves physical momentum-conserving collisions with friction, restitution,
 * side-impact yaw torque, and causal attribution tracking between active vehicles.
 */
export function resolveVehicleCollisions(
  contexts: VehicleSimContext[],
  enabled: boolean,
  elapsedMs = 0
): void {
  if (!enabled || contexts.length < 2) return;

  for (let i = 0; i < contexts.length; i++) {
    const a = contexts[i];
    if (
      a.state.respawnTimer > 0 ||
      a.state.finished ||
      a.state.eliminated ||
      a.state.lifeState === 'destroyed' ||
      a.state.ghostTimer > 0
    ) {
      continue;
    }
    const obbA = getVehicleOBBFromState(a.state, a.customization.modelId);

    for (let j = i + 1; j < contexts.length; j++) {
      const b = contexts[j];
      if (
        b.state.respawnTimer > 0 ||
        b.state.finished ||
        b.state.eliminated ||
        b.state.lifeState === 'destroyed' ||
        b.state.ghostTimer > 0
      ) {
        continue;
      }
      const obbB = getVehicleOBBFromState(b.state, b.customization.modelId);
      const dyAbs = Math.abs(obbB.cy - obbA.cy);
      if (dyAbs > obbA.halfY + obbB.halfY) continue;

      const sat = testOBBvsOBB2D(obbA, obbB);
      if (sat.hit && sat.overlap > 0.001) {
        const nx = sat.nx;
        const nz = sat.nz;
        const overlap = sat.overlap;

        const massA =
          a.state.activePowerUpEffect === 'giant'
            ? 2.2
            : a.state.activePowerUpEffect === 'shrink'
            ? 0.65
            : 1.0;
        const massB =
          b.state.activePowerUpEffect === 'giant'
            ? 2.2
            : b.state.activePowerUpEffect === 'shrink'
            ? 0.65
            : 1.0;
        const totalMass = massA + massB;

        a.state.position.x -= nx * overlap * (massB / totalMass);
        a.state.position.z -= nz * overlap * (massB / totalMass);
        b.state.position.x += nx * overlap * (massA / totalMass);
        b.state.position.z += nz * overlap * (massA / totalMass);

        const relVx = b.state.velocity.x - a.state.velocity.x;
        const relVz = b.state.velocity.z - a.state.velocity.z;
        const sepVel = relVx * nx + relVz * nz;
        if (sepVel < 0) {
          const restitution = 0.45;
          const jImpulse = (-(1 + restitution) * sepVel) / (1 / massA + 1 / massB);
          a.state.velocity.x -= (jImpulse / massA) * nx;
          a.state.velocity.z -= (jImpulse / massA) * nz;
          b.state.velocity.x += (jImpulse / massB) * nx;
          b.state.velocity.z += (jImpulse / massB) * nz;

          const tx = -nz;
          const tz = nx;
          const tangVel = relVx * tx + relVz * tz;
          const jt = clamp((-tangVel * 0.22) / (1 / massA + 1 / massB), -6, 6);
          a.state.velocity.x -= (jt / massA) * tx;
          a.state.velocity.z -= (jt / massA) * tz;
          b.state.velocity.x += (jt / massB) * tx;
          b.state.velocity.z += (jt / massB) * tz;

          const spinKick = clamp((tangVel * 0.06) / totalMass, -1.6, 1.6);
          a.state.angularVelocity.y += spinKick;
          b.state.angularVelocity.y -= spinKick;

          const intensity = clamp(-sepVel / 18, 0.15, 1.0);
          a.events.push({ type: 'collision', intensity, otherId: b.playerId });
          b.events.push({ type: 'collision', intensity, otherId: a.playerId });

          if (intensity > 0.2) {
            a.lastVehicleHit = {
              attackerId: b.playerId,
              attackerName: b.playerName ?? 'Rival',
              atMs: elapsedMs,
            };
            b.lastVehicleHit = {
              attackerId: a.playerId,
              attackerName: a.playerName ?? 'Rival',
              atMs: elapsedMs,
            };
          }
        }
      }
    }
  }
}

export function activateVehiclePowerUp(
  ctx: VehicleSimContext,
  allContexts: VehicleSimContext[],
  dropPocketOil?: (pos: Vec3, ownerId: string) => void,
  options?: { turboRechargeEnabled?: boolean }
): PowerUpId | null {
  const pid = ctx.state.activePowerUp;
  if (!pid || ctx.state.finished || ctx.state.respawnTimer > 0 || ctx.state.eliminated) return null;

  ctx.state.activePowerUp = null;
  switch (pid) {
    case 'nitro_refill': {
      if (options?.turboRechargeEnabled && ctx.state.turboMaxSec > 0) {
        ctx.state.turboRemainingSec = Math.min(
          ctx.state.turboMaxSec,
          ctx.state.turboRemainingSec + 1.0
        );
        ctx.state.nitro = Math.min(
          100,
          (ctx.state.turboRemainingSec / ctx.state.turboMaxSec) * 100
        );
      }
      ctx.boostedEffectTimer = Math.max(ctx.boostedEffectTimer, 0.65);
      const fx = Math.sin(ctx.state.yaw);
      const fz = Math.cos(ctx.state.yaw);
      ctx.state.velocity.x += fx * 12;
      ctx.state.velocity.z += fz * 12;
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
        if (other.playerId === ctx.playerId || other.state.finished || other.state.eliminated) continue;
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
          other.lastVehicleHit = {
            attackerId: ctx.playerId,
            attackerName: ctx.playerName ?? 'Rival',
            atMs: Date.now(),
          };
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
