import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as ioClient, Socket } from 'socket.io-client';
import {
  ClientToServerEvents,
  RoomFullState,
  ServerToClientEvents,
  WorldSnapshot,
  createDefaultCustomization,
} from '@rouzrun/shared';
import { createRouzRunServer } from '../packages/server/src/index.js';

describe('Authoritative Multiplayer Server & Room Synchronization', () => {
  let srv: ReturnType<typeof createRouzRunServer>;
  let baseUrl = '';
  let tempDir = '';

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rouzrun-test-'));
    srv = createRouzRunServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: tempDir,
      serveClient: false,
    });
    const started = await srv.start();
    const addr = started.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : started.port;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await srv.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('exposes /health and /api/health endpoints cleanly', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('minirun');
  });

  it('supports room creation, invite join, validated trap building, and real-time racing snapshots', async () => {
    const c1: Socket<ServerToClientEvents, ClientToServerEvents> = ioClient(baseUrl);
    const c2: Socket<ServerToClientEvents, ClientToServerEvents> = ioClient(baseUrl);

    try {
      await Promise.all([
        new Promise<void>((resolve, reject) => {
          c1.once('connect', () => resolve());
          c1.once('connect_error', reject);
        }),
        new Promise<void>((resolve, reject) => {
          c2.once('connect', () => resolve());
          c2.once('connect_error', reject);
        }),
      ]);

    // 1. Host creates room
    const createRes = await new Promise<{ ok: boolean; room?: RoomFullState }>((resolve) => {
      c1.emit(
        'room:create',
        {
          playerName: 'Alice',
          roomName: 'Test Sky Party',
          isPublic: true,
          customization: createDefaultCustomization(0),
          settings: { rounds: 2, buildDurationSec: 20, raceDurationSec: 60, gameMode: 'trap_race' },
        },
        resolve
      );
    });
    expect(createRes.ok).toBe(true);
    const code = createRes.room!.code;

    // 2. Player 2 joins via invite code
    const joinRes = await new Promise<{ ok: boolean; room?: RoomFullState }>((resolve) => {
      c2.emit(
        'room:join',
        {
          codeOrId: code,
          playerName: 'Bob',
          customization: createDefaultCustomization(1),
        },
        resolve
      );
    });
    expect(joinRes.ok).toBe(true);
    expect(joinRes.room!.players).toHaveLength(2);

    // 3. Host starts match -> enters building phase
    const buildPhasePromise = new Promise<void>((resolve) => {
      const onPhase = (ev: { phase: string }) => {
        if (ev.phase === 'building') {
          c2.off('room:phaseChanged', onPhase);
          resolve();
        }
      };
      c2.on('room:phaseChanged', onPhase);
    });
    const startRes = await new Promise<{ ok: boolean }>((resolve) => {
      c1.emit('room:startMatch', resolve);
    });
    expect(startRes.ok).toBe(true);
    await buildPhasePromise;

    // 4. Alice places a valid trap on open road & tries invalid trap near Start
    const badPlace = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
      c1.emit(
        'build:placeTrap',
        { trapId: 'rotating_hammer', position: { x: 0, y: 12, z: 5 }, rotationY: 0 },
        resolve
      );
    });
    expect(badPlace.ok).toBe(false);

    const goodPlace = await new Promise<{ ok: boolean; remainingCredits?: number }>((resolve) => {
      c1.emit(
        'build:placeTrap',
        { trapId: 'rotating_hammer', position: { x: 2, y: 12.2, z: 54 }, rotationY: 0 },
        resolve
      );
    });
    expect(goodPlace.ok).toBe(true);
    expect(goodPlace.remainingCredits).toBe(80);

    // 5. Both players ready up -> transitions through countdown into racing and broadcasts snapshots!
    const snapPromise = new Promise<WorldSnapshot>((resolve) => {
      const handler = (snap: WorldSnapshot) => {
        if (snap.phase === 'racing' && snap.vehicles.length === 2) {
          c2.off('race:snapshot', handler);
          resolve(snap);
        }
      };
      c2.on('race:snapshot', handler);
    });

    c1.emit('build:ready', true);
    c2.emit('build:ready', true);

    // Wait for countdown (~3.5s) + racing snapshot
    const snap = await snapPromise;
    expect(snap.vehicles).toHaveLength(2);

    // 6. Send throttle + jump input from Alice and verify vehicle moves & jumps in subsequent snapshot
    c1.emit('race:input', {
      seq: 1,
      throttle: 1,
      steer: 0,
      handbrake: false,
      nitro: true,
      jump: true,
      usePowerUp: false,
      reset: false,
    });

      const movedSnap = await new Promise<WorldSnapshot>((resolve) => {
        const onSnap = (s: WorldSnapshot) => {
          const av = s.vehicles.find((v) => v.lastProcessedInputSeq >= 1);
          if (av) {
            c1.off('race:snapshot', onSnap);
            resolve(s);
          }
        };
        c1.on('race:snapshot', onSnap);
      });
      const aliceVehicle = movedSnap.vehicles.find((v) => v.lastProcessedInputSeq >= 1);
      expect(aliceVehicle).toBeDefined();
      expect(aliceVehicle!.jumpCount).toBe(1);
    } finally {
      c1.disconnect();
      c2.disconnect();
    }
  });

  it('runs Party Draft 3x3 card pool claims, gadget placement, and Universal Eraser over Socket.IO', async () => {
    const c1: Socket<ServerToClientEvents, ClientToServerEvents> = ioClient(baseUrl);
    const c2: Socket<ServerToClientEvents, ClientToServerEvents> = ioClient(baseUrl);

    try {
      await Promise.all([
        new Promise<void>((resolve, reject) => {
          c1.once('connect', () => resolve());
          c1.once('connect_error', reject);
        }),
        new Promise<void>((resolve, reject) => {
          c2.once('connect', () => resolve());
          c2.once('connect_error', reject);
        }),
      ]);

      const createRes = await new Promise<{ ok: boolean; room?: RoomFullState }>((resolve) => {
        c1.emit(
          'room:create',
          {
            playerName: 'DraftHost',
            roomName: 'Party Draft Room',
            isPublic: true,
            customization: createDefaultCustomization(0),
            settings: {
              gameMode: 'party_draft',
              draftMethod: 'competitive',
              rounds: 1,
              maxSpeedKmh: 80,
              respawnsPerRound: 1,
            },
          },
          resolve
        );
      });
      expect(createRes.ok).toBe(true);
      const code = createRes.room!.code;

      await new Promise((resolve) => {
        c2.emit(
          'room:join',
          { codeOrId: code, playerName: 'DraftP2', customization: createDefaultCustomization(1) },
          resolve
        );
      });

      const inDraftPromise = new Promise<{ draftState: RoomFullState['draftState'] }>((resolve) => {
        const onPhase = (ev: { phase: string; draftState: RoomFullState['draftState'] }) => {
          if (ev.phase === 'drafting' && ev.draftState) {
            c1.off('room:phaseChanged', onPhase);
            resolve({ draftState: ev.draftState });
          }
        };
        c1.on('room:phaseChanged', onPhase);
      });

      c1.emit('room:startMatch');
      const { draftState } = await inDraftPromise;
      expect(draftState?.cards).toHaveLength(9);
      expect(draftState?.cards[4].kind).toBe('eraser');

      // Wave 1: c1 claims card index 1 (gadget), c2 claims card index 4 (Eraser) -> c1 tries same card 4 fails!
      const claim1 = await new Promise<{ ok: boolean }>((res) => c1.emit('draft:claimCard', 1, res));
      expect(claim1.ok).toBe(true);
      const conflictClaim = await new Promise<{ ok: boolean }>((res) => c2.emit('draft:claimCard', 1, res));
      expect(conflictClaim.ok).toBe(false);

      // c2 claims center Eraser (index 4), then wait for building phase after picking remaining waves
      const inBuildPromise = new Promise<RoomFullState['draftState']>((resolve) => {
        const onPhase = (ev: { phase: string; draftState: RoomFullState['draftState'] }) => {
          if (ev.phase === 'building') {
            c1.off('room:phaseChanged', onPhase);
            resolve(ev.draftState);
          }
        };
        c1.on('room:phaseChanged', onPhase);
      });

      const claim2 = await new Promise<{ ok: boolean }>((res) => c2.emit('draft:claimCard', 4, res));
      expect(claim2.ok).toBe(true);

      // Exhaust remaining cards in wave picks by listening to draft:updated
      const pickedIndices = new Set([1, 4]);
      const pickNextFor = (sock: Socket<ServerToClientEvents, ClientToServerEvents>) => {
        for (let idx = 0; idx < 9; idx++) {
          if (!pickedIndices.has(idx)) {
            pickedIndices.add(idx);
            sock.emit('draft:claimCard', idx, () => {});
            break;
          }
        }
      };
      c1.on('draft:updated', () => {
        pickNextFor(c1);
        pickNextFor(c2);
      });
      pickNextFor(c1);
      pickNextFor(c2);

      await inBuildPromise;

      // DraftHost places their drafted gadget (card index 1), DraftP2 erases it with their Eraser (card index 4)!
      const hostGadgetId = draftState!.cards[1].itemId as RoomFullState['gadgets'][number]['gadgetId'];
      const placeGad = await new Promise<{ ok: boolean; gadget?: { id: string } }>((res) => {
        c1.emit(
          'build:placeGadget',
          { gadgetId: hostGadgetId, position: { x: 2, y: 12.2, z: 54 }, rotationY: 0 },
          res
        );
      });
      expect(placeGad.ok).toBe(true);

      const eraseRes = await new Promise<{ ok: boolean; targetKind?: string }>((res) => {
        c2.emit('build:eraseItem', { targetKind: 'gadget', targetId: placeGad.gadget!.id }, res);
      });
      expect(eraseRes.ok).toBe(true);
      expect(eraseRes.targetKind).toBe('gadget');
    } finally {
      c1.disconnect();
      c2.disconnect();
    }
  });
});
