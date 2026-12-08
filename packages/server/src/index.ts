import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { Server, Socket } from 'socket.io';
import {
  ClientToServerEvents,
  CustomMapProject,
  EDITOR_MAX_JSON_BYTES,
  MapRecordCategory,
  MapRecordFilter,
  ServerToClientEvents,
  TrackDefinition,
  validateCustomMapProject,
  validateTrackDefinition,
} from '@rouzrun/shared';
import { EditorAccessController } from './auth/editorAuth.js';
import { AuthController, GoogleTokenIdentity } from './auth/googleAuth.js';
import { loadConfig } from './config.js';
import { sanitizeVehicleCustomization } from './utils/flagValidator.js';
import { GameDatabase } from './db/database.js';
import { GameRoom } from './rooms/GameRoom.js';
import { RoomManager } from './rooms/RoomManager.js';

export function createRouzRunServer(options?: {
  port?: number;
  host?: string;
  dataDir?: string;
  adminToken?: string;
  serveClient?: boolean;
  verifyGoogleTokenOverride?: (idToken: string) => Promise<GoogleTokenIdentity>;
}) {
  const cfg = loadConfig();
  const dataDir = options?.dataDir ?? cfg.dataDir;
  const adminToken = options?.adminToken ?? cfg.adminToken;

  const app = express();
  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: cfg.corsOrigin === '*' ? true : cfg.corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const socketPath =
    cfg.basePath === '/' ? '/socket.io' : `${cfg.basePath}/socket.io`;

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
    cors: {
      origin: cfg.corsOrigin === '*' ? true : cfg.corsOrigin,
      credentials: true,
    },
    path: socketPath,
    pingInterval: 10000,
    pingTimeout: 10000,
  });

  const db = new GameDatabase(dataDir);
  const roomManager = new RoomManager(io, db);
  const editorAuth = new EditorAccessController();
  const authCtrl = new AuthController({
    verifyIdTokenOverride: options?.verifyGoogleTokenOverride,
  });

  const resolveFontUrl = (): string | undefined => {
    const envUrl = (process.env.IRANSANS_FONT_URL ?? '').trim();
    if (envUrl) return envUrl;
    const localFontDir = path.resolve(dataDir, '..', 'fonts');
    if (fs.existsSync(localFontDir)) {
      const files = fs.readdirSync(localFontDir);
      const found = files.find((f) => /^iransans.*\.(woff2?|ttf)$/i.test(f));
      if (found) return `/assets/fonts/${encodeURIComponent(found)}`;
    }
    return undefined;
  };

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
      memoryMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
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

  api.get('/api/config', (_req, res) => {
    res.json({
      googleAuthEnabled: authCtrl.isGoogleEnabled(),
      googleClientId: authCtrl.isGoogleEnabled() ? authCtrl.getGoogleClientId() : '',
      iranSansFontUrl: resolveFontUrl() ?? null,
      mapEditorConfigured: editorAuth.isConfigured(),
    });
  });

  api.get('/assets/fonts/:filename', (req, res) => {
    const fname = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+\.(woff2?|ttf)$/.test(fname)) {
      res.status(400).end();
      return;
    }
    const fontPath = path.resolve(dataDir, '..', 'fonts', fname);
    if (!fs.existsSync(fontPath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(fontPath);
  });

  api.get('/api/auth/me', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    if (!session) {
      res.json({ authenticated: false, guest: true, account: null });
      return;
    }
    res.json({ authenticated: true, guest: false, account: session.account });
  });

  api.post('/api/auth/google', async (req, res) => {
    if (!authCtrl.checkRateLimit(req)) {
      res.status(429).json({ ok: false, error: 'Too many login attempts. Try again later.' });
      return;
    }
    const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    if (!credential) {
      res.status(400).json({ ok: false, error: 'Missing Google credential token.' });
      return;
    }
    try {
      const identity = await authCtrl.verifyGoogleCredential(credential);
      const account = db.upsertGoogleAccount(identity);
      const sessionId = db.createAuthSession(account.accountId);
      authCtrl.issueSessionCookie(req, res, sessionId);
      res.json({ ok: true, account });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Google token verification failed.',
      });
    }
  });

  api.post('/api/auth/logout', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    if (session) {
      db.deleteAuthSession(session.sessionId);
    }
    authCtrl.clearSessionCookie(res);
    res.json({ ok: true });
  });

  api.delete('/api/account', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    db.deleteAccountCascade(session.account.accountId);
    authCtrl.clearSessionCookie(res);
    res.json({ ok: true });
  });

  api.get('/api/rooms', (_req, res) => {
    res.json(roomManager.listPublicRooms());
  });

  api.get('/api/leaderboard', (_req, res) => {
    res.json(db.getVerifiedLeaderboard(25));
  });

  api.get('/api/records/summary', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    res.json(db.getMapRecordsSummary(session?.account.accountId));
  });

  api.get('/api/maps/:mapId/records', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    const mapId = String(req.params.mapId || 'sky_islands');
    const rawCat = String(req.query.category || 'official_time_trial');
    const category: MapRecordCategory = rawCat === 'casual' ? 'casual' : 'official_time_trial';
    const rawPeriod = String(req.query.period || 'all_time');
    const period: MapRecordFilter =
      rawPeriod === 'weekly' || rawPeriod === 'monthly' || rawPeriod === 'personal'
        ? rawPeriod
        : 'all_time';
    const mapVersion =
      typeof req.query.mapVersion === 'string' && Number(req.query.mapVersion) > 0
        ? Number(req.query.mapVersion)
        : undefined;
    const limit =
      typeof req.query.limit === 'string' && Number(req.query.limit) > 0
        ? Number(req.query.limit)
        : 25;
    res.json({
      mapId,
      category,
      period,
      authenticated: Boolean(session),
      records: db.getMapRecords({
        mapId,
        category,
        period,
        accountId: session?.account.accountId,
        mapVersion,
        limit,
      }),
    });
  });

  api.get('/api/profile/:playerId', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    const reqId = String(req.params.playerId);
    if (!session || session.account.accountId !== reqId) {
      res.json({
        playerId: reqId,
        name: typeof req.query.name === 'string' ? req.query.name.slice(0, 18) : 'Guest Racer',
        isGuest: true,
        coins: 0,
        xp: 0,
        level: 1,
        racesPlayed: 0,
        racesWon: 0,
        trapsLanded: 0,
        stuntsPerformed: 0,
        unlockedTitles: ['Guest'],
        activeTitle: 'Guest',
        achievements: [],
        dailyChallenges: [],
      });
      return;
    }
    const acc = session.account;
    res.json({
      playerId: acc.accountId,
      name: acc.displayName,
      isGuest: false,
      coins: acc.coins,
      xp: acc.xp,
      level: acc.level,
      racesPlayed: acc.racesPlayed,
      racesWon: acc.racesWon,
      trapsLanded: acc.trapsLanded,
      stuntsPerformed: acc.stuntsPerformed,
      unlockedTitles: acc.unlockedTitles,
      activeTitle: acc.activeTitle,
      achievements: acc.achievements,
      dailyChallenges: acc.dailyChallenges,
      customization: acc.customization,
    });
  });

  api.post('/api/profile/:playerId', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    const reqId = String(req.params.playerId);
    if (!session || session.account.accountId !== reqId) {
      res.status(401).json({
        ok: false,
        error: 'Sign in with Google to save a persistent profile. Guest data is session-only.',
      });
      return;
    }
    const updated = db.updateAccountProfile(session.account.accountId, {
      displayName: typeof req.body?.name === 'string' ? req.body.name.slice(0, 18) : undefined,
      locale: req.body?.locale === 'fa' ? 'fa' : req.body?.locale === 'en' ? 'en' : undefined,
      activeTitle: typeof req.body?.activeTitle === 'string' ? req.body.activeTitle : undefined,
      customization: req.body?.customization
        ? sanitizeVehicleCustomization(req.body.customization, session.account.customization)
        : undefined,
    });
    res.json(updated);
  });

  // Protected Map Editor Access & Custom Maps
  api.get('/api/editor/status', (req, res) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    const configured = editorAuth.isConfigured();
    const unlocked = editorAuth.isRequestAuthorized(req, session?.account.email);
    res.json({ configured, unlocked });
  });

  api.post('/api/editor/unlock', (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const result = editorAuth.handleAttemptUnlock(req, res, code);
    res.status(result.status).json(result);
  });

  api.post('/api/editor/lock', (_req, res) => {
    editorAuth.clearUnlockCookie(res);
    res.json({ ok: true });
  });

  const requireEditorAuth: express.RequestHandler = (req, res, next) => {
    const session = authCtrl.getAuthenticatedFromCookieHeader(req.headers.cookie, db);
    if (!editorAuth.isConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Map Editor access code is not configured on the server.',
      });
      return;
    }
    if (!editorAuth.isRequestAuthorized(req, session?.account.email)) {
      res.status(401).json({
        ok: false,
        error: 'Map Editor is locked. Enter the access code first.',
      });
      return;
    }
    next();
  };

  api.get('/api/maps', (_req, res) => {
    res.json(db.listCustomMaps());
  });

  api.get('/api/maps/:id', (req, res) => {
    const m = db.getCustomMap(String(req.params.id));
    if (!m) {
      res.status(404).json({ ok: false, error: 'Custom map not found.' });
      return;
    }
    res.json(m);
  });

  const upsertCustomMap = (req: express.Request, res: express.Response, forceId?: string) => {
    const bodySize = Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8');
    if (bodySize > EDITOR_MAX_JSON_BYTES * 2) {
      res.status(413).json({ ok: false, error: 'Map payload exceeds maximum allowed size.' });
      return;
    }
    const rawProject = req.body?.project as CustomMapProject | undefined;
    let track = req.body?.track as TrackDefinition | undefined;
    const author =
      typeof req.body?.author === 'string' ? req.body.author.trim().slice(0, 20) || 'Builder' : 'Builder';
    const ownerId = 'editor';

    if (rawProject) {
      if (forceId) rawProject.id = forceId;
      const projCheck = validateCustomMapProject(rawProject);
      if (!projCheck.valid || !projCheck.compiledTrack) {
        res.status(400).json({ ok: false, error: projCheck.reason ?? 'Invalid custom map project.' });
        return;
      }
      track = projCheck.compiledTrack;
    }

    if (!track) {
      res.status(400).json({ ok: false, error: 'Missing track payload.' });
      return;
    }
    if (forceId) track.id = forceId;

    const existing = db.getCustomMap(track.id);
    if (!existing && db.countCustomMapsByOwner(ownerId) >= 20) {
      res.status(400).json({ ok: false, error: 'Custom map quota (20) reached.' });
      return;
    }

    const check = validateTrackDefinition(track);
    if (!check.valid) {
      res.status(400).json({ ok: false, error: check.reason });
      return;
    }
    const saved = db.saveCustomMap(track, author, ownerId, rawProject);
    res.json({ ok: true, id: saved.id, version: saved.version, track });
  };

  api.post('/api/maps', requireEditorAuth, (req, res) => upsertCustomMap(req, res));
  api.put('/api/maps/:id', requireEditorAuth, (req, res) =>
    upsertCustomMap(req, res, String(req.params.id))
  );
  api.delete('/api/maps/:id', requireEditorAuth, (req, res) => {
    const deleted = db.deleteCustomMap(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Map not found.' });
      return;
    }
    res.json({ ok: true });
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

    const getSocketAccountId = (): string | undefined => {
      const session = authCtrl.getAuthenticatedFromCookieHeader(socket.handshake.headers.cookie, db);
      return session?.account.accountId;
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
        accountId: getSocketAccountId(),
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
        accountId: getSocketAccountId(),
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
        accountId: getSocketAccountId(),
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

    socket.on('room:updateName', (name) => {
      const m = socketMembership.get(socket.id);
      if (m && typeof name === 'string') m.room.updatePlayerName(m.playerId, name);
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
    let actualPort = port;
    await new Promise<void>((resolve) => {
      server.listen(port, host, () => {
        const addr = server.address();
        actualPort = typeof addr === 'object' && addr ? addr.port : port;
        console.log(`[RouzRun] Server listening on http://${host}:${actualPort}${mountBase || '/'}`);
        resolve();
      });
    });
    return { port: actualPort, server, io, app, roomManager, db };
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
