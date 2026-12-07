import {
  InputFrame,
  TrackDefinition,
  TrapInstance,
  VehicleNetState,
  clamp,
  normalizeAngle,
  samplePointAtProgress,
} from '@rouzrun/shared';

/**
 * Optional AI bot input generator (only active when the host explicitly enables
 * AI opponents or in solo practice). Bots are always clearly marked [BOT].
 */
export function computeBotInput(
  state: VehicleNetState,
  track: TrackDefinition,
  traps: TrapInstance[],
  seq: number
): InputFrame {
  const lookAheadProg = clamp(state.lapProgress + 0.045, 0.02, 0.995);
  const target = samplePointAtProgress(track, lookAheadProg);

  let targetX = target.position.x;
  let targetZ = target.position.z;

  // Dodge nearby traps laterally
  for (const trap of traps) {
    const dx = trap.position.x - state.position.x;
    const dz = trap.position.z - state.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 10 && d > 0.2) {
      const rightX = Math.cos(state.yaw);
      const rightZ = -Math.sin(state.yaw);
      const side = dx * rightX + dz * rightZ;
      const dodgeSign = side >= 0 ? -1 : 1;
      targetX += rightX * dodgeSign * 3.5;
      targetZ += rightZ * dodgeSign * 3.5;
    }
  }

  const desiredYaw = Math.atan2(targetX - state.position.x, targetZ - state.position.z);
  const yawDiff = normalizeAngle(desiredYaw - state.yaw);

  // Remember: -steerInput increases yaw (+X is left when facing +Z)
  const steer = clamp(-yawDiff * 1.4, -1, 1);
  const sharpTurn = Math.abs(yawDiff) > 0.7;

  return {
    seq,
    throttle: sharpTurn && state.speed > 20 ? 0.45 : 1.0,
    steer,
    handbrake: Math.abs(yawDiff) > 0.9 && state.speed > 18,
    nitro: Math.abs(yawDiff) < 0.2 && state.nitro > 35,
    jump: false,
    usePowerUp: Boolean(state.activePowerUp),
    reset: false,
  };
}
