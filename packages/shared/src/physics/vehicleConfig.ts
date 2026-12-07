import { VEHICLE_CATALOG } from '../data/vehicles.js';
import { Vec3, VehicleModelId } from '../types/game.js';

export type SurfaceKind =
  | 'normal'
  | 'asphalt'
  | 'ice'
  | 'oil'
  | 'grass'
  | 'sand'
  | 'metal'
  | 'conveyor'
  | 'antigrav'
  | 'slime';

export const SPEED_TO_KMH = 3.4;
export const KMH_TO_MS = 1 / SPEED_TO_KMH;

export const SPEED_PRESETS = {
  slow: 50,
  normal: 80,
  fast: 120,
  extreme: 160,
} as const;

export const RESPAWN_PRESETS = {
  hardcore: 0,
  hard: 1,
  normal: 3,
  casual: 10,
} as const;

export function recommendRaceDurationSec(
  routeLengthMeters: number,
  maxSpeedKmh: number
): number {
  const speedMs = Math.max(8.8, maxSpeedKmh * KMH_TO_MS);
  // Assume ~58% average pace due to corners, traps, and chaos, plus 25s finish buffer
  const estSec = (Math.max(300, routeLengthMeters) / (speedMs * 0.58)) + 30;
  return Math.max(60, Math.min(300, Math.round(estSec / 10) * 10));
}

export interface SurfacePhysicsSpec {
  longitudinalGrip: number;
  lateralGrip: number;
  rollingResistance: number;
  accelMultiplier: number;
  stabilityWobble: number;
  soundType: 'asphalt' | 'ice' | 'oil' | 'grass' | 'sand' | 'metal';
}

export const SURFACE_PHYSICS: Record<SurfaceKind, SurfacePhysicsSpec> = {
  normal: {
    longitudinalGrip: 1.0,
    lateralGrip: 1.0,
    rollingResistance: 1.0,
    accelMultiplier: 1.0,
    stabilityWobble: 0,
    soundType: 'asphalt',
  },
  asphalt: {
    longitudinalGrip: 1.04,
    lateralGrip: 1.04,
    rollingResistance: 0.95,
    accelMultiplier: 1.02,
    stabilityWobble: 0,
    soundType: 'asphalt',
  },
  ice: {
    longitudinalGrip: 0.34,
    lateralGrip: 0.28,
    rollingResistance: 0.35,
    accelMultiplier: 0.62,
    stabilityWobble: 0.08,
    soundType: 'ice',
  },
  oil: {
    longitudinalGrip: 0.28,
    lateralGrip: 0.2,
    rollingResistance: 0.5,
    accelMultiplier: 0.55,
    stabilityWobble: 0.72,
    soundType: 'oil',
  },
  grass: {
    longitudinalGrip: 0.72,
    lateralGrip: 0.68,
    rollingResistance: 2.4,
    accelMultiplier: 0.76,
    stabilityWobble: 0.12,
    soundType: 'grass',
  },
  sand: {
    longitudinalGrip: 0.62,
    lateralGrip: 0.6,
    rollingResistance: 3.4,
    accelMultiplier: 0.66,
    stabilityWobble: 0.16,
    soundType: 'sand',
  },
  metal: {
    longitudinalGrip: 0.94,
    lateralGrip: 0.9,
    rollingResistance: 0.85,
    accelMultiplier: 0.98,
    stabilityWobble: 0,
    soundType: 'metal',
  },
  conveyor: {
    longitudinalGrip: 0.92,
    lateralGrip: 0.92,
    rollingResistance: 1.0,
    accelMultiplier: 0.95,
    stabilityWobble: 0.04,
    soundType: 'metal',
  },
  antigrav: {
    longitudinalGrip: 0.96,
    lateralGrip: 0.96,
    rollingResistance: 0.7,
    accelMultiplier: 1.04,
    stabilityWobble: 0,
    soundType: 'metal',
  },
  slime: {
    longitudinalGrip: 0.78,
    lateralGrip: 0.85,
    rollingResistance: 4.8,
    accelMultiplier: 0.45,
    stabilityWobble: 0.05,
    soundType: 'oil',
  },
};

/**
 * Centralized, documented vehicle physics tuning configuration.
 * All forces operate in SI-like units tuned to MiniRun's spline scale (~13-18m road width,
 * 65%-scaled cartoon vehicles) for smooth, responsive, grounded arcade driving.
 */
export interface VehiclePhysicsConfig {
  // Mass & rotational inertia
  mass: number;
  centerOfMassOffset: Vec3;
  yawInertia: number;
  pitchInertia: number;
  rollInertia: number;

  // Powertrain & speed limits
  maxSpeed: number;
  reverseMaxSpeed: number;
  absoluteSpeedCap: number;
  enginePeakTorque: number;
  /** Piecewise linear RPM -> normalized torque factor [rpm, 0..1] */
  torqueCurve: Array<[number, number]>;
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  /** Index 0 = Reverse, 1 = Neutral, 2..7 = Forward gears 1..6 */
  gearRatios: number[];
  finalDrive: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  shiftDurationSec: number;
  shiftCooldownSec: number;
  engineBrakingCoeff: number;
  rollingResistanceCoeff: number;
  aeroDragCoeff: number;
  downforceCoeff: number;

  // Input conditioning & braking
  throttleResponseRate: number;
  brakeResponseRate: number;
  brakeForce: number;
  handbrakeForce: number;
  absAssist: number;

  // Steering & stability
  maxSteerAngleLowSpeed: number;
  maxSteerAngleHighSpeed: number;
  steerSpeedSensitivity: number;
  steerInputRate: number;
  steerReturnRate: number;
  understeerFactor: number;
  oversteerFactor: number;
  stabilityAssist: number;

  // Tire grip & drifting
  longitudinalTireGrip: number;
  lateralTireGrip: number;
  tirePeakSlipAngle: number;
  driftRearGripFactor: number;
  driftEntrySpeed: number;
  driftAssist: number;
  driftCountersteerAssist: number;
  driftMaxAngleDeg: number;
  driftNitroChargeRate: number;

  // 4-wheel suspension
  suspensionRestLength: number;
  suspensionMaxTravel: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  antiRollStiffness: number;
  pitchTransferScale: number;
  rollTransferScale: number;

  // Jumping & airborne behavior
  gravity: number;
  antiGravGravity: number;
  airDragCoeff: number;
  airPitchControl: number;
  airRollControl: number;
  airYawControl: number;
  jumpImpulse: number;
  jumpCooldownSec: number;
  coyoteTimeSec: number;

  // Collisions & recovery
  collisionRestitution: number;
  collisionFriction: number;
  guardRailRestitution: number;
  flipRecoveryRate: number;

  // Nitro boost
  nitroTorqueMultiplier: number;
  nitroExtraForce: number;
  nitroExtraTopSpeed: number;
  nitroDrainRate: number;
  nitroPassiveRegen: number;
  nitroRampRate: number;
}

export const DEFAULT_VEHICLE_PHYSICS_CONFIG: VehiclePhysicsConfig = {
  mass: 860,
  centerOfMassOffset: { x: 0, y: -0.16, z: 0.05 },
  yawInertia: 580,
  pitchInertia: 700,
  rollInertia: 400,

  maxSpeed: 40,
  reverseMaxSpeed: 15,
  absoluteSpeedCap: 68,
  enginePeakTorque: 640,
  torqueCurve: [
    [900, 0.72],
    [1800, 0.86],
    [3000, 0.94],
    [4500, 1.0],
    [5600, 1.0],
    [6600, 0.92],
    [7400, 0.78],
    [7800, 0.55],
  ],
  idleRpm: 900,
  redlineRpm: 7400,
  maxRpm: 7800,
  gearRatios: [-3.2, 0, 3.85, 2.55, 1.84, 1.4, 1.12, 0.92],
  finalDrive: 4.25,
  shiftUpRpm: 6750,
  shiftDownRpm: 2800,
  shiftDurationSec: 0.09,
  shiftCooldownSec: 0.28,
  engineBrakingCoeff: 240,
  rollingResistanceCoeff: 0.018,
  aeroDragCoeff: 0.36,
  downforceCoeff: 0.48,

  throttleResponseRate: 14,
  brakeResponseRate: 16,
  brakeForce: 18500,
  handbrakeForce: 9500,
  absAssist: 0.78,

  maxSteerAngleLowSpeed: 0.56,
  maxSteerAngleHighSpeed: 0.21,
  steerSpeedSensitivity: 0.042,
  steerInputRate: 10.5,
  steerReturnRate: 13.0,
  understeerFactor: 0.14,
  oversteerFactor: 0.12,
  stabilityAssist: 0.65,

  longitudinalTireGrip: 1.48,
  lateralTireGrip: 1.56,
  tirePeakSlipAngle: 0.24,
  driftRearGripFactor: 0.36,
  driftEntrySpeed: 8.5,
  driftAssist: 0.55,
  driftCountersteerAssist: 0.5,
  driftMaxAngleDeg: 42,
  driftNitroChargeRate: 15,

  suspensionRestLength: 0.44,
  suspensionMaxTravel: 0.26,
  suspensionStiffness: 32000,
  suspensionDamping: 4100,
  antiRollStiffness: 6200,
  pitchTransferScale: 0.011,
  rollTransferScale: 0.016,

  gravity: -28.5,
  antiGravGravity: -10.5,
  airDragCoeff: 0.08,
  airPitchControl: 1.6,
  airRollControl: 1.8,
  airYawControl: 0.95,
  jumpImpulse: 9.2,
  jumpCooldownSec: 0.85,
  coyoteTimeSec: 0.1,

  collisionRestitution: 0.38,
  collisionFriction: 0.35,
  guardRailRestitution: 0.32,
  flipRecoveryRate: 4.5,

  nitroTorqueMultiplier: 1.5,
  nitroExtraForce: 10500,
  nitroExtraTopSpeed: 14,
  nitroDrainRate: 26,
  nitroPassiveRegen: 3.5,
  nitroRampRate: 10.5,
};

/**
 * Evaluates piecewise-linear normalized torque (0..1) from the torque curve.
 */
export function sampleTorqueCurve(rpm: number, curve: Array<[number, number]>): number {
  if (curve.length === 0) return 0.8;
  if (rpm <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (rpm >= last[0]) return last[1];

  for (let i = 0; i < curve.length - 1; i++) {
    const [r0, t0] = curve[i];
    const [r1, t1] = curve[i + 1];
    if (rpm >= r0 && rpm <= r1) {
      const span = Math.max(1, r1 - r0);
      const u = (rpm - r0) / span;
      return t0 + (t1 - t0) * u;
    }
  }
  return last[1];
}

/**
 * Builds the effective VehiclePhysicsConfig for a vehicle model plus optional overrides.
 * Keeps per-model flavor balanced (+/- ~3%) so matches remain fair and skill-driven.
 */
export function resolveVehiclePhysicsConfig(
  modelId: VehicleModelId,
  overrides?: Partial<VehiclePhysicsConfig>
): VehiclePhysicsConfig {
  const model = VEHICLE_CATALOG[modelId] ?? VEHICLE_CATALOG.sports;
  const maxSpeed = DEFAULT_VEHICLE_PHYSICS_CONFIG.maxSpeed * model.topSpeedBias;
  const enginePeakTorque = DEFAULT_VEHICLE_PHYSICS_CONFIG.enginePeakTorque * model.accelBias;
  const steerMul = model.handlingBias;

  const base: VehiclePhysicsConfig = {
    ...DEFAULT_VEHICLE_PHYSICS_CONFIG,
    centerOfMassOffset: { ...DEFAULT_VEHICLE_PHYSICS_CONFIG.centerOfMassOffset },
    torqueCurve: DEFAULT_VEHICLE_PHYSICS_CONFIG.torqueCurve,
    gearRatios: DEFAULT_VEHICLE_PHYSICS_CONFIG.gearRatios,
    maxSpeed,
    enginePeakTorque,
    maxSteerAngleLowSpeed: DEFAULT_VEHICLE_PHYSICS_CONFIG.maxSteerAngleLowSpeed * steerMul,
    maxSteerAngleHighSpeed: DEFAULT_VEHICLE_PHYSICS_CONFIG.maxSteerAngleHighSpeed * steerMul,
  };

  if (!overrides) return base;

  return {
    ...base,
    ...overrides,
    centerOfMassOffset: overrides.centerOfMassOffset
      ? { ...overrides.centerOfMassOffset }
      : base.centerOfMassOffset,
    torqueCurve: overrides.torqueCurve ?? base.torqueCurve,
    gearRatios: overrides.gearRatios ?? base.gearRatios,
  };
}
