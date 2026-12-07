import { PowerUpId } from '../types/game.js';

export interface PowerUpDefinition {
  id: PowerUpId;
  name: string;
  description: string;
  durationSec: number;
  color: string;
  icon: string;
  instant: boolean;
}

export const POWERUP_REGISTRY: Record<PowerUpId, PowerUpDefinition> = {
  nitro_refill: {
    id: 'nitro_refill',
    name: 'Turbo Refill',
    description: 'Instantly refills nitro to 100% and gives a mini burst!',
    durationSec: 1.5,
    color: '#00e5ff',
    icon: '⚡',
    instant: true,
  },
  shield: {
    id: 'shield',
    name: 'Bubble Shield',
    description: 'Blocks the next trap hit or collision.',
    durationSec: 6.0,
    color: '#4fc3f7',
    icon: '🛡️',
    instant: false,
  },
  shockwave: {
    id: 'shockwave',
    name: 'Cartoon Shockwave',
    description: 'Pushes nearby rival cars outward in a playful ring.',
    durationSec: 0.5,
    color: '#ffd600',
    icon: '💥',
    instant: true,
  },
  oil_drop: {
    id: 'oil_drop',
    name: 'Pocket Slick',
    description: 'Drops a temporary mini oil puddle behind your car for 8s.',
    durationSec: 8.0,
    color: '#7c4dff',
    icon: '🛢️',
    instant: true,
  },
  shrink: {
    id: 'shrink',
    name: 'Tiny Zoom',
    description: 'Shrinks your car to slip past traps with nimble steering.',
    durationSec: 5.5,
    color: '#69f0ae',
    icon: '🔍',
    instant: false,
  },
  giant: {
    id: 'giant',
    name: 'Mega Mode',
    description: 'Grows huge, resists light knockbacks, and bumps rivals!',
    durationSec: 5.0,
    color: '#ff6e40',
    icon: '🦖',
    instant: false,
  },
  extra_jump: {
    id: 'extra_jump',
    name: 'Spring Hop',
    description: 'Launches your vehicle upward to hop over ground hazards!',
    durationSec: 0.4,
    color: '#ffeb3b',
    icon: '🦘',
    instant: true,
  },
  trap_resist: {
    id: 'trap_resist',
    name: 'Steel Bumper',
    description: 'Reduces all trap knockback & stun by 70% for 5 seconds.',
    durationSec: 5.0,
    color: '#b0bec5',
    icon: '⚙️',
    instant: false,
  },
};

export const ALL_POWERUP_IDS = Object.keys(POWERUP_REGISTRY) as PowerUpId[];
