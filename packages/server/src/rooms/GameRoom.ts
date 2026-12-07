import crypto from 'node:crypto';
import {
  ALL_POWERUP_IDS,
  ChatMessage,
  CrashHighlight,
  FIXED_DT,
  GamePhase,
  InputFrame,
  PlaceTrapPayload,
  PlaceTrapResponse,
  PlayerInfo,
  PowerUpBoxState,
  RoomFullState,
  RoomSettings,
  RoomSummary,
  TRAP_REGISTRY,
  TemporaryOilPatch,
  TrackDefinition,
  TrapDynamicState,
  TrapInstance,
  VehicleCustomization,
  VehicleNetState,
  VehicleSimContext,
  WorldSnapshot,
  activateVehiclePowerUp,
  computeMatchResults,
  computeRoundResults,
  createDefaultCustomization,
  createInitialVehicleContext,
  createPresetSettings,
  createTrapRuntimeState,
  getMapById,
  resolveVehicleCollisions,
  selectAdaptiveRemovals,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
  triggerTrapManually,
  validateTrackDefinition,
  validateTrapPlacement,
} from '@rouzrun/shared';
import { Server } from 'socket.io';
import { computeBotInput } from '../ai/botDriver.js';
import { GameDatabase } from '../db/database.js';

const AVATAR_COLORS = [
  '#ff5252',
  '#448aff',
  '#00e676',
  '#ffab00',
  '#e040fb',
  '#00e5ff',
  '#ff6e40',
  '#69f0ae',
  '#ffd740',
  '#536dfe',
  '#ff4081',
  '#26a69a',
  '#8bc34a',
  '#ab47bc',
  '#29b6f6',
  '#ffa726',
];

const BLOCKED_WORDS = ['badword1', 'badword2']; // placeholder extensible filter

interface InternalPlayer extends PlayerInfo {
  socketId: string | null;
  sessionToken: string;
  muted: boolean;
  lastChatAt: number;
  disconnectTimer?: ReturnType<typeof setTimeout>;
  latestInput: InputFrame;
  undoStack: TrapInstance[];
  redoStack: TrapInstance[];
}

export class GameRoom {
  readonly id: string;
  readonly code: string;
  name: string;
  password?: string;
  hostId = '';
  phase: GamePhase = 'lobby';
  round = 0;
  phaseTimeLeftSec = 0;
  settings: RoomSettings;
  track: TrackDefinition;

  private io: Server | null;
  private db: GameDatabase | null;
  private onEmptyCallback?: (roomId: string) => void;

  private players = new Map<string, InternalPlayer>();
  private traps: TrapInstance[] = [];
  private trapStates = new Map<string, TrapDynamicState>();
  private powerUpBoxes: PowerUpBoxState[] = [];
  private tempOils: TemporaryOilPatch[] = [];
  private vehicles = new Map<string, VehicleSimContext>();
  private chat: ChatMessage[] = [];

  private phaseInterval: ReturnType<typeof setInterval> | null = null;
  private simInterval: ReturnType<typeof setInterval> | null = null;
  private countdownLastSent = -1;
  private raceElapsedMs = 0;
  private postFinishActive = false;
  private postFinishTimeLeftSec = 0;
  private snapshotTickCounter = 0;
  private botSeq = 0;

  // Per-round scoring tracking
  private trapHitsByOwner = new Map<string, Map<string, number>>();
  private antiFarmCooldown = new Map<string, number>(); // `${ownerId}:${victimId}` -> timestamp
  private hitCountsByTrapId: Record<string, number> = {};
  private roundHighlights: CrashHighlight[] = [];
  private matchStats = new Map<
    string,
    { crashes: number; falls: number; stunts: number; trapHitsDealt: number; bestFinishTimeMs: number }
  >();

  constructor(params: {
    id: string;
    code: string;
    name: string;
    password?: string;
    isPublic: boolean;
    settings?: Partial<RoomSettings>;
    customTrack?: TrackDefinition;
    io: Server | null;
    db: GameDatabase | null;
    onEmpty?: (roomId: string) => void;
  }) {
    this.id = params.id;
    this.code = params.code;
    this.name = params.name.slice(0, 32) || 'RouzRun Party';
    this.password = params.password;
    this.io = params.io;
    this.db = params.db;
    this.onEmptyCallback = params.onEmpty;

    const base = createPresetSettings(params.settings?.preset ?? 'casual', params.settings?.mapId ?? 'sky_islands');
    this.settings = {
      ...base,
      ...params.settings,
      isPublic: params.isPublic,
    };
    this.track = params.customTrack ?? getMapById(this.settings.mapId);
    this.initPowerUpBoxes();
  }

  private initPowerUpBoxes(): void {
    this.powerUpBoxes = this.track.powerUpSpawns.map((pos, idx) => ({
      id: `pbox_${idx}`,
      position: { ...pos },
      active: true,
      respawnTimer: 0,
    }));
  }

  get playerCount(): number {
    return Array.from(this.players.values()).filter((p) => !p.isBot).length;
  }

  get totalParticipants(): number {
    return this.players.size;
  }

  getSummary(): RoomSummary {
    const host = this.players.get(this.hostId);
    return {
      id: this.id,
      code: this.code,
      name: this.name,
      hostName: host?.name ?? 'Host',
      mapId: this.track.id,
      gameMode: this.settings.gameMode,
      phase: this.phase,
      playerCount: this.playerCount,
      maxPlayers: this.settings.maxPlayers,
      hasPassword: Boolean(this.password),
      round: this.round,
      totalRounds: this.settings.rounds,
    };
  }

  getFullState(forPlayerId?: string): RoomFullState {
    const viewer = forPlayerId ? this.players.get(forPlayerId) : undefined;
    return {
      roomId: this.id,
      code: this.code,
      name: this.name,
      hostId: this.hostId,
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.rounds,
      phaseTimeLeftSec: Math.ceil(this.phaseTimeLeftSec),
      settings: this.settings,
      track: this.track,
      players: this.getPublicPlayerList(),
      traps: this.traps,
      undoStackCount: viewer?.undoStack.length ?? 0,
      redoStackCount: viewer?.redoStack.length ?? 0,
      chat: this.chat.slice(-40),
    };
  }

  private getPublicPlayerList(): PlayerInfo[] {
    return Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      avatarColor: p.avatarColor,
      isBot: p.isBot,
      isHost: p.isHost,
      isSpectator: p.isSpectator,
      ready: p.ready,
      pingMs: p.pingMs,
      connected: p.connected,
      customization: p.customization,
      totalScore: p.totalScore,
      finishesCount: p.finishesCount,
      totalFinishTimeMs: p.totalFinishTimeMs,
      roundCredits: p.roundCredits,
      mapVote: p.mapVote,
    }));
  }

  private emitToRoom(event: string, ...args: unknown[]): void {
    this.io?.to(this.id).emit(event, ...args);
  }

  addOrReconnectPlayer(params: {
    socketId: string | null;
    playerName: string;
    customization: VehicleCustomization;
    asSpectator?: boolean;
    sessionToken?: string;
  }): { ok: boolean; error?: string; player?: InternalPlayer } {
    // Check reconnection first
    if (params.sessionToken) {
      for (const existing of this.players.values()) {
        if (existing.sessionToken === params.sessionToken) {
          if (existing.disconnectTimer) {
            clearTimeout(existing.disconnectTimer);
            existing.disconnectTimer = undefined;
          }
          existing.socketId = params.socketId;
          existing.connected = true;
          this.emitToRoom('room:state', this.getFullState());
          return { ok: true, player: existing };
        }
      }
    }

    const humanCount = this.playerCount;
    if (!params.asSpectator && humanCount >= this.settings.maxPlayers) {
      return { ok: false, error: 'Room is full.' };
    }
    if (params.asSpectator && !this.settings.allowSpectators) {
      return { ok: false, error: 'Spectators are disabled in this room.' };
    }

    const playerId = crypto.randomUUID().slice(0, 12);
    const sessionToken = crypto.randomUUID();
    const isFirst = this.playerCount === 0;
    const idx = this.players.size;
    const isSpectator = Boolean(params.asSpectator) || (this.phase !== 'lobby' && this.phase !== 'building');

    const player: InternalPlayer = {
      id: playerId,
      name: (params.playerName || 'Racer').trim().slice(0, 18) || 'Racer',
      avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length],
      isBot: false,
      isHost: isFirst,
      isSpectator,
      ready: false,
      pingMs: 0,
      connected: true,
      customization: params.customization ?? createDefaultCustomization(idx),
      totalScore: 0,
      finishesCount: 0,
      totalFinishTimeMs: 0,
      roundCredits: this.settings.trapBudget,
      socketId: params.socketId,
      sessionToken,
      muted: false,
      lastChatAt: 0,
      latestInput: {
        seq: 0,
        throttle: 0,
        steer: 0,
        handbrake: false,
        nitro: false,
        jump: false,
        usePowerUp: false,
        reset: false,
      },
      undoStack: [],
      redoStack: [],
    };

    if (isFirst) {
      this.hostId = player.id;
    }

    this.players.set(player.id, player);
    this.matchStats.set(player.id, {
      crashes: 0,
      falls: 0,
      stunts: 0,
      trapHitsDealt: 0,
      bestFinishTimeMs: 0,
    });

    this.emitToRoom('room:playerJoined', {
      ...player,
      socketId: undefined,
      sessionToken: undefined,
    });
    this.addSystemChat(`${player.name} joined the party!`);

    return { ok: true, player };
  }

  handleDisconnect(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = false;
    p.socketId = null;

    if (this.phase === 'lobby') {
      this.removePlayer(playerId);
      return;
    }

    // 90s grace window to reconnect during an active match
    this.emitToRoom('room:state', this.getFullState());
    p.disconnectTimer = setTimeout(() => {
      this.removePlayer(playerId);
    }, 90_000);
  }

  removePlayer(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (p.disconnectTimer) clearTimeout(p.disconnectTimer);

    const wasHost = p.isHost;
    this.players.delete(playerId);
    this.vehicles.delete(playerId);
    this.emitToRoom('room:playerLeft', playerId);
    this.addSystemChat(`${p.name} left the room.`);

    // Migrate host if needed
    if (wasHost) {
      const nextHost = Array.from(this.players.values()).find((x) => !x.isBot && x.connected)
        ?? Array.from(this.players.values()).find((x) => !x.isBot);
      if (nextHost) {
        nextHost.isHost = true;
        this.hostId = nextHost.id;
        this.addSystemChat(`${nextHost.name} is now the room host.`);
      }
    }

    if (this.playerCount === 0) {
      this.destroy();
      this.onEmptyCallback?.(this.id);
    } else {
      this.emitToRoom('room:state', this.getFullState());
    }
  }

  getPlayerBySocket(socketId: string): InternalPlayer | undefined {
    for (const p of this.players.values()) {
      if (p.socketId === socketId) return p;
    }
    return undefined;
  }

  getPlayerById(playerId: string): InternalPlayer | undefined {
    return this.players.get(playerId);
  }

  updatePing(playerId: string, pingMs: number): void {
    const p = this.players.get(playerId);
    if (p) p.pingMs = Math.max(0, Math.min(999, Math.round(pingMs)));
  }

  updateSettings(actorId: string, patch: Partial<RoomSettings>): void {
    if (actorId !== this.hostId || this.phase !== 'lobby') return;

    if (patch.preset && patch.preset !== this.settings.preset) {
      const presetCfg = createPresetSettings(patch.preset, patch.mapId ?? this.settings.mapId);
      this.settings = { ...presetCfg, ...patch, isPublic: this.settings.isPublic };
    } else {
      this.settings = { ...this.settings, ...patch };
    }

    this.settings.maxPlayers = Math.max(2, Math.min(16, this.settings.maxPlayers));
    this.settings.rounds = Math.max(1, Math.min(12, this.settings.rounds));
    this.settings.buildDurationSec = Math.max(10, Math.min(90, this.settings.buildDurationSec));
    this.settings.raceDurationSec = Math.max(45, Math.min(300, this.settings.raceDurationSec));
    this.settings.trapBudget = Math.max(20, Math.min(500, this.settings.trapBudget));
    this.settings.aiOpponents = Math.max(0, Math.min(6, this.settings.aiOpponents));

    if (patch.mapId) {
      this.track = getMapById(patch.mapId);
      this.initPowerUpBoxes();
    }
    this.emitToRoom('room:state', this.getFullState());
  }

  setCustomTrack(actorId: string, track: TrackDefinition): { ok: boolean; error?: string } {
    if (actorId !== this.hostId || this.phase !== 'lobby') {
      return { ok: false, error: 'Only host can change track in lobby.' };
    }
    const check = validateTrackDefinition(track);
    if (!check.valid) return { ok: false, error: check.reason };
    this.track = track;
    this.settings.mapId = track.id;
    this.initPowerUpBoxes();
    this.emitToRoom('room:state', this.getFullState());
    return { ok: true };
  }

  voteMap(playerId: string, mapId: string): void {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'lobby') return;
    p.mapVote = mapId;
    this.emitToRoom('room:state', this.getFullState());
  }

  setLobbyReady(playerId: string, ready: boolean): void {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'lobby') return;
    p.ready = ready;
    this.emitToRoom('room:state', this.getFullState());
  }

  updateCustomization(playerId: string, custom: VehicleCustomization): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.customization = custom;
    this.emitToRoom('room:state', this.getFullState());
  }

  kickPlayer(actorId: string, targetId: string): void {
    if (actorId !== this.hostId || actorId === targetId) return;
    const target = this.players.get(targetId);
    if (!target) return;
    if (target.socketId && this.io) {
      this.io.to(target.socketId).emit('room:kicked', 'You were removed by the room host.');
      this.io.sockets.sockets.get(target.socketId)?.leave(this.id);
    }
    this.removePlayer(targetId);
  }

  toggleMute(actorId: string, targetId: string): void {
    if (actorId !== this.hostId) return;
    const target = this.players.get(targetId);
    if (target) {
      target.muted = !target.muted;
      this.addSystemChat(`${target.name} has been ${target.muted ? 'muted' : 'unmuted'}.`);
    }
  }

  sendChat(playerId: string, rawText: string): void {
    const p = this.players.get(playerId);
    if (!p || p.muted) return;
    const now = Date.now();
    if (now - p.lastChatAt < 700) return; // rate limit
    p.lastChatAt = now;

    let clean = rawText.trim().slice(0, 140);
    if (!clean) return;
    for (const w of BLOCKED_WORDS) {
      clean = clean.replace(new RegExp(w, 'gi'), '***');
    }

    const msg: ChatMessage = {
      id: crypto.randomUUID().slice(0, 8),
      playerId: p.id,
      playerName: p.name,
      avatarColor: p.avatarColor,
      text: clean,
      timestamp: now,
    };
    this.chat.push(msg);
    if (this.chat.length > 60) this.chat.shift();
    this.emitToRoom('chat:message', msg);
  }

  sendEmoji(playerId: string, emoji: string): void {
    const p = this.players.get(playerId);
    if (!p || p.muted) return;
    this.emitToRoom('chat:emoji', {
      playerId: p.id,
      playerName: p.name,
      emoji: emoji.slice(0, 8),
    });
  }

  private addSystemChat(text: string): void {
    const msg: ChatMessage = {
      id: crypto.randomUUID().slice(0, 8),
      playerId: 'system',
      playerName: 'RouzRun',
      avatarColor: '#ffca28',
      text,
      timestamp: Date.now(),
      isSystem: true,
    };
    this.chat.push(msg);
    if (this.chat.length > 60) this.chat.shift();
    this.emitToRoom('chat:message', msg);
  }

  // ==================== MATCH LIFECYCLE ====================

  startMatch(actorId: string): { ok: boolean; error?: string } {
    if (actorId !== this.hostId) {
      return { ok: false, error: 'Only the room host can start the match.' };
    }
    if (this.phase !== 'lobby') {
      return { ok: false, error: 'Match already in progress.' };
    }

    // Apply winning map vote if any
    const voteCounts = new Map<string, number>();
    for (const p of this.players.values()) {
      if (p.mapVote) voteCounts.set(p.mapVote, (voteCounts.get(p.mapVote) ?? 0) + 1);
    }
    if (voteCounts.size > 0) {
      let topMap = this.settings.mapId;
      let topVotes = 0;
      for (const [m, c] of voteCounts.entries()) {
        if (c > topVotes) {
          topVotes = c;
          topMap = m;
        }
      }
      this.settings.mapId = topMap;
      this.track = getMapById(topMap);
      this.initPowerUpBoxes();
    }

    // Spawn AI bots only if host configured > 0
    this.clearBots();
    for (let i = 0; i < this.settings.aiOpponents; i++) {
      const botId = `bot_${i + 1}`;
      const bot: InternalPlayer = {
        id: botId,
        name: `[BOT] Turbo-${i + 1}`,
        avatarColor: AVATAR_COLORS[(this.players.size + i) % AVATAR_COLORS.length],
        isBot: true,
        isHost: false,
        isSpectator: false,
        ready: true,
        pingMs: 0,
        connected: true,
        customization: createDefaultCustomization(i + 3),
        totalScore: 0,
        finishesCount: 0,
        totalFinishTimeMs: 0,
        roundCredits: this.settings.trapBudget,
        socketId: null,
        sessionToken: botId,
        muted: false,
        lastChatAt: 0,
        latestInput: {
          seq: 0,
          throttle: 0,
          steer: 0,
          handbrake: false,
          nitro: false,
          jump: false,
          usePowerUp: false,
          reset: false,
        },
        undoStack: [],
        redoStack: [],
      };
      this.players.set(botId, bot);
      this.matchStats.set(botId, {
        crashes: 0,
        falls: 0,
        stunts: 0,
        trapHitsDealt: 0,
        bestFinishTimeMs: 0,
      });
    }

    // Reset scores & traps for new match
    this.traps = [];
    this.trapStates.clear();
    this.round = 1;
    for (const p of this.players.values()) {
      p.totalScore = 0;
      p.finishesCount = 0;
      p.totalFinishTimeMs = 0;
      p.ready = false;
      p.roundCredits = this.settings.trapBudget;
      p.undoStack = [];
      p.redoStack = [];
    }

    this.beginRound();
    return { ok: true };
  }

  private clearBots(): void {
    for (const [id, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(id);
    }
  }

  private beginRound(): void {
    this.clearTimers();

    if (!this.settings.trapPersistence) {
      this.traps = [];
      this.trapStates.clear();
    }

    for (const p of this.players.values()) {
      p.roundCredits = this.settings.trapBudget;
      p.ready = p.isBot || p.isSpectator;
      p.undoStack = [];
      p.redoStack = [];
    }

    this.trapHitsByOwner.clear();
    this.antiFarmCooldown.clear();
    this.hitCountsByTrapId = {};
    this.roundHighlights = [];
    this.tempOils = [];
    this.initPowerUpBoxes();

    // Classic Race and Time Trial skip trap building
    if (this.settings.gameMode === 'classic_race' || this.settings.gameMode === 'time_trial') {
      this.beginCountdown();
      return;
    }

    this.phase = 'building';
    this.phaseTimeLeftSec = this.settings.buildDurationSec;
    this.emitPhaseChanged();

    this.phaseInterval = setInterval(() => {
      this.phaseTimeLeftSec -= 0.25;
      if (this.phaseTimeLeftSec <= 0) {
        this.beginCountdown();
      }
    }, 250);
  }

  // ==================== TRAP BUILDING ====================

  placeTrap(playerId: string, payload: PlaceTrapPayload): PlaceTrapResponse {
    if (this.phase !== 'building') {
      return { ok: false, reason: 'Trap building is only allowed during the building phase.' };
    }
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) {
      return { ok: false, reason: 'Spectators cannot place traps.' };
    }

    const res = validateTrapPlacement({
      trapId: payload.trapId,
      position: payload.position,
      rotationY: payload.rotationY,
      track: this.track,
      existingTraps: this.traps,
      settings: this.settings,
      playerCredits: p.roundCredits,
    });

    if (!res.valid || !res.segment) {
      return { ok: false, reason: res.reason, code: res.code };
    }

    const def = TRAP_REGISTRY[payload.trapId];
    if (!this.settings.unlimitedBudget) {
      p.roundCredits -= def.cost;
    }

    const trap: TrapInstance = {
      id: `trap_${crypto.randomUUID().slice(0, 8)}`,
      trapId: payload.trapId,
      ownerId: p.id,
      ownerName: p.name,
      ownerColor: p.avatarColor,
      roundPlaced: this.round,
      segmentId: res.segment.id,
      position: {
        x: payload.position.x,
        y: payload.position.y,
        z: payload.position.z,
      },
      rotationY: payload.rotationY,
      trackProgress: res.trackProgress ?? 0.5,
      sectionIndex: res.sectionIndex ?? 0,
      phaseOffset: Math.random() * 3.14,
    };

    this.traps.push(trap);
    this.trapStates.set(trap.id, createTrapRuntimeState(trap));
    p.undoStack.push(trap);
    p.redoStack = [];

    this.emitToRoom('build:trapAdded', trap);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    return { ok: true, trap, remainingCredits: p.roundCredits };
  }

  removeTrap(playerId: string, trapInstanceId: string): { ok: boolean; error?: string; remainingCredits?: number } {
    if (this.phase !== 'building') {
      return { ok: false, error: 'Can only remove traps during building phase.' };
    }
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Player not found.' };

    const idx = this.traps.findIndex((t) => t.id === trapInstanceId);
    if (idx === -1) return { ok: false, error: 'Trap not found.' };

    const trap = this.traps[idx];
    if (trap.ownerId !== playerId || trap.roundPlaced !== this.round) {
      return { ok: false, error: 'You can only remove traps you placed this round.' };
    }

    this.traps.splice(idx, 1);
    this.trapStates.delete(trapInstanceId);
    const def = TRAP_REGISTRY[trap.trapId];
    if (def && !this.settings.unlimitedBudget) {
      p.roundCredits = Math.min(this.settings.trapBudget, p.roundCredits + def.cost);
    }

    this.emitToRoom('build:trapRemoved', trapInstanceId);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    return { ok: true, remainingCredits: p.roundCredits };
  }

  undoBuild(playerId: string): { ok: boolean; remainingCredits?: number } {
    if (this.phase !== 'building') return { ok: false };
    const p = this.players.get(playerId);
    if (!p || p.undoStack.length === 0) return { ok: false, remainingCredits: p?.roundCredits };

    const last = p.undoStack.pop()!;
    const idx = this.traps.findIndex((t) => t.id === last.id);
    if (idx !== -1) {
      this.traps.splice(idx, 1);
      this.trapStates.delete(last.id);
      p.redoStack.push(last);
      const def = TRAP_REGISTRY[last.trapId];
      if (def && !this.settings.unlimitedBudget) {
        p.roundCredits = Math.min(this.settings.trapBudget, p.roundCredits + def.cost);
      }
      this.emitToRoom('build:trapRemoved', last.id);
      this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    }
    return { ok: true, remainingCredits: p.roundCredits };
  }

  redoBuild(playerId: string): { ok: boolean; remainingCredits?: number } {
    if (this.phase !== 'building') return { ok: false };
    const p = this.players.get(playerId);
    if (!p || p.redoStack.length === 0) return { ok: false, remainingCredits: p?.roundCredits };

    const trap = p.redoStack.pop()!;
    const check = validateTrapPlacement({
      trapId: trap.trapId,
      position: trap.position,
      rotationY: trap.rotationY,
      track: this.track,
      existingTraps: this.traps,
      settings: this.settings,
      playerCredits: p.roundCredits,
    });
    if (!check.valid) return { ok: false, remainingCredits: p.roundCredits };

    const def = TRAP_REGISTRY[trap.trapId];
    if (def && !this.settings.unlimitedBudget) p.roundCredits -= def.cost;
    this.traps.push(trap);
    this.trapStates.set(trap.id, createTrapRuntimeState(trap));
    p.undoStack.push(trap);
    this.emitToRoom('build:trapAdded', trap);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    return { ok: true, remainingCredits: p.roundCredits };
  }

  setBuildReady(playerId: string, ready: boolean): void {
    if (this.phase !== 'building') return;
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) return;
    p.ready = ready;
    this.emitToRoom('room:state', this.getFullState());

    const activeRacers = Array.from(this.players.values()).filter(
      (x) => !x.isSpectator && !x.isBot && x.connected
    );
    if (activeRacers.length > 0 && activeRacers.every((x) => x.ready)) {
      this.beginCountdown();
    }
  }

  // ==================== COUNTDOWN & RACING ====================

  private beginCountdown(): void {
    this.clearTimers();
    this.phase = 'countdown';
    this.phaseTimeLeftSec = 3.5;
    this.countdownLastSent = 4;

    // Spawn vehicles on starting grid
    this.vehicles.clear();
    let slot = 0;
    for (const p of this.players.values()) {
      if (p.isSpectator) continue;
      const ctx = createInitialVehicleContext(p.id, slot++, this.track, p.customization);
      this.vehicles.set(p.id, ctx);
    }

    // Reset trap states cleanly
    for (const trap of this.traps) {
      this.trapStates.set(trap.id, createTrapRuntimeState(trap));
    }

    this.emitPhaseChanged();
    this.broadcastSnapshot();

    this.phaseInterval = setInterval(() => {
      this.phaseTimeLeftSec -= 0.1;
      const ceilCount = Math.max(0, Math.ceil(this.phaseTimeLeftSec));
      if (ceilCount < this.countdownLastSent && ceilCount >= 1 && ceilCount <= 3) {
        this.countdownLastSent = ceilCount;
        this.emitToRoom('race:countdownTick', ceilCount);
      }
      if (this.phaseTimeLeftSec <= 0) {
        this.emitToRoom('race:countdownTick', 0); // GO!
        this.beginRacing();
      }
    }, 100);
  }

  private beginRacing(): void {
    this.clearTimers();
    this.phase = 'racing';
    this.phaseTimeLeftSec = this.settings.raceDurationSec;
    this.raceElapsedMs = 0;
    this.postFinishActive = false;
    this.postFinishTimeLeftSec = this.settings.postFinishGraceSec;
    this.snapshotTickCounter = 0;

    this.emitPhaseChanged();

    // Fixed 60 Hz simulation loop
    this.simInterval = setInterval(() => {
      this.stepSimulationTick();
    }, 1000 / 60);
  }

  receiveInput(playerId: string, input: InputFrame): void {
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) return;
    p.latestInput = input;
  }

  manualTriggerTrap(playerId: string, trapInstanceId: string): void {
    if (this.phase !== 'racing') return;
    const trap = this.traps.find((t) => t.id === trapInstanceId);
    const dyn = this.trapStates.get(trapInstanceId);
    if (!trap || !dyn || trap.ownerId !== playerId) return;
    triggerTrapManually(trap, dyn);
  }

  triggerHorn(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    this.emitToRoom('race:horn', { playerId, hornId: p.customization.hornId });
  }

  private stepSimulationTick(): void {
    if (this.phase !== 'racing') return;

    this.raceElapsedMs += FIXED_DT * 1000;
    this.phaseTimeLeftSec = Math.max(0, this.phaseTimeLeftSec - FIXED_DT);

    if (this.postFinishActive) {
      this.postFinishTimeLeftSec = Math.max(0, this.postFinishTimeLeftSec - FIXED_DT);
    }

    const activeVehicles = Array.from(this.vehicles.values());

    // 1. Power-up box pickups & respawns
    if (this.settings.powerUpsEnabled) {
      for (const box of this.powerUpBoxes) {
        if (!box.active) {
          box.respawnTimer -= FIXED_DT;
          if (box.respawnTimer <= 0) box.active = true;
          continue;
        }
        for (const v of activeVehicles) {
          if (v.state.finished || v.state.respawnTimer > 0 || v.state.activePowerUp) continue;
          const d = Math.hypot(
            v.state.position.x - box.position.x,
            v.state.position.y - box.position.y,
            v.state.position.z - box.position.z
          );
          if (d < 2.6) {
            box.active = false;
            box.respawnTimer = 8.0;
            v.state.activePowerUp =
              ALL_POWERUP_IDS[Math.floor(Math.random() * ALL_POWERUP_IDS.length)];
          }
        }
      }
    }

    // 2. Step traps & record hits
    const trapHits = stepTrapsAndResolveHits({
      traps: this.traps,
      trapStates: this.trapStates,
      vehicles: activeVehicles,
      track: this.track,
      dt: FIXED_DT,
      friendlyTrapImmunity: this.settings.friendlyTrapImmunity,
      tempOils: this.tempOils,
    });

    const nowMs = Date.now();
    for (const hit of trapHits) {
      this.hitCountsByTrapId[hit.trapInstanceId] =
        (this.hitCountsByTrapId[hit.trapInstanceId] ?? 0) + 1;

      const victim = this.players.get(hit.victimId);
      if (hit.ownerId !== hit.victimId) {
        const pairKey = `${hit.ownerId}:${hit.victimId}`;
        const lastHitAt = this.antiFarmCooldown.get(pairKey) ?? 0;
        if (nowMs - lastHitAt >= 8000) {
          this.antiFarmCooldown.set(pairKey, nowMs);
          if (!this.trapHitsByOwner.has(hit.ownerId)) {
            this.trapHitsByOwner.set(hit.ownerId, new Map());
          }
          const m = this.trapHitsByOwner.get(hit.ownerId)!;
          m.set(hit.victimId, (m.get(hit.victimId) ?? 0) + 1);
        }
      }

      const trapDef = TRAP_REGISTRY[hit.trapId];
      this.roundHighlights.push({
        victimName: victim?.name ?? 'Racer',
        attackerName: hit.ownerName,
        trapId: hit.trapId,
        trapName: trapDef?.name ?? hit.trapId,
        timestampMs: Math.round(this.raceElapsedMs),
      });

      this.emitToRoom('race:trapEvent', {
        trapInstanceId: hit.trapInstanceId,
        trapId: hit.trapId,
        ownerId: hit.ownerId,
        ownerName: hit.ownerName,
        victimId: hit.victimId,
        victimName: victim?.name ?? 'Racer',
        position: hit.position,
        hitWord: hit.hitWord,
      });
    }

    // 3. Step each vehicle
    this.botSeq += 1;
    for (const v of activeVehicles) {
      const p = this.players.get(v.playerId);
      if (!p) continue;

      const input = p.isBot
        ? computeBotInput(v.state, this.track, this.traps, this.botSeq)
        : p.latestInput;

      if (input.usePowerUp && v.state.activePowerUp && this.settings.powerUpsEnabled) {
        activateVehiclePowerUp(v, activeVehicles, (pos, ownerId) => {
          this.tempOils.push({
            id: `oil_${Date.now()}_${Math.random()}`,
            position: pos,
            ownerId,
            ttl: 8.0,
          });
        });
      }

      stepVehiclePhysics(v, input, this.track, {
        dt: FIXED_DT,
        nitroStrength: this.settings.nitroStrength,
        jumpForce: this.settings.jumpForce,
        jumpCooldownSec: this.settings.jumpCooldownSec,
        respawnPenaltySec: this.settings.respawnPenaltySec,
        raceElapsedMs: this.raceElapsedMs,
        allowControl: true,
      });

      if (v.state.finished && !this.postFinishActive) {
        this.postFinishActive = true;
        this.postFinishTimeLeftSec = this.settings.postFinishGraceSec;
      }
    }

    // 4. Vehicle-to-vehicle bumper collisions
    resolveVehicleCollisions(activeVehicles, this.settings.vehicleCollisions);

    // 5. Update race positions
    const sorted = [...activeVehicles].sort((a, b) => {
      if (a.state.finished && b.state.finished) {
        return a.state.finishTimeMs - b.state.finishTimeMs;
      }
      if (a.state.finished) return -1;
      if (b.state.finished) return 1;
      return b.state.lapProgress - a.state.lapProgress;
    });
    sorted.forEach((v, idx) => {
      v.state.racePosition = idx + 1;
    });

    // 6. Broadcast 20 Hz snapshots (every 3rd 60Hz tick)
    this.snapshotTickCounter += 1;
    if (this.snapshotTickCounter % 3 === 0) {
      this.broadcastSnapshot();
    }

    // 7. Check end-of-round conditions
    const allFinished = activeVehicles.length > 0 && activeVehicles.every((v) => v.state.finished);
    const timeExpired = this.phaseTimeLeftSec <= 0 || (this.postFinishActive && this.postFinishTimeLeftSec <= 0);
    if (allFinished || timeExpired) {
      this.endRound();
    }
  }

  private broadcastSnapshot(): void {
    const snapshot: WorldSnapshot = {
      serverTime: Date.now(),
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.rounds,
      phaseTimeLeftSec: Math.ceil(this.phaseTimeLeftSec),
      postFinishActive: this.postFinishActive,
      postFinishTimeLeftSec: Math.ceil(this.postFinishTimeLeftSec),
      vehicles: Array.from(this.vehicles.values()).map((v) => v.state),
      trapStates: Array.from(this.trapStates.values()),
      powerUpBoxes: this.powerUpBoxes,
    };
    this.emitToRoom('race:snapshot', snapshot);
  }

  private endRound(): void {
    this.clearTimers();
    this.phase = 'round_results';
    this.phaseTimeLeftSec = 7;

    const stateMap = new Map<string, VehicleNetState>();
    for (const [id, ctx] of this.vehicles.entries()) {
      stateMap.set(id, ctx.state);
    }

    const finishedCount = Array.from(this.vehicles.values()).filter((v) => v.state.finished).length;
    let removedTrapsCount = 0;

    // Adaptive difficulty adjustment if nobody finished
    if (finishedCount === 0 && this.traps.length > 0) {
      const toRemove = selectAdaptiveRemovals(this.traps, this.hitCountsByTrapId);
      const removeIds = new Set(toRemove.map((t) => t.id));
      this.traps = this.traps.filter((t) => !removeIds.has(t.id));
      for (const id of removeIds) this.trapStates.delete(id);
      removedTrapsCount = toRemove.length;
    }

    const roundResults = computeRoundResults({
      players: this.getPublicPlayerList(),
      vehicles: stateMap,
      trapHitsByOwner: this.trapHitsByOwner,
      highlights: this.roundHighlights,
      round: this.round,
      totalRounds: this.settings.rounds,
      removedTrapsCount,
    });

    // Apply cumulative stats
    for (const r of roundResults.results) {
      const p = this.players.get(r.playerId);
      if (p) {
        p.totalScore = r.cumulativeScore;
        if (r.finished) {
          p.finishesCount += 1;
          p.totalFinishTimeMs += r.finishTimeMs;
        }
      }
      const ms = this.matchStats.get(r.playerId);
      if (ms) {
        ms.crashes += r.crashes;
        ms.falls += r.falls;
        ms.stunts += r.stunts;
        ms.trapHitsDealt += r.trapHitsDealt;
      }
    }

    this.emitPhaseChanged();
    this.emitToRoom('round:results', roundResults);

    this.phaseInterval = setInterval(() => {
      this.phaseTimeLeftSec -= 1;
      if (this.phaseTimeLeftSec <= 0) {
        if (this.round >= this.settings.rounds) {
          this.endMatch();
        } else {
          this.round += 1;
          this.beginRound();
        }
      }
    }, 1000);
  }

  private endMatch(): void {
    this.clearTimers();
    this.phase = 'match_results';
    this.phaseTimeLeftSec = 10;

    const matchResults = computeMatchResults(this.getPublicPlayerList(), this.matchStats);
    this.emitPhaseChanged();
    this.emitToRoom('match:results', matchResults);

    // Persist progression & match log
    if (this.db) {
      this.db.logMatch(this.name, this.track.id, matchResults.winnerName, this.playerCount);
      for (const s of matchResults.standings) {
        const p = this.players.get(s.playerId);
        if (!p || p.isBot) continue;
        this.db.awardMatchProgress({
          playerId: p.id,
          name: p.name,
          won: s.playerId === matchResults.winnerId,
          trapsLanded: s.trapHitsDealt,
          stunts: s.stunts,
        });
      }
    }

    this.phaseInterval = setInterval(() => {
      this.phaseTimeLeftSec -= 1;
      if (this.phaseTimeLeftSec <= 0) {
        this.returnToLobby();
      }
    }, 1000);
  }

  private returnToLobby(): void {
    this.clearTimers();
    this.clearBots();
    this.phase = 'lobby';
    this.round = 0;
    this.traps = [];
    this.trapStates.clear();
    this.vehicles.clear();
    for (const p of this.players.values()) {
      p.ready = false;
      p.totalScore = 0;
      p.roundCredits = this.settings.trapBudget;
    }
    this.emitToRoom('room:state', this.getFullState());
  }

  private emitPhaseChanged(): void {
    this.emitToRoom('room:phaseChanged', {
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.rounds,
      phaseTimeLeftSec: Math.ceil(this.phaseTimeLeftSec),
      players: this.getPublicPlayerList(),
      traps: this.traps,
    });
  }

  private clearTimers(): void {
    if (this.phaseInterval) {
      clearInterval(this.phaseInterval);
      this.phaseInterval = null;
    }
    if (this.simInterval) {
      clearInterval(this.simInterval);
      this.simInterval = null;
    }
  }

  destroy(): void {
    this.clearTimers();
    for (const p of this.players.values()) {
      if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
    }
  }
}
