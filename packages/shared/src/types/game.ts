export type GamePhase =
  | 'lobby'
  | 'drafting'
  | 'building'
  | 'countdown'
  | 'racing'
  | 'round_results'
  | 'match_results';

export type GameMode =
  | 'party_draft'
  | 'free_build'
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
export type TrapLethality = 'deadly' | 'disruption';
export type VehicleLifeState = 'active' | 'destroyed' | 'respawning' | 'eliminated';

export type WeatherKind = 'sunny' | 'rainy' | 'snowy' | 'foggy' | 'sunset' | 'cloudy' | 'night';
export type WeatherMode = 'fixed' | 'random' | 'random_per_round';

export const LIGHT_NONE = 0;
export const LIGHT_HEADLIGHTS = 1;
export const LIGHT_BRAKE = 2;
export const LIGHT_REVERSE = 4;
export const LIGHT_LEFT = 8;
export const LIGHT_RIGHT = 16;
export const LIGHT_HAZARD = 32;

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
  | 'teleport_portal'
  | 'pendulum_arm'
  | 'seesaw_road'
  | 'punching_floor'
  | 'giant_bubble'
  | 'sticky_slime'
  | 'reverse_controls'
  | 'thunder_cloud'
  | 'water_cannon'
  | 'giant_vacuum'
  | 'popup_pillars'
  | 'disappearing_tiles'
  | 'domino_chain'
  | 'pinball_bumpers'
  | 'rotating_turntable'
  | 'mini_tornado'
  | 'bouncy_road_trap'
  | 'railroad_crossing'
  | 'foam_blaster'
  | 'moving_drawbridge'
  | 'bowling_alley';

export type GadgetCategory = 'air' | 'speed' | 'road' | 'protection' | 'special';

export type GadgetId =
  // Category A - Jumping & Air Movement
  | 'mini_ramp'
  | 'mega_ramp'
  | 'vertical_launch_pad'
  | 'directional_launcher'
  | 'trampoline_platform'
  | 'air_booster_ring'
  | 'double_jump_station'
  | 'glider_gate'
  // Category B - Speed & Vehicle Control
  | 'speed_booster_pad'
  | 'turbo_strip'
  | 'nitro_refill_station'
  | 'grip_pad'
  | 'drift_assist_pad'
  | 'brake_assist_zone'
  | 'tailwind_tunnel'
  | 'steering_assist_zone'
  // Category C - Road Construction & Shortcuts
  | 'small_bridge'
  | 'large_bridge'
  | 'road_extension'
  | 'curved_platform'
  | 'floating_platform'
  | 'vehicle_elevator'
  | 'moving_shuttle'
  | 'banked_corner_module'
  // Category D - Protection & Recovery
  | 'shield_station'
  | 'stability_pad'
  | 'recovery_pad'
  | 'safety_net'
  | 'anti_slip_mat'
  | 'shock_absorber_pad'
  | 'trap_jammer_zone'
  | 'safety_barrier'
  // Category E - Special & Strategic Gadgets
  | 'shortcut_portal'
  | 'low_gravity_ring'
  | 'upright_gate'
  | 'traction_bridge'
  | 'spring_step_platform'
  | 'air_cushion_tunnel'
  | 'ghost_gate'
  | 'rescue_beacon';

export type DraftItemKind = 'trap' | 'gadget' | 'eraser';
export type DraftSelectionMethod = 'competitive' | 'turn_based';

export interface DraftCard {
  index: number; // 0..8, index 4 is always Eraser
  kind: DraftItemKind;
  itemId: TrapId | GadgetId | 'eraser';
  name: string;
  description: string;
  categoryLabel: string;
  scoreBadge: number; // dangerLevel (1..5) for traps, usefulness (1..5) for gadgets/eraser
  claimedById: string | null;
  claimedByName: string | null;
  claimedByColor: string | null;
}

export interface DraftInventoryItem {
  uid: string;
  kind: DraftItemKind;
  itemId: TrapId | GadgetId | 'eraser';
  placedCount: number;
  discarded?: boolean;
}

export interface DraftState {
  round: number;
  poolNumber: 1 | 2;
  waveNumber: number;
  method: DraftSelectionMethod;
  cards: DraftCard[];
  waveTimeLeftSec: number;
  eligiblePlayerIds: string[];
  claimedThisWave: string[];
  currentTurnPlayerId: string | null;
  playerInventories: Record<string, DraftInventoryItem[]>;
}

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
  | 'retro_racer'
  | 'mini_formula'
  | 'mini_hatch'
  | 'bubble_car'
  | 'retro_muscle'
  | 'drift_coupe'
  | 'explorer_jeep'
  | 'camper_van'
  | 'fire_truck'
  | 'delivery_van'
  | 'electric_bolt'
  | 'duck_mobile'
  | 'dino_mobile';

export type FlagShape = 'rect' | 'pennant' | 'swallowtail';
export type FlagSize = 'sm' | 'md' | 'lg';
export type FlagMountSide = 'center' | 'left' | 'right';

export interface VehicleFlagConfig {
  enabled: boolean;
  imageDataUrl: string;
  shape: FlagShape;
  size: FlagSize;
  poleColor: string;
  mountSide: FlagMountSide;
}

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
  flag?: VehicleFlagConfig;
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
  gadgetPersistence: boolean;
  enabledTraps: TrapId[];
  enabledGadgets: GadgetId[];
  maxTrapsPerSection: number;
  maxGadgetsPerSection: number;
  maxGlobalTraps: number;
  maxGlobalGadgets: number;
  eraserCost: number;
  eraserUsesPerRound: number;
  vehicleCollisions: boolean;
  respawnPenaltySec: number;
  respawnsPerRound: number; // 0..10
  spawnProtectionSec: number;
  maxSpeedKmh: number; // 30..180 step 5
  turboSpeedBonusKmh: number; // 0..100 step 5
  turboDurationSec: number; // 0..30 step 0.5
  turboRechargeEnabled: boolean; // default false
  maxBoostedSpeedKmh: number; // derived/compat: maxSpeedKmh + turboSpeedBonusKmh
  nitroEnabled: boolean;
  powerUpsEnabled: boolean;
  nitroStrength: number; // 0.6 to 1.5
  jumpForce: number; // upward impulse (m/s)
  jumpCooldownSec: number; // seconds between jumps
  friendlyTrapImmunity: boolean;
  allowSpectators: boolean;
  freeCamSpectator: boolean;
  cinematicFallsEnabled: boolean;
  draftDurationSec: number;
  draftMethod: DraftSelectionMethod;
  isPublic: boolean;
  aiOpponents: number; // 0 to 6
  suddenDeath: boolean;
  weather: WeatherKind;
  weatherMode: WeatherMode;
  weatherPhysicsEnabled: boolean;
  weatherIntensity: number; // 0.2 .. 1.0
  enableDeadlyTraps: boolean;
  enableDisruptionTraps: boolean;
}

export interface SavedRoomPreset {
  id: string;
  name: string;
  schemaVersion: number;
  settings: Partial<RoomSettings>;
  updatedAt: number;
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
  draftInventory?: DraftInventoryItem[];
  eliminated?: boolean;
  remainingRespawns?: number;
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
  /** e.g. 'idle' | 'warning' | 'active' | 'cooldown' */
  state: 'idle' | 'warning' | 'active' | 'cooldown';
  /** Cooldown remaining before owner can manually trigger */
  manualCooldown: number;
  /** Extra dynamic pos/angle for boulders/cannonballs */
  projectileActive?: boolean;
  projectilePos?: Vec3;
  /** Dynamic tilt angle for seesaw/drawbridge traps */
  tiltAngle?: number;
}

export interface GadgetInstance {
  id: string;
  gadgetId: GadgetId;
  ownerId: string;
  ownerName: string;
  ownerColor: string;
  roundPlaced: number;
  segmentId: string;
  position: Vec3;
  rotationY: number;
  trackProgress: number;
  sectionIndex: number;
  phaseOffset: number;
  /** Optional exit endpoint for directional bridges/portals */
  exitPosition?: Vec3;
}

export interface GadgetDynamicState {
  id: string;
  timer: number;
  state: 'idle' | 'active' | 'cooldown';
  cooldown: number;
  offsetY?: number;
  offsetZ?: number;
}

export interface PowerUpBoxState {
  id: string;
  position: Vec3;
  active: boolean;
  respawnTimer: number;
}

export type DeathCause =
  | 'destroyed'
  | 'fall'
  | 'trap'
  | 'vehicle'
  | 'ice'
  | 'oil'
  | 'manual_reset'
  | 'timeout'
  | 'eliminated';

export type MapRecordCategory = 'official_time_trial' | 'casual';
export type MapRecordFilter = 'all_time' | 'weekly' | 'monthly' | 'personal' | 'room';

export interface MapRecordEntry {
  id?: string;
  mapId: string;
  mapVersion: number;
  category: MapRecordCategory;
  configFingerprint: string;
  playerId: string;
  username: string;
  vehicleModel: VehicleModelId;
  flagDataUrl?: string;
  bestTimeMs: number;
  maxSpeedKmh: number;
  turboSpeedBonusKmh: number;
  turboDurationSec: number;
  weather: WeatherKind;
  respawnsUsed: number;
  achievedAt: number;
  isSessionOnly?: boolean;
}

export interface DeathEventNotification {
  victimId: string;
  victimName: string;
  cause: DeathCause;
  eliminated: boolean;
  remainingRespawns: number;
  attackerId?: string;
  attackerName?: string;
  trapId?: TrapId;
  trapName?: string;
  message: string;
}

export interface VehicleNetState {
  playerId: string;
  position: Vec3;
  velocity: Vec3;
  angularVelocity: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  steerAngle: number;
  wheelSpin: number;
  speed: number;
  rpm: number;
  gear: number; // -1 Reverse, 0 Neutral, 1..6 Forward
  throttle: number; // 0..1 smoothed
  brake: number; // 0..1 smoothed
  isBraking: boolean;
  tireSlip: number; // 0..1
  driftAngle: number; // radians
  groundedWheels: number; // 0..4
  wheelCompression: [number, number, number, number]; // FL, FR, RL, RR (0..1)
  nitro: number; // 0..100
  turboRemainingSec: number;
  turboMaxSec: number;
  turboBonusKmh: number;
  isDrifting: boolean;
  isBoosting: boolean;
  isGrounded: boolean;
  surfaceType:
    | 'normal'
    | 'asphalt'
    | 'ice'
    | 'oil'
    | 'grass'
    | 'sand'
    | 'metal'
    | 'conveyor'
    | 'antigrav'
    | 'slime';
  checkpointIndex: number;
  lapProgress: number; // 0..1
  racePosition: number;
  finished: boolean;
  finishTimeMs: number;
  respawnTimer: number;
  remainingRespawns: number;
  maxRespawns: number;
  eliminated: boolean;
  lifeState?: VehicleLifeState;
  destroyedTimer?: number;
  lightFlags?: number;
  lastDestructionReason?: string;
  spawnProtectionTimer: number;
  stunTimer: number;
  squashTimer: number;
  reverseControlTimer: number;
  foamTimer: number;
  bubbleTimer: number;
  gliderTimer: number;
  extraAirJumps: number;
  ghostTimer: number;
  gripBoostTimer: number;
  driftAssistTimer: number;
  steerAssistTimer: number;
  stabilityTimer: number;
  lowGravTimer: number;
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
  lightFlags?: number;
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
  eliminated?: boolean;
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
