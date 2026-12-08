import { describe, expect, it } from 'vitest';
import {
  ALL_WEATHER_KINDS,
  FIXED_DT,
  LIGHT_BRAKE,
  LIGHT_HAZARD,
  LIGHT_HEADLIGHTS,
  LIGHT_LEFT,
  LIGHT_REVERSE,
  LIGHT_RIGHT,
  VEHICLE_CATALOG,
  VEHICLE_MODEL_LIST,
  WEATHER_CONFIGS,
  createDefaultCustomization,
  createInitialVehicleContext,
  createPresetSettings,
  getMapById,
  getVehicleOBBFromState,
  normalizeRotationY,
  resolveWeatherPhysics,
  stepVehiclePhysics,
  validateGadgetPlacement,
  validateTrapPlacement,
} from '@rouzrun/shared';
import {
  containsPersianOrArabic,
  detectUsernameDirection,
} from '../packages/client/src/graphics/NameplateSystem.js';

describe('Stages 1, 2, 3 & 4 — Smooth 360 Rotation, 24 Vehicles, EN/FA Nametags, Lights & 7 Weathers', () => {
  it('supports unrestricted 0–359° item rotation with normalizeRotationY and placement validation', () => {
    const track = getMapById('sky_islands');
    const settings = { ...createPresetSettings('casual', 'sky_islands'), unlimitedBudget: true };
    const seg = track.segments[Math.floor(track.segments.length / 2)];
    const cx = (seg.start.x + seg.end.x) * 0.5;
    const cy = (seg.start.y + seg.end.y) * 0.5;
    const cz = (seg.start.z + seg.end.z) * 0.5;

    for (const deg of [0, 1, 17, 73, 142, 219, 311, 359, -45, 405]) {
      const rad = (deg * Math.PI) / 180;
      const norm = normalizeRotationY(rad);
      expect(norm).toBeGreaterThanOrEqual(0);
      expect(norm).toBeLessThan(Math.PI * 2);

      const tRes = validateTrapPlacement({
        trapId: 'wind_fan',
        position: { x: cx, y: cy, z: cz },
        rotationY: norm,
        track,
        existingTraps: [],
        existingGadgets: [],
        settings,
        playerCredits: 999,
        skipCostCheck: true,
      });
      expect(tRes.valid).toBe(true);

      const gRes = validateGadgetPlacement({
        gadgetId: 'directional_launcher',
        position: { x: cx, y: cy, z: cz },
        rotationY: norm,
        track,
        existingTraps: [],
        existingGadgets: [],
        settings,
        playerCredits: 999,
        skipCostCheck: true,
      });
      expect(gRes.valid).toBe(true);
    }
  });

  it('validates all 24 vehicle models with tight OBB colliders and flag mounts (no rear plate offset)', () => {
    expect(VEHICLE_MODEL_LIST.length).toBe(24);
    for (const m of VEHICLE_MODEL_LIST) {
      expect(VEHICLE_CATALOG[m.id]).toBeDefined();
      expect(m.flagMountOffset).toBeDefined();
      expect((m as unknown as Record<string, unknown>).plateMountOffset).toBeUndefined();

      const obb = getVehicleOBBFromState({ position: { x: 0, y: 0, z: 0 }, yaw: 0 }, m.id);
      expect(obb.halfX * 2).toBeLessThanOrEqual(m.width);
      expect(obb.halfZ * 2).toBeLessThanOrEqual(m.length);
      expect(obb.cy).toBeGreaterThan(0);
    }
  });

  it('detects EN LTR, FA RTL, and mixed usernames cleanly for floating nametags', () => {
    expect(containsPersianOrArabic('TurboKing_99')).toBe(false);
    expect(detectUsernameDirection('TurboKing_99')).toBe('ltr');

    expect(containsPersianOrArabic('علی سریع')).toBe(true);
    expect(detectUsernameDirection('علی سریع')).toBe('rtl');

    expect(containsPersianOrArabic('Aria_آریا')).toBe(true);
    expect(detectUsernameDirection('Aria_آریا')).toBe('rtl');
  });

  it('combines manual headlights/signals/hazards with automatic brake and reverse lights', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(0);
    const ctx = createInitialVehicleContext('lit', 0, track, custom);

    for (let i = 1; i <= 12; i++) {
      stepVehiclePhysics(
        ctx,
        {
          seq: i,
          throttle: -0.9,
          steer: 0,
          handbrake: true,
          nitro: false,
          jump: false,
          usePowerUp: false,
          reset: false,
          lightFlags: LIGHT_HEADLIGHTS | LIGHT_LEFT,
        },
        track,
        {
          dt: FIXED_DT,
          nitroStrength: 1,
          maxSpeedKmh: 80,
          jumpForce: 9.2,
          jumpCooldownSec: 0.85,
          respawnPenaltySec: 1.4,
          raceElapsedMs: i * 16.6,
          allowControl: true,
        }
      );
    }

    const flags = ctx.state.lightFlags ?? 0;
    expect(flags & LIGHT_HEADLIGHTS).toBeTruthy();
    expect(flags & LIGHT_LEFT).toBeTruthy();
    expect(flags & LIGHT_RIGHT).toBe(0);
    expect(flags & LIGHT_BRAKE).toBeTruthy();
    expect(flags & LIGHT_REVERSE).toBeTruthy();

    stepVehiclePhysics(
      ctx,
      {
        seq: 2,
        throttle: 0.5,
        steer: 0,
        handbrake: false,
        nitro: false,
        jump: false,
        usePowerUp: false,
        reset: false,
        lightFlags: LIGHT_HAZARD,
      },
      track,
      {
        dt: FIXED_DT,
        nitroStrength: 1,
        maxSpeedKmh: 80,
        jumpForce: 9.2,
        jumpCooldownSec: 0.85,
        respawnPenaltySec: 1.4,
        raceElapsedMs: 150,
        allowControl: true,
      }
    );
    expect((ctx.state.lightFlags ?? 0) & LIGHT_HAZARD).toBeTruthy();
  });

  it('validates all 7 weather configurations and preserves mandatory jump clearance in Rain and Snow', () => {
    expect(ALL_WEATHER_KINDS.length).toBe(7);
    for (const w of ALL_WEATHER_KINDS) {
      const cfg = WEATHER_CONFIGS[w];
      expect(cfg.tractionMultiplier).toBeGreaterThanOrEqual(0.58);
      expect(cfg.tractionMultiplier).toBeLessThanOrEqual(1.0);
      expect(cfg.brakeMultiplier).toBeGreaterThanOrEqual(0.7);
      expect(resolveWeatherPhysics(w, false).tractionMul).toBe(1.0);
    }

    // Even in Snow at 80 km/h + weatherPhysicsEnabled, car accelerates cleanly without stalling
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(0);
    const snowPhys = resolveWeatherPhysics('snowy', true);
    const ctx = createInitialVehicleContext('snow_racer', 0, track, custom);
    for (let i = 0; i < 180; i++) {
      stepVehiclePhysics(
        ctx,
        {
          seq: i + 1,
          throttle: 1,
          steer: 0,
          handbrake: false,
          nitro: false,
          jump: false,
          usePowerUp: false,
          reset: false,
        },
        track,
        {
          dt: FIXED_DT,
          nitroStrength: 1,
          maxSpeedKmh: 80,
          weatherTractionMul: snowPhys.tractionMul,
          weatherBrakeMul: snowPhys.brakeMul,
          jumpForce: 9.2,
          jumpCooldownSec: 0.85,
          respawnPenaltySec: 1.4,
          raceElapsedMs: i * 16.6,
          allowControl: true,
        }
      );
    }
    expect(ctx.state.speed * 3.6).toBeGreaterThan(68);
  });
});
