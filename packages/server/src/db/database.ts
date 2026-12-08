import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  CustomMapProject,
  DailyChallenge,
  MapRecordCategory,
  MapRecordEntry,
  MapRecordFilter,
  PlayerProfile,
  TrackDefinition,
  VehicleCustomization,
  VehicleModelId,
  WeatherKind,
  createDefaultCustomization,
} from '@rouzrun/shared';

export interface VerifiedAccount {
  accountId: string;
  googleSub: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  locale: 'en' | 'fa';
  coins: number;
  xp: number;
  level: number;
  racesPlayed: number;
  racesWon: number;
  trapsLanded: number;
  stuntsPerformed: number;
  activeTitle: string;
  unlockedTitles: string[];
  achievements: string[];
  dailyChallenges: DailyChallenge[];
  customization: VehicleCustomization;
  createdAt: number;
  updatedAt: number;
}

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

    this.ensureColumn('custom_maps', 'owner_id', "TEXT NOT NULL DEFAULT 'editor'");
    this.ensureColumn('custom_maps', 'version', 'INTEGER NOT NULL DEFAULT 1');
    this.ensureColumn('custom_maps', 'updated_at', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('custom_maps', 'project_json', 'TEXT');
    this.applyMigrations();
  }

  private applyMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
    `);
    const applied = new Set(
      (this.db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: number }>).map((r) =>
        Number(r.id)
      )
    );

    const runMigration = (id: number, name: string, sql: string) => {
      if (applied.has(id)) return;
      this.db.exec(sql);
      this.db
        .prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)')
        .run(id, name, Date.now());
    };

    runMigration(
      1,
      'create_verified_accounts_and_sessions',
      `
      CREATE TABLE IF NOT EXISTS accounts (
        account_id TEXT PRIMARY KEY,
        google_sub TEXT UNIQUE NOT NULL,
        email TEXT NOT NULL,
        display_name TEXT NOT NULL,
        avatar_url TEXT NOT NULL DEFAULT '',
        locale TEXT NOT NULL DEFAULT 'en',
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
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        session_id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS account_presets (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        name TEXT NOT NULL,
        settings_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS map_best_times (
        account_id TEXT NOT NULL,
        map_id TEXT NOT NULL,
        best_time_ms INTEGER NOT NULL,
        achieved_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, map_id)
      );
      `
    );

    runMigration(
      2,
      'create_map_records_and_indexes',
      `
      CREATE TABLE IF NOT EXISTS map_records (
        map_id TEXT NOT NULL,
        category TEXT NOT NULL,
        map_version INTEGER NOT NULL DEFAULT 1,
        account_id TEXT NOT NULL,
        player_name TEXT NOT NULL,
        vehicle_model_id TEXT NOT NULL,
        best_time_ms INTEGER NOT NULL,
        max_speed_kmh INTEGER NOT NULL DEFAULT 80,
        turbo_bonus_kmh INTEGER NOT NULL DEFAULT 20,
        turbo_duration_sec REAL NOT NULL DEFAULT 3,
        weather TEXT NOT NULL DEFAULT 'sunny',
        respawns_used INTEGER NOT NULL DEFAULT 0,
        config_fingerprint TEXT NOT NULL,
        recorded_at INTEGER NOT NULL,
        PRIMARY KEY (map_id, category, map_version, account_id)
      );

      CREATE INDEX IF NOT EXISTS idx_map_records_ranking
        ON map_records(map_id, category, map_version, best_time_ms ASC);
      `
    );
  }

  private ensureColumn(table: string, col: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${definition};`);
    }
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
    return this.getVerifiedLeaderboard(limit);
  }

  getVerifiedLeaderboard(limit = 25): Array<{
    playerId: string;
    name: string;
    level: number;
    racesPlayed: number;
    racesWon: number;
    trapsLanded: number;
    xp: number;
  }> {
    // Only authenticated Google accounts appear on the global persistent leaderboard (Guests are never stored/listed)
    const rows = this.db
      .prepare(
        `SELECT account_id, display_name, level, races_played, races_won, traps_landed, xp
         FROM accounts ORDER BY xp DESC LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      playerId: String(r.account_id),
      name: String(r.display_name),
      level: Number(r.level),
      racesPlayed: Number(r.races_played),
      racesWon: Number(r.races_won),
      trapsLanded: Number(r.traps_landed),
      xp: Number(r.xp),
    }));
  }

  private mapAccountRow(r: Record<string, unknown>): VerifiedAccount {
    return {
      accountId: String(r.account_id),
      googleSub: String(r.google_sub),
      email: String(r.email),
      displayName: String(r.display_name),
      avatarUrl: String(r.avatar_url ?? ''),
      locale: r.locale === 'fa' ? 'fa' : 'en',
      coins: Number(r.coins),
      xp: Number(r.xp),
      level: Number(r.level),
      racesPlayed: Number(r.races_played),
      racesWon: Number(r.races_won),
      trapsLanded: Number(r.traps_landed),
      stuntsPerformed: Number(r.stunts_performed),
      activeTitle: String(r.active_title),
      unlockedTitles: JSON.parse(String(r.unlocked_titles_json)),
      achievements: JSON.parse(String(r.achievements_json)),
      dailyChallenges: JSON.parse(String(r.challenges_json)),
      customization: JSON.parse(String(r.customization_json)),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    };
  }

  upsertGoogleAccount(identity: {
    sub: string;
    email: string;
    name: string;
    picture?: string;
  }): VerifiedAccount {
    const existing = this.db
      .prepare('SELECT * FROM accounts WHERE google_sub = ?')
      .get(identity.sub) as Record<string, unknown> | undefined;
    const now = Date.now();

    if (existing) {
      this.db
        .prepare('UPDATE accounts SET email = ?, avatar_url = ?, updated_at = ? WHERE account_id = ?')
        .run(identity.email, identity.picture ?? String(existing.avatar_url ?? ''), now, String(existing.account_id));
      return this.getAccountById(String(existing.account_id))!;
    }

    const accountId = `acc_${crypto.randomUUID().slice(0, 12)}`;
    const unlockedTitles = ['Rookie Racer'];
    const achievements: string[] = [];
    const dailyChallenges = defaultChallenges();
    const customization = createDefaultCustomization(0);

    this.db
      .prepare(
        `INSERT INTO accounts (
          account_id, google_sub, email, display_name, avatar_url, locale,
          coins, xp, level, races_played, races_won, traps_landed, stunts_performed,
          active_title, unlocked_titles_json, achievements_json, challenges_json, customization_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'en', 100, 0, 1, 0, 0, 0, 0, 'Rookie Racer', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        accountId,
        identity.sub,
        identity.email,
        identity.name.slice(0, 18) || 'Racer',
        identity.picture ?? '',
        JSON.stringify(unlockedTitles),
        JSON.stringify(achievements),
        JSON.stringify(dailyChallenges),
        JSON.stringify(customization),
        now,
        now
      );

    return this.getAccountById(accountId)!;
  }

  getAccountById(accountId: string): VerifiedAccount | null {
    const row = this.db
      .prepare('SELECT * FROM accounts WHERE account_id = ?')
      .get(accountId) as Record<string, unknown> | undefined;
    return row ? this.mapAccountRow(row) : null;
  }

  updateAccountProfile(
    accountId: string,
    patch: { displayName?: string; locale?: 'en' | 'fa'; activeTitle?: string; customization?: VehicleCustomization }
  ): VerifiedAccount | null {
    const existing = this.getAccountById(accountId);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE accounts SET display_name = ?, locale = ?, active_title = ?, customization_json = ?, updated_at = ?
         WHERE account_id = ?`
      )
      .run(
        patch.displayName ? patch.displayName.slice(0, 18) : existing.displayName,
        patch.locale === 'fa' ? 'fa' : patch.locale === 'en' ? 'en' : existing.locale,
        patch.activeTitle ?? existing.activeTitle,
        JSON.stringify(patch.customization ?? existing.customization),
        now,
        accountId
      );
    return this.getAccountById(accountId);
  }

  createAuthSession(accountId: string, ttlMs = 14 * 24 * 60 * 60 * 1000): string {
    const sessionId = crypto.randomUUID();
    const now = Date.now();
    this.db
      .prepare('INSERT INTO auth_sessions (session_id, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sessionId, accountId, now + ttlMs, now);
    return sessionId;
  }

  getSessionAccount(sessionId: string): VerifiedAccount | null {
    const row = this.db
      .prepare('SELECT account_id, expires_at FROM auth_sessions WHERE session_id = ?')
      .get(sessionId) as { account_id?: string; expires_at?: number } | undefined;
    if (!row || !row.account_id) return null;
    if (Number(row.expires_at ?? 0) < Date.now()) {
      this.deleteAuthSession(sessionId);
      return null;
    }
    return this.getAccountById(String(row.account_id));
  }

  deleteAuthSession(sessionId: string): void {
    this.db.prepare('DELETE FROM auth_sessions WHERE session_id = ?').run(sessionId);
  }

  deleteAccountCascade(accountId: string): boolean {
    this.db.prepare('DELETE FROM auth_sessions WHERE account_id = ?').run(accountId);
    this.db.prepare('DELETE FROM account_presets WHERE account_id = ?').run(accountId);
    this.db.prepare('DELETE FROM map_best_times WHERE account_id = ?').run(accountId);
    this.db.prepare('DELETE FROM map_records WHERE account_id = ?').run(accountId);
    const res = this.db.prepare('DELETE FROM accounts WHERE account_id = ?').run(accountId);
    return Number(res.changes ?? 0) > 0;
  }

  awardAccountMatchProgress(params: {
    accountId: string;
    won: boolean;
    trapsLanded: number;
    stunts: number;
  }): void {
    const acc = this.getAccountById(params.accountId);
    if (!acc) return;
    let earnedCoins = params.won ? 120 : 50;
    let earnedXp = params.won ? 160 : 75;
    for (const ch of acc.dailyChallenges) {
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
    const nextXp = acc.xp + earnedXp;
    const nextLevel = Math.max(1, 1 + Math.floor(nextXp / 250));
    const unlocked = [...acc.unlockedTitles];
    if (acc.racesWon + (params.won ? 1 : 0) >= 1 && !unlocked.includes('Island Champion')) {
      unlocked.push('Island Champion');
    }
    if (acc.trapsLanded + params.trapsLanded >= 5 && !unlocked.includes('Trap Trickster')) {
      unlocked.push('Trap Trickster');
    }
    const ach = [...acc.achievements];
    if (!ach.includes('first_race')) ach.push('first_race');
    if (params.won && !ach.includes('first_win')) ach.push('first_win');

    this.db
      .prepare(
        `UPDATE accounts SET
           coins = ?, xp = ?, level = ?, races_played = ?, races_won = ?,
           traps_landed = ?, stunts_performed = ?, unlocked_titles_json = ?,
           achievements_json = ?, challenges_json = ?, updated_at = ?
         WHERE account_id = ?`
      )
      .run(
        acc.coins + earnedCoins,
        nextXp,
        nextLevel,
        acc.racesPlayed + 1,
        acc.racesWon + (params.won ? 1 : 0),
        acc.trapsLanded + params.trapsLanded,
        acc.stuntsPerformed + params.stunts,
        JSON.stringify(unlocked),
        JSON.stringify(ach),
        JSON.stringify(acc.dailyChallenges),
        Date.now(),
        params.accountId
      );
  }

  saveCustomMap(
    track: TrackDefinition,
    author: string,
    ownerId = 'editor',
    project?: CustomMapProject
  ): { id: string; version: number } {
    const now = Date.now();
    const existing = this.db
      .prepare('SELECT version FROM custom_maps WHERE id = ?')
      .get(track.id) as { version?: number } | undefined;
    const nextVer = existing ? Number(existing.version ?? 1) + 1 : 1;

    this.db
      .prepare(
        `INSERT INTO custom_maps (id, name, author, theme, definition_json, created_at, owner_id, version, updated_at, project_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           author = excluded.author,
           theme = excluded.theme,
           definition_json = excluded.definition_json,
           version = custom_maps.version + 1,
           updated_at = excluded.updated_at,
           project_json = COALESCE(excluded.project_json, custom_maps.project_json)`
      )
      .run(
        track.id,
        track.name,
        author,
        track.theme,
        JSON.stringify(track),
        now,
        ownerId,
        nextVer,
        now,
        project ? JSON.stringify(project) : null
      );
    return { id: track.id, version: nextVer };
  }

  countCustomMapsByOwner(ownerId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM custom_maps WHERE owner_id = ?')
      .get(ownerId) as { cnt?: number } | undefined;
    return Number(row?.cnt ?? 0);
  }

  getCustomMap(
    id: string
  ): {
    id: string;
    name: string;
    author: string;
    ownerId: string;
    theme: string;
    version: number;
    updatedAt: number;
    definition: TrackDefinition;
    project?: CustomMapProject;
  } | null {
    const r = this.db
      .prepare(
        'SELECT id, name, author, owner_id, theme, version, updated_at, created_at, definition_json, project_json FROM custom_maps WHERE id = ?'
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      name: String(r.name),
      author: String(r.author),
      ownerId: String(r.owner_id ?? 'editor'),
      theme: String(r.theme),
      version: Number(r.version ?? 1),
      updatedAt: Number(r.updated_at || r.created_at || Date.now()),
      definition: JSON.parse(String(r.definition_json)),
      project: r.project_json ? JSON.parse(String(r.project_json)) : undefined,
    };
  }

  deleteCustomMap(id: string): boolean {
    const res = this.db.prepare('DELETE FROM custom_maps WHERE id = ?').run(id);
    return Number(res.changes ?? 0) > 0;
  }

  listCustomMaps(): Array<{
    id: string;
    name: string;
    author: string;
    ownerId: string;
    theme: string;
    version: number;
    updatedAt: number;
    definition: TrackDefinition;
    project?: CustomMapProject;
  }> {
    const rows = this.db
      .prepare(
        'SELECT id, name, author, owner_id, theme, version, updated_at, created_at, definition_json, project_json FROM custom_maps ORDER BY COALESCE(NULLIF(updated_at, 0), created_at) DESC LIMIT 80'
      )
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      author: String(r.author),
      ownerId: String(r.owner_id ?? 'editor'),
      theme: String(r.theme),
      version: Number(r.version ?? 1),
      updatedAt: Number(r.updated_at || r.created_at || Date.now()),
      definition: JSON.parse(String(r.definition_json)),
      project: r.project_json ? JSON.parse(String(r.project_json)) : undefined,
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

  upsertMapRecord(params: {
    mapId: string;
    category: MapRecordCategory;
    mapVersion: number;
    accountId: string;
    playerName: string;
    vehicleModelId: VehicleModelId;
    timeMs: number;
    maxSpeedKmh?: number;
    turboSpeedBonusKmh?: number;
    turboDurationSec?: number;
    respawnsUsed?: number;
    weather: WeatherKind;
    configFingerprint: string;
  }): {
    isNewPb: boolean;
    previousBestMs: number | null;
    rank: number;
    entry: MapRecordEntry;
  } {
    const cleanTimeMs = Math.round(params.timeMs);
    if (!Number.isFinite(cleanTimeMs) || cleanTimeMs < 3000) {
      throw new Error('Invalid record finish time.');
    }
    const cleanName = (params.playerName || 'Racer').trim().slice(0, 18) || 'Racer';
    const now = Date.now();
    const mapVer = Math.max(1, Math.round(params.mapVersion));
    const maxSpd = Math.round(params.maxSpeedKmh ?? 80);
    const tbBonus = Math.round(params.turboSpeedBonusKmh ?? 20);
    const tbDur = Number(params.turboDurationSec ?? 3);
    const rspUsed = Math.max(0, Math.round(params.respawnsUsed ?? 0));

    const existing = this.db
      .prepare(
        `SELECT best_time_ms, vehicle_model_id, max_speed_kmh, turbo_bonus_kmh, turbo_duration_sec,
                weather, respawns_used, config_fingerprint, recorded_at, player_name
         FROM map_records
         WHERE map_id = ? AND category = ? AND map_version = ? AND account_id = ?`
      )
      .get(params.mapId, params.category, mapVer, params.accountId) as
      | {
          best_time_ms: number;
          vehicle_model_id: string;
          max_speed_kmh: number;
          turbo_bonus_kmh: number;
          turbo_duration_sec: number;
          weather: string;
          respawns_used: number;
          config_fingerprint: string;
          recorded_at: number;
          player_name: string;
        }
      | undefined;

    const prevBest = existing ? Number(existing.best_time_ms) : null;
    const isNewPb = prevBest === null || cleanTimeMs < prevBest;

    if (isNewPb) {
      this.db
        .prepare(
          `INSERT INTO map_records (
            map_id, category, map_version, account_id, player_name,
            vehicle_model_id, best_time_ms, max_speed_kmh, turbo_bonus_kmh,
            turbo_duration_sec, weather, respawns_used, config_fingerprint, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(map_id, category, map_version, account_id) DO UPDATE SET
            player_name = excluded.player_name,
            vehicle_model_id = excluded.vehicle_model_id,
            best_time_ms = excluded.best_time_ms,
            max_speed_kmh = excluded.max_speed_kmh,
            turbo_bonus_kmh = excluded.turbo_bonus_kmh,
            turbo_duration_sec = excluded.turbo_duration_sec,
            weather = excluded.weather,
            respawns_used = excluded.respawns_used,
            config_fingerprint = excluded.config_fingerprint,
            recorded_at = excluded.recorded_at`
        )
        .run(
          params.mapId,
          params.category,
          mapVer,
          params.accountId,
          cleanName,
          params.vehicleModelId,
          cleanTimeMs,
          maxSpd,
          tbBonus,
          tbDur,
          params.weather,
          rspUsed,
          params.configFingerprint,
          now
        );
    }

    const effTime = isNewPb ? cleanTimeMs : (prevBest as number);
    const betterRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM map_records
         WHERE map_id = ? AND category = ? AND map_version = ? AND best_time_ms < ?`
      )
      .get(params.mapId, params.category, mapVer, effTime) as { cnt?: number } | undefined;
    const rank = Number(betterRow?.cnt ?? 0) + 1;

    return {
      isNewPb,
      previousBestMs: prevBest,
      rank,
      entry: {
        mapId: params.mapId,
        category: params.category,
        mapVersion: mapVer,
        playerId: params.accountId,
        username: isNewPb ? cleanName : String(existing?.player_name ?? cleanName),
        vehicleModel: (isNewPb
          ? params.vehicleModelId
          : String(existing?.vehicle_model_id ?? params.vehicleModelId)) as VehicleModelId,
        bestTimeMs: effTime,
        maxSpeedKmh: isNewPb ? maxSpd : Number(existing?.max_speed_kmh ?? maxSpd),
        turboSpeedBonusKmh: isNewPb ? tbBonus : Number(existing?.turbo_bonus_kmh ?? tbBonus),
        turboDurationSec: isNewPb ? tbDur : Number(existing?.turbo_duration_sec ?? tbDur),
        weather: (isNewPb ? params.weather : String(existing?.weather ?? params.weather)) as WeatherKind,
        respawnsUsed: isNewPb ? rspUsed : Number(existing?.respawns_used ?? rspUsed),
        configFingerprint: isNewPb
          ? params.configFingerprint
          : String(existing?.config_fingerprint ?? params.configFingerprint),
        achievedAt: isNewPb ? now : Number(existing?.recorded_at ?? now),
      },
    };
  }

  getMapRecords(params: {
    mapId: string;
    category?: MapRecordCategory;
    period?: MapRecordFilter;
    accountId?: string;
    mapVersion?: number;
    limit?: number;
  }): MapRecordEntry[] {
    const category: MapRecordCategory = params.category ?? 'official_time_trial';
    const period: MapRecordFilter = params.period ?? 'all_time';
    const limit = Math.max(1, Math.min(100, Math.round(params.limit ?? 25)));

    if (period === 'personal' && !params.accountId) {
      return [];
    }

    const clauses: string[] = ['map_id = ?', 'category = ?'];
    const args: Array<string | number> = [params.mapId, category];

    if (typeof params.mapVersion === 'number' && params.mapVersion > 0) {
      clauses.push('map_version = ?');
      args.push(Math.round(params.mapVersion));
    }
    if (period === 'weekly') {
      clauses.push('recorded_at >= ?');
      args.push(Date.now() - 7 * 86_400_000);
    } else if (period === 'monthly') {
      clauses.push('recorded_at >= ?');
      args.push(Date.now() - 30 * 86_400_000);
    } else if (period === 'personal' && params.accountId) {
      clauses.push('account_id = ?');
      args.push(params.accountId);
    }

    args.push(limit);
    const sql = `SELECT * FROM map_records WHERE ${clauses.join(' AND ')} ORDER BY best_time_ms ASC, recorded_at ASC LIMIT ?`;
    const rows = this.db.prepare(sql).all(...args) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      mapId: String(r.map_id),
      category: String(r.category) as MapRecordCategory,
      mapVersion: Number(r.map_version ?? 1),
      playerId: String(r.account_id),
      username: String(r.player_name),
      vehicleModel: String(r.vehicle_model_id) as VehicleModelId,
      bestTimeMs: Number(r.best_time_ms),
      maxSpeedKmh: Number(r.max_speed_kmh ?? 80),
      turboSpeedBonusKmh: Number(r.turbo_bonus_kmh ?? 20),
      turboDurationSec: Number(r.turbo_duration_sec ?? 3),
      weather: String(r.weather) as WeatherKind,
      respawnsUsed: Number(r.respawns_used ?? 0),
      configFingerprint: String(r.config_fingerprint),
      achievedAt: Number(r.recorded_at),
    }));
  }

  getMapRecordsSummary(
    accountId?: string
  ): Record<string, { wrTimeMs: number | null; wrHolder: string | null; personalBestMs: number | null }> {
    const wrRows = this.db
      .prepare(
        `SELECT mr.map_id, mr.best_time_ms, mr.player_name
         FROM map_records mr
         INNER JOIN (
           SELECT map_id, MIN(best_time_ms) AS min_t
           FROM map_records
           WHERE category = 'official_time_trial'
           GROUP BY map_id
         ) best ON best.map_id = mr.map_id AND best.min_t = mr.best_time_ms AND mr.category = 'official_time_trial'
         ORDER BY mr.recorded_at ASC`
      )
      .all() as Array<{ map_id: string; best_time_ms: number; player_name: string }>;

    const out: Record<
      string,
      { wrTimeMs: number | null; wrHolder: string | null; personalBestMs: number | null }
    > = {};
    for (const r of wrRows) {
      if (!out[r.map_id]) {
        out[r.map_id] = {
          wrTimeMs: Number(r.best_time_ms),
          wrHolder: String(r.player_name),
          personalBestMs: null,
        };
      }
    }

    if (accountId) {
      const pbRows = this.db
        .prepare(
          `SELECT map_id, MIN(best_time_ms) AS min_t
           FROM map_records
           WHERE account_id = ?
           GROUP BY map_id`
        )
        .all(accountId) as Array<{ map_id: string; min_t: number }>;
      for (const pb of pbRows) {
        if (!out[pb.map_id]) {
          out[pb.map_id] = { wrTimeMs: null, wrHolder: null, personalBestMs: Number(pb.min_t) };
        } else {
          out[pb.map_id].personalBestMs = Number(pb.min_t);
        }
      }
    }
    return out;
  }

  close(): void {
    this.db.close();
  }
}
