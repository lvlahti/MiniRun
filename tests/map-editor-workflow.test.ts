import { describe, expect, it } from 'vitest';
import {
  CustomMapProject,
  EDITOR_PIECE_CATALOG,
  EDITOR_PROJECT_SCHEMA_VERSION,
  applyConnectedPieceEdit,
  createDefaultEditorPiece,
  createEmptyMapProject,
  duplicatePiecesGroup,
  findBestMagneticSnap,
  findConnectedPieceChain,
  getPieceConnectors,
  getPieceEndpoints,
  migrateCustomMapProject,
  translatePiecesGroup,
  validateCustomMapProject,
} from '@rouzrun/shared';

describe('Stage 3 — Drag-and-Drop 3D Map Editor Model, Snapping, Connected Edits & Validation', () => {
  it('exposes all 10 piece categories and never auto-inserts powerup_pickup pads', () => {
    const categories = new Set(Object.values(EDITOR_PIECE_CATALOG).map((e) => e.category));
    expect(categories).toEqual(
      new Set([
        'straight',
        'curves',
        'intersections',
        'ramps',
        'bridges',
        'start_finish',
        'checkpoints',
        'stunts',
        'gameplay',
        'decor',
      ])
    );
    expect(EDITOR_PIECE_CATALOG.powerup_pickup.category).toBe('gameplay');

    const empty = createEmptyMapProject('Clean Test');
    expect(empty.schemaVersion).toBe(EDITOR_PROJECT_SCHEMA_VERSION);
    expect(empty.pieces.some((p) => p.kind === 'powerup_pickup')).toBe(false);
  });

  it('migrates legacy v1 custom map projects cleanly to schemaVersion 2 without data loss', () => {
    const v1: CustomMapProject = {
      id: 'legacy_proj_1',
      name: 'Legacy Map',
      theme: 'candy_chaos',
      difficulty: 'Medium',
      fallLimitY: -20,
      pieces: [createDefaultEditorPiece('start_platform', { position: { x: 0, y: 12, z: 0 } })],
      updatedAt: 1000,
    };

    const migrated = migrateCustomMapProject(v1);
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.roadThickness).toBeGreaterThan(0);
    expect(migrated.pieces).toHaveLength(1);
    expect(migrated.pieces[0].id).toBe(v1.pieces[0].id);
  });

  it('supports magnetic endpoint snapping, hysteresis, and Alt bypass', () => {
    const start = createDefaultEditorPiece('start_platform', {
      position: { x: 0, y: 14, z: 0 },
      rotationY: 0,
    });
    const conns = getPieceConnectors(start);
    expect(conns.some((c) => c.role === 'exit')).toBe(true);
    expect(conns.some((c) => c.role === 'side')).toBe(true);

    const exit = conns.find((c) => c.role === 'exit')!;
    const snapped = findBestMagneticSnap({
      candidatePos: { x: exit.position.x + 2.5, y: exit.position.y, z: exit.position.z + 2.5 },
      existingPieces: [start],
      maxDist: 8,
      bypassSnap: false,
    });
    expect(snapped.snapped).toBe(true);
    expect(Math.hypot(snapped.position.x - exit.position.x, snapped.position.z - exit.position.z)).toBeLessThan(0.01);

    const bypassed = findBestMagneticSnap({
      candidatePos: { x: exit.position.x + 2.5, y: exit.position.y, z: exit.position.z + 2.5 },
      existingPieces: [start],
      maxDist: 8,
      bypassSnap: true,
    });
    expect(bypassed.snapped).toBe(false);
  });

  it('propagates downstream edits in preserve_connected mode and translates/duplicates multi-selections', () => {
    const p1 = createDefaultEditorPiece('start_platform', { id: 'p1', position: { x: 0, y: 14, z: 0 }, rotationY: 0 });
    const eps1 = getPieceEndpoints(p1);
    const p2 = createDefaultEditorPiece('straight_med', { id: 'p2', position: { ...eps1.exit.position }, rotationY: 0 });
    const eps2 = getPieceEndpoints(p2);
    const p3 = createDefaultEditorPiece('finish_line', { id: 'p3', position: { ...eps2.exit.position }, rotationY: 0 });

    const pieces = [p1, p2, p3];
    const chain = findConnectedPieceChain(pieces, 'p1');
    expect(chain).toContain('p2');

    // Lengthen p2 and propagate downstream p3 cleanly
    p2.length += 12;
    applyConnectedPieceEdit(pieces, 'p2', eps2.exit.position, eps2.exit.yaw, 'preserve_connected');
    expect(p3.position.z).toBeGreaterThan(eps2.exit.position.z + 10);

    // Multi-select translate & duplicate
    translatePiecesGroup(pieces, new Set(['p2', 'p3']), 10, 0, -5);
    expect(p2.position.x).toBe(10);
    const dupes = duplicatePiecesGroup(pieces, new Set(['p2', 'p3']), { x: 20, y: 0, z: 0 });
    expect(dupes).toHaveLength(2);
    expect(dupes[0].id).not.toBe('p2');
    expect(dupes[0].position.x).toBe(30);
  });

  it('runs 3-state BFS validation for ready, warnings (intentional jump), and invalid (disconnected/missing finish)', () => {
    const empty = createEmptyMapProject('No Finish');
    const resInvalid = validateCustomMapProject(empty);
    expect(resInvalid.status).toBe('invalid');
    expect(resInvalid.valid).toBe(false);
    expect(resInvalid.issues.some((i) => i.code === 'NO_FINISH')).toBe(true);

    // Valid connected track with checkpoint + finish -> ready
    const start = empty.pieces[0];
    const sExit = getPieceEndpoints(start).exit.position;
    const cp = createDefaultEditorPiece('checkpoint', { id: 'cp1', position: { ...sExit }, rotationY: 0 });
    const cpExit = getPieceEndpoints(cp).exit.position;
    const fin = createDefaultEditorPiece('finish_line', { id: 'fin1', position: { ...cpExit }, rotationY: 0 });
    const readyProj: CustomMapProject = { ...empty, pieces: [start, cp, fin] };

    const resReady = validateCustomMapProject(readyProj);
    expect(resReady.valid).toBe(true);
    expect(resReady.status).toBe('ready');

    // Intentional jump across gap with landing piece still compiles & validates cleanly
    const ramp = createDefaultEditorPiece('jump_ramp', { id: 'jmp', position: { ...cpExit }, rotationY: 0, isIntentionalJump: true });
    const rampExit = getPieceEndpoints(ramp).exit.position;
    const farFin = createDefaultEditorPiece('finish_line', {
      id: 'fin_far',
      position: { x: rampExit.x, y: rampExit.y - 2, z: rampExit.z + 16 },
      rotationY: 0,
    });
    const jumpProj: CustomMapProject = { ...empty, pieces: [start, cp, ramp, farFin] };
    const resJump = validateCustomMapProject(jumpProj);
    expect(resJump.valid).toBe(true);
    expect(resJump.status).not.toBe('invalid');
  });
});
