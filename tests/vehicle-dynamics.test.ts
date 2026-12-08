import { describe, expect, it } from 'vitest';
import {
  BUILTIN_MAP_LIST,
  DEFAULT_VEHICLE_PHYSICS_CONFIG,
  FIXED_DT,
  InputFrame,
  createDefaultCustomization,
  createInitialVehicleContext,
  getMapById,
  queryTrackSurface,
  resolveVehicleCollisions,
  stepVehiclePhysics,
} from '@rouzrun/shared';

function makeInput(seq: number, partial?: Partial<InputFrame>): InputFrame {
  return {
    seq,
    throttle: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    jump: false,
    usePowerUp: false,
    reset: false,
    ...partial,
  };
}

describe('Vehicle Dynamics Overhaul', () => {
  const arena = getMapById('dev_test_arena');

  it('provides progressive acceleration, 6-speed automatic shifting, and coasting', () => {
    const ctx = createInitialVehicleContext('test', 0, arena, createDefaultCustomization(0));
    const speeds: number[] = [];
    const gears = new Set<number>();
    const shifts: Array<{ from: number; to: number }> = [];

    // 3.3s full throttle down the 185m straightaway
    for (let i = 0; i < 200; i++) {
      stepVehiclePhysics(ctx, makeInput(i + 1, { throttle: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
      speeds.push(ctx.state.speed);
      gears.add(ctx.state.gear);
      for (const ev of ctx.events) {
        if (ev.type === 'gear_shift') shifts.push({ from: ev.fromGear, to: ev.toGear });
      }
    }

    // Should NOT reach max speed instantaneously on tick 1-5
    expect(speeds[5]).toBeLessThan(12);
    // Reaches smooth cruise near configured maxSpeed (~40 m/s)
    expect(ctx.state.speed).toBeGreaterThan(36);
    expect(ctx.state.speed).toBeLessThanOrEqual(DEFAULT_VEHICLE_PHYSICS_CONFIG.maxSpeed + 1.5);
    // Upshifted smoothly through multiple gears
    expect(gears.size).toBeGreaterThanOrEqual(4);
    expect(shifts.length).toBeGreaterThanOrEqual(3);
    expect(ctx.state.rpm).toBeGreaterThan(2200);

    // Release throttle -> coasts smoothly over 1.0s without stopping abruptly
    const speedAtRelease = ctx.state.speed;
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(ctx, makeInput(300 + i, { throttle: 0 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 3400 + i * 16.67,
        allowControl: true,
      });
    }
    expect(ctx.state.speed).toBeLessThan(speedAtRelease - 0.6);
    expect(ctx.state.speed).toBeGreaterThan(speedAtRelease * 0.72);
  });

  it('brakes progressively and transitions smoothly into reverse gear', () => {
    const ctx = createInitialVehicleContext('test', 0, arena, createDefaultCustomization(0));
    for (let i = 0; i < 75; i++) {
      stepVehiclePhysics(ctx, makeInput(i + 1, { throttle: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    const preBrakeSpeed = ctx.state.speed;
    expect(preBrakeSpeed).toBeGreaterThan(20);

    // Apply brake input (-1 throttle)
    let sawBraking = false;
    for (let i = 0; i < 120; i++) {
      stepVehiclePhysics(ctx, makeInput(100 + i, { throttle: -1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 1300 + i * 16.67,
        allowControl: true,
      });
      if (ctx.state.isBraking) sawBraking = true;
    }

    expect(sawBraking).toBe(true);
    expect(ctx.state.gear).toBe(-1);
    const revVel =
      ctx.state.velocity.x * Math.sin(ctx.state.yaw) +
      ctx.state.velocity.z * Math.cos(ctx.state.yaw);
    expect(revVel).toBeLessThan(-4);
  });

  it('reduces steering angle at high speed while staying agile at low speed', () => {
    const lowCtx = createInitialVehicleContext('low', 0, arena, createDefaultCustomization(0));
    const highCtx = createInitialVehicleContext('high', 0, arena, createDefaultCustomization(0));

    // Bring lowCtx to 10 m/s, highCtx to 36 m/s
    for (let i = 0; i < 20; i++) {
      stepVehiclePhysics(lowCtx, makeInput(i + 1, { throttle: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    for (let i = 0; i < 160; i++) {
      stepVehiclePhysics(highCtx, makeInput(i + 1, { throttle: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }

    // Apply full steer for 20 ticks
    for (let i = 0; i < 20; i++) {
      stepVehiclePhysics(lowCtx, makeInput(200 + i, { throttle: 0.4, steer: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 3000 + i * 16.67,
        allowControl: true,
      });
      stepVehiclePhysics(highCtx, makeInput(200 + i, { throttle: 0.8, steer: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 3000 + i * 16.67,
        allowControl: true,
      });
    }

    expect(Math.abs(lowCtx.state.steerAngle)).toBeGreaterThan(Math.abs(highCtx.state.steerAngle) * 1.3);
  });

  it('models 4-wheel suspension over speed bumps and responds cleanly to distinct surfaces', () => {
    // Drive across the 4 speed bumps at z = 76..94 on dev_test_arena
    const bumpCtx = createInitialVehicleContext('bump', 0, arena, createDefaultCustomization(0));
    bumpCtx.state.position = { x: 0, y: 10.36, z: 70 };
    bumpCtx.state.velocity = { x: 0, y: 0, z: 22 };
    bumpCtx.state.yaw = 0;

    let maxComp = 0;
    let minComp = 1;
    for (let i = 0; i < 75; i++) {
      stepVehiclePhysics(bumpCtx, makeInput(i + 1, { throttle: 0.5 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
      for (const c of bumpCtx.state.wheelCompression) {
        maxComp = Math.max(maxComp, c);
        minComp = Math.min(minComp, c);
      }
    }
    expect(maxComp - minComp).toBeGreaterThan(0.1);

    // Compare longitudinal deceleration on ice vs sand zones (resetting clean road position inside each zone)
    const iceCtx = createInitialVehicleContext('ice', 0, arena, createDefaultCustomization(0));
    const sandCtx = createInitialVehicleContext('sand', 0, arena, createDefaultCustomization(0));
    iceCtx.state.speed = 20;
    sandCtx.state.speed = 20;

    for (let i = 0; i < 25; i++) {
      iceCtx.state.position = { x: 0, y: 10.36, z: 52 };
      iceCtx.state.yaw = 0;
      iceCtx.onIce = true;
      iceCtx.state.velocity.x = 0;
      iceCtx.state.velocity.y = 0;
      if (i === 0) iceCtx.state.velocity.z = 20;

      sandCtx.state.position = { x: 106, y: 10.88, z: 22 };
      sandCtx.state.yaw = Math.PI;
      sandCtx.state.velocity.x = 0;
      sandCtx.state.velocity.y = 0;
      if (i === 0) sandCtx.state.velocity.z = -20;

      stepVehiclePhysics(iceCtx, makeInput(i + 1, { throttle: 0 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 100 + i * 16.67,
        allowControl: true,
      });
      stepVehiclePhysics(sandCtx, makeInput(i + 1, { throttle: 0 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 100 + i * 16.67,
        allowControl: true,
      });
    }
    expect(sandCtx.state.surfaceType).toBe('sand');
    expect(sandCtx.state.speed).toBeLessThan(iceCtx.state.speed - 0.35);
  });

  it('supports controlled drifting with nitro generation and stable recovery', () => {
    const ctx = createInitialVehicleContext('drift', 0, arena, createDefaultCustomization(0), {
      turboDurationSec: 3,
      turboRemainingSec: 0.6,
    });
    for (let i = 0; i < 70; i++) {
      stepVehiclePhysics(ctx, makeInput(i + 1, { throttle: 1 }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: i * 16.67,
        allowControl: true,
        turboRechargeEnabled: true,
      });
    }
    const nitroBefore = ctx.state.nitro;

    // Hold Left Ctrl (handbrake) + steer while moving fast along wide 20m straightaway
    let maxDriftAngle = 0;
    let driftedTicks = 0;
    for (let i = 0; i < 40; i++) {
      stepVehiclePhysics(ctx, makeInput(80 + i, { throttle: 1, steer: 0.45, handbrake: true }), arena, {
        dt: FIXED_DT,
        raceElapsedMs: 1200 + i * 16.67,
        allowControl: true,
        turboRechargeEnabled: true,
      });
      if (ctx.state.isDrifting) driftedTicks += 1;
      maxDriftAngle = Math.max(maxDriftAngle, Math.abs(ctx.state.driftAngle));
    }

    expect(driftedTicks).toBeGreaterThan(25);
    expect(maxDriftAngle).toBeGreaterThan(0.08);
    expect(ctx.state.nitro).toBeGreaterThan(nitroBefore + 5);
  });

  it('produces identical trajectories across 30, 60, 120, and 144 FPS accumulator loops', () => {
    const runAtRenderFps = (fps: number) => {
      const ctx = createInitialVehicleContext('fps', 0, arena, createDefaultCustomization(0));
      let acc = 0;
      const frameDt = 1 / fps;
      let seq = 1;
      // Run exactly 2.0 seconds of render frames stepping FIXED_DT = 1/60s
      const totalFrames = Math.round(fps * 2.0);
      for (let f = 0; f < totalFrames; f++) {
        acc += frameDt;
        while (acc >= FIXED_DT - 1e-9) {
          acc -= FIXED_DT;
          stepVehiclePhysics(
            ctx,
            makeInput(seq++, { throttle: 1, steer: seq > 40 ? 0.35 : 0 }),
            arena,
            { dt: FIXED_DT, raceElapsedMs: seq * 16.67, allowControl: true }
          );
        }
      }
      return { z: ctx.state.position.z, speed: ctx.state.speed, yaw: ctx.state.yaw };
    };

    const r30 = runAtRenderFps(30);
    const r60 = runAtRenderFps(60);
    const r120 = runAtRenderFps(120);
    const r144 = runAtRenderFps(144);

    // Due to exact multiples/fractional 2.0s ticks (120 ticks at 30/60/120, ~119-120 at 144)
    expect(Math.abs(r30.z - r60.z)).toBeLessThan(0.01);
    expect(Math.abs(r120.z - r60.z)).toBeLessThan(0.01);
    expect(Math.abs(r144.z - r60.z)).toBeLessThan(1.2);
  });

  it('resolves non-explosive momentum-transferring vehicle collisions and dev arena excludes production list', () => {
    expect(BUILTIN_MAP_LIST.some((m) => m.id === 'dev_test_arena')).toBe(false);
    expect(queryTrackSurface(arena, 0, 10.5, 52)).not.toBeNull();

    const a = createInitialVehicleContext('a', 0, arena, createDefaultCustomization(0));
    const b = createInitialVehicleContext('b', 1, arena, createDefaultCustomization(1));
    a.state.position = { x: 0, y: 10.36, z: 30 };
    b.state.position = { x: 0, y: 10.36, z: 31.2 }; // overlapping < 1.9m
    a.state.velocity = { x: 0, y: 0, z: 24 };
    b.state.velocity = { x: 0, y: 0, z: 6 };

    resolveVehicleCollisions([a, b], true);
    expect(b.state.velocity.z).toBeGreaterThan(15);
    expect(a.state.velocity.z).toBeLessThan(16);
    expect(a.events.some((e) => e.type === 'collision')).toBe(true);
  });
});
