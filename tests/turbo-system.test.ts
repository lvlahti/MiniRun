import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  InputFrame,
  KMH_TO_MS,
  SPEED_TO_KMH,
  createDefaultCustomization,
  createInitialVehicleContext,
  createPresetSettings,
  getMapById,
  sanitizeRoomSettings,
  stepGadgetsAndApplyEffects,
  stepVehiclePhysics,
} from '@rouzrun/shared';

function makeInput(seq: number, patch: Partial<InputFrame> = {}): InputFrame {
  return {
    seq,
    throttle: 1,
    steer: 0,
    handbrake: false,
    nitro: false,
    jump: false,
    usePowerUp: false,
    reset: false,
    ...patch,
  };
}

describe('Relative Configurable Turbo System', () => {
  const arena = getMapById('dev_test_arena');

  it('sanitizes independent host speed & turbo settings within clamped ranges', () => {
    const base = createPresetSettings('casual', 'sky_islands');
    const clamped = sanitizeRoomSettings(
      {
        maxSpeedKmh: 250,
        turboSpeedBonusKmh: 150,
        turboDurationSec: 45,
        turboRechargeEnabled: true,
      },
      base
    );
    expect(clamped.maxSpeedKmh).toBe(180);
    expect(clamped.turboSpeedBonusKmh).toBe(100);
    expect(clamped.turboDurationSec).toBe(30);
    expect(clamped.turboRechargeEnabled).toBe(true);
    expect(clamped.maxBoostedSpeedKmh).toBe(280);
  });

  it('provides relative turbo bonus from 50 km/h (70 target) and 80 km/h (100 target) without stacking on repeated taps', () => {
    const custom = createDefaultCustomization(0);

    // Case A: Starting at 50 km/h with maxSpeed=80, bonus=20 -> brief Shift boost rises above 50 toward 70 without jumping to 100
    const ctx50 = createInitialVehicleContext('p50', 0, arena, custom, {
      turboDurationSec: 3,
      turboRemainingSec: 3,
      turboBonusKmh: 20,
    });
    ctx50.state.velocity.z = 50 * KMH_TO_MS;
    ctx50.state.speed = 50 * KMH_TO_MS;
    for (let i = 0; i < 24; i++) {
      stepVehiclePhysics(ctx50, makeInput(i + 1, { throttle: 1, nitro: true }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 20,
        turboDurationSec: 3,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    const kmhAfterShortBoost = ctx50.state.speed * SPEED_TO_KMH;
    expect(kmhAfterShortBoost).toBeGreaterThan(56);
    expect(kmhAfterShortBoost).toBeLessThan(82);

    // Case B1: Already at 80 km/h + steady Shift -> accelerates cleanly toward ~100 km/h
    const ctx80Hold = createInitialVehicleContext('p80hold', 0, arena, custom, {
      turboDurationSec: 5,
      turboRemainingSec: 5,
      turboBonusKmh: 20,
    });
    ctx80Hold.state.velocity.z = 80 * KMH_TO_MS;
    ctx80Hold.state.speed = 80 * KMH_TO_MS;
    for (let i = 0; i < 90; i++) {
      stepVehiclePhysics(ctx80Hold, makeInput(i + 1, { throttle: 1, nitro: true }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 20,
        turboDurationSec: 5,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    const kmhSteady = ctx80Hold.state.speed * SPEED_TO_KMH;
    expect(kmhSteady).toBeGreaterThan(94);
    expect(kmhSteady).toBeLessThanOrEqual(102);

    // Case B2: Rapid Shift tapping (30+ taps) never stacks above target
    const ctx80 = createInitialVehicleContext('p80', 0, arena, custom, {
      turboDurationSec: 5,
      turboRemainingSec: 5,
      turboBonusKmh: 20,
    });
    ctx80.state.velocity.z = 80 * KMH_TO_MS;
    ctx80.state.speed = 80 * KMH_TO_MS;
    for (let i = 0; i < 90; i++) {
      stepVehiclePhysics(
        ctx80,
        makeInput(i + 1, { throttle: 1, nitro: i % 2 === 0 }), // rapid Shift tapping!
        arena,
        {
          dt: FIXED_DT,
          maxSpeedKmh: 80,
          turboSpeedBonusKmh: 20,
          turboDurationSec: 5,
          raceElapsedMs: i * 16.67,
          allowControl: true,
        }
      );
    }
    const kmhTapped = ctx80.state.speed * SPEED_TO_KMH;
    expect(kmhTapped).toBeGreaterThan(86);
    expect(kmhTapped).toBeLessThanOrEqual(102);
  });

  it('smoothly returns speed toward normal maxSpeed after turbo expires, and blocks boost when duration=0 or bonus=0', () => {
    const custom = createDefaultCustomization(0);

    // Zero duration disables turbo completely
    const zeroDur = createInitialVehicleContext('z0', 0, arena, custom, {
      turboDurationSec: 0,
      turboRemainingSec: 0,
      turboBonusKmh: 30,
    });
    zeroDur.state.velocity.z = 78 * KMH_TO_MS;
    for (let i = 0; i < 30; i++) {
      stepVehiclePhysics(zeroDur, makeInput(i + 1, { throttle: 1, nitro: true }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 30,
        turboDurationSec: 0,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    expect(zeroDur.state.isBoosting).toBe(false);
    expect(zeroDur.state.turboRemainingSec).toBe(0);
    expect(zeroDur.state.speed * SPEED_TO_KMH).toBeLessThanOrEqual(82);

    // Smooth deceleration after 0.5s turbo expires
    const expCtx = createInitialVehicleContext('exp', 0, arena, custom, {
      turboDurationSec: 0.5,
      turboRemainingSec: 0.5,
      turboBonusKmh: 40,
    });
    expCtx.state.velocity.z = 80 * KMH_TO_MS;
    for (let i = 0; i < 35; i++) {
      stepVehiclePhysics(expCtx, makeInput(i + 1, { throttle: 1, nitro: true }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 40,
        turboDurationSec: 0.5,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    expect(expCtx.state.turboRemainingSec).toBe(0);
    const peakPostExpiry = expCtx.state.speed * SPEED_TO_KMH;
    expect(peakPostExpiry).toBeGreaterThan(88);

    // Step another 2.5s holding W+Shift with depleted turbo -> should smoothly drift back down toward 80 km/h
    for (let i = 35; i < 185; i++) {
      stepVehiclePhysics(expCtx, makeInput(i + 1, { throttle: 1, nitro: true }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 40,
        turboDurationSec: 0.5,
        raceElapsedMs: i * 16.67,
        allowControl: true,
      });
    }
    expect(expCtx.state.speed * SPEED_TO_KMH).toBeLessThan(peakPostExpiry - 5);
    expect(expCtx.state.speed * SPEED_TO_KMH).toBeLessThan(84);
  });

  it('does not drain pre-countdown and never refills on respawn or recharge pad unless turboRechargeEnabled=true', () => {
    const custom = createDefaultCustomization(0);
    const ctx = createInitialVehicleContext('nr', 0, arena, custom, {
      turboDurationSec: 3,
      turboRemainingSec: 3,
      turboBonusKmh: 20,
    });

    // Countdown hold Shift -> no drain
    stepVehiclePhysics(ctx, makeInput(1, { nitro: true }), arena, {
      dt: 0.5,
      maxSpeedKmh: 80,
      turboSpeedBonusKmh: 20,
      turboDurationSec: 3,
      raceElapsedMs: 100,
      allowControl: false,
    });
    expect(ctx.state.turboRemainingSec).toBe(3);

    // Drain 1s then respawn manually -> remaining stays ~2s
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(ctx, makeInput(i + 2, { nitro: true }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 20,
        turboDurationSec: 3,
        raceElapsedMs: 200 + i * 16.67,
        allowControl: true,
      });
    }
    const remAfter1s = ctx.state.turboRemainingSec;
    expect(remAfter1s).toBeCloseTo(2.0, 1);

    stepVehiclePhysics(ctx, makeInput(90, { reset: true }), arena, {
      dt: FIXED_DT,
      maxSpeedKmh: 80,
      turboSpeedBonusKmh: 20,
      turboDurationSec: 3,
      raceElapsedMs: 1500,
      allowControl: true,
    });
    for (let i = 0; i < 90 && ctx.state.respawnTimer > 0; i++) {
      stepVehiclePhysics(ctx, makeInput(91 + i, { throttle: 0, nitro: false }), arena, {
        dt: FIXED_DT,
        maxSpeedKmh: 80,
        turboSpeedBonusKmh: 20,
        turboDurationSec: 3,
        raceElapsedMs: 1520 + i * 16.67,
        allowControl: true,
      });
    }
    expect(ctx.state.respawnTimer).toBe(0);
    expect(ctx.state.turboRemainingSec).toBeCloseTo(remAfter1s, 1);

    // Recharge station gadget with turboRechargeEnabled=false -> does NOT refill turboRemainingSec
    const pad = {
      id: 'g_pad',
      gadgetId: 'nitro_refill_station' as const,
      ownerId: 'nr',
      ownerName: 'NR',
      ownerColor: '#22c55e',
      roundPlaced: 1,
      segmentId: 'seg1',
      position: { ...ctx.state.position },
      rotationY: 0,
      trackProgress: 0.1,
      sectionIndex: 0,
      phaseOffset: 0,
    };
    const dynMap = new Map([['g_pad', { id: 'g_pad', timer: 0, state: 'idle' as const, cooldown: 0 }]]);
    stepGadgetsAndApplyEffects({
      gadgets: [pad],
      gadgetStates: dynMap,
      vehicles: [ctx],
      track: arena,
      dt: FIXED_DT,
      turboRechargeEnabled: false,
    });
    expect(ctx.state.turboRemainingSec).toBeCloseTo(remAfter1s, 1);

    // With turboRechargeEnabled=true -> adds recharge up to max!
    dynMap.set('g_pad', { id: 'g_pad', timer: 0, state: 'idle', cooldown: 0 });
    ctx.hitCooldowns = {};
    stepGadgetsAndApplyEffects({
      gadgets: [pad],
      gadgetStates: dynMap,
      vehicles: [ctx],
      track: arena,
      dt: FIXED_DT,
      turboRechargeEnabled: true,
    });
    expect(ctx.state.turboRemainingSec).toBeGreaterThan(remAfter1s + 0.5);
  });
});
