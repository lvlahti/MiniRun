import crypto from 'node:crypto';
import { RoomSettings, RoomSummary, TrackDefinition, VehicleCustomization } from '@rouzrun/shared';
import { Server } from 'socket.io';
import { GameDatabase } from '../db/database.js';
import { GameRoom } from './GameRoom.js';

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export class RoomManager {
  private rooms = new Map<string, GameRoom>();
  private codeToRoomId = new Map<string, string>();
  private io: Server | null;
  private db: GameDatabase | null;

  constructor(io: Server | null, db: GameDatabase | null) {
    this.io = io;
    this.db = db;
  }

  createRoom(params: {
    roomName: string;
    password?: string;
    isPublic: boolean;
    settings?: Partial<RoomSettings>;
    customTrack?: TrackDefinition;
  }): GameRoom {
    const id = `room_${crypto.randomUUID().slice(0, 8)}`;
    let code = generateInviteCode();
    while (this.codeToRoomId.has(code)) {
      code = generateInviteCode();
    }

    const room = new GameRoom({
      id,
      code,
      name: params.roomName,
      password: params.password,
      isPublic: params.isPublic,
      settings: params.settings,
      customTrack: params.customTrack,
      io: this.io,
      db: this.db,
      onEmpty: (roomId) => this.deleteRoom(roomId),
    });

    this.rooms.set(id, room);
    this.codeToRoomId.set(code, id);
    return room;
  }

  findRoom(codeOrId: string): GameRoom | undefined {
    const upper = codeOrId.trim().toUpperCase();
    const byCode = this.codeToRoomId.get(upper);
    if (byCode) return this.rooms.get(byCode);
    return this.rooms.get(codeOrId.trim());
  }

  listPublicRooms(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.settings.isPublic) {
        out.push(room.getSummary());
      }
    }
    return out;
  }

  findQuickMatchRoom(playerName: string, customization: VehicleCustomization): GameRoom {
    for (const room of this.rooms.values()) {
      if (
        room.settings.isPublic &&
        !room.password &&
        room.phase === 'lobby' &&
        room.playerCount < room.settings.maxPlayers
      ) {
        return room;
      }
    }
    const room = this.createRoom({
      roomName: `${playerName.slice(0, 12)}'s Sky Party`,
      isPublic: true,
    });
    void customization;
    return room;
  }

  deleteRoom(roomId: string): void {
    const r = this.rooms.get(roomId);
    if (!r) return;
    r.destroy();
    this.codeToRoomId.delete(r.code);
    this.rooms.delete(roomId);
  }

  getStats(): {
    roomCount: number;
    onlinePlayers: number;
    activeMatches: number;
    rooms: RoomSummary[];
  } {
    let onlinePlayers = 0;
    let activeMatches = 0;
    const rooms: RoomSummary[] = [];
    for (const r of this.rooms.values()) {
      onlinePlayers += r.playerCount;
      if (r.phase !== 'lobby') activeMatches += 1;
      rooms.push(r.getSummary());
    }
    return {
      roomCount: this.rooms.size,
      onlinePlayers,
      activeMatches,
      rooms,
    };
  }
}
