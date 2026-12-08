import { describe, expect, it } from 'vitest';
import {
  ALL_TRAP_IDS,
  DEADLY_TRAP_IDS,
  DISRUPTION_TRAP_IDS,
  FIXED_DT,
  TRAP_REGISTRY,
  TrapDynamicState,
  TrapInstance,
  createDefaultCustomization,
  createInitialVehicleContext,
  createTrapRuntimeState,
  getMapById,
  getTrapColliders,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
} from '@rouzrun/shared';

function makeTrapInstance(trapId: (typeof ALL_TRAP_IDS)[number], rotationY = 0): TrapInstance {
  return {
    id: `tr_${trapId}`,
    trapId,
    ownerId: 'owner_1',
    ownerName: 'Builder',
    ownerColor: '#ef4444',
    roundPlaced: 1,
    segmentId: 'seg_0',
    position: { x: 0, y: 14, z: 24 },
    rotationY,
    trackProgress: 0.2,
    sectionIndex: 1,
    phaseOffset: 0,
  };
}

describe('Stage 1 & 2 — 40 Remastered Traps (Exact 20 Deadly / 20 Disruption & Accurate Colliders)', () => {
  it('enforces exact 20 Deadly and 20 Disruption traps covering all 40 traps disjointly', () => {
    expect(ALL_TRAP_IDS.length).toBe(40);
    expect(DEADLY_TRAP_IDS.length).toBe(20);
    expect(DISRUPTION_TRAP_IDS.length).toBe(20);

    const deadlySet = new Set(DEADLY_TRAP_IDS);
    const disruptSet = new Set(DISRUPTION_TRAP_IDS);
    expect(deadlySet.size).toBe(20);
    expect(disruptSet.size).toBe(20);

    for (const id of DEADLY_TRAP_IDS) {
      expect(disruptSet.has(id)).toBe(false);
      expect(TRAP_REGISTRY[id].lethality).toBe('deadly');
    }
    for (const id of DISRUPTION_TRAP_IDS) {
      expect(deadlySet.has(id)).toBe(false);
      expect(TRAP_REGISTRY[id].lethality).toBe('disruption');
    }
    for (const id of ALL_TRAP_IDS) {
      expect(deadlySet.has(id) || disruptSet.has(id)).toBe(true);
    }
  });

  it('builds valid multi-part colliders and steps every single one of the 40 traps without throwing', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(0);
    for (const id of ALL_TRAP_IDS) {
      const trap = makeTrapInstance(id, 0.7);
      const dyn = createTrapRuntimeState(trap);
      const states = new Map<string, TrapDynamicState>([[trap.id, dyn]]);
      const ctx = createInitialVehicleContext('victim', 0, track, custom, {
        maxRespawns: 3,
        spawnProtectionSec: 0,
      });
      ctx.state.position = { ...trap.position };
      ctx.state.spawnProtectionTimer = 0;

      for (let i = 0; i < 65; i++) {
        const vols = getTrapColliders(trap, dyn);
        expect(vols.length).toBeGreaterThan(0);
        const hits = stepTrapsAndResolveHits({
          traps: [trap],
          trapStates: states,
          vehicles: [ctx],
          track,
          dt: FIXED_DT,
          friendlyTrapImmunity: false,
          unlimitedRespawns: true,
          elapsedMs: i * 16.6,
        });
        expect(Array.isArray(hits)).toBe(true);
      }
    }
  });

  it('separates rotating hammer harmless support base from lethal swinging mallet head', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(0);
    const trap = makeTrapInstance('rotating_hammer', 0);
    const dyn = createTrapRuntimeState(trap);
    dyn.timer = 0;

    const vols = getTrapColliders(trap, dyn);
    const base = vols.find((v) => v.role === 'solid_base');
    const lethal = vols.find((v) => v.role === 'lethal');
    expect(base).toBeDefined();
    expect(lethal).toBeDefined();
    const distBetween = Math.hypot(
      lethal!.position.x - base!.position.x,
      lethal!.position.z - base!.position.z
    );
    expect(distBetween).toBeGreaterThan(2.0);

    // Standing at post center while lethal head is far away should NOT destroy vehicle
    const ctx = createInitialVehicleContext('v1', 0, track, custom, { maxRespawns: 3, spawnProtectionSec: 0 });
    ctx.state.spawnProtectionTimer = 0;
    ctx.state.position = { x: trap.position.x, y: trap.position.y, z: trap.position.z };
    stepTrapsAndResolveHits({
      traps: [trap],
      trapStates: new Map([[trap.id, dyn]]),
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      elapsedMs: 100,
    });
    expect(ctx.state.lifeState).toBe('active');
    expect(ctx.state.remainingRespawns).toBe(3);

    // Moving onto active lethal mallet head MUST destroy it and consume 1 respawn
    ctx.state.position = { x: lethal!.position.x, y: trap.position.y, z: lethal!.position.z };
    const hits = stepTrapsAndResolveHits({
      traps: [trap],
      trapStates: new Map([[trap.id, dyn]]),
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      respawnPenaltySec: 1.4,
      elapsedMs: 150,
    });
    expect(hits.some((h) => h.destroyed)).toBe(true);
    expect(ctx.state.lifeState).toBe('destroyed');
    expect(ctx.state.remainingRespawns).toBe(2);
  });

  it('consumes 1 respawn on deadly destruction, preserves turbo without refilling, and eliminates at 0', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(1);
    const trap = makeTrapInstance('laser_barrier', 0);
    const dyn = createTrapRuntimeState(trap);
    dyn.timer = 0.9; // inside active phase [0.65..2.2]
    dyn.state = 'active';
    const trapStates = new Map([[trap.id, dyn]]);

    const ctx = createInitialVehicleContext('p1', 0, track, custom, {
      maxRespawns: 1,
      spawnProtectionSec: 0,
      turboDurationSec: 3,
      turboRemainingSec: 0.9,
    });
    ctx.state.spawnProtectionTimer = 0;
    const beam1 = getTrapColliders(trap, dyn).find((v) => v.role === 'lethal')!;
    ctx.state.position = { x: beam1.position.x, y: trap.position.y, z: beam1.position.z };

    const hits1 = stepTrapsAndResolveHits({
      traps: [trap],
      trapStates,
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      respawnPenaltySec: 1.2,
      elapsedMs: 200,
    });
    expect(hits1[0]?.destroyed).toBe(true);
    expect(ctx.state.lifeState).toBe('destroyed');
    expect(ctx.state.remainingRespawns).toBe(0);

    // Step through destruction (0.55s) -> respawning (1.2s) -> active cycle; verify turbo is NEVER refilled
    for (let i = 0; i < 125; i++) {
      stepVehiclePhysics(
        ctx,
        {
          seq: i + 1,
          throttle: 0,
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
          turboDurationSec: 3,
          turboSpeedBonusKmh: 20,
          turboRechargeEnabled: false,
          jumpForce: 9.2,
          jumpCooldownSec: 0.85,
          respawnPenaltySec: 1.2,
          spawnProtectionSec: 0,
          raceElapsedMs: 300 + i * 16.6,
          allowControl: true,
        }
      );
    }
    expect(ctx.state.lifeState).toBe('active');
    expect(ctx.state.turboRemainingSec).toBeCloseTo(0.9, 2);

    // Second lethal hit at 0 remaining respawns eliminates player cleanly
    ctx.state.spawnProtectionTimer = 0;
    dyn.timer = 0.9;
    dyn.state = 'active';
    const beam2 = getTrapColliders(trap, dyn).find((v) => v.role === 'lethal')!;
    ctx.state.position = { x: beam2.position.x, y: trap.position.y, z: beam2.position.z };
    stepTrapsAndResolveHits({
      traps: [trap],
      trapStates,
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      elapsedMs: 3000,
    });
    expect(ctx.state.lifeState).toBe('destroyed');
    stepVehiclePhysics(
      ctx,
      { seq: 200, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
      track,
      {
        dt: FIXED_DT,
        nitroStrength: 1,
        maxSpeedKmh: 80,
        jumpForce: 9.2,
        jumpCooldownSec: 0.85,
        respawnPenaltySec: 1.2,
        raceElapsedMs: 4000,
        allowControl: true,
      }
    );
    expect(ctx.pendingElimination).toBe(true);
  });

  it('allows Shield power-up to block deadly destruction without losing a respawn', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(2);
    const trap = makeTrapInstance('spinning_blade', 0);
    const dyn = createTrapRuntimeState(trap);
    const vols = getTrapColliders(trap, dyn);
    const blade = vols.find((v) => v.role === 'lethal')!;
    expect(blade).toBeDefined();

    const ctx = createInitialVehicleContext('shielded', 0, track, custom, {
      maxRespawns: 3,
      spawnProtectionSec: 0,
    });
    ctx.state.spawnProtectionTimer = 0;
    ctx.state.activePowerUpEffect = 'shield';
    ctx.state.effectTimer = 5;
    ctx.state.position = { x: blade.position.x, y: trap.position.y, z: blade.position.z };

    stepTrapsAndResolveHits({
      traps: [trap],
      trapStates: new Map([[trap.id, dyn]]),
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      elapsedMs: 500,
    });

    expect(ctx.state.lifeState).toBe('active');
    expect(ctx.state.remainingRespawns).toBe(3);
    expect(ctx.state.activePowerUpEffect).toBeNull();
    expect(ctx.events.some((e) => e.type === 'shield_block')).toBe(true);
  });

  it('applies pure vertical launch on spring_launcher and directional knock on wind_fan', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(3);
    const spring = makeTrapInstance('spring_launcher', 1.23);
    const sDyn = createTrapRuntimeState(spring);
    const ctxSpring = createInitialVehicleContext('p_spr', 0, track, custom, { spawnProtectionSec: 0 });
    ctxSpring.state.position = { ...spring.position };
    ctxSpring.state.velocity = { x: 4, y: 0, z: 7 };
    ctxSpring.state.yaw = 0.5;
    ctxSpring.state.spawnProtectionTimer = 0;

    stepTrapsAndResolveHits({
      traps: [spring],
      trapStates: new Map([[spring.id, sDyn]]),
      vehicles: [ctxSpring],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      elapsedMs: 100,
    });
    expect(ctxSpring.state.velocity.y).toBeGreaterThan(14);
    expect(ctxSpring.state.velocity.x).toBeCloseTo(4, 3);
    expect(ctxSpring.state.velocity.z).toBeCloseTo(7, 3);
    expect(ctxSpring.state.yaw).toBeCloseTo(0.5, 4);

    // Rotated wind fan pushes along its facing vector (sin(rot), cos(rot))
    const fanAngle = Math.PI / 2; // +X
    const fan = makeTrapInstance('wind_fan', fanAngle);
    const fDyn = createTrapRuntimeState(fan);
    const ctxFan = createInitialVehicleContext('p_fan', 0, track, custom, { spawnProtectionSec: 0 });
    ctxFan.state.position = { x: fan.position.x + 2, y: fan.position.y, z: fan.position.z };
    ctxFan.state.velocity = { x: 0, y: 0, z: 0 };
    stepTrapsAndResolveHits({
      traps: [fan],
      trapStates: new Map([[fan.id, fDyn]]),
      vehicles: [ctxFan],
      track,
      dt: FIXED_DT,
      friendlyTrapImmunity: false,
      elapsedMs: 200,
    });
    expect(ctxFan.externalForce.x).toBeGreaterThan(5);
    expect(Math.abs(ctxFan.externalForce.z)).toBeLessThan(0.05);
  });
});
