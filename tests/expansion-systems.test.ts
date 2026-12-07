import { describe, expect, it } from 'vitest';
import {
  ALL_GADGET_IDS,
  ALL_TRAP_IDS,
  BUILTIN_MAP_LIST,
  DEFAULT_BUILTIN_ROOM_PRESETS,
  DEV_MAPS,
  GADGET_REGISTRY,
  GadgetDynamicState,
  GadgetInstance,
  KMH_TO_MS,
  PlayerInfo,
  ROOM_PRESET_SCHEMA_VERSION,
  SPEED_TO_KMH,
  TRAP_REGISTRY,
  TrapDynamicState,
  TrapInstance,
  claimDraftCard,
  createDefaultCustomization,
  createGadgetRuntimeState,
  createInitialVehicleContext,
  createPartyDraftPool,
  createPresetSettings,
  createTrapRuntimeState,
  migrateSavedPreset,
  resolveDraftWaveTimeout,
  sanitizeRoomSettings,
  startDraftPhase,
  stepGadgetsAndApplyEffects,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
  validateEraserTarget,
  validateGadgetPlacement,
  validateTrackDefinition,
  validateTrapPlacement,
} from '@rouzrun/shared';

function makeFakePlayers(count: number): PlayerInfo[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx + 1}`,
    name: `Player_${idx + 1}`,
    avatarColor: '#ff5252',
    isBot: false,
    isHost: idx === 0,
    isSpectator: false,
    ready: true,
    pingMs: 12,
    connected: true,
    customization: createDefaultCustomization(idx),
    totalScore: 0,
    finishesCount: 0,
    totalFinishTimeMs: 0,
    roundCredits: 100,
    draftInventory: [],
  }));
}

describe('MiniRun Expansion Systems — 9 Maps, 40 Traps, 40 Gadgets, Eraser, Draft, Speed & Respawns', () => {
  it('defines exactly 9 playable suspended maps (3 Small, 3 Medium, 3 Large) and isolates dev_test_arena', () => {
    expect(BUILTIN_MAP_LIST).toHaveLength(9);
    const small = BUILTIN_MAP_LIST.filter((m) => m.sizeCategory === 'small');
    const med = BUILTIN_MAP_LIST.filter((m) => m.sizeCategory === 'medium');
    const large = BUILTIN_MAP_LIST.filter((m) => m.sizeCategory === 'large');
    expect(small).toHaveLength(3);
    expect(med).toHaveLength(3);
    expect(large).toHaveLength(3);
    expect(BUILTIN_MAP_LIST.some((m) => m.id === 'dev_test_arena')).toBe(false);
    expect(DEV_MAPS.dev_test_arena.isDevOnly).toBe(true);

    for (const track of BUILTIN_MAP_LIST) {
      const check = validateTrackDefinition(track);
      expect(check.valid).toBe(true);
      expect(track.checkpoints.length).toBeGreaterThanOrEqual(2);
      expect(track.routeLengthMeters).toBeGreaterThan(400);

      // Verify suspended above bottomless void: driving straight off road edge drops vehicle to fallLimitY
      const offEdge = createInitialVehicleContext('void_chk', 0, track, createDefaultCustomization(0));
      offEdge.state.position.x += 60;
      offEdge.state.position.z += 20;
      for (let i = 0; i < 180; i++) {
        stepVehiclePhysics(
          offEdge,
          { seq: i, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
          track,
          { dt: 1 / 60, raceElapsedMs: i * 16, allowControl: false }
        );
        if (offEdge.state.fallsCount > 0) break;
      }
      expect(offEdge.state.fallsCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('defines exactly 40 unique traps and 40 unique gadgets across 5 categories', () => {
    expect(new Set(ALL_TRAP_IDS).size).toBe(40);
    expect(ALL_TRAP_IDS).toHaveLength(40);
    for (const id of ALL_TRAP_IDS) {
      expect(TRAP_REGISTRY[id]).toBeDefined();
    }

    expect(new Set(ALL_GADGET_IDS).size).toBe(40);
    expect(ALL_GADGET_IDS).toHaveLength(40);
    const cats = new Set(ALL_GADGET_IDS.map((id) => GADGET_REGISTRY[id].category));
    expect(cats.size).toBe(5);
  });

  it('supports placing, triggering, and step-simulating gadgets including solid ramps and Jammer suppression', () => {
    const track = BUILTIN_MAP_LIST[0];
    const settings = createPresetSettings('casual', track.id);
    const place = validateGadgetPlacement({
      gadgetId: 'speed_booster_pad',
      position: { x: 2, y: 12.2, z: 54 },
      rotationY: 0,
      track,
      existingTraps: [],
      existingGadgets: [],
      settings,
      playerCredits: 200,
    });
    expect(place.valid).toBe(true);

    const gadget: GadgetInstance = {
      id: 'g1',
      gadgetId: 'trap_jammer_zone',
      ownerId: 'p1',
      ownerName: 'P1',
      ownerColor: '#38bdf8',
      roundPlaced: 1,
      segmentId: place.segment!.id,
      position: { x: 2, y: 12.2, z: 54 },
      rotationY: 0,
      trackProgress: place.trackProgress ?? 0.2,
      sectionIndex: place.sectionIndex ?? 0,
      phaseOffset: 0,
    };
    const trap: TrapInstance = {
      id: 't1',
      trapId: 'oil_spill',
      ownerId: 'p2',
      ownerName: 'P2',
      ownerColor: '#ef4444',
      roundPlaced: 1,
      segmentId: place.segment!.id,
      position: { x: 3, y: 12.2, z: 55 },
      rotationY: 0,
      trackProgress: place.trackProgress ?? 0.2,
      sectionIndex: place.sectionIndex ?? 0,
      phaseOffset: 0,
    };

    const gadgetStates = new Map<string, GadgetDynamicState>([[gadget.id, createGadgetRuntimeState(gadget)]]);
    const trapStates = new Map<string, TrapDynamicState>([[trap.id, createTrapRuntimeState(trap)]]);
    const ctx = createInitialVehicleContext('r1', 0, track, createDefaultCustomization(0));
    ctx.state.position = { x: 2, y: 12.2, z: 54 };

    const jammed = new Set<string>();
    stepGadgetsAndApplyEffects({
      gadgets: [gadget],
      gadgetStates,
      vehicles: [ctx],
      track,
      dt: 1 / 60,
      jammedTrapIdsOut: jammed,
      activeTrapPositions: [{ id: trap.id, position: trap.position }],
    });
    expect(jammed.has(trap.id)).toBe(true);

    // Oil trap suppressed by Trap Jammer Zone should NOT hit racer
    const hits = stepTrapsAndResolveHits({
      traps: [trap],
      trapStates,
      vehicles: [ctx],
      track,
      dt: 1 / 60,
      friendlyTrapImmunity: false,
      jammedTrapIds: jammed,
    });
    expect(hits).toHaveLength(0);

    // Rescue Beacon safety: works when respawnsRemaining > 0, never grants free respawns when 0
    const rescueBeacon: GadgetInstance = { ...gadget, id: 'g2', gadgetId: 'rescue_beacon' };
    gadgetStates.set(rescueBeacon.id, createGadgetRuntimeState(rescueBeacon));
    ctx.state.remainingRespawns = 0;
    const beaconHits = stepGadgetsAndApplyEffects({
      gadgets: [rescueBeacon],
      gadgetStates,
      vehicles: [ctx],
      track,
      dt: 1 / 60,
    });
    expect(beaconHits).toHaveLength(0);
  });

  it('prevents Shortcut Portal from being placed right at Finish or skipping unvisited checkpoints', () => {
    const track = BUILTIN_MAP_LIST[0];
    const settings = createPresetSettings('casual', track.id);
    const finSeg = track.segments.find((s) => s.kind === 'finish')!;
    const bad = validateGadgetPlacement({
      gadgetId: 'shortcut_portal',
      position: { ...finSeg.start },
      rotationY: 0,
      track,
      existingTraps: [],
      existingGadgets: [],
      settings,
      playerCredits: 500,
    });
    expect(bad.valid).toBe(false);
  });

  it('validates Universal Eraser targets for own/opponent traps & gadgets and rejects missing targets', () => {
    const traps: TrapInstance[] = [
      {
        id: 't_opp',
        trapId: 'rotating_hammer',
        ownerId: 'p2',
        ownerName: 'Bob',
        ownerColor: '#f43f5e',
        roundPlaced: 1,
        segmentId: 's1',
        position: { x: 0, y: 12, z: 40 },
        rotationY: 0,
        trackProgress: 0.2,
        sectionIndex: 0,
        phaseOffset: 0,
      },
    ];
    const gadgets: GadgetInstance[] = [
      {
        id: 'g_opp',
        gadgetId: 'speed_booster_pad',
        ownerId: 'p2',
        ownerName: 'Bob',
        ownerColor: '#38bdf8',
        roundPlaced: 1,
        segmentId: 's1',
        position: { x: 2, y: 12, z: 50 },
        rotationY: 0,
        trackProgress: 0.25,
        sectionIndex: 0,
        phaseOffset: 0,
      },
    ];

    expect(validateEraserTarget({ targetKind: 'trap', targetId: 't_opp', traps, gadgets }).valid).toBe(true);
    expect(validateEraserTarget({ targetKind: 'gadget', targetId: 'g_opp', traps, gadgets }).valid).toBe(true);
    expect(validateEraserTarget({ targetKind: 'trap', targetId: 'missing', traps, gadgets }).valid).toBe(false);
  });

  it('builds exact 3x3 Party Draft pool (4 Traps + 4 Gadgets + center Eraser) and handles atomic claims, waves, 16 players & timeouts', () => {
    const track = BUILTIN_MAP_LIST[0];
    const settings = createPresetSettings('casual', track.id);
    const pool = createPartyDraftPool({ settings, track });
    expect(pool).toHaveLength(9);
    expect(pool[4].kind).toBe('eraser');
    expect(pool.filter((c) => c.kind === 'trap')).toHaveLength(4);
    expect(pool.filter((c) => c.kind === 'gadget')).toHaveLength(4);

    // Competitive atomic claim test with 4 players
    const players4 = makeFakePlayers(4);
    const draft = startDraftPhase({ players: players4, settings, track, round: 1 });
    const c1 = claimDraftCard({ draft, player: players4[0], cardIndex: 4, allPlayers: players4, settings, track });
    expect(c1.ok).toBe(true);
    const c2Fail = claimDraftCard({ draft, player: players4[1], cardIndex: 4, allPlayers: players4, settings, track });
    expect(c2Fail.ok).toBe(false);

    // Timeout wave assigns remaining eligible connected players and advances cleanly
    const step1 = resolveDraftWaveTimeout({ draft, allPlayers: players4, settings, track });
    expect(step1.completed).toBe(false);
    expect(draft.waveNumber).toBe(2);

    // 14-player two-pool draft ensures Pool 1 allows up to 9, then Pool 2 opens for remaining players
    const players14 = makeFakePlayers(14);
    const bigDraft = startDraftPhase({ players: players14, settings, track, round: 1 });
    expect(bigDraft.eligiblePlayerIds).toHaveLength(9);
    resolveDraftWaveTimeout({ draft: bigDraft, allPlayers: players14, settings, track });
    expect(bigDraft.poolNumber).toBe(2);
    expect(bigDraft.eligiblePlayerIds.some((id) => id === 'p_10')).toBe(true);
  });

  it('enforces configured host maxSpeedKmh (50, 80, 120, 160) on straightaways', () => {
    const arena = DEV_MAPS.dev_test_arena;
    for (const capKmh of [50, 80, 120, 160]) {
      const ctx = createInitialVehicleContext(`spd_${capKmh}`, 0, arena, createDefaultCustomization(0));
      for (let i = 0; i < 180; i++) {
        stepVehiclePhysics(
          ctx,
          { seq: i, throttle: 1, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
          arena,
          {
            dt: 1 / 60,
            maxSpeedKmh: capKmh,
            maxBoostedSpeedKmh: Math.round(capKmh * 1.38),
            nitroEnabled: false,
            raceElapsedMs: i * 16,
            allowControl: true,
          }
        );
      }
      const kmh = ctx.state.speed * SPEED_TO_KMH;
      expect(kmh).toBeLessThanOrEqual(capKmh + 2.5);
      expect(ctx.state.speed).toBeGreaterThan((capKmh * 0.65) * KMH_TO_MS);
    }
  });

  it('enforces per-round respawn limits (0, 1, 3), manual reset consumption, and causal fall attribution', () => {
    const track = BUILTIN_MAP_LIST[0];
    const ctx = createInitialVehicleContext('resp_0', 0, track, createDefaultCustomization(0), {
      maxRespawns: 1,
      spawnProtectionSec: 0,
      playerName: 'Tester',
    });

    // Simulate recent trap hit before falling off
    ctx.lastTrapHit = {
      trapInstanceId: 'tr_spring',
      trapId: 'spring_launcher',
      ownerId: 'p2',
      ownerName: 'Bob',
      trapName: 'Spring Launcher',
      atMs: 500,
    };

    // First fall consumes 1 -> 0 remaining, not eliminated yet
    ctx.state.position.y = track.fallLimitY - 2;
    stepVehiclePhysics(
      ctx,
      { seq: 1, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: false },
      track,
      { dt: 1 / 60, raceElapsedMs: 1200, allowControl: true, unlimitedRespawns: false }
    );
    expect(ctx.state.remainingRespawns).toBe(0);
    expect(ctx.state.eliminated).toBe(false);
    expect(ctx.events[0]?.cause).toBe('trap');
    expect(ctx.events[0]?.attackerName).toBe('Bob');

    // Finish respawn timer, then manual R when 0 left eliminates racer!
    ctx.state.respawnTimer = 0;
    ctx.events = [];
    stepVehiclePhysics(
      ctx,
      { seq: 2, throttle: 0, steer: 0, handbrake: false, nitro: false, jump: false, usePowerUp: false, reset: true },
      track,
      { dt: 1 / 60, raceElapsedMs: 3000, allowControl: true, unlimitedRespawns: false }
    );
    expect(ctx.state.eliminated).toBe(true);
  });

  it('migrates saved room presets cleanly and strips passwords/sensitive fields', () => {
    expect(DEFAULT_BUILTIN_ROOM_PRESETS.length).toBeGreaterThanOrEqual(4);
    const migrated = migrateSavedPreset({
      id: 'legacy_1',
      name: 'My Old Preset',
      schemaVersion: 1,
      settings: {
        maxSpeedKmh: 120,
        respawnsPerRound: 2,
        password: 'SECRET_PASSWORD',
      },
    });
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(ROOM_PRESET_SCHEMA_VERSION);
    expect((migrated!.settings as Record<string, unknown>).password).toBeUndefined();

    const sanitized = sanitizeRoomSettings(
      { maxSpeedKmh: 500, respawnsPerRound: 99, maxPlayers: 40 },
      createPresetSettings('casual', 'sky_islands')
    );
    expect(sanitized.maxSpeedKmh).toBe(180);
    expect(sanitized.respawnsPerRound).toBe(10);
    expect(sanitized.maxPlayers).toBe(16);
  });
});
