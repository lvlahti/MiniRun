import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EDITOR_MAX_PIECES,
  compileCustomMapProject,
  createDefaultEditorPiece,
  createEmptyMapProject,
  findBestEndpointSnap,
  getPieceEndpoints,
  validateCustomMapProject,
} from '@rouzrun/shared';
import { EditorAccessController } from '../packages/server/src/auth/editorAuth.js';
import { createRouzRunServer } from '../packages/server/src/index.js';

describe('Protected 3D Map Editor Model, Snapping & Server Auth', () => {
  let srv: ReturnType<typeof createRouzRunServer>;
  let baseUrl = '';
  let tempDir = '';
  const prevCode = process.env.MAP_EDITOR_ACCESS_CODE;
  const TEST_ACCESS_CODE = 'test-editor-secret-941';

  beforeAll(async () => {
    process.env.MAP_EDITOR_ACCESS_CODE = TEST_ACCESS_CODE;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-ed-test-'));
    srv = createRouzRunServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: tempDir,
      serveClient: false,
    });
    const info = await srv.start();
    baseUrl = `http://127.0.0.1:${info.port}`;
  });

  afterAll(async () => {
    await srv.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
    if (prevCode === undefined) delete process.env.MAP_EDITOR_ACCESS_CODE;
    else process.env.MAP_EDITOR_ACCESS_CODE = prevCode;
  });

  it('snaps modular road piece endpoints cleanly and compiles valid playable TrackDefinition', () => {
    const project = createEmptyMapProject('Snap Circuit');
    const startEp = getPieceEndpoints(project.pieces[0]).exit;
    const snap = findBestEndpointSnap(
      { x: startEp.position.x + 2, y: startEp.position.y, z: startEp.position.z - 1 },
      project.pieces
    );
    expect(snap.snapped).toBe(true);
    expect(snap.position.z).toBeCloseTo(startEp.position.z, 2);

    const curve = createDefaultEditorPiece('curve_90_r', {
      position: snap.position,
      rotationY: snap.rotationY,
    });
    const curveEnd = getPieceEndpoints(curve).exit;
    const cp = createDefaultEditorPiece('checkpoint', {
      position: curveEnd.position,
      rotationY: curveEnd.yaw,
    });
    const cpEnd = getPieceEndpoints(cp).exit;
    const fin = createDefaultEditorPiece('finish_line', {
      position: cpEnd.position,
      rotationY: cpEnd.yaw,
    });
    project.pieces.push(curve, cp, fin);

    const res = validateCustomMapProject(project);
    expect(res.valid).toBe(true);
    expect(res.compiledTrack?.samples?.length).toBeGreaterThan(20);
    expect(res.compiledTrack?.checkpoints).toHaveLength(1);
  });

  it('rejects projects missing Finish, exceeding piece caps, and timing-safe checks editor access codes', () => {
    const broken = createEmptyMapProject('No Finish');
    expect(validateCustomMapProject(broken).valid).toBe(false);

    for (let i = 0; i <= EDITOR_MAX_PIECES; i++) {
      broken.pieces.push(createDefaultEditorPiece('straight_short'));
    }
    expect(validateCustomMapProject(broken).valid).toBe(false);

    const ctrl = new EditorAccessController({ accessCode: TEST_ACCESS_CODE });
    expect(ctrl.isConfigured()).toBe(true);
    expect(ctrl.verifyAccessCode('wrong')).toBe(false);
    expect(ctrl.verifyAccessCode(TEST_ACCESS_CODE)).toBe(true);
  });

  it('enforces server-side password cookie auth on /api/maps* writes while keeping /api/maps GET public', async () => {
    const proj = createEmptyMapProject('Server Verified Map');
    const sExit = getPieceEndpoints(proj.pieces[0]).exit;
    const cp = createDefaultEditorPiece('checkpoint', { position: sExit.position, rotationY: sExit.yaw });
    const cpExit = getPieceEndpoints(cp).exit;
    const fin = createDefaultEditorPiece('finish_line', { position: cpExit.position, rotationY: cpExit.yaw });
    proj.pieces.push(cp, fin);
    const compiled = compileCustomMapProject(proj);

    // 1. Unauthenticated POST must return 401
    const unauthRes = await fetch(`${baseUrl}/api/maps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: proj, track: compiled }),
    });
    expect(unauthRes.status).toBe(401);

    // 2. Wrong code returns 401
    const wrongRes = await fetch(`${baseUrl}/api/editor/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'incorrect-code' }),
    });
    expect(wrongRes.status).toBe(401);

    // 3. Correct code sets HttpOnly cookie & permits save + public fetch
    const unlockRes = await fetch(`${baseUrl}/api/editor/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: TEST_ACCESS_CODE }),
    });
    expect(unlockRes.status).toBe(200);
    const setCookie = unlockRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('HttpOnly');
    const cookiePair = setCookie.split(';')[0];

    const saveRes = await fetch(`${baseUrl}/api/maps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ project: proj, track: compiled }),
    });
    expect(saveRes.status).toBe(200);
    const savedBody = (await saveRes.json()) as { ok: boolean; id: string; version: number };
    expect(savedBody.ok).toBe(true);
    expect(savedBody.version).toBe(1);

    // Public list includes saved custom map
    const listRes = await fetch(`${baseUrl}/api/maps`);
    const list = (await listRes.json()) as Array<{ id: string }>;
    expect(list.some((m) => m.id === proj.id)).toBe(true);
  });
});
