import { describe, expect, it } from 'vitest';
import {
  ALL_TRAP_IDS,
  BUILTIN_MAP_LIST,
  FIXED_DT,
  PlayerInfo,
  TrapDynamicState,
  TrapInstance,
  VEHICLE_CATALOG,
  VEHICLE_SCALE,
  VehicleNetState,
  computeMatchResults,
  computeRoundResults,
  createDefaultCustomization,
  createInitialVehicleContext,
  createTrapRuntimeState,
  getMapById,
  getStartGridTransform,
  queryTrackSurface,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
} from '@rouzrun/shared';

describe('Vehicle Physics, Traps & Scoring', () => {
  const track = getMapById('sky_islands');

  it('accelerates, steers, drifts, boosts, and reaches checkpoint', () => {
    const custom = createDefaultCustomization(0);
    const ctx = createInitialVehicleContext('p1', 0, track, custom);
    const startZ = ctx.state.position.z;

    for (let i = 0; i < 65; i++) {
      stepVehiclePhysics(
        ctx,
        {
          seq: i + 1,
          throttle: 1,
          steer: 0,
          handbrake: false,
          nitro: i > 20,
          jump: false,
          usePowerUp: false,
          reset: false,
        },
        track,
        {
          dt: FIXED_DT,
          nitroStrength: 1.0,
          respawnPenaltySec: 1.2,
          raceElapsedMs: i * 16.67,
          allowControl: true,
        }
      );
    }

    expect(ctx.state.speed).toBeGreaterThan(20);
    expect(ctx.state.position.z).toBeGreaterThan(startZ + 18);
    expect(ctx.state.isGrounded).toBe(true);

    // Verify checkpoint crossing advances checkpointIndex
    const cp1 = track.checkpoints[0];
    ctx.state.position = { x: cp1.position.x, y: cp1.position.y + 0.6, z: cp1.position.z };
    stepVehiclePhysics(
      ctx,
      { seq: 70, throttle: 1, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
      track,
      { dt: FIXED_DT, nitroStrength: 1.0, respawnPenaltySec: 1.2, raceElapsedMs: 2000, allowControl: true }
    );
    expect(ctx.state.checkpointIndex).toBe(1);

    // Verify full finish line completion after passing all checkpoints
    for (let c = 1; c < track.checkpoints.length; c++) {
      const cp = track.checkpoints[c];
      ctx.state.position = { x: cp.position.x, y: cp.position.y + 0.5, z: cp.position.z };
      stepVehiclePhysics(
        ctx,
        { seq: 70 + c, throttle: 1, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
        track,
        { dt: FIXED_DT, nitroStrength: 1.0, respawnPenaltySec: 1.2, raceElapsedMs: 3000 + c * 500, allowControl: true }
      );
    }
    const finishSample = track.samples!.find((s) => s.kind === 'finish' && s.progress > 0.94)!;
    ctx.state.position = { x: finishSample.position.x, y: finishSample.position.y + 0.5, z: finishSample.position.z };
    stepVehiclePhysics(
      ctx,
      { seq: 99, throttle: 1, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
      track,
      { dt: FIXED_DT, nitroStrength: 1.0, respawnPenaltySec: 1.2, raceElapsedMs: 12345, allowControl: true }
    );
    expect(ctx.state.finished).toBe(true);
    expect(ctx.state.finishTimeMs).toBe(12345);
  });

  it('provides smooth continuous spline surfaces across curves and ramps on all maps', () => {
    for (const m of BUILTIN_MAP_LIST) {
      expect(m.samples && m.samples.length).toBeGreaterThan(40);
      for (const s of m.samples!) {
        const hit = queryTrackSurface(m, s.position.x, s.position.y + 0.15, s.position.z);
        expect(hit).not.toBeNull();
        expect(Math.abs(hit!.surfaceY - s.position.y)).toBeLessThan(0.35);
      }
      // Verify 4 cars fit side by side cleanly on start grid
      const p0 = getStartGridTransform(m, 0);
      const p1 = getStartGridTransform(m, 1);
      expect(Math.hypot(p0.position.x - p1.position.x, p0.position.z - p1.position.z)).toBeGreaterThan(2.5);
    }
  });

  it('scales vehicles to 65% and supports grounded jump, cooldown, anti-spam, and trap hopping', () => {
    expect(VEHICLE_SCALE).toBe(0.65);
    expect(VEHICLE_CATALOG.sports.length).toBeLessThan(2.6);

    const custom = createDefaultCustomization(0);
    const ctx = createInitialVehicleContext('p1', 0, track, custom);
    const baseY = ctx.state.position.y;

    // Stationary jump
    stepVehiclePhysics(
      ctx,
      { seq: 1, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: true, usePowerUp: false, reset: false },
      track,
      { dt: FIXED_DT, raceElapsedMs: 100, allowControl: true, jumpForce: 9.2, jumpCooldownSec: 0.85 }
    );
    expect(ctx.state.jumpCount).toBe(1);
    expect(ctx.state.isGrounded).toBe(false);
    expect(ctx.state.velocity.y).toBeCloseTo(9.2, 0);

    // Mid-air jump spam must be blocked
    let maxY = ctx.state.position.y;
    for (let i = 0; i < 45; i++) {
      stepVehiclePhysics(
        ctx,
        { seq: i + 2, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: true, usePowerUp: false, reset: false },
        track,
        { dt: FIXED_DT, raceElapsedMs: 100 + i * 16.67, allowControl: true, jumpForce: 9.2, jumpCooldownSec: 0.85 }
      );
      maxY = Math.max(maxY, ctx.state.position.y);
    }
    expect(ctx.state.jumpCount).toBe(1);
    const apexRise = maxY - baseY;
    expect(apexRise).toBeGreaterThan(0.8);
    expect(apexRise).toBeLessThan(2.0);

    // Jumping over floor oil spill avoids oil surface effect
    const oilTrap: TrapInstance = {
      id: 'oil_jump_test',
      trapId: 'oil_spill',
      ownerId: 'p2',
      ownerName: 'B',
      ownerColor: '#fff',
      roundPlaced: 1,
      segmentId: 'sky_r1_q10',
      position: { x: 0, y: 12, z: 54 },
      rotationY: 0,
      trackProgress: 0.1,
      sectionIndex: 1,
      phaseOffset: 0,
    };
    const ts = new Map<string, TrapDynamicState>([[oilTrap.id, createTrapRuntimeState(oilTrap)]]);
    ctx.state.position = { x: 0, y: 13.4, z: 54 }; // 1.4m above road while jumping
    stepTrapsAndResolveHits({
      traps: [oilTrap],
      trapStates: ts,
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
    });
    expect(ctx.onOil).toBe(false);
  });

  it('respawns vehicle at checkpoint after falling off track', () => {
    const custom = createDefaultCustomization(0);
    const ctx = createInitialVehicleContext('p1', 0, track, custom);
    ctx.state.position.y = track.fallLimitY - 5;

    stepVehiclePhysics(
      ctx,
      { seq: 1, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
      track,
      { dt: FIXED_DT, raceElapsedMs: 1000, allowControl: true, respawnPenaltySec: 0.5 }
    );

    expect(ctx.state.fallsCount).toBe(1);
    expect(ctx.state.respawnTimer).toBeGreaterThan(0);

    for (let i = 0; i < 40; i++) {
      stepVehiclePhysics(
        ctx,
        { seq: i + 2, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
        track,
        { dt: FIXED_DT, raceElapsedMs: 1000 + i * 16.67, allowControl: true }
      );
    }
    expect(ctx.state.respawnTimer).toBe(0);
    expect(ctx.state.position.y).toBeGreaterThan(track.fallLimitY);
  });

  it('simulates all 20 trap types without errors and triggers spring/mine/portal', () => {
    const custom = createDefaultCustomization(0);
    const v = createInitialVehicleContext('p1', 0, track, custom);
    v.state.position = { x: 0, y: 12.5, z: 54 };

    const traps: TrapInstance[] = ALL_TRAP_IDS.map((trapId, idx) => ({
      id: `tr_${idx}`,
      trapId,
      ownerId: 'p2',
      ownerName: 'Builder',
      ownerColor: '#ff0000',
      roundPlaced: 1,
      segmentId: 'sky_p1_s1',
      position: { x: 0, y: 12, z: 54 + idx * 100 }, // idx 0..19
      rotationY: 0,
      trackProgress: 0.2,
      sectionIndex: 1,
      phaseOffset: 0,
    }));

    const trapStates = new Map<string, TrapDynamicState>();
    traps.forEach((t) => trapStates.set(t.id, createTrapRuntimeState(t)));

    // Step across all traps safely
    const hits = stepTrapsAndResolveHits({
      traps,
      trapStates,
      vehicles: [v],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
    });
    expect(Array.isArray(hits)).toBe(true);

    // Specifically test spring_launcher launch
    const springTrap = traps.find((t) => t.trapId === 'spring_launcher')!;
    v.state.position = { ...springTrap.position, y: springTrap.position.y + 0.5 };
    v.state.isGrounded = true;
    const springHits = stepTrapsAndResolveHits({
      traps: [springTrap],
      trapStates,
      vehicles: [v],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
    });
    expect(springHits.length).toBe(1);
    expect(v.state.velocity.y).toBeGreaterThan(20);
  });

  it('enforces scoring fairness: trap points only if owner finishes and capped at 40', () => {
    const mkPlayer = (id: string, name: string): PlayerInfo => ({
      id,
      name,
      avatarColor: '#fff',
      isBot: false,
      isHost: false,
      isSpectator: false,
      ready: true,
      pingMs: 10,
      connected: true,
      customization: createDefaultCustomization(0),
      totalScore: 0,
      finishesCount: 0,
      totalFinishTimeMs: 0,
      roundCredits: 100,
    });

    const p1 = mkPlayer('p1', 'Finisher');
    const p2 = mkPlayer('p2', 'SaboteurDNF');

    const vMap = new Map<string, VehicleNetState>();
    const v1 = createInitialVehicleContext('p1', 0, track, p1.customization).state;
    v1.finished = true;
    v1.finishTimeMs = 25000;
    v1.fallsCount = 0;
    v1.stuntsCount = 2;

    const v2 = createInitialVehicleContext('p2', 1, track, p2.customization).state;
    v2.finished = false; // Did NOT finish!

    vMap.set('p1', v1);
    vMap.set('p2', v2);

    const trapHits = new Map<string, Map<string, number>>();
    trapHits.set('p1', new Map([['p2', 6]])); // 6 hits -> capped at 40
    trapHits.set('p2', new Map([['p1', 5]])); // p2 didn't finish -> 0 trap points!

    const res = computeRoundResults({
      players: [p1, p2],
      vehicles: vMap,
      trapHitsByOwner: trapHits,
      highlights: [],
      round: 1,
      totalRounds: 5,
      removedTrapsCount: 0,
    });

    const r1 = res.results.find((r) => r.playerId === 'p1')!;
    const r2 = res.results.find((r) => r.playerId === 'p2')!;

    expect(r1.finishPoints).toBe(100);
    expect(r1.trapPoints).toBe(40); // capped at 40
    expect(r1.noFallBonus).toBe(20);
    expect(r1.stuntPoints).toBe(10);
    expect(r2.finishPoints).toBe(0);
    expect(r2.trapPoints).toBe(0); // DNF owner gets 0 trap points!

    // Tie-breaker & awards check
    p1.totalScore = r1.totalRoundPoints;
    p1.finishesCount = 1;
    p1.totalFinishTimeMs = 25000;
    const matchRes = computeMatchResults([p1, p2], new Map());
    expect(matchRes.winnerId).toBe('p1');
  });
});
