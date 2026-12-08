import { MapRecordCategory, RoomSettings } from '../types/game.js';

export const OFFICIAL_TIME_TRIAL_SETTINGS = {
  maxSpeedKmh: 80,
  turboSpeedBonusKmh: 20,
  turboDurationSec: 3,
  turboRechargeEnabled: false,
  respawnsPerRound: 3,
  weather: 'sunny' as const,
  weatherPhysicsEnabled: true,
  vehicleCollisions: false,
  powerUpsEnabled: false,
};

export const OFFICIAL_MAP_VERSIONS: Record<string, number> = {
  sky_islands: 3,
  mini_town: 3,
  candy_chaos: 3,
  pirate_bay: 3,
  frosty_peaks: 3,
  lava_factory: 3,
  neon_highway: 3,
  toy_room: 3,
  cosmic_chaos: 3,
};

export function getMapVersion(mapId: string, customVersion?: number): number {
  if (typeof customVersion === 'number' && customVersion > 0) return Math.round(customVersion);
  return OFFICIAL_MAP_VERSIONS[mapId] ?? 1;
}

export function computeConfigFingerprint(settings: RoomSettings, trapCount = 0, gadgetCount = 0): string {
  return [
    `spd:${settings.maxSpeedKmh}`,
    `tb:+${settings.turboSpeedBonusKmh}/${settings.turboDurationSec}s`,
    `rech:${settings.turboRechargeEnabled ? 1 : 0}`,
    `rsp:${settings.respawnsPerRound}`,
    `wx:${settings.weather}(${settings.weatherPhysicsEnabled ? 1 : 0})`,
    `col:${settings.vehicleCollisions ? 1 : 0}`,
    `pwr:${settings.powerUpsEnabled ? 1 : 0}`,
    `obs:${trapCount}t/${gadgetCount}g`,
  ].join('|');
}

export function classifyRecordAttempt(
  settings: RoomSettings,
  trapCount: number,
  gadgetCount: number,
  isCustomMap: boolean
): { eligibleOfficial: boolean; category: MapRecordCategory; fingerprint: string } {
  const matchesOfficialSettings =
    !isCustomMap &&
    (settings.gameMode === 'time_trial' || settings.gameMode === 'classic_race') &&
    settings.maxSpeedKmh === OFFICIAL_TIME_TRIAL_SETTINGS.maxSpeedKmh &&
    settings.turboSpeedBonusKmh === OFFICIAL_TIME_TRIAL_SETTINGS.turboSpeedBonusKmh &&
    settings.turboDurationSec === OFFICIAL_TIME_TRIAL_SETTINGS.turboDurationSec &&
    !settings.turboRechargeEnabled &&
    !settings.powerUpsEnabled &&
    settings.weather === OFFICIAL_TIME_TRIAL_SETTINGS.weather &&
    trapCount === 0 &&
    gadgetCount === 0;

  return {
    eligibleOfficial: matchesOfficialSettings,
    category: matchesOfficialSettings ? 'official_time_trial' : 'casual',
    fingerprint: computeConfigFingerprint(settings, trapCount, gadgetCount),
  };
}
