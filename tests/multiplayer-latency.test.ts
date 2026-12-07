import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as ioClient, Socket } from 'socket.io-client';
import {
  ClientToServerEvents,
  FIXED_DT,
  InputFrame,
  ServerToClientEvents,
  WorldSnapshot,
  createDefaultCustomization,
  createInitialVehicleContext,
  getMapById,
  stepVehiclePhysics,
} from '@rouzrun/shared';
import { createRouzRunServer } from '../packages/server/src/index.js';
import { ClientSyncController } from '../packages/client/src/network/ClientSyncController.js';

function simulateNetworkSync(params: {
  latencyMs: number;
  jitterMs: number;
  lossRate: number;
}) {
  const track = getMapById('dev_test_arena');
  const srvAlice = createInitialVehicleContext('alice', 0, track, createDefaultCustomization(0));
  const srvBob = createInitialVehicleContext('bob', 1, track, createDefaultCustomization(1));

  const cliAlice = createInitialVehicleContext('alice', 0, track, createDefaultCustomization(0));
  const aliceSync = new ClientSyncController();
  aliceSync.capturePreStep(cliAlice.state);
  aliceSync.capturePostStep(cliAlice.state);

  const bobSync = new ClientSyncController();
  const inFlightInputs: Array<{ deliverAtMs: number; input: InputFrame }> = [];
  const inFlightSnaps: Array<{ deliverAtMs: number; snap: WorldSnapshot }> = [];

  let aliceSeq = 0;
  let bobSeq = 0;
  let lastServerInputAlice: InputFrame = {
    seq: 0,
    throttle: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    jump: false,
    usePowerUp: false,
    reset: false,
  };
  let deterministicSeed = 12345;
  const rand = () => {
    deterministicSeed = (deterministicSeed * 1664525 + 1013904223) >>> 0;
    return deterministicSeed / 4294967296;
  };

  let maxTeleportDelta = 0;
  let prevRenderedAliceZ = cliAlice.state.position.z;
  const remoteBobOut = new Map();
  let remoteAdvanceSteps = 0;
  let prevRemoteBobZ = -Infinity;

  // Simulate 180 ticks = 3.0 seconds of 60 Hz race under specified latency / jitter / packet loss
  for (let tick = 1; tick <= 180; tick++) {
    const nowMs = tick * (FIXED_DT * 1000);

    // Client Alice drives down the 185m straight + gentle weave + triggers a jump at tick 45
    const aliceInput: InputFrame = {
      seq: ++aliceSeq,
      throttle: 1,
      steer: tick > 70 && tick < 95 ? 0.16 : tick >= 95 && tick < 120 ? -0.16 : 0,
      handbrake: false,
      nitro: tick > 30 && tick < 90,
      jump: tick === 45,
      usePowerUp: false,
      reset: false,
    };

    aliceSync.capturePreStep(cliAlice.state);
    aliceSync.recordPendingInput(aliceInput);
    stepVehiclePhysics(cliAlice, aliceInput, track, {
      dt: FIXED_DT,
      nitroStrength: 1.0,
      jumpForce: 9.2,
      jumpCooldownSec: 0.85,
      respawnPenaltySec: 1.4,
      raceElapsedMs: nowMs,
      allowControl: true,
    });
    aliceSync.capturePostStep(cliAlice.state);

    // Send input over simulated lossy/jittery link (one-way = latencyMs / 2)
    if (rand() >= params.lossRate) {
      const oneWay = params.latencyMs * 0.5 + (rand() - 0.5) * 2 * params.jitterMs;
      inFlightInputs.push({ deliverAtMs: nowMs + Math.max(0, oneWay), input: aliceInput });
    }

    // Server delivers arrived inputs
    inFlightInputs.sort((a, b) => a.deliverAtMs - b.deliverAtMs);
    while (inFlightInputs.length > 0 && inFlightInputs[0].deliverAtMs <= nowMs) {
      const arrived = inFlightInputs.shift()!;
      if (arrived.input.seq > lastServerInputAlice.seq) {
        lastServerInputAlice = arrived.input;
      }
    }

    // Server steps both vehicles at 60 Hz
    stepVehiclePhysics(srvAlice, lastServerInputAlice, track, {
      dt: FIXED_DT,
      nitroStrength: 1.0,
      jumpForce: 9.2,
      jumpCooldownSec: 0.85,
      respawnPenaltySec: 1.4,
      raceElapsedMs: nowMs,
      allowControl: true,
    });
    const bobInput: InputFrame = {
      seq: ++bobSeq,
      throttle: 0.9,
      steer: 0,
      handbrake: false,
      nitro: false,
      jump: false,
      usePowerUp: false,
      reset: false,
    };
    stepVehiclePhysics(srvBob, bobInput, track, {
      dt: FIXED_DT,
      nitroStrength: 1.0,
      jumpForce: 9.2,
      jumpCooldownSec: 0.85,
      respawnPenaltySec: 1.4,
      raceElapsedMs: nowMs,
      allowControl: true,
    });

    // Server emits 20 Hz snapshots (every 3rd tick)
    if (tick % 3 === 0 && rand() >= params.lossRate) {
      const oneWay = params.latencyMs * 0.5 + (rand() - 0.5) * 2 * params.jitterMs;
      const snap: WorldSnapshot = {
        serverTime: Math.round(nowMs),
        snapshotSeq: tick / 3,
        serverTickHz: 60,
        phase: 'racing',
        round: 1,
        totalRounds: 5,
        phaseTimeLeftSec: 90,
        postFinishActive: false,
        postFinishTimeLeftSec: 0,
        vehicles: [
          { ...srvAlice.state, position: { ...srvAlice.state.position }, velocity: { ...srvAlice.state.velocity }, angularVelocity: { ...srvAlice.state.angularVelocity }, wheelCompression: [...srvAlice.state.wheelCompression] },
          { ...srvBob.state, position: { ...srvBob.state.position }, velocity: { ...srvBob.state.velocity }, angularVelocity: { ...srvBob.state.angularVelocity }, wheelCompression: [...srvBob.state.wheelCompression] },
        ],
        trapStates: [],
        powerUpBoxes: [],
      };
      inFlightSnaps.push({ deliverAtMs: nowMs + Math.max(0, oneWay), snap });
    }

    // Client receives arrived snapshots
    inFlightSnaps.sort((a, b) => a.deliverAtMs - b.deliverAtMs);
    while (inFlightSnaps.length > 0 && inFlightSnaps[0].deliverAtMs <= nowMs) {
      const pkg = inFlightSnaps.shift()!;
      aliceSync.ingestSnapshot(
        pkg.snap,
        'alice',
        cliAlice,
        track,
        { nitroStrength: 1, jumpForce: 9.2, jumpCooldownSec: 0.85, respawnPenaltySec: 1.4, raceElapsedMs: nowMs },
        undefined,
        nowMs
      );
      bobSync.ingestSnapshot(
        pkg.snap,
        null,
        null,
        track,
        { nitroStrength: 1, jumpForce: 9.2, jumpCooldownSec: 0.85, respawnPenaltySec: 1.4, raceElapsedMs: nowMs },
        undefined,
        nowMs
      );
    }

    aliceSync.decayVisualCorrection(FIXED_DT);
    const renderedLocal = aliceSync.getInterpolatedLocalState(cliAlice.state, 0.5);
    const stepDelta = Math.abs(renderedLocal.position.z - prevRenderedAliceZ);
    if (tick > 2) maxTeleportDelta = Math.max(maxTeleportDelta, stepDelta);
    prevRenderedAliceZ = renderedLocal.position.z;

    bobSync.sampleRemoteStates(remoteBobOut, nowMs);
    const remBob = remoteBobOut.get('bob');
    if (remBob && tick > 20) {
      if (remBob.position.z >= prevRemoteBobZ - 0.05) {
        remoteAdvanceSteps += 1;
      }
      prevRemoteBobZ = remBob.position.z;
    }
  }

  return {
    predictionError: aliceSync.getTelemetry().predictionError,
    maxStepDelta: maxTeleportDelta,
    remoteAdvanceSteps,
    aliceRpm: cliAlice.state.rpm,
    aliceGear: cliAlice.state.gear,
  };
}

describe('Multiplayer Synchronization Under Simulated Latency, Jitter & Packet Loss', () => {
  let srv: ReturnType<typeof createRouzRunServer>;
  let baseUrl = '';
  let tempDir = '';

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-lat-'));
    srv = createRouzRunServer({ port: 0, host: '127.0.0.1', dataDir: tempDir, serveClient: false });
    const started = await srv.start();
    const addr = started.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : started.port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await srv.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('maintains smooth prediction and monotonic remote interpolation across 0..200ms latency, jitter, and packet loss', () => {
    const profiles = [
      { latencyMs: 0, jitterMs: 0, lossRate: 0 },
      { latencyMs: 50, jitterMs: 5, lossRate: 0 },
      { latencyMs: 100, jitterMs: 12, lossRate: 0 },
      { latencyMs: 150, jitterMs: 18, lossRate: 0.02 },
      { latencyMs: 200, jitterMs: 25, lossRate: 0.05 },
    ];

    for (const p of profiles) {
      const res = simulateNetworkSync(p);
      // No visual teleport step (> 1.4m per tick even at top speed)
      expect(res.maxStepDelta).toBeLessThan(1.4);
      // Remote buffered car progresses smoothly forward
      expect(res.remoteAdvanceSteps).toBeGreaterThan(140);
      // Powertrain telemetry advances smoothly
      expect(res.aliceGear).toBeGreaterThanOrEqual(3);
      expect(res.aliceRpm).toBeGreaterThan(2500);
    }
  });

  it('synchronizes real Socket.IO rooms with queued 60Hz inputs, RPM, gears, drift, and jump telemetry', async () => {
    const c1: Socket<ServerToClientEvents, ClientToServerEvents> = ioClient(baseUrl);
    const c2: Socket<ServerToClientEvents, ClientToServerEvents> = ioClient(baseUrl);
    try {
      await Promise.all([
        new Promise<void>((res) => c1.once('connect', () => res())),
        new Promise<void>((res) => c2.once('connect', () => res())),
      ]);

      const createRes = await new Promise<{ ok: boolean; room?: { code: string } }>((resolve) => {
        c1.emit(
          'room:create',
          {
            playerName: 'LatencyP1',
            roomName: 'Latency Check',
            isPublic: true,
            customization: createDefaultCustomization(0),
            settings: { rounds: 1, buildDurationSec: 15, raceDurationSec: 60, gameMode: 'trap_race' },
          },
          resolve
        );
      });
      const code = createRes.room!.code;

      await new Promise((resolve) => {
        c2.emit('room:join', { codeOrId: code, playerName: 'LatencyP2', customization: createDefaultCustomization(1) }, resolve);
      });

      const inBuild = new Promise<void>((res) => {
        const fn = (e: { phase: string }) => {
          if (e.phase === 'building') {
            c2.off('room:phaseChanged', fn);
            res();
          }
        };
        c2.on('room:phaseChanged', fn);
      });
      c1.emit('room:startMatch', () => {});
      await inBuild;

      const racingSnapPromise = new Promise<WorldSnapshot>((res) => {
        const fn = (s: WorldSnapshot) => {
          if (s.phase === 'racing') {
            c2.off('race:snapshot', fn);
            res(s);
          }
        };
        c2.on('race:snapshot', fn);
      });
      c1.emit('build:ready', true);
      c2.emit('build:ready', true);
      const firstSnap = await racingSnapPromise;
      expect(firstSnap.serverTickHz).toBeGreaterThan(30);

      // Stream 35 queued 60Hz inputs (grounded accel first, then jump at tick 25)
      for (let i = 1; i <= 35; i++) {
        c1.emit('race:input', {
          seq: i,
          throttle: 1,
          steer: 0,
          handbrake: false,
          nitro: true,
          jump: i === 25,
          usePowerUp: false,
          reset: false,
        });
      }

      const syncSnap = await new Promise<WorldSnapshot>((res) => {
        const fn = (s: WorldSnapshot) => {
          const av = s.vehicles.find((v) => v.lastProcessedInputSeq >= 30);
          if (av) {
            c1.off('race:snapshot', fn);
            res(s);
          }
        };
        c1.on('race:snapshot', fn);
      });

      const av = syncSnap.vehicles.find((v) => v.lastProcessedInputSeq >= 30)!;
      expect(av.speed).toBeGreaterThan(5);
      expect(av.rpm).toBeGreaterThan(1500);
      expect(av.gear).toBeGreaterThanOrEqual(1);
      expect(av.jumpCount).toBe(1);
      expect(av.wheelCompression).toHaveLength(4);
    } finally {
      c1.disconnect();
      c2.disconnect();
    }
  });
});
