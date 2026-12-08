import {
  FIXED_DT,
  GadgetDynamicState,
  GadgetInstance,
  InputFrame,
  TrackDefinition,
  VehicleNetState,
  VehiclePhysicsConfig,
  VehicleSimContext,
  WorldSnapshot,
  clamp,
  cloneVehicleSimContext,
  lerp,
  normalizeAngle,
  stepVehiclePhysics,
} from '@rouzrun/shared';

interface BufferedRemoteSample {
  serverTime: number;
  receivedAt: number;
  state: VehicleNetState;
}

/**
 * Pure simulation synchronization engine handling:
 * 1. Fixed-timestep local prediction & previous->current render interpolation.
 * 2. Authoritative server reconciliation with full pending-input replay & zero-teleport error smoothing.
 * 3. Timestamped snapshot ring buffer + adaptive jitter delay for smooth remote vehicle interpolation.
 */
export class ClientSyncController {
  private prevLocalState: VehicleNetState | null = null;
  private currLocalState: VehicleNetState | null = null;
  private pendingInputs: InputFrame[] = [];
  private replayScratch: VehicleSimContext | null = null;

  // Exponentially decayed visual reconciliation correction (eliminates hard pop!)
  private visualOffsetPos = { x: 0, y: 0, z: 0 };
  private visualOffsetYaw = 0;

  // Remote timestamped snapshot buffers
  private remoteBuffers = new Map<string, BufferedRemoteSample[]>();
  private clockOffsetMs = 0;
  private hasClockSync = false;
  private interpDelayMs = 95;
  private lastSnapArrivalMs = 0;
  private snapshotHz = 20;
  private serverTickHz = 60;
  private lastPredictionError = 0;

  reset(): void {
    this.prevLocalState = null;
    this.currLocalState = null;
    this.pendingInputs = [];
    this.visualOffsetPos.x = 0;
    this.visualOffsetPos.y = 0;
    this.visualOffsetPos.z = 0;
    this.visualOffsetYaw = 0;
    this.remoteBuffers.clear();
    this.hasClockSync = false;
    this.lastSnapArrivalMs = 0;
    this.lastPredictionError = 0;
  }

  capturePreStep(state: VehicleNetState): void {
    if (!this.prevLocalState) {
      this.prevLocalState = this.copyNetState(state);
    } else {
      this.copyIntoNetState(state, this.prevLocalState);
    }
  }

  capturePostStep(state: VehicleNetState): void {
    if (!this.currLocalState) {
      this.currLocalState = this.copyNetState(state);
    } else {
      this.copyIntoNetState(state, this.currLocalState);
    }
  }

  recordPendingInput(input: InputFrame): void {
    this.pendingInputs.push(input);
    if (this.pendingInputs.length > 140) {
      this.pendingInputs.splice(0, this.pendingInputs.length - 140);
    }
  }

  decayVisualCorrection(dt: number): void {
    const decay = Math.exp(-14 * dt);
    this.visualOffsetPos.x *= decay;
    this.visualOffsetPos.y *= decay;
    this.visualOffsetPos.z *= decay;
    this.visualOffsetYaw *= decay;
    if (Math.abs(this.visualOffsetPos.x) < 0.0005) this.visualOffsetPos.x = 0;
    if (Math.abs(this.visualOffsetPos.y) < 0.0005) this.visualOffsetPos.y = 0;
    if (Math.abs(this.visualOffsetPos.z) < 0.0005) this.visualOffsetPos.z = 0;
    if (Math.abs(this.visualOffsetYaw) < 0.0005) this.visualOffsetYaw = 0;
  }

  /**
   * Produces a smooth render-ready local vehicle state interpolated between previous & current
   * fixed-timestep states using `alpha = clamp(simAccumulator / FIXED_DT, 0, 1)`, plus smooth
   * decaying reconciliation offset. Reuses `out` if provided to avoid GC pressure.
   */
  getInterpolatedLocalState(
    liveState: VehicleNetState,
    alpha: number,
    out?: VehicleNetState
  ): VehicleNetState {
    const a = this.prevLocalState ?? liveState;
    const b = this.currLocalState ?? liveState;
    const t = clamp(alpha, 0, 1);

    const res = out ? this.copyIntoNetState(b, out) : this.copyNetState(b);
    res.position.x = lerp(a.position.x, b.position.x, t) + this.visualOffsetPos.x;
    res.position.y = lerp(a.position.y, b.position.y, t) + this.visualOffsetPos.y;
    res.position.z = lerp(a.position.z, b.position.z, t) + this.visualOffsetPos.z;
    res.yaw = normalizeAngle(a.yaw + normalizeAngle(b.yaw - a.yaw) * t + this.visualOffsetYaw);
    res.pitch = lerp(a.pitch, b.pitch, t);
    res.roll = lerp(a.roll, b.roll, t);
    res.steerAngle = lerp(a.steerAngle, b.steerAngle, t);
    res.wheelSpin = lerp(a.wheelSpin, b.wheelSpin, t);
    res.speed = lerp(a.speed, b.speed, t);
    res.rpm = lerp(a.rpm, b.rpm, t);
    for (let i = 0; i < 4; i++) {
      res.wheelCompression[i] = lerp(a.wheelCompression[i], b.wheelCompression[i], t);
    }
    return res;
  }

  ingestSnapshot(
    snap: WorldSnapshot,
    localPlayerId: string | null,
    localCtx: VehicleSimContext | null,
    track: TrackDefinition,
    simOptions: {
      nitroStrength: number;
      nitroEnabled?: boolean;
      maxSpeedKmh?: number;
      turboSpeedBonusKmh?: number;
      turboDurationSec?: number;
      turboRechargeEnabled?: boolean;
      maxBoostedSpeedKmh?: number;
      weatherTractionMul?: number;
      weatherBrakeMul?: number;
      jumpForce: number;
      jumpCooldownSec: number;
      respawnPenaltySec: number;
      spawnProtectionSec?: number;
      raceElapsedMs: number;
      gadgets?: GadgetInstance[];
      gadgetStates?: Map<string, GadgetDynamicState>;
      physicsOverrides?: Partial<VehiclePhysicsConfig>;
    },
    onRemoteJump?: (pos: { x: number; y: number; z: number }) => void,
    nowMs = performance.now()
  ): void {
    // Update clock sync & snapshot cadence telemetry
    if (this.lastSnapArrivalMs > 0) {
      const interval = clamp(nowMs - this.lastSnapArrivalMs, 15, 250);
      const instHz = 1000 / interval;
      this.snapshotHz = lerp(this.snapshotHz, instHz, 0.2);
      // Adaptive jitter buffer margin (keeps 20 Hz + jitter silky without excessive lag)
      const jitterExcess = Math.max(0, interval - 52);
      const targetDelay = clamp(85 + jitterExcess * 1.1, 78, 165);
      this.interpDelayMs = lerp(this.interpDelayMs, targetDelay, 0.12);
    }
    this.lastSnapArrivalMs = nowMs;
    if (snap.serverTickHz) this.serverTickHz = snap.serverTickHz;

    const sampleOffset = snap.serverTime - nowMs;
    if (!this.hasClockSync) {
      this.clockOffsetMs = sampleOffset;
      this.hasClockSync = true;
    } else {
      // Gently track server clock drift without jumping on transient latency spikes
      const delta = sampleOffset - this.clockOffsetMs;
      this.clockOffsetMs += delta * (Math.abs(delta) > 120 ? 0.25 : 0.06);
    }

    for (const vs of snap.vehicles) {
      if (vs.playerId === localPlayerId && localCtx) {
        this.reconcileLocal(localCtx, vs, track, simOptions);
      } else {
        let buf = this.remoteBuffers.get(vs.playerId);
        if (!buf) {
          buf = [];
          this.remoteBuffers.set(vs.playerId, buf);
        }
        const last = buf[buf.length - 1];
        if (last && onRemoteJump && vs.jumpCount > last.state.jumpCount) {
          onRemoteJump(vs.position);
        }
        // Only insert monotonically newer snapshots
        if (!last || snap.serverTime >= last.serverTime) {
          buf.push({
            serverTime: snap.serverTime,
            receivedAt: nowMs,
            state: this.copyNetState(vs),
          });
          if (buf.length > 10) buf.shift();
        }
      }
    }
  }

  /**
   * Authoritative server reconciliation:
   * 1. Discard inputs <= server's lastProcessedInputSeq.
   * 2. Re-simulate from server's authoritative state across remaining unacknowledged pendingInputs.
   * 3. Compare replayed predicted state against current client state & smooth any divergence via
   *    exponentially-decaying visual offset instead of yanking physics backwards.
   */
  private reconcileLocal(
    localCtx: VehicleSimContext,
    vs: VehicleNetState,
    track: TrackDefinition,
    simOptions: {
      nitroStrength: number;
      nitroEnabled?: boolean;
      maxSpeedKmh?: number;
      turboSpeedBonusKmh?: number;
      turboDurationSec?: number;
      turboRechargeEnabled?: boolean;
      maxBoostedSpeedKmh?: number;
      weatherTractionMul?: number;
      weatherBrakeMul?: number;
      jumpForce: number;
      jumpCooldownSec: number;
      respawnPenaltySec: number;
      spawnProtectionSec?: number;
      raceElapsedMs: number;
      gadgets?: GadgetInstance[];
      gadgetStates?: Map<string, GadgetDynamicState>;
      physicsOverrides?: Partial<VehiclePhysicsConfig>;
    }
  ): void {
    while (
      this.pendingInputs.length > 0 &&
      this.pendingInputs[0].seq <= vs.lastProcessedInputSeq
    ) {
      this.pendingInputs.shift();
    }

    const ls = localCtx.state;
    // Always sync authoritative match/scoring/powerup/respawn flags
    ls.checkpointIndex = vs.checkpointIndex;
    ls.racePosition = vs.racePosition;
    ls.finished = vs.finished;
    ls.finishTimeMs = vs.finishTimeMs;
    ls.activePowerUp = vs.activePowerUp;
    ls.activePowerUpEffect = vs.activePowerUpEffect;
    ls.effectTimer = vs.effectTimer;
    ls.respawnTimer = vs.respawnTimer;
    ls.remainingRespawns = vs.remainingRespawns;
    ls.maxRespawns = vs.maxRespawns;
    ls.eliminated = vs.eliminated;
    ls.spawnProtectionTimer = vs.spawnProtectionTimer;
    ls.stunTimer = vs.stunTimer;
    ls.squashTimer = vs.squashTimer;
    ls.reverseControlTimer = vs.reverseControlTimer;
    ls.foamTimer = vs.foamTimer;
    ls.bubbleTimer = vs.bubbleTimer;
    ls.gliderTimer = vs.gliderTimer;
    ls.ghostTimer = vs.ghostTimer;
    ls.lowGravTimer = vs.lowGravTimer;
    ls.fallsCount = vs.fallsCount;
    ls.crashesCount = vs.crashesCount;
    ls.stuntsCount = vs.stuntsCount;
    ls.nearMissCount = vs.nearMissCount;

    // On active respawn, elimination, or stun impact, trust server directly
    if (vs.respawnTimer > 0 || vs.stunTimer > 0 || vs.eliminated) {
      const prevX = ls.position.x;
      const prevY = ls.position.y;
      const prevZ = ls.position.z;
      this.copyIntoNetState(vs, ls);
      if (vs.respawnTimer > 0 || vs.eliminated) {
        this.visualOffsetPos.x = 0;
        this.visualOffsetPos.y = 0;
        this.visualOffsetPos.z = 0;
        this.visualOffsetYaw = 0;
      } else {
        this.visualOffsetPos.x = clamp(this.visualOffsetPos.x + (prevX - ls.position.x), -2.5, 2.5);
        this.visualOffsetPos.y = clamp(this.visualOffsetPos.y + (prevY - ls.position.y), -1.5, 1.5);
        this.visualOffsetPos.z = clamp(this.visualOffsetPos.z + (prevZ - ls.position.z), -2.5, 2.5);
      }
      this.capturePreStep(ls);
      this.capturePostStep(ls);
      this.lastPredictionError = 0;
      return;
    }

    // Re-simulate pending inputs on top of server state in scratch context
    this.replayScratch = cloneVehicleSimContext(localCtx, this.replayScratch ?? undefined);
    this.copyIntoNetState(vs, this.replayScratch.state);
    this.replayScratch.wasGrounded = vs.isGrounded;
    this.replayScratch.throttleSmoothed = vs.throttle ?? 0;
    this.replayScratch.brakeSmoothed = vs.brake ?? 0;

    for (let i = 0; i < this.pendingInputs.length; i++) {
      stepVehiclePhysics(this.replayScratch, this.pendingInputs[i], track, {
        dt: FIXED_DT,
        nitroStrength: simOptions.nitroStrength,
        nitroEnabled: simOptions.nitroEnabled,
        maxSpeedKmh: simOptions.maxSpeedKmh,
        turboSpeedBonusKmh: simOptions.turboSpeedBonusKmh,
        turboDurationSec: simOptions.turboDurationSec,
        turboRechargeEnabled: simOptions.turboRechargeEnabled,
        maxBoostedSpeedKmh: simOptions.maxBoostedSpeedKmh,
        weatherTractionMul: simOptions.weatherTractionMul,
        weatherBrakeMul: simOptions.weatherBrakeMul,
        jumpForce: simOptions.jumpForce,
        jumpCooldownSec: simOptions.jumpCooldownSec,
        respawnPenaltySec: simOptions.respawnPenaltySec,
        spawnProtectionSec: simOptions.spawnProtectionSec,
        raceElapsedMs: simOptions.raceElapsedMs,
        allowControl: !this.replayScratch.state.eliminated,
        gadgets: simOptions.gadgets,
        gadgetStates: simOptions.gadgetStates,
        physicsOverrides: simOptions.physicsOverrides,
      });
    }

    const r = this.replayScratch.state;
    const dx = r.position.x - ls.position.x;
    const dy = r.position.y - ls.position.y;
    const dz = r.position.z - ls.position.z;
    const err = Math.hypot(dx, dy, dz);
    this.lastPredictionError = err;

    if (err > 5.5) {
      // Big divergence (e.g. teleport trap / collision knockback): snap cleanly
      this.copyIntoNetState(r, ls);
      this.visualOffsetPos.x = 0;
      this.visualOffsetPos.y = 0;
      this.visualOffsetPos.z = 0;
      this.visualOffsetYaw = 0;
      this.capturePreStep(ls);
      this.capturePostStep(ls);
    } else if (err > 0.08) {
      // Adopt replayed authoritative physics state, shift prevLocalState by exact same delta,
      // and absorb inverse into visualOffset so getInterpolatedLocalState(alpha) stays 100% continuous!
      const oldX = ls.position.x;
      const oldY = ls.position.y;
      const oldZ = ls.position.z;
      const oldYaw = ls.yaw;
      const dxShift = r.position.x - oldX;
      const dyShift = r.position.y - oldY;
      const dzShift = r.position.z - oldZ;
      const dyawShift = normalizeAngle(r.yaw - oldYaw);

      ls.position.x = r.position.x;
      ls.position.y = r.position.y;
      ls.position.z = r.position.z;
      ls.velocity.x = r.velocity.x;
      ls.velocity.y = r.velocity.y;
      ls.velocity.z = r.velocity.z;
      ls.angularVelocity.x = r.angularVelocity.x;
      ls.angularVelocity.y = r.angularVelocity.y;
      ls.angularVelocity.z = r.angularVelocity.z;
      ls.yaw = r.yaw;
      ls.nitro = r.nitro;
      ls.turboRemainingSec = r.turboRemainingSec;
      ls.turboMaxSec = r.turboMaxSec;
      ls.turboBonusKmh = r.turboBonusKmh;

      if (this.prevLocalState) {
        this.prevLocalState.position.x += dxShift;
        this.prevLocalState.position.y += dyShift;
        this.prevLocalState.position.z += dzShift;
        this.prevLocalState.yaw = normalizeAngle(this.prevLocalState.yaw + dyawShift);
      }

      this.visualOffsetPos.x = clamp(this.visualOffsetPos.x - dxShift, -2.5, 2.5);
      this.visualOffsetPos.y = clamp(this.visualOffsetPos.y - dyShift, -1.5, 1.5);
      this.visualOffsetPos.z = clamp(this.visualOffsetPos.z - dzShift, -2.5, 2.5);
      this.visualOffsetYaw = clamp(this.visualOffsetYaw - dyawShift, -0.5, 0.5);

      this.capturePostStep(ls);
    }
  }

  /**
   * Evaluates buffered remote vehicle states at `estServerTime - interpDelayMs`.
   * Includes bounded linear velocity extrapolation (max 100ms) if snapshots are delayed.
   */
  sampleRemoteStates(
    outMap: Map<string, VehicleNetState>,
    nowMs = performance.now()
  ): Map<string, VehicleNetState> {
    outMap.clear();
    const estServerNow = nowMs + this.clockOffsetMs;
    const renderTime = estServerNow - this.interpDelayMs;

    for (const [pid, buf] of this.remoteBuffers.entries()) {
      if (buf.length === 0) continue;

      if (buf.length === 1 || renderTime <= buf[0].serverTime) {
        outMap.set(pid, this.copyNetState(buf[0].state));
        continue;
      }

      const lastIdx = buf.length - 1;
      if (renderTime >= buf[lastIdx].serverTime) {
        const latest = buf[lastIdx];
        const extrapSec = clamp((renderTime - latest.serverTime) / 1000, 0, 0.1);
        const st = this.copyNetState(latest.state);
        if (st.respawnTimer <= 0 && !st.finished) {
          st.position.x += st.velocity.x * extrapSec;
          st.position.y += st.velocity.y * extrapSec;
          st.position.z += st.velocity.z * extrapSec;
          st.yaw = normalizeAngle(st.yaw + (st.angularVelocity?.y ?? 0) * extrapSec);
          st.wheelSpin += st.speed * extrapSec * 2.1;
        }
        outMap.set(pid, st);
        continue;
      }

      // Find bracketing snapshots s0 <= renderTime <= s1
      let idx = 0;
      while (idx < lastIdx - 1 && buf[idx + 1].serverTime < renderTime) {
        idx += 1;
      }
      const s0 = buf[idx];
      const s1 = buf[idx + 1];
      const span = Math.max(1, s1.serverTime - s0.serverTime);
      const t = clamp((renderTime - s0.serverTime) / span, 0, 1);

      const st = this.copyNetState(s1.state);
      st.position.x = lerp(s0.state.position.x, s1.state.position.x, t);
      st.position.y = lerp(s0.state.position.y, s1.state.position.y, t);
      st.position.z = lerp(s0.state.position.z, s1.state.position.z, t);
      st.yaw = normalizeAngle(s0.state.yaw + normalizeAngle(s1.state.yaw - s0.state.yaw) * t);
      st.pitch = lerp(s0.state.pitch, s1.state.pitch, t);
      st.roll = lerp(s0.state.roll, s1.state.roll, t);
      st.steerAngle = lerp(s0.state.steerAngle, s1.state.steerAngle, t);
      st.wheelSpin = lerp(s0.state.wheelSpin, s1.state.wheelSpin, t);
      st.speed = lerp(s0.state.speed, s1.state.speed, t);
      st.rpm = lerp(s0.state.rpm ?? 900, s1.state.rpm ?? 900, t);
      for (let k = 0; k < 4; k++) {
        const c0 = s0.state.wheelCompression?.[k] ?? 0.3;
        const c1 = s1.state.wheelCompression?.[k] ?? 0.3;
        st.wheelCompression[k] = lerp(c0, c1, t);
      }
      outMap.set(pid, st);
    }

    return outMap;
  }

  getTelemetry() {
    return {
      predictionError: this.lastPredictionError,
      snapshotHz: this.snapshotHz,
      serverTickHz: this.serverTickHz,
      interpDelayMs: this.interpDelayMs,
      pendingInputsCount: this.pendingInputs.length,
    };
  }

  private copyNetState(src: VehicleNetState): VehicleNetState {
    return {
      ...src,
      position: { ...src.position },
      velocity: { ...src.velocity },
      angularVelocity: src.angularVelocity ? { ...src.angularVelocity } : { x: 0, y: 0, z: 0 },
      wheelCompression: src.wheelCompression
        ? ([...src.wheelCompression] as [number, number, number, number])
        : [0.3, 0.3, 0.3, 0.3],
    };
  }

  private copyIntoNetState(src: VehicleNetState, dst: VehicleNetState): VehicleNetState {
    dst.playerId = src.playerId;
    dst.position.x = src.position.x;
    dst.position.y = src.position.y;
    dst.position.z = src.position.z;
    dst.velocity.x = src.velocity.x;
    dst.velocity.y = src.velocity.y;
    dst.velocity.z = src.velocity.z;
    dst.angularVelocity.x = src.angularVelocity?.x ?? 0;
    dst.angularVelocity.y = src.angularVelocity?.y ?? 0;
    dst.angularVelocity.z = src.angularVelocity?.z ?? 0;
    dst.yaw = src.yaw;
    dst.pitch = src.pitch;
    dst.roll = src.roll;
    dst.steerAngle = src.steerAngle;
    dst.wheelSpin = src.wheelSpin;
    dst.speed = src.speed;
    dst.rpm = src.rpm ?? 900;
    dst.gear = src.gear ?? 1;
    dst.throttle = src.throttle ?? 0;
    dst.brake = src.brake ?? 0;
    dst.isBraking = Boolean(src.isBraking);
    dst.tireSlip = src.tireSlip ?? 0;
    dst.driftAngle = src.driftAngle ?? 0;
    dst.groundedWheels = src.groundedWheels ?? 4;
    for (let i = 0; i < 4; i++) {
      dst.wheelCompression[i] = src.wheelCompression?.[i] ?? 0.3;
    }
    dst.nitro = src.nitro;
    dst.turboRemainingSec = src.turboRemainingSec ?? 0;
    dst.turboMaxSec = src.turboMaxSec ?? 0;
    dst.turboBonusKmh = src.turboBonusKmh ?? 0;
    dst.isDrifting = src.isDrifting;
    dst.isBoosting = src.isBoosting;
    dst.isGrounded = src.isGrounded;
    dst.surfaceType = src.surfaceType;
    dst.checkpointIndex = src.checkpointIndex;
    dst.lapProgress = src.lapProgress;
    dst.racePosition = src.racePosition;
    dst.finished = src.finished;
    dst.finishTimeMs = src.finishTimeMs;
    dst.respawnTimer = src.respawnTimer;
    dst.stunTimer = src.stunTimer;
    dst.squashTimer = src.squashTimer;
    dst.activePowerUp = src.activePowerUp;
    dst.activePowerUpEffect = src.activePowerUpEffect;
    dst.effectTimer = src.effectTimer;
    dst.lastProcessedInputSeq = src.lastProcessedInputSeq;
    dst.jumpCooldown = src.jumpCooldown;
    dst.jumpAnimTimer = src.jumpAnimTimer;
    dst.landAnimTimer = src.landAnimTimer;
    dst.jumpCount = src.jumpCount;
    dst.fallsCount = src.fallsCount;
    dst.crashesCount = src.crashesCount;
    dst.stuntsCount = src.stuntsCount;
    dst.nearMissCount = src.nearMissCount;
    return dst;
  }
}
