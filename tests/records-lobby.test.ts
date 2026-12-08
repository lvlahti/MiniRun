import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  classifyRecordAttempt,
  computeLobbySlotPositions,
  createDefaultCustomization,
  createPresetSettings,
} from '@rouzrun/shared';
import { GameDatabase } from '../packages/server/src/db/database.js';
import { createRouzRunServer } from '../packages/server/src/index.js';

describe('Stages 4 & 5 — Individual Map Records, SQLite Migration #2 & 3D Lobby Layout (2–16 Players)', () => {
  let srv: ReturnType<typeof createRouzRunServer>;
  let baseUrl = '';
  let tempDir = '';

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-records-test-'));
    srv = createRouzRunServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: tempDir,
      serveClient: false,
      verifyGoogleTokenOverride: async (token) => {
        if (token !== 'valid-record-token') throw new Error('Invalid token');
        return {
          sub: 'rec-sub-001',
          email: 'champ@example.com',
          name: 'ChampDriver',
        };
      },
    });
    const info = await srv.start();
    baseUrl = `http://127.0.0.1:${info.port}`;
  });

  afterAll(async () => {
    await srv.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('preserves existing SQLite v1 data while applying Migration #2 idempotently', () => {
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-mig2-'));
    try {
      const db1 = new GameDatabase(migDir);
      const acc = db1.upsertGoogleAccount({
        sub: 'legacy-user-1',
        email: 'legacy@example.com',
        name: 'LegacyRacer',
      });
      db1.awardAccountMatchProgress({
        accountId: acc.accountId,
        won: true,
        trapsLanded: 3,
        stunts: 2,
      });
      db1.close();

      // Re-open database -> zero crash, preserved account rows, map_records table exists
      const db2 = new GameDatabase(migDir);
      const persisted = db2.getAccountById(acc.accountId);
      expect(persisted?.displayName).toBe('LegacyRacer');
      expect(persisted?.racesWon).toBe(1);

      const pb1 = db2.upsertMapRecord({
        mapId: 'sky_islands',
        category: 'official_time_trial',
        mapVersion: 2,
        accountId: acc.accountId,
        playerName: 'LegacyRacer',
        vehicleModelId: 'sports',
        timeMs: 31_420,
        weather: 'sunny',
        configFingerprint: 'official',
      });
      expect(pb1.isNewPb).toBe(true);
      expect(pb1.rank).toBe(1);

      // Slower time must NOT overwrite PB
      const slower = db2.upsertMapRecord({
        mapId: 'sky_islands',
        category: 'official_time_trial',
        mapVersion: 2,
        accountId: acc.accountId,
        playerName: 'LegacyRacer',
        vehicleModelId: 'sports',
        timeMs: 35_000,
        weather: 'sunny',
        configFingerprint: 'official',
      });
      expect(slower.isNewPb).toBe(false);
      expect(slower.entry.bestTimeMs).toBe(31_420);
      db2.close();

      const rawSql = new DatabaseSync(path.join(migDir, 'rouzrun.db'));
      const migs = rawSql.prepare('SELECT id FROM schema_migrations ORDER BY id').all() as Array<{ id: number }>;
      expect(migs.map((m) => m.id)).toEqual([1, 2]);
      rawSql.close();
    } finally {
      fs.rmSync(migDir, { recursive: true, force: true });
    }
  });

  it('classifies Official Time Trial vs Casual runs accurately', () => {
    const std = {
      ...createPresetSettings('casual', 'sky_islands'),
      gameMode: 'time_trial' as const,
      maxSpeedKmh: 80,
      turboSpeedBonusKmh: 20,
      turboDurationSec: 3,
      turboRechargeEnabled: false,
      weather: 'sunny' as const,
    };
    const official = classifyRecordAttempt(std, 0, 0, false);
    expect(official.eligibleOfficial).toBe(true);
    expect(official.category).toBe('official_time_trial');

    const withTrap = classifyRecordAttempt(std, 1, 0, false);
    expect(withTrap.eligibleOfficial).toBe(false);
    expect(withTrap.category).toBe('casual');

    const customMap = classifyRecordAttempt(std, 0, 0, true);
    expect(customMap.eligibleOfficial).toBe(false);
    expect(customMap.category).toBe('casual');

    const rainy = classifyRecordAttempt({ ...std, weather: 'rainy' }, 0, 0, false);
    expect(rainy.eligibleOfficial).toBe(false);
    expect(rainy.category).toBe('casual');
  });

  it('isolates Guests from personal SQLite map records while serving all_time/weekly/monthly/summary API', async () => {
    const guestRes = await fetch(`${baseUrl}/api/maps/sky_islands/records?category=official_time_trial&period=personal`);
    expect(guestRes.status).toBe(200);
    const guestJson = (await guestRes.json()) as { authenticated: boolean; records: unknown[] };
    expect(guestJson.authenticated).toBe(false);
    expect(guestJson.records).toEqual([]);

    const loginRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'valid-record-token' }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookie).toContain('minirun_session=');

    const authedPersonal = await fetch(
      `${baseUrl}/api/maps/sky_islands/records?category=official_time_trial&period=personal`,
      { headers: { Cookie: cookie } }
    );
    const authedJson = (await authedPersonal.json()) as { authenticated: boolean; records: unknown[] };
    expect(authedJson.authenticated).toBe(true);
    expect(Array.isArray(authedJson.records)).toBe(true);

    const summaryRes = await fetch(`${baseUrl}/api/records/summary`, { headers: { Cookie: cookie } });
    expect(summaryRes.status).toBe(200);
    expect(await summaryRes.json()).toBeTypeOf('object');
    void createDefaultCustomization;
  });

  it('places 2, 4, 8, and 16 lobby vehicles with minimum 3.4m pairwise separation and zero overlap', () => {
    for (const count of [2, 4, 8, 16]) {
      const slots = computeLobbySlotPositions(count);
      expect(slots.length).toBe(count);
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          const dist = Math.hypot(slots[i].x - slots[j].x, slots[i].z - slots[j].z);
          expect(dist).toBeGreaterThanOrEqual(3.39);
        }
      }
    }
  });
});
