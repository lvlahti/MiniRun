import {
  ChatMessage,
  GamePhase,
  InputFrame,
  MatchResultData,
  PlayerInfo,
  PowerUpBoxState,
  RoomSettings,
  RoomSummary,
  RoundResultData,
  TrapDynamicState,
  TrapId,
  TrapInstance,
  Vec3,
  VehicleCustomization,
  VehicleNetState,
} from '../types/game.js';
import { TrackDefinition } from '../track/types.js';

export interface WorldSnapshot {
  serverTime: number;
  phase: GamePhase;
  round: number;
  totalRounds: number;
  phaseTimeLeftSec: number;
  postFinishActive: boolean;
  postFinishTimeLeftSec: number;
  vehicles: VehicleNetState[];
  trapStates: TrapDynamicState[];
  powerUpBoxes: PowerUpBoxState[];
}

export interface RoomFullState {
  roomId: string;
  code: string;
  name: string;
  hostId: string;
  phase: GamePhase;
  round: number;
  totalRounds: number;
  phaseTimeLeftSec: number;
  settings: RoomSettings;
  track: TrackDefinition;
  players: PlayerInfo[];
  traps: TrapInstance[];
  undoStackCount: number;
  redoStackCount: number;
  chat: ChatMessage[];
}

export interface TrapEventNotification {
  trapInstanceId: string;
  trapId: TrapId;
  ownerId: string;
  ownerName: string;
  victimId: string;
  victimName: string;
  position: Vec3;
  hitWord: string;
}

export interface PlaceTrapPayload {
  trapId: TrapId;
  position: Vec3;
  rotationY: number;
}

export interface PlaceTrapResponse {
  ok: boolean;
  reason?: string;
  code?: string;
  trap?: TrapInstance;
  remainingCredits?: number;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: {
      playerName: string;
      roomName: string;
      password?: string;
      isPublic: boolean;
      customization: VehicleCustomization;
      settings?: Partial<RoomSettings>;
      customTrack?: TrackDefinition;
    },
    cb: (res: { ok: boolean; error?: string; playerId?: string; sessionToken?: string; room?: RoomFullState }) => void
  ) => void;

  'room:join': (
    payload: {
      codeOrId: string;
      playerName: string;
      password?: string;
      asSpectator?: boolean;
      customization: VehicleCustomization;
      sessionToken?: string;
    },
    cb: (res: { ok: boolean; error?: string; playerId?: string; sessionToken?: string; room?: RoomFullState }) => void
  ) => void;

  'room:quickMatch': (
    payload: {
      playerName: string;
      customization: VehicleCustomization;
    },
    cb: (res: { ok: boolean; error?: string; playerId?: string; sessionToken?: string; room?: RoomFullState }) => void
  ) => void;

  'room:leave': () => void;

  'room:list': (cb: (rooms: RoomSummary[]) => void) => void;

  'room:updateSettings': (settings: Partial<RoomSettings>) => void;

  'room:setCustomTrack': (track: TrackDefinition, cb: (res: { ok: boolean; error?: string }) => void) => void;

  'room:voteMap': (mapId: string) => void;

  'room:ready': (ready: boolean) => void;

  'room:startMatch': (cb?: (res: { ok: boolean; error?: string }) => void) => void;

  'room:updateCustomization': (customization: VehicleCustomization) => void;

  'room:kickPlayer': (targetPlayerId: string) => void;

  'room:mutePlayer': (targetPlayerId: string) => void;

  'build:placeTrap': (
    payload: PlaceTrapPayload,
    cb: (res: PlaceTrapResponse) => void
  ) => void;

  'build:removeTrap': (
    trapInstanceId: string,
    cb: (res: { ok: boolean; error?: string; remainingCredits?: number }) => void
  ) => void;

  'build:undo': (cb: (res: { ok: boolean; remainingCredits?: number }) => void) => void;

  'build:redo': (cb: (res: { ok: boolean; remainingCredits?: number }) => void) => void;

  'build:ready': (ready: boolean) => void;

  'race:input': (input: InputFrame) => void;

  'race:triggerTrap': (trapInstanceId: string) => void;

  'race:horn': () => void;

  'chat:send': (text: string) => void;

  'chat:emoji': (emoji: string) => void;

  'net:ping': (clientTs: number, cb: (clientTs: number, serverTs: number) => void) => void;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomFullState) => void;
  'room:playerJoined': (player: PlayerInfo) => void;
  'room:playerLeft': (playerId: string) => void;
  'room:kicked': (reason: string) => void;
  'room:phaseChanged': (payload: {
    phase: GamePhase;
    round: number;
    totalRounds: number;
    phaseTimeLeftSec: number;
    players: PlayerInfo[];
    traps: TrapInstance[];
  }) => void;
  'build:trapAdded': (trap: TrapInstance) => void;
  'build:trapRemoved': (trapInstanceId: string) => void;
  'build:creditsUpdated': (payload: { playerId: string; credits: number }) => void;
  'race:snapshot': (snapshot: WorldSnapshot) => void;
  'race:trapEvent': (event: TrapEventNotification) => void;
  'race:horn': (payload: { playerId: string; hornId: string }) => void;
  'race:countdownTick': (count: number) => void; // 3, 2, 1, 0 (GO)
  'round:results': (results: RoundResultData) => void;
  'match:results': (results: MatchResultData) => void;
  'chat:message': (msg: ChatMessage) => void;
  'chat:emoji': (payload: { playerId: string; playerName: string; emoji: string }) => void;
  'error:toast': (message: string) => void;
}
