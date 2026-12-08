import { ALL_GADGET_IDS } from './gadgets.js';
import { ALL_TRAP_IDS } from './traps.js';
import { recommendRaceDurationSec } from '../physics/vehicleConfig.js';
import { GameMode, RoomSettings, SavedRoomPreset } from '../types/game.js';

export const ROOM_PRESET_SCHEMA_VERSION = 2;

const VALID_MODES: GameMode[] = [
  'party_draft',
  'free_build',
  'trap_race',
  'classic_race',
  'extreme_deathrun',
  'time_trial',
  'practice',
];

/**
 * Sanitizes and clamps any partial RoomSettings object (for room updates & loaded presets).
 * Strips unknown/sensitive fields and enforces authoritative server ranges.
 */
export function sanitizeRoomSettings(
  patch: Partial<RoomSettings> | undefined,
  base: RoomSettings
): RoomSettings {
  const s: RoomSettings = { ...base };
  if (!patch) return s;

  if (typeof patch.maxPlayers === 'number') {
    s.maxPlayers = Math.max(2, Math.min(16, Math.round(patch.maxPlayers)));
  }
  if (typeof patch.rounds === 'number') {
    s.rounds = Math.max(1, Math.min(12, Math.round(patch.rounds)));
  }
  if (typeof patch.mapId === 'string' && patch.mapId.trim()) {
    s.mapId = patch.mapId.trim().slice(0, 40);
  }
  if (patch.gameMode && VALID_MODES.includes(patch.gameMode)) {
    s.gameMode = patch.gameMode;
  }
  if (typeof patch.buildDurationSec === 'number') {
    s.buildDurationSec = Math.max(10, Math.min(90, Math.round(patch.buildDurationSec)));
  }
  if (typeof patch.raceDurationSec === 'number') {
    s.raceDurationSec = Math.max(45, Math.min(360, Math.round(patch.raceDurationSec)));
  }
  if (typeof patch.postFinishGraceSec === 'number') {
    s.postFinishGraceSec = Math.max(5, Math.min(60, Math.round(patch.postFinishGraceSec)));
  }
  if (typeof patch.trapBudget === 'number') {
    s.trapBudget = Math.max(20, Math.min(500, Math.round(patch.trapBudget)));
  }
  if (typeof patch.unlimitedBudget === 'boolean') s.unlimitedBudget = patch.unlimitedBudget;
  if (typeof patch.trapPersistence === 'boolean') s.trapPersistence = patch.trapPersistence;
  if (typeof patch.gadgetPersistence === 'boolean') s.gadgetPersistence = patch.gadgetPersistence;

  if (Array.isArray(patch.enabledTraps)) {
    const validSet = new Set(ALL_TRAP_IDS);
    const filtered = patch.enabledTraps.filter((id) => validSet.has(id));
    if (filtered.length > 0) s.enabledTraps = filtered;
  }
  if (Array.isArray(patch.enabledGadgets)) {
    const validSet = new Set(ALL_GADGET_IDS);
    const filtered = patch.enabledGadgets.filter((id) => validSet.has(id));
    if (filtered.length > 0) s.enabledGadgets = filtered;
  }

  if (typeof patch.maxTrapsPerSection === 'number') {
    s.maxTrapsPerSection = Math.max(1, Math.min(20, Math.round(patch.maxTrapsPerSection)));
  }
  if (typeof patch.maxGadgetsPerSection === 'number') {
    s.maxGadgetsPerSection = Math.max(1, Math.min(20, Math.round(patch.maxGadgetsPerSection)));
  }
  if (typeof patch.maxGlobalTraps === 'number') {
    s.maxGlobalTraps = Math.max(10, Math.min(120, Math.round(patch.maxGlobalTraps)));
  }
  if (typeof patch.maxGlobalGadgets === 'number') {
    s.maxGlobalGadgets = Math.max(10, Math.min(100, Math.round(patch.maxGlobalGadgets)));
  }
  if (typeof patch.eraserCost === 'number') {
    s.eraserCost = Math.max(10, Math.min(200, Math.round(patch.eraserCost)));
  }
  if (typeof patch.eraserUsesPerRound === 'number') {
    s.eraserUsesPerRound = Math.max(0, Math.min(10, Math.round(patch.eraserUsesPerRound)));
  }
  if (typeof patch.vehicleCollisions === 'boolean') s.vehicleCollisions = patch.vehicleCollisions;
  if (typeof patch.respawnPenaltySec === 'number') {
    s.respawnPenaltySec = Math.max(0.4, Math.min(5.0, Number(patch.respawnPenaltySec)));
  }
  if (typeof patch.respawnsPerRound === 'number') {
    s.respawnsPerRound = Math.max(0, Math.min(10, Math.round(patch.respawnsPerRound)));
  }
  if (typeof patch.spawnProtectionSec === 'number') {
    s.spawnProtectionSec = Math.max(0, Math.min(5, Number(patch.spawnProtectionSec)));
  }
  if (typeof patch.maxSpeedKmh === 'number') {
    const snapped = Math.round(patch.maxSpeedKmh / 5) * 5;
    s.maxSpeedKmh = Math.max(30, Math.min(180, snapped));
  }
  if (typeof patch.turboSpeedBonusKmh === 'number') {
    const snappedBonus = Math.round(patch.turboSpeedBonusKmh / 5) * 5;
    s.turboSpeedBonusKmh = Math.max(0, Math.min(100, snappedBonus));
  } else if (typeof patch.maxBoostedSpeedKmh === 'number') {
    const diff = Math.max(0, patch.maxBoostedSpeedKmh - s.maxSpeedKmh);
    const snappedBonus = Math.round(diff / 5) * 5;
    s.turboSpeedBonusKmh = Math.max(0, Math.min(100, snappedBonus));
  }
  if (typeof patch.turboDurationSec === 'number') {
    const snappedDur = Math.round(patch.turboDurationSec * 2) / 2;
    s.turboDurationSec = Math.max(0, Math.min(30, snappedDur));
  }
  if (typeof patch.turboRechargeEnabled === 'boolean') {
    s.turboRechargeEnabled = patch.turboRechargeEnabled;
  }
  s.maxBoostedSpeedKmh = s.maxSpeedKmh + s.turboSpeedBonusKmh;

  if (typeof patch.nitroEnabled === 'boolean') s.nitroEnabled = patch.nitroEnabled;
  if (typeof patch.powerUpsEnabled === 'boolean') s.powerUpsEnabled = patch.powerUpsEnabled;
  if (typeof patch.nitroStrength === 'number') {
    s.nitroStrength = Math.max(0.5, Math.min(1.8, Number(patch.nitroStrength)));
  }
  if (typeof patch.jumpForce === 'number') {
    s.jumpForce = Math.max(6, Math.min(15, Number(patch.jumpForce)));
  }
  if (typeof patch.jumpCooldownSec === 'number') {
    s.jumpCooldownSec = Math.max(0.3, Math.min(2.5, Number(patch.jumpCooldownSec)));
  }
  if (typeof patch.friendlyTrapImmunity === 'boolean') s.friendlyTrapImmunity = patch.friendlyTrapImmunity;
  if (typeof patch.allowSpectators === 'boolean') s.allowSpectators = patch.allowSpectators;
  if (typeof patch.freeCamSpectator === 'boolean') s.freeCamSpectator = patch.freeCamSpectator;
  if (typeof patch.cinematicFallsEnabled === 'boolean') s.cinematicFallsEnabled = patch.cinematicFallsEnabled;
  if (typeof patch.draftDurationSec === 'number') {
    s.draftDurationSec = Math.max(8, Math.min(45, Math.round(patch.draftDurationSec)));
  }
  if (patch.draftMethod === 'competitive' || patch.draftMethod === 'turn_based') {
    s.draftMethod = patch.draftMethod;
  }
  if (typeof patch.isPublic === 'boolean') s.isPublic = patch.isPublic;
  if (typeof patch.aiOpponents === 'number') {
    s.aiOpponents = Math.max(0, Math.min(6, Math.round(patch.aiOpponents)));
  }
  if (typeof patch.suddenDeath === 'boolean') s.suddenDeath = patch.suddenDeath;

  const validWeathers = ['sunny', 'rainy', 'snowy', 'foggy', 'sunset', 'cloudy', 'night'] as const;
  if (patch.weather && (validWeathers as readonly string[]).includes(patch.weather)) {
    s.weather = patch.weather;
  }
  if (
    patch.weatherMode === 'fixed' ||
    patch.weatherMode === 'random' ||
    patch.weatherMode === 'random_per_round'
  ) {
    s.weatherMode = patch.weatherMode;
  }
  if (typeof patch.weatherPhysicsEnabled === 'boolean') {
    s.weatherPhysicsEnabled = patch.weatherPhysicsEnabled;
  }
  if (typeof patch.weatherIntensity === 'number') {
    s.weatherIntensity = Math.max(0.2, Math.min(1.0, Number(patch.weatherIntensity)));
  }
  if (typeof patch.enableDeadlyTraps === 'boolean') s.enableDeadlyTraps = patch.enableDeadlyTraps;
  if (typeof patch.enableDisruptionTraps === 'boolean') {
    s.enableDisruptionTraps = patch.enableDisruptionTraps;
  }
  // Never leave both deadly and disruption disabled in competitive draft settings
  if (!s.enableDeadlyTraps && !s.enableDisruptionTraps) {
    s.enableDisruptionTraps = true;
  }

  return s;
}

export function migrateSavedPreset(raw: unknown): SavedRoomPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name ?? '').trim().slice(0, 32);
  if (!name) return null;
  const settings = (obj.settings && typeof obj.settings === 'object' ? obj.settings : {}) as Record<
    string,
    unknown
  >;
  // Never store passwords or private credentials in presets
  const cleanSettings: Partial<RoomSettings> = { ...settings } as Partial<RoomSettings>;
  delete (cleanSettings as Record<string, unknown>).password;
  delete (cleanSettings as Record<string, unknown>).adminToken;

  return {
    id: String(obj.id || `preset_${Date.now()}`),
    name,
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    settings: cleanSettings,
    updatedAt: Number(obj.updatedAt) || Date.now(),
  };
}

export const DEFAULT_BUILTIN_ROOM_PRESETS: SavedRoomPreset[] = [
  {
    id: 'builtin_friends_casual',
    name: 'Friends Casual',
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    updatedAt: 1,
    settings: {
      gameMode: 'party_draft',
      maxSpeedKmh: 80,
      turboSpeedBonusKmh: 20,
      turboDurationSec: 3,
      turboRechargeEnabled: false,
      maxBoostedSpeedKmh: 100,
      respawnsPerRound: 5,
      rounds: 5,
      draftMethod: 'competitive',
      trapPersistence: true,
      gadgetPersistence: true,
      vehicleCollisions: true,
    },
  },
  {
    id: 'builtin_friday_chaos',
    name: 'Friday Night Chaos',
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    updatedAt: 2,
    settings: {
      gameMode: 'party_draft',
      maxSpeedKmh: 105,
      turboSpeedBonusKmh: 30,
      turboDurationSec: 4,
      turboRechargeEnabled: true,
      maxBoostedSpeedKmh: 135,
      respawnsPerRound: 3,
      rounds: 6,
      draftMethod: 'competitive',
      nitroStrength: 1.25,
      powerUpsEnabled: true,
      trapPersistence: true,
      gadgetPersistence: true,
    },
  },
  {
    id: 'builtin_hardcore_zero',
    name: 'Hardcore No Respawns',
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    updatedAt: 3,
    settings: {
      gameMode: 'party_draft',
      maxSpeedKmh: 95,
      turboSpeedBonusKmh: 20,
      turboDurationSec: 2,
      turboRechargeEnabled: false,
      maxBoostedSpeedKmh: 115,
      respawnsPerRound: 0,
      rounds: 5,
      draftMethod: 'turn_based',
      powerUpsEnabled: false,
      suddenDeath: true,
    },
  },
  {
    id: 'builtin_max_speed',
    name: 'Maximum Speed',
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    updatedAt: 4,
    settings: {
      gameMode: 'party_draft',
      maxSpeedKmh: 160,
      turboSpeedBonusKmh: 35,
      turboDurationSec: 4,
      turboRechargeEnabled: false,
      maxBoostedSpeedKmh: 195,
      respawnsPerRound: 4,
      rounds: 5,
      raceDurationSec: recommendRaceDurationSec(1200, 160),
    },
  },
  {
    id: 'builtin_slow_tech',
    name: 'Slow Technical Race',
    schemaVersion: ROOM_PRESET_SCHEMA_VERSION,
    updatedAt: 5,
    settings: {
      gameMode: 'free_build',
      maxSpeedKmh: 50,
      turboSpeedBonusKmh: 15,
      turboDurationSec: 3,
      turboRechargeEnabled: false,
      maxBoostedSpeedKmh: 65,
      respawnsPerRound: 3,
      rounds: 5,
      trapBudget: 120,
      raceDurationSec: recommendRaceDurationSec(600, 50),
    },
  },
];
