import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { Server, Socket } from 'socket.io';
import {
  ClientToServerEvents,
  ServerToClientEvents,
  TrackDefinition,
  validateTrackDefinition,
} from '@rouzrun/shared';
import { loadConfig } from './config.js';
import { GameDatabase } from './db/database.js';
import { GameRoom } from './rooms/GameRoom.js';
import { RoomManager } from './rooms/RoomManager.js';

export function createRouzRunServer(options?: {
  port?: number;
  host?: string;
  dataDir?: string;
  adminToken?: string;
  serveClient?: boolean;
}) {
  const cfg = loadConfig();
  const dataDir = options?.dataDir ?? cfg.dataDir;
  const adminToken = options?.adminToken ?? cfg.adminToken;

  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: cfg.corsOrigin }));
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const socketPath =
    cfg.basePath === '/' ? '/socket.io' : `${cfg.basePath}/socket.io`;

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: { origin: cfg.corsOrigin },
    path: socketPath,
    pingInterval: 10000,
    pingTimeout: 10000,
  });

  const db = new GameDatabase(dataDir);
  const roomManager = new RoomManager(io, db);

  // Track which room & playerId each socket belongs to
  const socketMembership = new Map<string, { room: GameRoom; playerId: string }>();

  // API Router mounted at basePath
  const api = express.Router();

  const healthPayload = () => {
    const stats = roomManager.getStats();
    return {
      ok: true,
      service: 'minirun',
      uptimeSec: Math.round(process.uptime()),
      rooms: stats.roomCount,
      onlinePlayers: stats.onlinePlayers,
    };
  };

  api.get('/health', (_req, res) => {
    res.json(healthPayload());
  });

  api.get('/api/health', (_req, res) => {
    res.json(healthPayload());
  });

  api.get('/api/rooms', (_req, res) => {
    res.json(roomManager.listPublicRooms());
  });

  api.get('/api/leaderboard', (_req, res) => {
    res.json(db.getTopLeaderboard(25));
  });

  api.get('/api/profile/:playerId', (req, res) => {
    const profile = db.getOrCreateProfile(
      req.params.playerId,
      typeof req.query.name === 'string' ? req.query.name : undefined
    );
    res.json(profile);
  });

  api.post('/api/profile/:playerId', (req, res) => {
    const existing = db.getOrCreateProfile(req.params.playerId);
    const updated = {
      ...existing,
      name: typeof req.body?.name === 'string' ? req.body.name.slice(0, 18) : existing.name,
      customization: req.body?.customization ?? existing.customization,
      activeTitle: typeof req.body?.activeTitle === 'string' ? req.body.activeTitle : existing.activeTitle,
    };
    db.saveProfile(updated);
    res.json(updated);
  });

  api.get('/api/maps', (_req, res) => {
    res.json(db.listCustomMaps());
  });

  api.post('/api/maps', (req, res) => {
    const track = req.body?.track as TrackDefinition | undefined;
    const author = typeof req.body?.author === 'string' ? req.body.author.slice(0, 20) : 'Builder';
    if (!track) {
      res.status(400).json({ ok: false, error: 'Missing track payload.' });
      return;
    }
    const check = validateTrackDefinition(track);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.reason });
      return;
    }
    db.saveCustomMap(track, author);
    res.json({ ok: true, id: track.id });
  });

  // Protected Admin Endpoints
  const requireAdmin: express.RequestHandler = (req, res, next) => {
    const token = req.header('x-admin-token') || req.query.token;
    if (token !== adminToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };

  api.get('/api/admin/stats', requireAdmin, (_req, res) => {
    res.json({
      ...roomManager.getStats(),
      bans: db.listBans(),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      uptimeSec: Math.round(process.uptime()),
    });
  });

  api.post('/api/admin/ban', requireAdmin, (req, res) => {
    const identifier = String(req.body?.identifier || '').trim();
    const reason = String(req.body?.reason || 'Violation of room rules').slice(0, 120);
    if (!identifier) {
      res.status(400).json({ error: 'Missing identifier' });
      return;
    }
    db.banIdentifier(identifier, reason);
    res.json({ ok: true });
  });

  api.post('/api/admin/unban', requireAdmin, (req, res) => {
    const identifier = String(req.body?.identifier || '').trim();
    db.unbanIdentifier(identifier);
    res.json({ ok: true });
  });

  const mountBase = cfg.basePath === '/' ? '' : cfg.basePath;
  app.use(mountBase || '/', api);

  // Serve built client static files in production if available
  if (options?.serveClient !== false && fs.existsSync(cfg.clientDistDir)) {
    app.use(mountBase || '/', express.static(cfg.clientDistDir));
    app.get(`${mountBase || ''}/*`, (_req, res) => {
      res.sendFile(path.join(cfg.clientDistDir, 'index.html'));
    });
  }

  // Socket.IO connection handling
  io.on('connection', (socket: Socket<ClientToServerEvents, ServerToClientEvents>) => {
    const ip = socket.handshake.address;
    if (db.isBanned(ip)) {
      socket.emit('room:kicked', 'Your address is banned from this server.');
      socket.disconnect(true);
      return;
    }

    const leaveCurrentRoom = () => {
      const m = socketMembership.get(socket.id);
      if (!m) return;
      socket.leave(m.room.id);
      m.room.handleDisconnect(m.playerId);
      socketMembership.delete(socket.id);
    };

    const attachToRoom = (room: GameRoom, playerId: string) => {
      socketMembership.set(socket.id, { room, playerId });
      socket.join(room.id);
    };

    socket.on('room:create', (payload, cb) => {
      leaveCurrentRoom();
      const room = roomManager.createRoom({
        roomName: payload.roomName,
        password: payload.password,
        isPublic: payload.isPublic,
        settings: payload.settings,
        customTrack: payload.customTrack,
      });
      const res = room.addOrReconnectPlayer({
        socketId: socket.id,
        playerName: payload.playerName,
        customization: payload.customization,
      });
      if (!res.ok || !res.player) {
        cb({ ok: false, error: res.error ?? 'Failed to create room.' });
        return;
      }
      attachToRoom(room, res.player.id);
      cb({
        ok: true,
        playerId: res.player.id,
        sessionToken: res.player.sessionToken,
        room: room.getFullState(res.player.id),
      });
    });

    socket.on('room:join', (payload, cb) => {
      leaveCurrentRoom();
      const room = roomManager.findRoom(payload.codeOrId);
      if (!room) {
        cb({ ok: false, error: 'Room not found. Check your invite code!' });
        return;
      }
      if (room.password && room.password !== payload.password && !payload.sessionToken) {
        cb({ ok: false, error: 'Incorrect room password.' });
        return;
      }
      const res = room.addOrReconnectPlayer({
        socketId: socket.id,
        playerName: payload.playerName,
        customization: payload.customization,
        asSpectator: payload.asSpectator,
        sessionToken: payload.sessionToken,
      });
      if (!res.ok || !res.player) {
        cb({ ok: false, error: res.error ?? 'Unable to join room.' });
        return;
      }
      attachToRoom(room, res.player.id);
      cb({
        ok: true,
        playerId: res.player.id,
        sessionToken: res.player.sessionToken,
        room: room.getFullState(res.player.id),
      });
    });

    socket.on('room:quickMatch', (payload, cb) => {
      leaveCurrentRoom();
      const room = roomManager.findQuickMatchRoom(payload.playerName, payload.customization);
      const res = room.addOrReconnectPlayer({
        socketId: socket.id,
        playerName: payload.playerName,
        customization: payload.customization,
      });
      if (!res.ok || !res.player) {
        cb({ ok: false, error: res.error ?? 'Quick match failed.' });
        return;
      }
      attachToRoom(room, res.player.id);
      cb({
        ok: true,
        playerId: res.player.id,
        sessionToken: res.player.sessionToken,
        room: room.getFullState(res.player.id),
      });
    });

    socket.on('room:leave', () => {
      const m = socketMembership.get(socket.id);
      if (!m) return;
      socket.leave(m.room.id);
      m.room.removePlayer(m.playerId);
      socketMembership.delete(socket.id);
    });

    socket.on('room:list', (cb) => {
      cb(roomManager.listPublicRooms());
    });

    socket.on('room:updateSettings', (settings) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.updateSettings(m.playerId, settings);
    });

    socket.on('room:setCustomTrack', (track, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false, error: 'Not in a room.' });
      cb(m.room.setCustomTrack(m.playerId, track));
    });

    socket.on('room:voteMap', (mapId) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.voteMap(m.playerId, mapId);
    });

    socket.on('room:ready', (ready) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.setLobbyReady(m.playerId, ready);
    });

    socket.on('room:startMatch', (cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) {
        if (typeof cb === 'function') cb({ ok: false, error: 'Not in a room.' });
        return;
      }
      const res = m.room.startMatch(m.playerId);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('room:updateCustomization', (custom) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.updateCustomization(m.playerId, custom);
    });

    socket.on('room:kickPlayer', (targetId) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.kickPlayer(m.playerId, targetId);
    });

    socket.on('room:mutePlayer', (targetId) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.toggleMute(m.playerId, targetId);
    });

    socket.on('draft:claimCard', (cardIndex, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) {
        if (typeof cb === 'function') cb({ ok: false, reason: 'Not in a room.' });
        return;
      }
      const res = m.room.claimDraftCard(m.playerId, cardIndex);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('build:placeTrap', (payload, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false, reason: 'Not in a room.' });
      cb(m.room.placeTrap(m.playerId, payload));
    });

    socket.on('build:placeGadget', (payload, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false, reason: 'Not in a room.' });
      cb(m.room.placeGadget(m.playerId, payload));
    });

    socket.on('build:removeTrap', (trapId, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false, error: 'Not in a room.' });
      cb(m.room.removeTrap(m.playerId, trapId));
    });

    socket.on('build:removeGadget', (gadgetId, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false, error: 'Not in a room.' });
      cb(m.room.removeGadget(m.playerId, gadgetId));
    });

    socket.on('build:eraseItem', (payload, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false, reason: 'Not in a room.' });
      cb(m.room.eraseItem(m.playerId, payload));
    });

    socket.on('build:discardDraftItem', (uid, cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) {
        if (typeof cb === 'function') cb({ ok: false });
        return;
      }
      const res = m.room.discardDraftItem(m.playerId, uid);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('build:undo', (cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false });
      cb(m.room.undoBuild(m.playerId));
    });

    socket.on('build:redo', (cb) => {
      const m = socketMembership.get(socket.id);
      if (!m) return cb({ ok: false });
      cb(m.room.redoBuild(m.playerId));
    });

    socket.on('build:ready', (ready) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.setBuildReady(m.playerId, ready);
    });

    socket.on('race:input', (input) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.receiveInput(m.playerId, input);
    });

    socket.on('race:triggerTrap', (trapInstanceId) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.manualTriggerTrap(m.playerId, trapInstanceId);
    });

    socket.on('race:horn', () => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.triggerHorn(m.playerId);
    });

    socket.on('race:skipFall', () => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.skipFall(m.playerId);
    });

    socket.on('chat:send', (text) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.sendChat(m.playerId, text);
    });

    socket.on('chat:emoji', (emoji) => {
      const m = socketMembership.get(socket.id);
      if (m) m.room.sendEmoji(m.playerId, emoji);
    });

    socket.on('net:ping', (clientTs, cb) => {
      const m = socketMembership.get(socket.id);
      const now = Date.now();
      if (m) {
        // Rough RTT estimate from previous round trips or updated by client; keep server timestamp
        m.room.updatePing(m.playerId, Math.max(1, now - clientTs));
      }
      cb(clientTs, now);
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom();
    });
  });

  const start = async () => {
    const port = options?.port ?? cfg.port;
    const host = options?.host ?? cfg.host;
    await new Promise<void>((resolve) => {
      server.listen(port, host, () => {
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        console.log(`[RouzRun] Server listening on http://${host}:${actualPort}${mountBase || '/'}`);
        resolve();
      });
    });
    return { port, server, io, app, roomManager, db };
  };

  const stop = async () => {
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => io.close(() => resolve()));
    db.close();
  };

  return { start, stop, server, io, app, roomManager, db };
}

// Start server when run directly
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMain) {
  const srv = createRouzRunServer();
  srv.start().catch((err) => {
    console.error('Failed to start MiniRun server:', err);
    process.exit(1);
  });

  const shutdown = (sig: string) => {
    console.log(`[MiniRun] Received ${sig}, shutting down gracefully...`);
    srv
      .stop()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
