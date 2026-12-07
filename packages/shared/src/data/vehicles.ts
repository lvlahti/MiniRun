import {
  VehicleModelId,
  VehicleCustomization,
  WheelStyle,
  SpoilerStyle,
  HatStyle,
  HornId,
  VictoryAnim,
} from '../types/game.js';

export interface VehicleModelDefinition {
  id: VehicleModelId;
  name: string;
  tagline: string;
  defaultPrimary: string;
  defaultSecondary: string;
  /** Slight visual dimension hints; physics remain balanced! */
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  /** Subtle flavor multipliers (+/- 3% max, never pay-to-win) */
  topSpeedBias: number;
  accelBias: number;
  handlingBias: number;
}

export const VEHICLE_SCALE = 0.65;

const RAW_VEHICLE_CATALOG: Record<VehicleModelId, VehicleModelDefinition> = {
  sports: {
    id: 'sports',
    name: 'Turbo Rocket',
    tagline: 'Sleek cartoon coupe built for big drifts',
    defaultPrimary: '#ff3b30',
    defaultSecondary: '#ffffff',
    length: 3.8,
    width: 2.0,
    height: 1.25,
    wheelRadius: 0.48,
    topSpeedBias: 1.02,
    accelBias: 0.99,
    handlingBias: 1.0,
  },
  monster_truck: {
    id: 'monster_truck',
    name: 'Mega Chomper',
    tagline: 'Oversized wheels with bouncy suspension',
    defaultPrimary: '#2979ff',
    defaultSecondary: '#ffd600',
    length: 4.0,
    width: 2.25,
    height: 1.85,
    wheelRadius: 0.72,
    topSpeedBias: 0.98,
    accelBias: 1.02,
    handlingBias: 0.99,
  },
  go_kart: {
    id: 'go_kart',
    name: 'Zippy Kart',
    tagline: 'Featherweight corner-carving machine',
    defaultPrimary: '#00c853',
    defaultSecondary: '#ffea00',
    length: 3.1,
    width: 1.85,
    height: 1.0,
    wheelRadius: 0.4,
    topSpeedBias: 0.98,
    accelBias: 1.01,
    handlingBias: 1.03,
  },
  pickup: {
    id: 'pickup',
    name: 'Rumble Truck',
    tagline: 'Sturdy mini-pickup ready for trap chaos',
    defaultPrimary: '#ff6d00',
    defaultSecondary: '#263238',
    length: 4.0,
    width: 2.1,
    height: 1.55,
    wheelRadius: 0.54,
    topSpeedBias: 1.0,
    accelBias: 1.0,
    handlingBias: 1.0,
  },
  buggy: {
    id: 'buggy',
    name: 'Dune Hopper',
    tagline: 'Roll-cage stunt buggy made for sky jumps',
    defaultPrimary: '#ffab00',
    defaultSecondary: '#37474f',
    length: 3.6,
    width: 2.1,
    height: 1.4,
    wheelRadius: 0.56,
    topSpeedBias: 0.99,
    accelBias: 1.02,
    handlingBias: 1.01,
  },
  futuristic: {
    id: 'futuristic',
    name: 'Neon Pulse',
    tagline: 'Glowing sci-fi hypercar from tomorrow',
    defaultPrimary: '#00e5ff',
    defaultSecondary: '#1a237e',
    length: 3.9,
    width: 2.05,
    height: 1.15,
    wheelRadius: 0.48,
    topSpeedBias: 1.02,
    accelBias: 1.0,
    handlingBias: 0.99,
  },
  police: {
    id: 'police',
    name: 'Siren Cruiser',
    tagline: 'Flashing lightbar patrol car',
    defaultPrimary: '#1e293b',
    defaultSecondary: '#ffffff',
    length: 3.9,
    width: 2.05,
    height: 1.45,
    wheelRadius: 0.49,
    topSpeedBias: 1.01,
    accelBias: 1.0,
    handlingBias: 1.0,
  },
  minibus: {
    id: 'minibus',
    name: 'Party Van',
    tagline: 'Boxy cheerful bus packed with good vibes',
    defaultPrimary: '#ec407a',
    defaultSecondary: '#fff59d',
    length: 4.1,
    width: 2.1,
    height: 1.8,
    wheelRadius: 0.5,
    topSpeedBias: 0.99,
    accelBias: 0.99,
    handlingBias: 1.02,
  },
  banana: {
    id: 'banana',
    name: 'Split Mobile',
    tagline: 'Curved giant banana on four racing slicks',
    defaultPrimary: '#fdd835',
    defaultSecondary: '#6d4c41',
    length: 4.0,
    width: 1.85,
    height: 1.35,
    wheelRadius: 0.46,
    topSpeedBias: 1.0,
    accelBias: 1.01,
    handlingBias: 1.0,
  },
  shopping_cart: {
    id: 'shopping_cart',
    name: 'Turbo Trolley',
    tagline: 'Jet-powered supermarket cart with big wheels',
    defaultPrimary: '#b0bec5',
    defaultSecondary: '#ff1744',
    length: 3.4,
    width: 1.9,
    height: 1.65,
    wheelRadius: 0.44,
    topSpeedBias: 0.98,
    accelBias: 1.02,
    handlingBias: 1.01,
  },
  toy_car: {
    id: 'toy_car',
    name: 'Wind-Up Racer',
    tagline: 'Plastic wind-up key spins on the back!',
    defaultPrimary: '#ab47bc',
    defaultSecondary: '#ffeb3b',
    length: 3.4,
    width: 1.95,
    height: 1.4,
    wheelRadius: 0.5,
    topSpeedBias: 0.99,
    accelBias: 1.01,
    handlingBias: 1.01,
  },
  retro_racer: {
    id: 'retro_racer',
    name: 'Classic Comet',
    tagline: 'Vintage cigar-nose grand prix champion',
    defaultPrimary: '#d50000',
    defaultSecondary: '#f5f5f5',
    length: 3.9,
    width: 1.95,
    height: 1.2,
    wheelRadius: 0.48,
    topSpeedBias: 1.01,
    accelBias: 1.0,
    handlingBias: 1.0,
  },
};

export const VEHICLE_CATALOG: Record<VehicleModelId, VehicleModelDefinition> = Object.fromEntries(
  Object.entries(RAW_VEHICLE_CATALOG).map(([k, v]) => [
    k,
    {
      ...v,
      length: Number((v.length * VEHICLE_SCALE).toFixed(3)),
      width: Number((v.width * VEHICLE_SCALE).toFixed(3)),
      height: Number((v.height * VEHICLE_SCALE).toFixed(3)),
      wheelRadius: Number((v.wheelRadius * VEHICLE_SCALE).toFixed(3)),
    },
  ])
) as Record<VehicleModelId, VehicleModelDefinition>;

export const VEHICLE_MODEL_LIST = Object.values(VEHICLE_CATALOG);

export const COLOR_PALETTE = [
  '#ff3b30',
  '#ff9500',
  '#ffcc00',
  '#34c759',
  '#00c7be',
  '#007aff',
  '#5856d6',
  '#af52de',
  '#ff2d55',
  '#ffffff',
  '#2c3e50',
  '#111827',
];

export const NITRO_COLORS = [
  '#00e5ff',
  '#ff6d00',
  '#e040fb',
  '#76ff03',
  '#ff1744',
  '#ffea00',
];

export const TIRE_SMOKE_COLORS = [
  '#f8fafc',
  '#ff80ab',
  '#80d8ff',
  '#b9f6ca',
  '#ffe57f',
  '#b388ff',
];

export const WHEEL_STYLES: WheelStyle[] = ['chunky', 'sport', 'offroad', 'neon', 'retro'];
export const SPOILER_STYLES: SpoilerStyle[] = ['none', 'wing', 'ducktail', 'rocket', 'double'];
export const HAT_STYLES: HatStyle[] = ['none', 'crown', 'propeller', 'party', 'horns', 'halo'];
export const HORN_IDS: HornId[] = ['classic', 'clown', 'airhorn', 'musical', 'laser'];
export const VICTORY_ANIMS: VictoryAnim[] = ['spin', 'bounce', 'backflip', 'confetti_pop'];

export function createDefaultCustomization(
  seedIndex = 0
): VehicleCustomization {
  const models: VehicleModelId[] = ['sports', 'monster_truck', 'go_kart', 'buggy', 'banana', 'futuristic'];
  const modelId = models[seedIndex % models.length];
  const model = VEHICLE_CATALOG[modelId];
  return {
    modelId,
    primaryColor: COLOR_PALETTE[seedIndex % COLOR_PALETTE.length] || model.defaultPrimary,
    secondaryColor: model.defaultSecondary,
    wheelStyle: 'chunky',
    spoilerStyle: 'wing',
    hatStyle: 'none',
    nitroColor: NITRO_COLORS[seedIndex % NITRO_COLORS.length],
    tireSmokeColor: '#f8fafc',
    hornId: 'classic',
    racingNumber: ((seedIndex * 7 + 1) % 99) + 1,
    licensePlate: 'ROUZ',
    victoryAnim: 'spin',
  };
}
