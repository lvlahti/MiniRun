import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VEHICLE_MODEL_LIST } from '@rouzrun/shared';
import { createRouzRunServer } from '../packages/server/src/index.js';
import { validateFlagPngDataUrl } from '../packages/server/src/utils/flagValidator.js';

function buildMinimalPngDataUrl(width: number, height: number): string {
  // Minimal valid 25-byte PNG header (magic + IHDR chunk) for validator unit testing
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; // bit depth
  buf[25] = 6; // RGBA
  return `data:image/png;base64,${buf.toString('base64')}`;
}

describe('24 Vehicles, Flag Security Validator, Persian/English i18n Parity & Google Auth', () => {
  let srv: ReturnType<typeof createRouzRunServer>;
  let baseUrl = '';
  let tempDir = '';

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-auth-test-'));
    srv = createRouzRunServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: tempDir,
      serveClient: false,
      verifyGoogleTokenOverride: async (token) => {
        if (token !== 'valid-mock-id-token') throw new Error('Invalid token');
        return {
          sub: 'google-sub-123',
          email: 'driver@example.com',
          name: 'Verified Racer',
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

  it('defines 24 unique cartoon vehicles across categories with balanced parity and flag mount offsets', () => {
    expect(VEHICLE_MODEL_LIST).toHaveLength(24);
    const ids = new Set(VEHICLE_MODEL_LIST.map((v) => v.id));
    expect(ids.size).toBe(24);
    for (const v of VEHICLE_MODEL_LIST) {
      expect(v.topSpeedBias).toBeGreaterThanOrEqual(0.98);
      expect(v.topSpeedBias).toBeLessThanOrEqual(1.02);
      expect(v.flagMountOffset).toBeDefined();
      expect(['racers', 'street', 'utility', 'wacky']).toContain(v.category);
    }
  });

  it('validates custom PNG flags strictly (accepts <=256x128 PNG, rejects SVG, bad magic, and oversized)', () => {
    expect(validateFlagPngDataUrl(buildMinimalPngDataUrl(256, 128)).valid).toBe(true);
    expect(validateFlagPngDataUrl(buildMinimalPngDataUrl(512, 128)).valid).toBe(false);
    expect(validateFlagPngDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').valid).toBe(false);
    expect(validateFlagPngDataUrl('data:image/png;base64,not-a-valid-png').valid).toBe(false);
  });

  it('maintains 100% key parity between English and Persian localization dictionaries', () => {
    const en = JSON.parse(
      fs.readFileSync(path.resolve('packages/client/src/locales/en.json'), 'utf8')
    ) as Record<string, string>;
    const fa = JSON.parse(
      fs.readFileSync(path.resolve('packages/client/src/locales/fa.json'), 'utf8')
    ) as Record<string, string>;
    const enKeys = Object.keys(en).sort();
    const faKeys = Object.keys(fa).sort();
    expect(faKeys).toEqual(enKeys);
  });

  it('isolates Guests completely from SQLite/leaderboard while supporting authenticated account persistence & deletion', async () => {
    // 1. Default IP-only HTTP config exposes googleAuthEnabled=false safely
    const cfgRes = await fetch(`${baseUrl}/api/config`);
    const cfgJson = (await cfgRes.json()) as { googleAuthEnabled: boolean };
    expect(cfgJson.googleAuthEnabled).toBe(false);

    // 2. Unauthenticated profile save returns 401 (no arbitrary player overwrite)
    const guestPost = await fetch(`${baseUrl}/api/profile/acc_fake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hack' }),
    });
    expect(guestPost.status).toBe(401);

    // 3. Leaderboard is initially empty (no guest data stored)
    const lbEmpty = (await (await fetch(`${baseUrl}/api/leaderboard`)).json()) as unknown[];
    expect(lbEmpty).toHaveLength(0);

    // 4. Verified Google sign-in creates persistent account + session cookie + leaderboard visibility
    const loginRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: 'valid-mock-id-token' }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as { ok: boolean; account: { accountId: string } };
    const cookie = (loginRes.headers.get('set-cookie') ?? '').split(';')[0];

    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
    const meJson = (await meRes.json()) as { authenticated: boolean; account: { displayName: string } };
    expect(meJson.authenticated).toBe(true);
    expect(meJson.account.displayName).toBe('Verified Racer');

    const lbAfter = (await (await fetch(`${baseUrl}/api/leaderboard`)).json()) as Array<{ playerId: string }>;
    expect(lbAfter.some((r) => r.playerId === loginBody.account.accountId)).toBe(true);

    // 5. Deleting account removes user from DB & leaderboard
    const delRes = await fetch(`${baseUrl}/api/account`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(delRes.status).toBe(200);
    const lbDeleted = (await (await fetch(`${baseUrl}/api/leaderboard`)).json()) as unknown[];
    expect(lbDeleted).toHaveLength(0);
  });
});
