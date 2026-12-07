import { io, Socket } from 'socket.io-client';
import {
  ClientToServerEvents,
  InputFrame,
  PlaceTrapPayload,
  PlaceTrapResponse,
  RoomFullState,
  RoomSettings,
  RoomSummary,
  ServerToClientEvents,
  TrackDefinition,
  VehicleCustomization,
} from '@rouzrun/shared';

function resolveServerBase(): { url: string; socketPath: string; apiBase: string } {
  const envUrl = import.meta.env.VITE_SERVER_URL as string | undefined;
  const rawBase = (import.meta.env.BASE_URL || '/').trim();
  const baseUrl = rawBase === './' || rawBase === '/' ? '' : rawBase.replace(/\/+$/, '');
  const url = envUrl || window.location.origin;
  const socketPath = baseUrl ? `${baseUrl}/socket.io` : '/socket.io';
  const apiBase = envUrl ? envUrl.replace(/\/+$/, '') : baseUrl;
  return { url, socketPath, apiBase };
}

export class NetworkClient {
  socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  readonly apiBase: string;
  playerId: string | null = null;
  sessionToken: string | null = null;
  pingMs = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const cfg = resolveServerBase();
    this.apiBase = cfg.apiBase;
    this.socket = io(cfg.url, {
      path: cfg.socketPath,
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });

    this.socket.on('connect', () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        const t0 = Date.now();
        this.socket.emit('net:ping', t0, (sentAt) => {
          this.pingMs = Math.max(1, Date.now() - sentAt);
        });
      }, 3000);
    });
  }

  createRoom(payload: {
    playerName: string;
    roomName: string;
    password?: string;
    isPublic: boolean;
    customization: VehicleCustomization;
    settings?: Partial<RoomSettings>;
    customTrack?: TrackDefinition;
  }): Promise<{ ok: boolean; error?: string; room?: RoomFullState }> {
    return new Promise((resolve) => {
      this.socket.emit('room:create', payload, (res) => {
        if (res.ok && res.playerId) {
          this.playerId = res.playerId;
          this.sessionToken = res.sessionToken ?? null;
        }
        resolve(res);
      });
    });
  }

  joinRoom(payload: {
    codeOrId: string;
    playerName: string;
    password?: string;
    asSpectator?: boolean;
    customization: VehicleCustomization;
  }): Promise<{ ok: boolean; error?: string; room?: RoomFullState }> {
    return new Promise((resolve) => {
      this.socket.emit('room:join', payload, (res) => {
        if (res.ok && res.playerId) {
          this.playerId = res.playerId;
          this.sessionToken = res.sessionToken ?? null;
        }
        resolve(res);
      });
    });
  }

  quickMatch(payload: {
    playerName: string;
    customization: VehicleCustomization;
  }): Promise<{ ok: boolean; error?: string; room?: RoomFullState }> {
    return new Promise((resolve) => {
      this.socket.emit('room:quickMatch', payload, (res) => {
        if (res.ok && res.playerId) {
          this.playerId = res.playerId;
          this.sessionToken = res.sessionToken ?? null;
        }
        resolve(res);
      });
    });
  }

  listRooms(): Promise<RoomSummary[]> {
    return new Promise((resolve) => {
      this.socket.emit('room:list', (rooms) => resolve(rooms));
    });
  }

  leaveRoom(): void {
    this.socket.emit('room:leave');
    this.playerId = null;
  }

  placeTrap(payload: PlaceTrapPayload): Promise<PlaceTrapResponse> {
    return new Promise((resolve) => {
      this.socket.emit('build:placeTrap', payload, resolve);
    });
  }

  removeTrap(trapId: string): Promise<{ ok: boolean; error?: string; remainingCredits?: number }> {
    return new Promise((resolve) => {
      this.socket.emit('build:removeTrap', trapId, resolve);
    });
  }

  undoBuild(): Promise<{ ok: boolean; remainingCredits?: number }> {
    return new Promise((resolve) => {
      this.socket.emit('build:undo', resolve);
    });
  }

  redoBuild(): Promise<{ ok: boolean; remainingCredits?: number }> {
    return new Promise((resolve) => {
      this.socket.emit('build:redo', resolve);
    });
  }

  sendInput(input: InputFrame): void {
    this.socket.emit('race:input', input);
  }
}
