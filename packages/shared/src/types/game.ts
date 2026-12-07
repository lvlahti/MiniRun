export type GamePhase =
  | 'lobby'
  | 'building'
  | 'countdown'
  | 'racing'
  | 'round_results'
  | 'match_results';

export type GameMode =
  | 'trap_race'
  | 'classic_race'
  | 'extreme_deathrun'
  | 'time_trial'
  | 'practice';

export type RoomPreset =
  | 'casual'
  | 'competitive'
  | 'chaos'
  | 'beginner'
  | 'hardcore';

export type MapTheme =
  | 'sky_islands'
  | 'candy_chaos'
  | 'lava_factory'
  | 'neon_city'
  | 'frozen_madness'
  | 'jungle_ruins'
  | 'space_station'
  | 'toy_room'
  | 'pirate_island'
  | 'cartoon_city';

export type TrapTier = 'basic' | 'medium' | 'powerful' | 'extreme';

export type TrapId =
  | 'rotating_hammer'
  | 'spinning_blade'
  | 'wrecking_ball'
  | 'hydraulic_crusher'
  | 'laser_barrier'
  | 'wind_fan'
  | 'spring_launcher'
  | 'collapsing_platform'
  | 'oil_spill'
  | 'ice_generator'
  | 'rolling_boulder'
  | 'boxing_glove'
  | 'magnetic_pull'
  | 'moving_wall'
  | 'rotating_road'
  | 'reverse_conveyor'
  | 'anti_gravity'
  | 'explosive_mine'
  | 'color_ball_cannon'
  | 'teleport_portal';

export type VehicleModelId =
  | 'sports'
  | 'monster_truck'
  | 'go_kart'
  | 'pickup'
  | 'buggy'
  | 'futuristic'
  | 'police'
  | 'minibus'
  | 'banana'
  | 'shopping_cart'
  | 'toy_car'
  | 'retro_racer';

export type WheelStyle = 'chunky' | 'sport' | 'offroad' | 'neon' | 'retro';
export type SpoilerStyle = 'none' | 'wing' | 'ducktail' | 'rocket' | 'double';
export type HatStyle = 'none' | 'crown' | 'propeller' | 'party' | 'horns' | 'halo';
export type HornId = 'classic' | 'clown' | 'airhorn' | 'musical' | 'laser';
export type VictoryAnim = 'spin' | 'bounce' | 'backflip' | 'confetti_pop';

export interface VehicleCustomization {
  modelId: VehicleModelId;
  primaryColor: string;
  secondaryColor: string;
  wheelStyle: WheelStyle;
  spoilerStyle: SpoilerStyle;
  hatStyle: HatStyle;
  nitroColor: string;
  tireSmokeColor: string;
  hornId: HornId;
  racingNumber: number;
  licensePlate: string;
  victoryAnim: VictoryAnim;
}

export type PowerUpId =
  | 'nitro_refill'
  | 'shield'
  | 'shockwave'
  | 'oil_drop'
  | 'shrink'
  | 'giant'
  | 'extra_jump'
  | 'trap_resist';

export interface RoomSettings {
  maxPlayers: number;
  rounds: number;
  mapId: string;
  gameMode: GameMode;
  preset: RoomPreset;
  buildDurationSec: number;
  raceDurationSec: number;
  postFinishGraceSec: number;
  trapBudget: number;
  unlimitedBudget: boolean;
  trapPersistence: boolean;
  enabledTraps: TrapId[];
  maxTrapsPerSection: number;
  vehicleCollisions: boolean;
  respawnPenaltySec: number;
  powerUpsEnabled: boolean;
  nitroStrength: number; // 0.6 to 1.5
  jumpForce: number; // upward impulse (m/s)
  jumpCooldownSec: number; // seconds between jumps
  friendlyTrapImmunity: boolean;
  allowSpectators: boolean;
  isPublic: boolean;
  aiOpponents: number; // 0 to 6
  suddenDeath: boolean;
}

export interface PlayerInfo {
  id: string;
  name: string;
  avatarColor: string;
  isBot: boolean;
  isHost: boolean;
  isSpectator: boolean;
  ready: boolean;
  pingMs: number;
  connected: boolean;
  customization: VehicleCustomization;
  totalScore: number;
  finishesCount: number;
  totalFinishTimeMs: number;
  roundCredits: number;
  mapVote?: string;
}

export interface RoomSummary {
  id: string;
  code: string;
  name: string;
  hostName: string;
  mapId: string;
  gameMode: GameMode;
  phase: GamePhase;
  playerCount: number;
  maxPlayers: number;
  hasPassword: boolean;
  round: number;
  totalRounds: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrapInstance {
  id: string;
  trapId: TrapId;
  ownerId: string;
  ownerName: string;
  ownerColor: string;
  roundPlaced: number;
  segmentId: string;
  position: Vec3;
  rotationY: number;
  /** Normalized progress along track (0..1) */
  trackProgress: number;
  sectionIndex: number;
  /** Optional variant param */
  phaseOffset: number;
}

export interface TrapDynamicState {
  id: string;
  /** Active phase value or trigger timer */
  timer: number;
  /** e.g. 'idle' | 'warning' | 'active' | 'collapsed' */
  state: 'idle' | 'warning' | 'active' | 'cooldown';
  /** Cooldown remaining before owner can manually trigger */
  manualCooldown: number;
  /** Extra dynamic pos/angle for boulders/cannonballs */
  projectileActive?: boolean;
  projectilePos?: Vec3;
}

export interface PowerUpBoxState {
  id: string;
  position: Vec3;
  active: boolean;
  respawnTimer: number;
}

export interface VehicleNetState {
  playerId: string;
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  steerAngle: number;
  wheelSpin: number;
  speed: number;
  nitro: number; // 0..100
  isDrifting: boolean;
  isBoosting: boolean;
  isGrounded: boolean;
  surfaceType: 'normal' | 'oil' | 'ice' | 'conveyor' | 'antigrav';
  checkpointIndex: number;
  lapProgress: number; // 0..1
  racePosition: number;
  finished: boolean;
  finishTimeMs: number;
  respawnTimer: number;
  stunTimer: number;
  squashTimer: number;
  activePowerUp: PowerUpId | null;
  activePowerUpEffect: PowerUpId | null;
  effectTimer: number;
  lastProcessedInputSeq: number;
  jumpCooldown: number;
  jumpAnimTimer: number;
  landAnimTimer: number;
  jumpCount: number;
  fallsCount: number;
  crashesCount: number;
  stuntsCount: number;
  nearMissCount: number;
}

export interface InputFrame {
  seq: number;
  throttle: number; // -1..1
  steer: number; // -1..1
  handbrake: boolean;
  nitro: boolean;
  jump: boolean;
  usePowerUp: boolean;
  reset: boolean;
}

export interface RoundPlayerResult {
  playerId: string;
  playerName: string;
  avatarColor: string;
  finished: boolean;
  finishOrder: number; // 1-based, 0 if DNF
  finishTimeMs: number;
  finishPoints: number;
  trapPoints: number;
  noFallBonus: number;
  stuntPoints: number;
  nearMissPoints: number;
  totalRoundPoints: number;
  cumulativeScore: number;
  crashes: number;
  falls: number;
  stunts: number;
  trapHitsDealt: number;
}

export interface CrashHighlight {
  victimName: string;
  attackerName: string;
  trapId: TrapId;
  trapName: string;
  timestampMs: number;
}

export interface RoundResultData {
  round: number;
  totalRounds: number;
  results: RoundPlayerResult[];
  highlights: CrashHighlight[];
  nobodyFinished: boolean;
  removedTrapsCount: number;
}

export interface MatchAward {
  title: string;
  subtitle: string;
  playerId: string;
  playerName: string;
  valueLabel: string;
  icon: string;
}

export interface MatchResultData {
  standings: RoundPlayerResult[];
  awards: MatchAward[];
  winnerId: string;
  winnerName: string;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  avatarColor: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface DailyChallenge {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  completed: boolean;
}

export interface PlayerProfile {
  playerId: string;
  name: string;
  coins: number;
  xp: number;
  level: number;
  racesPlayed: number;
  racesWon: number;
  trapsLanded: number;
  stuntsPerformed: number;
  unlockedTitles: string[];
  activeTitle: string;
  achievements: string[];
  dailyChallenges: DailyChallenge[];
  customization: VehicleCustomization;
}
