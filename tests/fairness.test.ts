import { describe, expect, it } from 'vitest';
import {
  ALL_TRAP_IDS,
  TRAP_REGISTRY,
  TrapInstance,
  createPresetSettings,
  getMapById,
  selectAdaptiveRemovals,
  validateTrapPlacement,
} from '@rouzrun/shared';

describe('Trap Registry & Track Fairness System', () => {
  const sky = getMapById('sky_islands');
  const settings = createPresetSettings('casual', 'sky_islands');

  it('defines all 20 unique traps with valid tiers and costs', () => {
    expect(ALL_TRAP_IDS).toHaveLength(20);
    for (const id of ALL_TRAP_IDS) {
      const def = TRAP_REGISTRY[id];
      expect(def).toBeDefined();
      expect([10, 20, 35, 50]).toContain(def.cost);
    }
  });

  it('allows valid trap placement on open road segments', () => {
    const res = validateTrapPlacement({
      trapId: 'rotating_hammer',
      position: { x: 2, y: 12.2, z: 54 },
      rotationY: 0,
      track: sky,
      existingTraps: [],
      settings,
      playerCredits: 100,
    });
    expect(res.valid).toBe(true);
    expect(res.segment?.id).toMatch(/^sky_r1_q/);
  });

  it('rejects traps placed off-track', () => {
    const res = validateTrapPlacement({
      trapId: 'wind_fan',
      position: { x: 250, y: 12, z: 250 },
      rotationY: 0,
      track: sky,
      existingTraps: [],
      settings,
      playerCredits: 100,
    });
    expect(res.valid).toBe(false);
    expect(res.code).toBe('OFF_TRACK');
  });

  it('protects Start, Finish, Checkpoints, and Ramps', () => {
    const startRes = validateTrapPlacement({
      trapId: 'oil_spill',
      position: { x: 0, y: 12, z: 10 },
      rotationY: 0,
      track: sky,
      existingTraps: [],
      settings,
      playerCredits: 100,
    });
    expect(startRes.valid).toBe(false);
    expect(startRes.code).toBe('PROTECTED_ZONE');

    const cp = sky.checkpoints[0];
    const cpRes = validateTrapPlacement({
      trapId: 'oil_spill',
      position: { ...cp.position },
      rotationY: 0,
      track: sky,
      existingTraps: [],
      settings,
      playerCredits: 100,
    });
    expect(cpRes.valid).toBe(false);
  });

  it('enforces overlap and spacing between powerful/extreme traps & portals', () => {
    const existing: TrapInstance[] = [
      {
        id: 't1',
        trapId: 'teleport_portal',
        ownerId: 'p1',
        ownerName: 'A',
        ownerColor: '#fff',
        roundPlaced: 1,
        segmentId: 'sky_p1_s1',
        position: { x: 0, y: 12, z: 54 },
        rotationY: 0,
        trackProgress: 0.1,
        sectionIndex: 0,
        phaseOffset: 0,
      },
    ];

    const closePortal = validateTrapPlacement({
      trapId: 'teleport_portal',
      position: { x: 0, y: 12, z: 62 },
      rotationY: 0,
      track: sky,
      existingTraps: existing,
      settings,
      playerCredits: 100,
    });
    expect(closePortal.valid).toBe(false);
    expect(closePortal.code).toBe('PORTAL_SPACING');
  });

  it('rejects placements that exceed player credits', () => {
    const res = validateTrapPlacement({
      trapId: 'rolling_boulder',
      position: { x: 0, y: 12, z: 54 },
      rotationY: 0,
      track: sky,
      existingTraps: [],
      settings,
      playerCredits: 25,
    });
    expect(res.valid).toBe(false);
    expect(res.code).toBe('NO_CREDITS');
  });

  it('selects problematic traps for adaptive removal when nobody finishes', () => {
    const traps: TrapInstance[] = [
      {
        id: 'a',
        trapId: 'oil_spill',
        ownerId: 'p1',
        ownerName: 'A',
        ownerColor: '#fff',
        roundPlaced: 1,
        segmentId: 's1',
        position: { x: 0, y: 12, z: 50 },
        rotationY: 0,
        trackProgress: 0.2,
        sectionIndex: 1,
        phaseOffset: 0,
      },
      {
        id: 'b',
        trapId: 'wrecking_ball',
        ownerId: 'p1',
        ownerName: 'A',
        ownerColor: '#fff',
        roundPlaced: 1,
        segmentId: 's1',
        position: { x: 0, y: 12, z: 60 },
        rotationY: 0,
        trackProgress: 0.25,
        sectionIndex: 1,
        phaseOffset: 0,
      },
    ];
    const removed = selectAdaptiveRemovals(traps, { b: 8, a: 1 });
    expect(removed.length).toBeGreaterThan(0);
    expect(removed[0].id).toBe('b');
  });
});
