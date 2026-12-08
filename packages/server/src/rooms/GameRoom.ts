import crypto from 'node:crypto';
import {
  ALL_POWERUP_IDS,
  ChatMessage,
  CrashHighlight,
  DeathCause,
  DraftInventoryItem,
  DraftState,
  FIXED_DT,
  GADGET_REGISTRY,
  GadgetDynamicState,
  GadgetInstance,
  GamePhase,
  EraseItemPayload,
  EraseItemResponse,
  InputFrame,
  PlaceGadgetPayload,
  PlaceGadgetResponse,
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
  WeatherKind,
  WorldSnapshot,
  activateVehiclePowerUp,
  claimDraftCard as claimPartyDraftCard,
  classifyRecordAttempt,
  computeMatchResults,
  computeRoundResults,
  createDefaultCustomization,
  createGadgetRuntimeState,
  createInitialVehicleContext,
  createPresetSettings,
  createTrapRuntimeState,
  getMapById,
  getMapVersion,
  normalizeRotationY,
  pickRandomWeather,
  resolveDraftWaveTimeout,
  resolveVehicleCollisions,
  resolveWeatherPhysics,
  sanitizeRoomSettings,
  selectAdaptiveRemovals,
  startDraftPhase,
  stepGadgetsAndApplyEffects,
  stepTrapsAndResolveHits,
  stepVehiclePhysics,
  triggerTrapManually,
  validateEraserTarget,
  validateGadgetPlacement,
  validateTrackDefinition,
  validateTrapPlacement,
} from '@rouzrun/shared';
import { Server } from 'socket.io';
import { computeBotInput } from '../ai/botDriver.js';
import { GameDatabase } from '../db/database.js';
import { sanitizeVehicleCustomization } from '../utils/flagValidator.js';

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

interface BuildHistoryEntry {
  kind: 'trap' | 'gadget';
  trap?: TrapInstance;
  gadget?: GadgetInstance;
  consumedDraftItem?: DraftInventoryItem;
}

interface InternalPlayer extends PlayerInfo {
  socketId: string | null;
  sessionToken: string;
  accountId?: string;
  muted: boolean;
  lastChatAt: number;
  disconnectTimer?: ReturnType<typeof setTimeout>;
  latestInput: InputFrame;
  inputQueue: InputFrame[];
  undoStack: BuildHistoryEntry[];
  redoStack: BuildHistoryEntry[];
  draftInventory: DraftInventoryItem[];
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
  private activeWeather: WeatherKind = 'sunny';
  private recordedFinishersThisRound = new Set<string>();

  private io: Server | null;
  private db: GameDatabase | null;
  private onEmptyCallback?: (roomId: string) => void;

  private players = new Map<string, InternalPlayer>();
  private traps: TrapInstance[] = [];
  private trapStates = new Map<string, TrapDynamicState>();
  private gadgets: GadgetInstance[] = [];
  private gadgetStates = new Map<string, GadgetDynamicState>();
  private draftState: DraftState | null = null;
  private draftBotAccumulator = 0;
  private powerUpBoxes: PowerUpBoxState[] = [];
  private tempOils: TemporaryOilPatch[] = [];
  private vehicles = new Map<string, VehicleSimContext>();
  private respawnsConsumedByPlayer = new Map<string, number>();
  private turboRemainingByPlayer = new Map<string, number>();
  private eliminatedPlayers = new Set<string>();
  private chat: ChatMessage[] = [];

  private phaseInterval: ReturnType<typeof setInterval> | null = null;
  private simInterval: ReturnType<typeof setInterval> | null = null;
  private countdownLastSent = -1;
  private raceElapsedMs = 0;
  private postFinishActive = false;
  private postFinishTimeLeftSec = 0;
  private snapshotTickCounter = 0;
  private snapshotSeq = 0;
  private simAccumulator = 0;
  private simLastTimeMs = 0;
  private tickRateWindowStartMs = 0;
  private tickRateWindowCount = 0;
  private measuredServerTickHz = 60;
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
    this.settings = sanitizeRoomSettings(
      { ...params.settings, isPublic: params.isPublic },
      base
    );
    this.track = params.customTrack ?? this.resolveTrackById(this.settings.mapId);
    this.activeWeather =
      this.settings.weatherMode === 'random_per_round'
        ? pickRandomWeather()
        : this.settings.weather;
    this.initPowerUpBoxes();
  }

  private initPowerUpBoxes(): void {
    if (!this.settings.powerUpsEnabled) {
      this.powerUpBoxes = [];
      return;
    }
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
    const effWx = resolveWeatherPhysics(this.activeWeather, this.settings.weatherPhysicsEnabled);
    const customMeta = this.db?.getCustomMap(this.track.id);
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
      activeWeather: this.activeWeather,
      weatherTractionMul: effWx.tractionMul,
      weatherBrakeMul: effWx.brakeMul,
      mapVersion: getMapVersion(this.track.id, customMeta?.version),
      track: this.track,
      players: this.getPublicPlayerList(),
      traps: this.traps,
      gadgets: this.gadgets,
      draftState: this.draftState,
      undoStackCount: viewer?.undoStack.length ?? 0,
      redoStackCount: viewer?.redoStack.length ?? 0,
      chat: this.chat.slice(-40),
    };
  }

  private resolveTrackById(mapId: string): TrackDefinition {
    const custom = this.db?.getCustomMap(mapId);
    if (custom) return custom.definition;
    return getMapById(mapId);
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
      draftInventory: p.draftInventory,
      eliminated: p.eliminated,
      remainingRespawns: p.remainingRespawns,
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
    accountId?: string;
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
          // Preserve respawn consumption and elimination state across reconnects!
          const vCtx = this.vehicles.get(existing.id);
          if (vCtx) {
            const used = this.respawnsConsumedByPlayer.get(existing.id) ?? 0;
            vCtx.state.remainingRespawns = Math.max(0, this.settings.respawnsPerRound - used);
            vCtx.state.eliminated = this.eliminatedPlayers.has(existing.id) || vCtx.state.eliminated;
            const savedTurbo = this.turboRemainingByPlayer.get(existing.id);
            if (typeof savedTurbo === 'number') {
              vCtx.state.turboRemainingSec = Math.min(this.settings.turboDurationSec, savedTurbo);
            }
            existing.eliminated = vCtx.state.eliminated;
            existing.remainingRespawns = vCtx.state.remainingRespawns;
          }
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
      customization: sanitizeVehicleCustomization(params.customization, createDefaultCustomization(idx)),
      totalScore: 0,
      finishesCount: 0,
      totalFinishTimeMs: 0,
      roundCredits: this.settings.trapBudget,
      draftInventory: [],
      eliminated: false,
      remainingRespawns: this.settings.respawnsPerRound,
      socketId: params.socketId,
      sessionToken,
      accountId: params.accountId,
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
      inputQueue: [],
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
      this.settings = sanitizeRoomSettings({ ...patch, isPublic: this.settings.isPublic }, presetCfg);
    } else {
      this.settings = sanitizeRoomSettings(patch, this.settings);
    }

    if (patch.mapId) {
      this.track = this.resolveTrackById(this.settings.mapId);
    }
    if (patch.mapId || patch.powerUpsEnabled !== undefined || patch.preset) {
      this.initPowerUpBoxes();
    }
    if (this.settings.weatherMode === 'fixed' && patch.weather) {
      this.activeWeather = this.settings.weather;
    } else if (patch.weatherMode === 'random_per_round' && this.phase === 'lobby') {
      this.activeWeather = pickRandomWeather();
    }
    this.emitToRoom('room:state', this.getFullState());
  }

  updatePlayerName(playerId: string, rawName: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    const clean = rawName.trim().slice(0, 18);
    if (!clean) return;
    p.name = clean;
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
    p.customization = sanitizeVehicleCustomization(custom, p.customization);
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
      this.track = this.resolveTrackById(topMap);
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
        draftInventory: [],
        eliminated: false,
        remainingRespawns: this.settings.respawnsPerRound,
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
        inputQueue: [],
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

    // Reset scores, traps & gadgets for new match
    this.traps = [];
    this.trapStates.clear();
    this.gadgets = [];
    this.gadgetStates.clear();
    this.draftState = null;
    this.round = 1;
    for (const p of this.players.values()) {
      p.totalScore = 0;
      p.finishesCount = 0;
      p.totalFinishTimeMs = 0;
      p.ready = false;
      p.roundCredits = this.settings.trapBudget;
      p.draftInventory = [];
      p.eliminated = false;
      p.remainingRespawns = this.settings.respawnsPerRound;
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
      this.gadgets = [];
      this.gadgetStates.clear();
    }

    this.eliminatedPlayers.clear();
    this.respawnsConsumedByPlayer.clear();
    this.turboRemainingByPlayer.clear();
    for (const p of this.players.values()) {
      p.roundCredits = this.settings.trapBudget;
      p.draftInventory = [];
      p.eliminated = false;
      p.remainingRespawns = this.settings.respawnsPerRound;
      this.turboRemainingByPlayer.set(p.id, this.settings.turboDurationSec);
      p.ready = p.isBot || p.isSpectator;
      p.undoStack = [];
      p.redoStack = [];
    }

    this.trapHitsByOwner.clear();
    this.antiFarmCooldown.clear();
    this.hitCountsByTrapId = {};
    this.roundHighlights = [];
    this.tempOils = [];
    this.recordedFinishersThisRound.clear();
    this.activeWeather =
      this.settings.weatherMode === 'random_per_round'
        ? pickRandomWeather()
        : this.settings.weather;
    this.initPowerUpBoxes();
    this.emitToRoom('room:state', this.getFullState());

    // Classic Race and Time Trial skip draft & building
    if (this.settings.gameMode === 'classic_race' || this.settings.gameMode === 'time_trial') {
      this.draftState = null;
      this.beginCountdown();
      return;
    }

    // Party Draft enters competitive 9-card selection first
    if (this.settings.gameMode === 'party_draft') {
      this.beginDraftPhase();
      return;
    }

    this.draftState = null;
    this.enterBuildingPhase();
  }

  private beginDraftPhase(): void {
    this.clearTimers();
    this.phase = 'drafting';
    this.draftBotAccumulator = 0;
    this.draftState = startDraftPhase({
      players: this.getPublicPlayerList(),
      settings: this.settings,
      track: this.track,
      round: this.round,
    });
    this.phaseTimeLeftSec = this.draftState.waveTimeLeftSec;
    this.emitPhaseChanged();

    this.phaseInterval = setInterval(() => {
      if (!this.draftState || this.phase !== 'drafting') return;
      this.draftState.waveTimeLeftSec = Math.max(0, this.draftState.waveTimeLeftSec - 0.25);
      this.phaseTimeLeftSec = this.draftState.waveTimeLeftSec;
      this.draftBotAccumulator += 0.25;

      // Bots claim one eligible unclaimed card after ~1.0s reaction delay
      if (this.draftBotAccumulator >= 1.0) {
        this.draftBotAccumulator = 0;
        const botCandidate = this.draftState.eligiblePlayerIds.find((pid) => {
          const p = this.players.get(pid);
          if (!p || !p.isBot) return false;
          if (this.draftState!.claimedThisWave.includes(pid)) return false;
          if (this.draftState!.method === 'turn_based' && this.draftState!.currentTurnPlayerId !== pid) {
            return false;
          }
          return true;
        });
        if (botCandidate) {
          const available = this.draftState.cards
            .filter((c) => c.claimedById === null && c.kind !== 'eraser')
            .concat(this.draftState.cards.filter((c) => c.claimedById === null && c.kind === 'eraser'));
          if (available.length > 0) {
            const pick = available[Math.floor(Math.random() * Math.min(available.length, 4))];
            this.claimDraftCard(botCandidate, pick.index);
            return;
          }
        }
      }

      if (this.draftState.waveTimeLeftSec <= 0) {
        const out = resolveDraftWaveTimeout({
          draft: this.draftState,
          allPlayers: this.getPublicPlayerList(),
          settings: this.settings,
          track: this.track,
        });
        this.syncDraftInventoriesToPlayers();
        this.phaseTimeLeftSec = this.draftState.waveTimeLeftSec;
        this.emitToRoom('draft:updated', this.draftState);
        if (out.completed) {
          this.enterBuildingPhase();
        }
      }
    }, 250);
  }

  private syncDraftInventoriesToPlayers(): void {
    if (!this.draftState) return;
    for (const p of this.players.values()) {
      const inv = this.draftState.playerInventories[p.id];
      p.draftInventory = inv ? inv.map((i) => ({ ...i })) : [];
    }
  }

  claimDraftCard(
    playerId: string,
    cardIndex: number
  ): { ok: boolean; reason?: string; draftState?: DraftState } {
    if (this.phase !== 'drafting' || !this.draftState) {
      return { ok: false, reason: 'Drafting is not active right now.' };
    }
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'Player not found.' };

    const res = claimPartyDraftCard({
      draft: this.draftState,
      player: p,
      cardIndex,
      allPlayers: this.getPublicPlayerList(),
      settings: this.settings,
      track: this.track,
    });
    if (!res.ok) {
      return { ok: false, reason: res.reason, draftState: this.draftState };
    }

    this.syncDraftInventoriesToPlayers();
    this.phaseTimeLeftSec = this.draftState.waveTimeLeftSec;
    this.emitToRoom('draft:updated', this.draftState);

    if (res.completed) {
      this.enterBuildingPhase();
    }
    return { ok: true, draftState: this.draftState };
  }

  private enterBuildingPhase(): void {
    this.clearTimers();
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

  // ==================== TRAP, GADGET & ERASER BUILDING ====================

  private usesDraftInventory(): boolean {
    return this.settings.gameMode === 'party_draft';
  }

  placeTrap(playerId: string, payload: PlaceTrapPayload): PlaceTrapResponse {
    if (this.phase !== 'building') {
      return { ok: false, reason: 'Building is only allowed during the building phase.' };
    }
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) {
      return { ok: false, reason: 'Spectators cannot place traps.' };
    }

    const useDraft = this.usesDraftInventory();
    let draftItemIdx = -1;
    if (useDraft) {
      draftItemIdx = p.draftInventory.findIndex(
        (d) => d.kind === 'trap' && d.itemId === payload.trapId
      );
      if (draftItemIdx === -1) {
        return { ok: false, reason: 'You do not have that trap in your drafted hand.' };
      }
    }

    const res = validateTrapPlacement({
      trapId: payload.trapId,
      position: payload.position,
      rotationY: normalizeRotationY(payload.rotationY),
      track: this.track,
      existingTraps: this.traps,
      existingGadgets: this.gadgets,
      settings: this.settings,
      playerCredits: p.roundCredits,
      skipCostCheck: useDraft,
    });

    if (!res.valid || !res.segment) {
      return { ok: false, reason: res.reason, code: res.code };
    }

    const def = TRAP_REGISTRY[payload.trapId];
    let consumedDraftItem: DraftInventoryItem | undefined;
    if (useDraft) {
      consumedDraftItem = p.draftInventory.splice(draftItemIdx, 1)[0];
    } else if (!this.settings.unlimitedBudget) {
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
        y: res.resolvedY ?? payload.position.y,
        z: payload.position.z,
      },
      rotationY: normalizeRotationY(payload.rotationY),
      trackProgress: res.trackProgress ?? 0.5,
      sectionIndex: res.sectionIndex ?? 0,
      phaseOffset: Math.random() * 3.14,
    };

    this.traps.push(trap);
    this.trapStates.set(trap.id, createTrapRuntimeState(trap));
    p.undoStack.push({ kind: 'trap', trap, consumedDraftItem });
    p.redoStack = [];

    this.emitToRoom('build:trapAdded', trap);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    if (useDraft) this.emitToRoom('room:state', this.getFullState());
    return { ok: true, trap, remainingCredits: p.roundCredits };
  }

  placeGadget(playerId: string, payload: PlaceGadgetPayload): PlaceGadgetResponse {
    if (this.phase !== 'building') {
      return { ok: false, reason: 'Building is only allowed during the building phase.' };
    }
    if (this.settings.maxGlobalGadgets <= 0 || this.settings.enabledGadgets.length === 0) {
      return { ok: false, reason: 'Helpful gadgets are disabled in room settings.' };
    }
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) {
      return { ok: false, reason: 'Spectators cannot place gadgets.' };
    }

    const useDraft = this.usesDraftInventory();
    let draftItemIdx = -1;
    if (useDraft) {
      draftItemIdx = p.draftInventory.findIndex(
        (d) => d.kind === 'gadget' && d.itemId === payload.gadgetId
      );
      if (draftItemIdx === -1) {
        return { ok: false, reason: 'You do not have that gadget in your drafted hand.' };
      }
    }

    const res = validateGadgetPlacement({
      gadgetId: payload.gadgetId,
      position: payload.position,
      rotationY: normalizeRotationY(payload.rotationY),
      track: this.track,
      existingTraps: this.traps,
      existingGadgets: this.gadgets,
      settings: this.settings,
      playerCredits: p.roundCredits,
      skipCostCheck: useDraft,
    });

    if (!res.valid || !res.segment) {
      return { ok: false, reason: res.reason, code: res.code };
    }

    const def = GADGET_REGISTRY[payload.gadgetId];
    let consumedDraftItem: DraftInventoryItem | undefined;
    if (useDraft) {
      consumedDraftItem = p.draftInventory.splice(draftItemIdx, 1)[0];
    } else if (!this.settings.unlimitedBudget) {
      p.roundCredits -= def.cost;
    }

    const gadget: GadgetInstance = {
      id: `gad_${crypto.randomUUID().slice(0, 8)}`,
      gadgetId: payload.gadgetId,
      ownerId: p.id,
      ownerName: p.name,
      ownerColor: p.avatarColor,
      roundPlaced: this.round,
      segmentId: res.segment.id,
      position: {
        x: payload.position.x,
        y: res.resolvedY ?? payload.position.y,
        z: payload.position.z,
      },
      rotationY: normalizeRotationY(payload.rotationY),
      trackProgress: res.trackProgress ?? 0.5,
      sectionIndex: res.sectionIndex ?? 0,
      phaseOffset: Math.random() * 3.14,
    };

    this.gadgets.push(gadget);
    this.gadgetStates.set(gadget.id, createGadgetRuntimeState(gadget));
    p.undoStack.push({ kind: 'gadget', gadget, consumedDraftItem });
    p.redoStack = [];

    this.emitToRoom('build:gadgetAdded', gadget);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    if (useDraft) this.emitToRoom('room:state', this.getFullState());
    return { ok: true, gadget, remainingCredits: p.roundCredits };
  }

  eraseItem(playerId: string, payload: EraseItemPayload): EraseItemResponse {
    if (this.phase !== 'building') {
      return { ok: false, reason: 'Eraser can only be used during the building phase.' };
    }
    if (this.settings.eraserUsesPerRound <= 0) {
      return { ok: false, reason: 'Universal Eraser is disabled in room settings.' };
    }
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) {
      return { ok: false, reason: 'Spectators cannot erase items.' };
    }

    const useDraft = this.usesDraftInventory();
    let draftIdx = -1;
    if (useDraft) {
      draftIdx = p.draftInventory.findIndex((d) => d.kind === 'eraser');
      if (draftIdx === -1) {
        return { ok: false, reason: 'You do not have an Eraser in your drafted hand.' };
      }
    } else if (!this.settings.unlimitedBudget && p.roundCredits < this.settings.eraserCost) {
      return {
        ok: false,
        reason: `Need ${this.settings.eraserCost} credits to use the Eraser.`,
        remainingCredits: p.roundCredits,
      };
    }

    const check = validateEraserTarget({
      targetKind: payload.targetKind,
      targetId: payload.targetId,
      traps: this.traps,
      gadgets: this.gadgets,
    });
    if (!check.valid) {
      return { ok: false, reason: check.reason };
    }

    if (useDraft) {
      p.draftInventory.splice(draftIdx, 1);
    } else if (!this.settings.unlimitedBudget) {
      p.roundCredits -= this.settings.eraserCost;
    }

    if (payload.targetKind === 'trap') {
      const idx = this.traps.findIndex((t) => t.id === payload.targetId);
      if (idx !== -1) this.traps.splice(idx, 1);
      this.trapStates.delete(payload.targetId);
      this.emitToRoom('build:trapRemoved', payload.targetId);
    } else {
      const idx = this.gadgets.findIndex((g) => g.id === payload.targetId);
      if (idx !== -1) this.gadgets.splice(idx, 1);
      this.gadgetStates.delete(payload.targetId);
      this.emitToRoom('build:gadgetRemoved', payload.targetId);
    }

    this.emitToRoom('build:itemErased', {
      targetKind: payload.targetKind,
      targetId: payload.targetId,
      targetName: check.targetName ?? 'Item',
      ownerName: check.ownerName ?? 'Player',
      eraserOwnerName: p.name,
    });
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    if (useDraft) this.emitToRoom('room:state', this.getFullState());
    return {
      ok: true,
      targetKind: payload.targetKind,
      targetId: payload.targetId,
      targetName: check.targetName,
      ownerName: check.ownerName,
      remainingCredits: p.roundCredits,
    };
  }

  discardDraftItem(playerId: string, uid: string): { ok: boolean } {
    if (this.phase !== 'building') return { ok: false };
    const p = this.players.get(playerId);
    if (!p) return { ok: false };
    const idx = p.draftInventory.findIndex((d) => d.uid === uid);
    if (idx === -1) return { ok: false };
    p.draftInventory.splice(idx, 1);
    this.emitToRoom('room:state', this.getFullState());
    return { ok: true };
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
    if (!this.usesDraftInventory() && def && !this.settings.unlimitedBudget) {
      p.roundCredits = Math.min(this.settings.trapBudget, p.roundCredits + def.cost);
    } else if (this.usesDraftInventory()) {
      p.draftInventory.push({
        uid: `refund_${trap.id}`,
        kind: 'trap',
        itemId: trap.trapId,
        placedCount: 0,
      });
    }

    this.emitToRoom('build:trapRemoved', trapInstanceId);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    if (this.usesDraftInventory()) this.emitToRoom('room:state', this.getFullState());
    return { ok: true, remainingCredits: p.roundCredits };
  }

  removeGadget(playerId: string, gadgetInstanceId: string): { ok: boolean; error?: string; remainingCredits?: number } {
    if (this.phase !== 'building') {
      return { ok: false, error: 'Can only remove gadgets during building phase.' };
    }
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Player not found.' };

    const idx = this.gadgets.findIndex((g) => g.id === gadgetInstanceId);
    if (idx === -1) return { ok: false, error: 'Gadget not found.' };

    const gadget = this.gadgets[idx];
    if (gadget.ownerId !== playerId || gadget.roundPlaced !== this.round) {
      return { ok: false, error: 'You can only remove gadgets you placed this round.' };
    }

    this.gadgets.splice(idx, 1);
    this.gadgetStates.delete(gadgetInstanceId);
    const def = GADGET_REGISTRY[gadget.gadgetId];
    if (!this.usesDraftInventory() && def && !this.settings.unlimitedBudget) {
      p.roundCredits = Math.min(this.settings.trapBudget, p.roundCredits + def.cost);
    } else if (this.usesDraftInventory()) {
      p.draftInventory.push({
        uid: `refund_${gadget.id}`,
        kind: 'gadget',
        itemId: gadget.gadgetId,
        placedCount: 0,
      });
    }

    this.emitToRoom('build:gadgetRemoved', gadgetInstanceId);
    this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
    if (this.usesDraftInventory()) this.emitToRoom('room:state', this.getFullState());
    return { ok: true, remainingCredits: p.roundCredits };
  }

  undoBuild(playerId: string): { ok: boolean; remainingCredits?: number } {
    if (this.phase !== 'building') return { ok: false };
    const p = this.players.get(playerId);
    if (!p || p.undoStack.length === 0) return { ok: false, remainingCredits: p?.roundCredits };

    const last = p.undoStack.pop()!;
    if (last.kind === 'trap' && last.trap) {
      const idx = this.traps.findIndex((t) => t.id === last.trap!.id);
      if (idx !== -1) {
        this.traps.splice(idx, 1);
        this.trapStates.delete(last.trap.id);
        p.redoStack.push(last);
        if (last.consumedDraftItem) {
          p.draftInventory.push(last.consumedDraftItem);
        } else {
          const def = TRAP_REGISTRY[last.trap.trapId];
          if (def && !this.settings.unlimitedBudget) {
            p.roundCredits = Math.min(this.settings.trapBudget, p.roundCredits + def.cost);
          }
        }
        this.emitToRoom('build:trapRemoved', last.trap.id);
        this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
        if (this.usesDraftInventory()) this.emitToRoom('room:state', this.getFullState());
      }
    } else if (last.kind === 'gadget' && last.gadget) {
      const idx = this.gadgets.findIndex((g) => g.id === last.gadget!.id);
      if (idx !== -1) {
        this.gadgets.splice(idx, 1);
        this.gadgetStates.delete(last.gadget.id);
        p.redoStack.push(last);
        if (last.consumedDraftItem) {
          p.draftInventory.push(last.consumedDraftItem);
        } else {
          const def = GADGET_REGISTRY[last.gadget.gadgetId];
          if (def && !this.settings.unlimitedBudget) {
            p.roundCredits = Math.min(this.settings.trapBudget, p.roundCredits + def.cost);
          }
        }
        this.emitToRoom('build:gadgetRemoved', last.gadget.id);
        this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
        if (this.usesDraftInventory()) this.emitToRoom('room:state', this.getFullState());
      }
    }
    return { ok: true, remainingCredits: p.roundCredits };
  }

  redoBuild(playerId: string): { ok: boolean; remainingCredits?: number } {
    if (this.phase !== 'building') return { ok: false };
    const p = this.players.get(playerId);
    if (!p || p.redoStack.length === 0) return { ok: false, remainingCredits: p?.roundCredits };

    const entry = p.redoStack.pop()!;
    const useDraft = this.usesDraftInventory();

    if (entry.kind === 'trap' && entry.trap) {
      const trap = entry.trap;
      if (useDraft && entry.consumedDraftItem) {
        const dIdx = p.draftInventory.findIndex((d) => d.uid === entry.consumedDraftItem!.uid);
        if (dIdx === -1) return { ok: false, remainingCredits: p.roundCredits };
        p.draftInventory.splice(dIdx, 1);
      }
      const check = validateTrapPlacement({
        trapId: trap.trapId,
        position: trap.position,
        rotationY: trap.rotationY,
        track: this.track,
        existingTraps: this.traps,
        existingGadgets: this.gadgets,
        settings: this.settings,
        playerCredits: p.roundCredits,
        skipCostCheck: useDraft,
      });
      if (!check.valid) return { ok: false, remainingCredits: p.roundCredits };

      const def = TRAP_REGISTRY[trap.trapId];
      if (!useDraft && def && !this.settings.unlimitedBudget) p.roundCredits -= def.cost;
      this.traps.push(trap);
      this.trapStates.set(trap.id, createTrapRuntimeState(trap));
      p.undoStack.push(entry);
      this.emitToRoom('build:trapAdded', trap);
      this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
      if (useDraft) this.emitToRoom('room:state', this.getFullState());
    } else if (entry.kind === 'gadget' && entry.gadget) {
      const gadget = entry.gadget;
      if (useDraft && entry.consumedDraftItem) {
        const dIdx = p.draftInventory.findIndex((d) => d.uid === entry.consumedDraftItem!.uid);
        if (dIdx === -1) return { ok: false, remainingCredits: p.roundCredits };
        p.draftInventory.splice(dIdx, 1);
      }
      const check = validateGadgetPlacement({
        gadgetId: gadget.gadgetId,
        position: gadget.position,
        rotationY: gadget.rotationY,
        track: this.track,
        existingTraps: this.traps,
        existingGadgets: this.gadgets,
        settings: this.settings,
        playerCredits: p.roundCredits,
        skipCostCheck: useDraft,
      });
      if (!check.valid) return { ok: false, remainingCredits: p.roundCredits };

      const def = GADGET_REGISTRY[gadget.gadgetId];
      if (!useDraft && def && !this.settings.unlimitedBudget) p.roundCredits -= def.cost;
      this.gadgets.push(gadget);
      this.gadgetStates.set(gadget.id, createGadgetRuntimeState(gadget));
      p.undoStack.push(entry);
      this.emitToRoom('build:gadgetAdded', gadget);
      this.emitToRoom('build:creditsUpdated', { playerId: p.id, credits: p.roundCredits });
      if (useDraft) this.emitToRoom('room:state', this.getFullState());
    }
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

    // Spawn vehicles on starting grid with configured respawns & spawn protection
    this.vehicles.clear();
    let slot = 0;
    for (const p of this.players.values()) {
      if (p.isSpectator) continue;
      const used = this.respawnsConsumedByPlayer.get(p.id) ?? 0;
      const rem = Math.max(0, this.settings.respawnsPerRound - used);
      const savedTurbo =
        this.turboRemainingByPlayer.get(p.id) ?? this.settings.turboDurationSec;
      const clampedTurbo = Math.max(0, Math.min(this.settings.turboDurationSec, savedTurbo));
      this.turboRemainingByPlayer.set(p.id, clampedTurbo);
      const ctx = createInitialVehicleContext(p.id, slot++, this.track, p.customization, {
        maxRespawns: rem,
        spawnProtectionSec: this.settings.spawnProtectionSec,
        playerName: p.name,
        turboDurationSec: this.settings.turboDurationSec,
        turboRemainingSec: clampedTurbo,
        turboBonusKmh: this.settings.turboSpeedBonusKmh,
      });
      ctx.state.eliminated = this.eliminatedPlayers.has(p.id);
      p.eliminated = ctx.state.eliminated;
      p.remainingRespawns = rem;
      this.vehicles.set(p.id, ctx);
    }

    // Reset trap & gadget runtime states cleanly
    for (const trap of this.traps) {
      this.trapStates.set(trap.id, createTrapRuntimeState(trap));
    }
    for (const gadget of this.gadgets) {
      this.gadgetStates.set(gadget.id, createGadgetRuntimeState(gadget));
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
    this.snapshotSeq = 0;
    this.simAccumulator = 0;
    this.simLastTimeMs = performance.now();
    this.tickRateWindowStartMs = this.simLastTimeMs;
    this.tickRateWindowCount = 0;
    this.measuredServerTickHz = 60;
    this.recordedFinishersThisRound.clear();

    for (const p of this.players.values()) {
      p.inputQueue = [];
    }

    this.emitPhaseChanged();

    // High-resolution fixed-timestep 60 Hz accumulator loop (avoids setInterval timer drift & clustering)
    this.simInterval = setInterval(() => {
      const now = performance.now();
      const frameDt = Math.min(0.1, Math.max(0, (now - this.simLastTimeMs) / 1000));
      this.simLastTimeMs = now;
      this.simAccumulator += frameDt;

      let steps = 0;
      while (this.simAccumulator >= FIXED_DT && steps < 4) {
        this.simAccumulator -= FIXED_DT;
        this.stepSimulationTick();
        steps += 1;
        this.tickRateWindowCount += 1;
      }

      if (now - this.tickRateWindowStartMs >= 1000) {
        this.measuredServerTickHz = Math.round(
          (this.tickRateWindowCount * 1000) / Math.max(1, now - this.tickRateWindowStartMs)
        );
        this.tickRateWindowStartMs = now;
        this.tickRateWindowCount = 0;
      }
    }, 4);
  }

  receiveInput(playerId: string, input: InputFrame): void {
    const p = this.players.get(playerId);
    if (!p || p.isSpectator) return;
    if (input.seq <= p.latestInput.seq) return;
    p.latestInput = input;
    p.inputQueue.push(input);
    while (p.inputQueue.length > 24) {
      const dropped = p.inputQueue.shift()!;
      const head = p.inputQueue[0];
      if (head) {
        if (dropped.jump) head.jump = true;
        if (dropped.usePowerUp) head.usePowerUp = true;
        if (dropped.reset) head.reset = true;
      }
    }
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

  skipFall(playerId: string): void {
    // Local cinematic fall presentation is skipped client-side; no authoritative respawn shortcut!
    void playerId;
  }

  private formatDeathAttribution(
    victimName: string,
    cause: DeathCause,
    eliminated: boolean,
    remainingRespawns: number,
    trapName?: string,
    attackerName?: string
  ): string {
    const prefix = eliminated ? '[ELIMINATED] ' : '';
    let base: string;
    if (cause === 'destroyed' && trapName) {
      base = attackerName
        ? `${victimName} was blown up by ${attackerName}'s ${trapName}`
        : `${victimName} was destroyed by ${trapName}`;
    } else if (cause === 'trap' && trapName) {
      base = attackerName
        ? `${victimName} was knocked off by ${attackerName}'s ${trapName}`
        : `${victimName} was hit by ${trapName}`;
    } else if (cause === 'vehicle' && attackerName) {
      base = `${victimName} was bumped off by ${attackerName}`;
    } else if (cause === 'oil') {
      base = `${victimName} spun on an oil slick`;
    } else if (cause === 'ice') {
      base = `${victimName} slid off the ice`;
    } else if (cause === 'manual_reset') {
      base = `${victimName} triggered a manual respawn`;
    } else {
      base = `${victimName} fell off the track`;
    }
    if (eliminated) {
      return `${prefix}${base} — Out of respawns!`;
    }
    return `${base} (${remainingRespawns} left)`;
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

    // 2A. Step gadgets & collect Trap Jammer suppressions
    const jammedTrapIds = new Set<string>();
    const gadgetHits = stepGadgetsAndApplyEffects({
      gadgets: this.gadgets,
      gadgetStates: this.gadgetStates,
      vehicles: activeVehicles,
      track: this.track,
      dt: FIXED_DT,
      turboRechargeEnabled: this.settings.turboRechargeEnabled,
      jammedTrapIdsOut: jammedTrapIds,
      activeTrapPositions: this.traps.map((t) => ({ id: t.id, position: t.position })),
    });
    for (const gh of gadgetHits) {
      const user = this.players.get(gh.userId);
      const gDef = GADGET_REGISTRY[gh.gadgetId];
      this.emitToRoom('race:gadgetEvent', {
        gadgetInstanceId: gh.gadgetInstanceId,
        gadgetId: gh.gadgetId,
        gadgetName: gDef?.name ?? gh.gadgetId,
        ownerId: gh.ownerId,
        userId: gh.userId,
        userName: user?.name ?? 'Racer',
        position: gh.position,
        word: gh.word,
      });
    }

    // 2B. Step traps & record hits
    const trapHits = stepTrapsAndResolveHits({
      traps: this.traps,
      trapStates: this.trapStates,
      vehicles: activeVehicles,
      track: this.track,
      dt: FIXED_DT,
      friendlyTrapImmunity: this.settings.friendlyTrapImmunity,
      tempOils: this.tempOils,
      jammedTrapIds,
      elapsedMs: this.raceElapsedMs,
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

      let input: InputFrame;
      if (p.isBot) {
        input = computeBotInput(v.state, this.track, this.traps, this.botSeq);
      } else if (p.inputQueue.length > 0) {
        input = p.inputQueue.shift()!;
      } else {
        // Hold steady analog controls while clearing one-shot edge triggers so jumps don't repeat
        input = {
          seq: p.latestInput.seq,
          throttle: p.latestInput.throttle,
          steer: p.latestInput.steer,
          handbrake: p.latestInput.handbrake,
          nitro: p.latestInput.nitro,
          jump: false,
          usePowerUp: false,
          reset: false,
        };
      }

      if (input.usePowerUp && v.state.activePowerUp && this.settings.powerUpsEnabled) {
        activateVehiclePowerUp(
          v,
          activeVehicles,
          (pos, ownerId) => {
            this.tempOils.push({
              id: `oil_${Date.now()}_${Math.random()}`,
              position: pos,
              ownerId,
              ttl: 8.0,
            });
          },
          { turboRechargeEnabled: this.settings.turboRechargeEnabled }
        );
      }

      const effWeather = resolveWeatherPhysics(this.activeWeather, this.settings.weatherPhysicsEnabled);
      stepVehiclePhysics(v, input, this.track, {
        dt: FIXED_DT,
        nitroStrength: this.settings.nitroStrength,
        nitroEnabled: this.settings.nitroEnabled,
        maxSpeedKmh: this.settings.maxSpeedKmh,
        turboSpeedBonusKmh: this.settings.turboSpeedBonusKmh,
        turboDurationSec: this.settings.turboDurationSec,
        turboRechargeEnabled: this.settings.turboRechargeEnabled,
        maxBoostedSpeedKmh: this.settings.maxBoostedSpeedKmh,
        weatherTractionMul: effWeather.tractionMul,
        weatherBrakeMul: effWeather.brakeMul,
        jumpForce: this.settings.jumpForce,
        jumpCooldownSec: this.settings.jumpCooldownSec,
        respawnPenaltySec: this.settings.respawnPenaltySec,
        spawnProtectionSec: this.settings.spawnProtectionSec,
        unlimitedRespawns: false,
        raceElapsedMs: this.raceElapsedMs,
        allowControl: !v.state.eliminated,
        gadgets: this.gadgets,
        gadgetStates: this.gadgetStates,
      });
      this.turboRemainingByPlayer.set(p.id, v.state.turboRemainingSec);

      // Emit authoritative death / fall / elimination attribution events
      if (v.events.length > 0) {
        const events = v.events.splice(0, v.events.length);
        for (const ev of events) {
          if (ev.type === 'fall') {
            if (!ev.eliminated) {
              this.respawnsConsumedByPlayer.set(
                p.id,
                (this.respawnsConsumedByPlayer.get(p.id) ?? 0) + 1
              );
            } else {
              this.eliminatedPlayers.add(p.id);
            }
            p.eliminated = v.state.eliminated;
            p.remainingRespawns = v.state.remainingRespawns;

            const cause = ev.cause ?? 'fall';
            const message = this.formatDeathAttribution(
              p.name,
              cause,
              Boolean(ev.eliminated),
              v.state.remainingRespawns,
              ev.trapName,
              ev.attackerName
            );
            this.emitToRoom('race:deathEvent', {
              victimId: p.id,
              victimName: p.name,
              cause,
              eliminated: Boolean(ev.eliminated),
              remainingRespawns: v.state.remainingRespawns,
              trapId: ev.trapId,
              trapName: ev.trapName,
              attackerId: ev.attackerId,
              attackerName: ev.attackerName,
              message,
              timestampMs: Math.round(this.raceElapsedMs),
            });
          }
        }
      }

      if (v.state.finished) {
        if (!this.postFinishActive) {
          this.postFinishActive = true;
          this.postFinishTimeLeftSec = this.settings.postFinishGraceSec;
        }
        if (
          !p.isBot &&
          !this.recordedFinishersThisRound.has(p.id) &&
          v.state.finishTimeMs >= 3000 &&
          v.state.checkpointIndex >= this.track.checkpoints.length
        ) {
          this.recordedFinishersThisRound.add(p.id);
          const customMeta = this.db?.getCustomMap(this.track.id);
          const isCustomMap = Boolean(customMeta);
          const mapVersion = getMapVersion(this.track.id, customMeta?.version);
          const effSettings: RoomSettings = { ...this.settings, weather: this.activeWeather };
          const classification = classifyRecordAttempt(
            effSettings,
            this.traps.length,
            this.gadgets.length,
            isCustomMap
          );
          if (p.accountId && this.db) {
            const pbRes = this.db.upsertMapRecord({
              mapId: this.track.id,
              category: classification.category,
              mapVersion,
              accountId: p.accountId,
              playerName: p.name,
              vehicleModelId: p.customization.modelId,
              timeMs: v.state.finishTimeMs,
              maxSpeedKmh: this.settings.maxSpeedKmh,
              turboSpeedBonusKmh: this.settings.turboSpeedBonusKmh,
              turboDurationSec: this.settings.turboDurationSec,
              respawnsUsed: this.respawnsConsumedByPlayer.get(p.id) ?? 0,
              weather: this.activeWeather,
              configFingerprint: classification.fingerprint,
            });
            if (pbRes.isNewPb && p.socketId && this.io) {
              this.io.to(p.socketId).emit('record:newPb', {
                mapId: this.track.id,
                mapName: this.track.name,
                timeMs: Math.round(v.state.finishTimeMs),
                category: classification.category,
                isSessionOnly: false,
              });
            }
          } else if (p.socketId && this.io) {
            // Guests remain strictly ephemeral (never written to SQLite map_records)
            this.io.to(p.socketId).emit('record:newPb', {
              mapId: this.track.id,
              mapName: this.track.name,
              timeMs: Math.round(v.state.finishTimeMs),
              category: classification.category,
              isSessionOnly: true,
            });
          }
        }
      }
    }

    // 4. Vehicle-to-vehicle bumper collisions
    resolveVehicleCollisions(activeVehicles, this.settings.vehicleCollisions, this.raceElapsedMs);

    // 5. Update race positions
    const sorted = [...activeVehicles].sort((a, b) => {
      if (a.state.finished && b.state.finished) {
        return a.state.finishTimeMs - b.state.finishTimeMs;
      }
      if (a.state.finished) return -1;
      if (b.state.finished) return 1;
      if (a.state.eliminated && !b.state.eliminated) return 1;
      if (!a.state.eliminated && b.state.eliminated) return -1;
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

    // 7. Check end-of-round conditions (all racers finished OR eliminated, or time expired)
    const allFinishedOrOut =
      activeVehicles.length > 0 &&
      activeVehicles.every((v) => v.state.finished || v.state.eliminated);
    const timeExpired =
      this.phaseTimeLeftSec <= 0 ||
      (this.postFinishActive && this.postFinishTimeLeftSec <= 0);
    if (allFinishedOrOut || timeExpired) {
      this.endRound();
    }
  }

  private broadcastSnapshot(): void {
    this.snapshotSeq += 1;
    const snapshot: WorldSnapshot = {
      serverTime: Date.now(),
      snapshotSeq: this.snapshotSeq,
      serverTickHz: this.measuredServerTickHz,
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.rounds,
      phaseTimeLeftSec: Math.ceil(this.phaseTimeLeftSec),
      postFinishActive: this.postFinishActive,
      postFinishTimeLeftSec: Math.ceil(this.postFinishTimeLeftSec),
      vehicles: Array.from(this.vehicles.values()).map((v) => v.state),
      trapStates: Array.from(this.trapStates.values()),
      gadgetStates: Array.from(this.gadgetStates.values()),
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

    // Persist progression only for verified authenticated accounts (Guests are strictly ephemeral)
    if (this.db) {
      this.db.logMatch(this.name, this.track.id, matchResults.winnerName, this.playerCount);
      for (const s of matchResults.standings) {
        const p = this.players.get(s.playerId);
        if (!p || p.isBot || !p.accountId) continue;
        this.db.awardAccountMatchProgress({
          accountId: p.accountId,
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
    this.gadgets = [];
    this.gadgetStates.clear();
    this.draftState = null;
    this.eliminatedPlayers.clear();
    this.respawnsConsumedByPlayer.clear();
    this.turboRemainingByPlayer.clear();
    this.vehicles.clear();
    for (const p of this.players.values()) {
      p.ready = false;
      p.totalScore = 0;
      p.roundCredits = this.settings.trapBudget;
      p.draftInventory = [];
      p.eliminated = false;
      p.remainingRespawns = this.settings.respawnsPerRound;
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
      gadgets: this.gadgets,
      draftState: this.draftState,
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
