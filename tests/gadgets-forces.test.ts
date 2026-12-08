import { describe, expect, it } from 'vitest';
import {
  ALL_GADGET_IDS,
  FIXED_DT,
  GADGET_REGISTRY,
  GadgetDynamicState,
  GadgetInstance,
  KMH_TO_MS,
  createDefaultCustomization,
  createGadgetRuntimeState,
  createInitialVehicleContext,
  getGadgetColliders,
  getMapById,
  predictDirectionalLauncherTrajectory,
  queryGadgetSurface,
  stepGadgetsAndApplyEffects,
} from '@rouzrun/shared';

function makeGadget(gadgetId: (typeof ALL_GADGET_IDS)[number], rotationY = 0): GadgetInstance {
  return {
    id: `gad_${gadgetId}`,
    gadgetId,
    ownerId: 'owner_1',
    ownerName: 'Helper',
    ownerColor: '#38bdf8',
    roundPlaced: 1,
    segmentId: 'seg_0',
    position: { x: 0, y: 14, z: 24 },
    rotationY,
    trackProgress: 0.25,
    sectionIndex: 1,
    phaseOffset: 0,
  };
}

describe('Stage 1 & 2 — 40 Helpful Gadgets, Vertical/Directional Launchers & Driveable Decks', () => {
  it('registers all 40 unique gadgets with valid colliders and safe execution', () => {
    expect(ALL_GADGET_IDS.length).toBe(40);
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(0);
    for (const id of ALL_GADGET_IDS) {
      const def = GADGET_REGISTRY[id];
      expect(def).toBeDefined();
      const g = makeGadget(id, 0.85);
      const dyn = createGadgetRuntimeState(g);
      const cols = getGadgetColliders(g, dyn);
      expect(cols.length).toBeGreaterThan(0);

      const ctx = createInitialVehicleContext('u1', 0, track, custom);
      ctx.state.position = { ...g.position };
      const hits = stepGadgetsAndApplyEffects({
        gadgets: [g],
        gadgetStates: new Map<string, GadgetDynamicState>([[g.id, dyn]]),
        vehicles: [ctx],
        track,
        dt: FIXED_DT,
        turboRechargeEnabled: true,
      });
      expect(Array.isArray(hits)).toBe(true);
    }
  });

  it('launches strictly vertically along world +Y on vertical_launch_pad without twisting yaw or horizontal velocity', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(0);
    const pad = makeGadget('vertical_launch_pad', 2.4);
    const dyn = createGadgetRuntimeState(pad);
    const ctx = createInitialVehicleContext('p_vert', 0, track, custom);
    ctx.state.position = { ...pad.position };
    ctx.state.velocity = { x: 3.5, y: 0, z: 8.2 };
    ctx.state.yaw = 0.91;

    const hits = stepGadgetsAndApplyEffects({
      gadgets: [pad],
      gadgetStates: new Map([[pad.id, dyn]]),
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
    });
    expect(hits.length).toBe(1);
    expect(ctx.state.velocity.y).toBeGreaterThan(15);
    expect(ctx.state.velocity.x).toBeCloseTo(3.5, 4);
    expect(ctx.state.velocity.z).toBeCloseTo(8.2, 4);
    expect(ctx.state.yaw).toBeCloseTo(0.91, 4);
  });

  it('launches along rotated directional_launcher axis matching predicted trajectory', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(1);
    const angle = (137 * Math.PI) / 180;
    const launcher = makeGadget('directional_launcher', angle);
    const dyn = createGadgetRuntimeState(launcher);
    const ctx = createInitialVehicleContext('p_dir', 0, track, custom);
    ctx.state.position = { ...launcher.position };
    ctx.state.velocity = { x: 0, y: 0, z: 0 };

    const traj = predictDirectionalLauncherTrajectory(24, 11.5, -28.5, 14);
    expect(traj.length).toBe(15);
    expect(traj[0].z).toBe(0);
    expect(traj[traj.length - 1].z).toBeGreaterThan(10);

    stepGadgetsAndApplyEffects({
      gadgets: [launcher],
      gadgetStates: new Map([[launcher.id, dyn]]),
      vehicles: [ctx],
      track,
      dt: FIXED_DT,
    });

    expect(ctx.state.velocity.y).toBeGreaterThan(10);
    const horizLen = Math.hypot(ctx.state.velocity.x, ctx.state.velocity.z);
    expect(horizLen).toBeGreaterThan(14);
    expect(ctx.state.velocity.x / horizLen).toBeCloseTo(Math.sin(angle), 3);
    expect(ctx.state.velocity.z / horizLen).toBeCloseTo(Math.cos(angle), 3);
  });

  it('honors turboRechargeEnabled gating on nitro_refill_station and respects driveable ramp flush surfaces', () => {
    const track = getMapById('sky_islands');
    const custom = createDefaultCustomization(2);
    const gate = makeGadget('nitro_refill_station', 0);

    // Disabled -> does not refill turboRemainingSec
    const ctxDisabled = createInitialVehicleContext('p_gate_off', 0, track, custom, {
      turboDurationSec: 3,
      turboRemainingSec: 0.4,
    });
    ctxDisabled.state.position = { ...gate.position };
    stepGadgetsAndApplyEffects({
      gadgets: [gate],
      gadgetStates: new Map([[gate.id, createGadgetRuntimeState(gate)]]),
      vehicles: [ctxDisabled],
      track,
      dt: FIXED_DT,
      turboRechargeEnabled: false,
    });
    expect(ctxDisabled.state.turboRemainingSec).toBeCloseTo(0.4, 2);

    // Enabled -> refills turboRemainingSec
    const ctxEnabled = createInitialVehicleContext('p_gate_on', 0, track, custom, {
      turboDurationSec: 3,
      turboRemainingSec: 0.4,
    });
    ctxEnabled.state.position = { ...gate.position };
    stepGadgetsAndApplyEffects({
      gadgets: [gate],
      gadgetStates: new Map([[gate.id, createGadgetRuntimeState(gate)]]),
      vehicles: [ctxEnabled],
      track,
      dt: FIXED_DT,
      turboRechargeEnabled: true,
    });
    expect(ctxEnabled.state.turboRemainingSec).toBeGreaterThan(0.4);

    // Ramp flush surface sampling
    const ramp = makeGadget('mini_ramp', 0);
    const sample = queryGadgetSurface([ramp], new Map(), ramp.position.x, ramp.position.y + 0.5, ramp.position.z);
    expect(sample).not.toBeNull();
    expect(sample!.surfaceY).toBeGreaterThanOrEqual(ramp.position.y);
    expect(KMH_TO_MS).toBeGreaterThan(0);
  });
});
