import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DailyChallenge,
  PlayerProfile,
  TrackDefinition,
  createDefaultCustomization,
} from '@rouzrun/shared';

function defaultChallenges(): DailyChallenge[] {
  return [
    {
      id: 'dc_races',
      title: 'Island Hopper',
      description: 'Complete 3 multiplayer or practice races',
      target: 3,
      progress: 0,
      rewardCoins: 150,
      rewardXp: 120,
      completed: false,
    },
    {
      id: 'dc_traps',
      title: 'Prankster',
      description: 'Catch opponents with your traps 5 times',
      target: 5,
      progress: 0,
      rewardCoins: 200,
      rewardXp: 180,
      completed: false,
    },
    {
      id: 'dc_stunts',
      title: 'Sky Acrobat',
      description: 'Perform 4 aerial stunts off ramps',
      target: 4,
      progress: 0,
      rewardCoins: 120,
      rewardXp: 100,
      completed: false,
    },
  ];
}

export class GameDatabase {
  private db: DatabaseSync;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'rouzrun.db');
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS players (
        player_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        coins INTEGER NOT NULL DEFAULT 100,
        xp INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 1,
        races_played INTEGER NOT NULL DEFAULT 0,
        races_won INTEGER NOT NULL DEFAULT 0,
        traps_landed INTEGER NOT NULL DEFAULT 0,
        stunts_performed INTEGER NOT NULL DEFAULT 0,
        active_title TEXT NOT NULL DEFAULT 'Rookie Racer',
        unlocked_titles_json TEXT NOT NULL,
        achievements_json TEXT NOT NULL,
        challenges_json TEXT NOT NULL,
        customization_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS custom_maps (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        author TEXT NOT NULL,
        theme TEXT NOT NULL,
        definition_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS bans (
        identifier TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS match_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_name TEXT NOT NULL,
        map_id TEXT NOT NULL,
        winner_name TEXT NOT NULL,
        player_count INTEGER NOT NULL,
        finished_at INTEGER NOT NULL
      );
    `);
  }

  getOrCreateProfile(playerId: string, name?: string): PlayerProfile {
    const row = this.db
      .prepare('SELECT * FROM players WHERE player_id = ?')
      .get(playerId) as Record<string, unknown> | undefined;

    if (row) {
      return {
        playerId: String(row.player_id),
        name: String(row.name),
        coins: Number(row.coins),
        xp: Number(row.xp),
        level: Number(row.level),
        racesPlayed: Number(row.races_played),
        racesWon: Number(row.races_won),
        trapsLanded: Number(row.traps_landed),
        stuntsPerformed: Number(row.stunts_performed),
        activeTitle: String(row.active_title),
        unlockedTitles: JSON.parse(String(row.unlocked_titles_json)),
        achievements: JSON.parse(String(row.achievements_json)),
        dailyChallenges: JSON.parse(String(row.challenges_json)),
        customization: JSON.parse(String(row.customization_json)),
      };
    }

    const profile: PlayerProfile = {
      playerId,
      name: (name || 'Racer').slice(0, 18),
      coins: 100,
      xp: 0,
      level: 1,
      racesPlayed: 0,
      racesWon: 0,
      trapsLanded: 0,
      stuntsPerformed: 0,
      activeTitle: 'Rookie Racer',
      unlockedTitles: ['Rookie Racer'],
      achievements: [],
      dailyChallenges: defaultChallenges(),
      customization: createDefaultCustomization(Math.floor(Math.random() * 12)),
    };

    this.saveProfile(profile);
    return profile;
  }

  saveProfile(profile: PlayerProfile): void {
    this.db
      .prepare(
        `INSERT INTO players (
          player_id, name, coins, xp, level, races_played, races_won,
          traps_landed, stunts_performed, active_title, unlocked_titles_json,
          achievements_json, challenges_json, customization_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(player_id) DO UPDATE SET
          name = excluded.name,
          coins = excluded.coins,
          xp = excluded.xp,
          level = excluded.level,
          races_played = excluded.races_played,
          races_won = excluded.races_won,
          traps_landed = excluded.traps_landed,
          stunts_performed = excluded.stunts_performed,
          active_title = excluded.active_title,
          unlocked_titles_json = excluded.unlocked_titles_json,
          achievements_json = excluded.achievements_json,
          challenges_json = excluded.challenges_json,
          customization_json = excluded.customization_json,
          updated_at = excluded.updated_at`
      )
      .run(
        profile.playerId,
        profile.name,
        profile.coins,
        profile.xp,
        profile.level,
        profile.racesPlayed,
        profile.racesWon,
        profile.trapsLanded,
        profile.stuntsPerformed,
        profile.activeTitle,
        JSON.stringify(profile.unlockedTitles),
        JSON.stringify(profile.achievements),
        JSON.stringify(profile.dailyChallenges),
        JSON.stringify(profile.customization),
        Date.now()
      );
  }

  awardMatchProgress(params: {
    playerId: string;
    name: string;
    won: boolean;
    trapsLanded: number;
    stunts: number;
  }): PlayerProfile {
    const p = this.getOrCreateProfile(params.playerId, params.name);
    p.name = params.name.slice(0, 18);
    p.racesPlayed += 1;
    if (params.won) p.racesWon += 1;
    p.trapsLanded += params.trapsLanded;
    p.stuntsPerformed += params.stunts;

    let earnedCoins = params.won ? 120 : 50;
    let earnedXp = params.won ? 160 : 75;

    for (const ch of p.dailyChallenges) {
      if (ch.completed) continue;
      if (ch.id === 'dc_races') ch.progress = Math.min(ch.target, ch.progress + 1);
      if (ch.id === 'dc_traps') ch.progress = Math.min(ch.target, ch.progress + params.trapsLanded);
      if (ch.id === 'dc_stunts') ch.progress = Math.min(ch.target, ch.progress + params.stunts);
      if (ch.progress >= ch.target) {
        ch.completed = true;
        earnedCoins += ch.rewardCoins;
        earnedXp += ch.rewardXp;
      }
    }

    p.coins += earnedCoins;
    p.xp += earnedXp;
    p.level = Math.max(1, 1 + Math.floor(p.xp / 250));

    if (p.racesWon >= 1 && !p.unlockedTitles.includes('Island Champion')) {
      p.unlockedTitles.push('Island Champion');
    }
    if (p.trapsLanded >= 5 && !p.unlockedTitles.includes('Trap Trickster')) {
      p.unlockedTitles.push('Trap Trickster');
    }
    if (p.racesPlayed >= 1 && !p.achievements.includes('first_race')) {
      p.achievements.push('first_race');
    }
    if (p.racesWon >= 1 && !p.achievements.includes('first_win')) {
      p.achievements.push('first_win');
    }

    this.saveProfile(p);
    return p;
  }

  getTopLeaderboard(limit = 25): Array<{
    playerId: string;
    name: string;
    level: number;
    racesPlayed: number;
    racesWon: number;
    trapsLanded: number;
    xp: number;
  }> {
    const rows = this.db
      .prepare(
        `SELECT player_id, name, level, races_played, races_won, traps_landed, xp
         FROM players ORDER BY xp DESC LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      playerId: String(r.player_id),
      name: String(r.name),
      level: Number(r.level),
      racesPlayed: Number(r.races_played),
      racesWon: Number(r.races_won),
      trapsLanded: Number(r.traps_landed),
      xp: Number(r.xp),
    }));
  }

  saveCustomMap(track: TrackDefinition, author: string): void {
    this.db
      .prepare(
        `INSERT INTO custom_maps (id, name, author, theme, definition_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           theme = excluded.theme,
           definition_json = excluded.definition_json`
      )
      .run(track.id, track.name, author, track.theme, JSON.stringify(track), Date.now());
  }

  listCustomMaps(): Array<{ id: string; name: string; author: string; theme: string; definition: TrackDefinition }> {
    const rows = this.db
      .prepare('SELECT id, name, author, theme, definition_json FROM custom_maps ORDER BY created_at DESC LIMIT 50')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      author: String(r.author),
      theme: String(r.theme),
      definition: JSON.parse(String(r.definition_json)),
    }));
  }

  logMatch(roomName: string, mapId: string, winnerName: string, playerCount: number): void {
    this.db
      .prepare(
        'INSERT INTO match_logs (room_name, map_id, winner_name, player_count, finished_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(roomName, mapId, winnerName, playerCount, Date.now());
  }

  isBanned(identifier: string): boolean {
    const row = this.db
      .prepare('SELECT identifier FROM bans WHERE identifier = ?')
      .get(identifier);
    return Boolean(row);
  }

  banIdentifier(identifier: string, reason: string): void {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO bans (identifier, reason, created_at) VALUES (?, ?, ?)'
      )
      .run(identifier, reason, Date.now());
  }

  unbanIdentifier(identifier: string): void {
    this.db.prepare('DELETE FROM bans WHERE identifier = ?').run(identifier);
  }

  listBans(): Array<{ identifier: string; reason: string; createdAt: number }> {
    const rows = this.db.prepare('SELECT * FROM bans ORDER BY created_at DESC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      identifier: String(r.identifier),
      reason: String(r.reason),
      createdAt: Number(r.created_at),
    }));
  }

  close(): void {
    this.db.close();
  }
}
