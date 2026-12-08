import fs from 'node:fs';
import path from 'node:path';
import { Server } from 'node:http';
import { describe, expect, it } from 'vitest';
import { Server as SocketIOServer } from 'socket.io';
import {
  OFFICIAL_MAP_VERSIONS,
  OFFICIAL_TIME_TRIAL_SETTINGS,
  classifyRecordAttempt,
  createDefaultCustomization,
  createPresetSettings,
} from '@rouzrun/shared';
import { GameDatabase } from '../packages/server/src/db/database.js';
import { GameRoom } from '../packages/server/src/rooms/GameRoom.js';
import {
  DEFAULT_NAMETAG_SETTINGS,
  NameplateSystem,
  containsPersianOrArabic,
  detectUsernameDirection,
} from '../packages/client/src/graphics/NameplateSystem.js';

describe('Stages 5 & 6 — Optional Power-up Pickups (OFF Default) & Floating Cartoon Nametags', () => {
  it('defaults powerUpsEnabled to false and enforces it on Official Time Trial classification', () => {
    const casual = createPresetSettings('casual', 'sky_islands');
    expect(casual.powerUpsEnabled).toBe(false);
    expect(OFFICIAL_TIME_TRIAL_SETTINGS.powerUpsEnabled).toBe(false);

    for (const version of Object.values(OFFICIAL_MAP_VERSIONS)) {
      expect(version).toBe(3);
    }

    const officialRun = classifyRecordAttempt(
      { ...createPresetSettings('competitive', 'sky_islands'), gameMode: 'time_trial', ...OFFICIAL_TIME_TRIAL_SETTINGS },
      0,
      0,
      false
    );
    expect(officialRun.eligibleOfficial).toBe(true);

    const pickupRun = classifyRecordAttempt(
      { ...createPresetSettings('competitive', 'sky_islands'), gameMode: 'time_trial', ...OFFICIAL_TIME_TRIAL_SETTINGS, powerUpsEnabled: true },
      0,
      0,
      false
    );
    expect(pickupRun.eligibleOfficial).toBe(false);
    expect(pickupRun.category).toBe('casual');
  });

  it('spawns zero power-up boxes when OFF and initializes/clears dynamically when host toggles powerUpsEnabled', async () => {
    const httpSrv = new Server();
    const io = new SocketIOServer(httpSrv);
    const os = require('node:os');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-pu-test-'));
    try {
      const db = new GameDatabase(tmpDir);
      const room = new GameRoom({
        id: 'room_pu_test',
        code: 'PUTEST',
        name: 'Pickup Test Room',
        isPublic: false,
        io,
        db,
        settings: { mapId: 'sky_islands' },
        onEmpty: () => {},
      });
      const joined = room.addOrReconnectPlayer({
        socketId: 's1',
        playerName: 'HostRacer',
        customization: createDefaultCustomization(0),
      });
      const hostId = joined.player!.id;

      expect(room.settings.powerUpsEnabled).toBe(false);
      expect((room as unknown as { powerUpBoxes: unknown[] }).powerUpBoxes).toHaveLength(0);

      room.updateSettings(hostId, { powerUpsEnabled: true });
      expect(room.settings.powerUpsEnabled).toBe(true);
      expect((room as unknown as { powerUpBoxes: unknown[] }).powerUpBoxes.length).toBeGreaterThan(0);

      room.updateSettings(hostId, { powerUpsEnabled: false });
      expect((room as unknown as { powerUpBoxes: unknown[] }).powerUpBoxes).toHaveLength(0);
      db.close();
      await new Promise<void>((res) => io.close(() => res()));
      httpSrv.close();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Windows SQLite WAL handle cleanup grace fallback
      }
    }
  });

  it('removes LicensePlateSystem and all rear license plate hooks completely from packages/', () => {
    const platePath = path.resolve(process.cwd(), 'packages/client/src/graphics/LicensePlateSystem.ts');
    expect(fs.existsSync(platePath)).toBe(false);

    const checkFiles = [
      'packages/shared/src/data/vehicles.ts',
      'packages/client/src/graphics/VehicleMeshFactory.ts',
      'packages/client/src/graphics/LobbyShowroom.ts',
      'packages/client/src/engine/GameEngine.ts',
    ];
    for (const rel of checkFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(/LicensePlateSystem|createRearLicensePlateMesh|syncVehiclePlateAndLights|plateMountOffset|plateAnchor|plateMesh/);
    }
  });

  it('configures floating nametag defaults, clamps visibility distance, and handles EN/FA directions', () => {
    expect(DEFAULT_NAMETAG_SETTINGS).toEqual({
      visible: true,
      showOwn: false,
      size: 'medium',
      maxDistance: 70,
    });

    const sys = new NameplateSystem();
    expect(sys.settings).toEqual(DEFAULT_NAMETAG_SETTINGS);

    sys.updateSettings({ showOwn: true, size: 'large', maxDistance: 500 });
    expect(sys.settings.showOwn).toBe(true);
    expect(sys.settings.size).toBe('large');
    expect(sys.settings.maxDistance).toBe(140);

    sys.updateSettings({ maxDistance: 5 });
    expect(sys.settings.maxDistance).toBe(25);

    expect(containsPersianOrArabic('MaxSpeed')).toBe(false);
    expect(detectUsernameDirection('MaxSpeed')).toBe('ltr');
    expect(containsPersianOrArabic('محمد')).toBe(true);
    expect(detectUsernameDirection('محمد')).toBe('rtl');
  });
});
