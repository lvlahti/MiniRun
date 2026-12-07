import { GadgetCategory, GadgetId } from '../types/game.js';

export interface GadgetDefinition {
  id: GadgetId;
  number: number;
  name: string;
  description: string;
  category: GadgetCategory;
  categoryLabel: string;
  usefulness: 1 | 2 | 3 | 4 | 5;
  cost: number;
  footprintRadius: number;
  effectRadius: number;
  width: number;
  length: number;
  /** Whether vehicles physically drive/stand on this gadget */
  isDriveableSurface: boolean;
  /** Whether placement can sit in air/adjacent to track edges (bridges, platforms, nets) */
  allowOffTrackGap: boolean;
  accentColor: string;
  word: string;
}

export const ALL_GADGET_IDS: GadgetId[] = [
  // Category A - Air & Jumping (1..8)
  'mini_ramp',
  'mega_ramp',
  'vertical_launch_pad',
  'directional_launcher',
  'trampoline_platform',
  'air_booster_ring',
  'double_jump_station',
  'glider_gate',
  // Category B - Speed & Control (9..16)
  'speed_booster_pad',
  'turbo_strip',
  'nitro_refill_station',
  'grip_pad',
  'drift_assist_pad',
  'brake_assist_zone',
  'tailwind_tunnel',
  'steering_assist_zone',
  // Category C - Road Construction (17..24)
  'small_bridge',
  'large_bridge',
  'road_extension',
  'curved_platform',
  'floating_platform',
  'vehicle_elevator',
  'moving_shuttle',
  'banked_corner_module',
  // Category D - Protection & Recovery (25..32)
  'shield_station',
  'stability_pad',
  'recovery_pad',
  'safety_net',
  'anti_slip_mat',
  'shock_absorber_pad',
  'trap_jammer_zone',
  'safety_barrier',
  // Category E - Special & Strategic (33..40)
  'shortcut_portal',
  'low_gravity_ring',
  'upright_gate',
  'traction_bridge',
  'spring_step_platform',
  'air_cushion_tunnel',
  'ghost_gate',
  'rescue_beacon',
];

function g(
  number: number,
  id: GadgetId,
  name: string,
  description: string,
  category: GadgetCategory,
  categoryLabel: string,
  usefulness: 1 | 2 | 3 | 4 | 5,
  cost: number,
  opts?: Partial<GadgetDefinition>
): GadgetDefinition {
  return {
    id,
    number,
    name,
    description,
    category,
    categoryLabel,
    usefulness,
    cost,
    footprintRadius: 2.2,
    effectRadius: 3.2,
    width: 4.4,
    length: 4.8,
    isDriveableSurface: false,
    allowOffTrackGap: false,
    accentColor:
      category === 'air'
        ? '#38bdf8'
        : category === 'speed'
        ? '#22c55e'
        : category === 'road'
        ? '#14b8a6'
        : category === 'protection'
        ? '#60a5fa'
        : '#a78bfa',
    word: 'BOOST!',
    ...opts,
  };
}

export const GADGET_REGISTRY: Record<GadgetId, GadgetDefinition> = {
  // A: Air & Jumping
  mini_ramp: g(1, 'mini_ramp', 'Mini Ramp', 'Compact launch ramp to hop cleanly over low traps and gaps.', 'air', 'Air & Jump', 4, 15, {
    width: 4.6,
    length: 5.2,
    isDriveableSurface: true,
    word: 'HOP!',
  }),
  mega_ramp: g(2, 'mega_ramp', 'Mega Ramp', 'Tall stunt ramp built for big aerial clearances and gaps.', 'air', 'Air & Jump', 5, 30, {
    width: 5.4,
    length: 8.0,
    footprintRadius: 2.8,
    isDriveableSurface: true,
    word: 'SEND IT!',
  }),
  vertical_launch_pad: g(3, 'vertical_launch_pad', 'Vertical Launch Pad', 'Upward spring booster firing vehicles skyward with control.', 'air', 'Air & Jump', 3, 20, {
    word: 'LAUNCH!',
  }),
  directional_launcher: g(4, 'directional_launcher', 'Directional Launcher', 'Angled air cannon launching cars cleanly along its arrow direction.', 'air', 'Air & Jump', 4, 25, {
    word: 'WHOOSH!',
  }),
  trampoline_platform: g(5, 'trampoline_platform', 'Trampoline Platform', 'Bouncy neon pad preserving forward speed through a joyful arc.', 'air', 'Air & Jump', 3, 20, {
    isDriveableSurface: true,
    word: 'BOUNCE!',
  }),
  air_booster_ring: g(6, 'air_booster_ring', 'Air Booster Ring', 'Floating sky ring surging forward velocity while airborne.', 'air', 'Air & Jump', 4, 25, {
    allowOffTrackGap: true,
    effectRadius: 3.8,
    word: 'ZOOM!',
  }),
  double_jump_station: g(7, 'double_jump_station', 'Double Jump Station', 'Grants one extra mid-air jump charge when driven through.', 'air', 'Air & Jump', 4, 20, {
    effectRadius: 3.4,
    word: '+1 JUMP!',
  }),
  glider_gate: g(8, 'glider_gate', 'Glider Gate', 'Deploys a playful cartoon hang-glider for soft controlled glides.', 'air', 'Air & Jump', 5, 30, {
    effectRadius: 3.6,
    word: 'GLIDE!',
  }),

  // B: Speed & Control
  speed_booster_pad: g(9, 'speed_booster_pad', 'Speed Booster Pad', 'Glowing green chevrons giving an instant smooth acceleration kick.', 'speed', 'Speed & Control', 5, 15, {
    word: 'TURBO!',
  }),
  turbo_strip: g(10, 'turbo_strip', 'Turbo Strip', 'Extended acceleration lane building clean top-end momentum.', 'speed', 'Speed & Control', 4, 25, {
    length: 9.0,
    effectRadius: 4.5,
    word: 'SPEED!',
  }),
  nitro_refill_station: g(11, 'nitro_refill_station', 'Nitro Refill Station', 'Restores +45% Nitro charge as you drive through.', 'speed', 'Speed & Control', 4, 15, {
    effectRadius: 3.4,
    word: '+NITRO!',
  }),
  grip_pad: g(12, 'grip_pad', 'Grip Pad', 'High-friction racing rubber granting 4s of extra tire bite.', 'speed', 'Speed & Control', 4, 15, {
    effectRadius: 3.6,
    word: 'GRIP UP!',
  }),
  drift_assist_pad: g(13, 'drift_assist_pad', 'Drift Assist Pad', 'Stabilizes drift slip angle for crisp effortless powerslides.', 'speed', 'Speed & Control', 3, 15, {
    effectRadius: 3.6,
    word: 'DRIFT PRO!',
  }),
  brake_assist_zone: g(14, 'brake_assist_zone', 'Brake Assist Zone', 'Blue slow-calm strip trimming excess entry speed before hairpins.', 'speed', 'Speed & Control', 3, 10, {
    effectRadius: 4.0,
    word: 'BRAKE SAFE',
  }),
  tailwind_tunnel: g(15, 'tailwind_tunnel', 'Tailwind Tunnel', 'Pressurized airflow arch smoothly accelerating cars along the exit.', 'speed', 'Speed & Control', 4, 25, {
    length: 7.5,
    effectRadius: 4.2,
    word: 'TAILWIND!',
  }),
  steering_assist_zone: g(16, 'steering_assist_zone', 'Steering Assist Zone', 'Calms oversteer and boosts stability through tricky turns.', 'speed', 'Speed & Control', 3, 15, {
    effectRadius: 3.8,
    word: 'STEADY!',
  }),

  // C: Road Construction
  small_bridge: g(17, 'small_bridge', 'Small Bridge', 'Sturdy compact deck bridging short gaps or treacherous ground.', 'road', 'Road & Bridge', 4, 20, {
    width: 5.2,
    length: 8.5,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'BRIDGE!',
  }),
  large_bridge: g(18, 'large_bridge', 'Large Bridge', 'Long span steel-blue deck safely crossing wide open air gaps.', 'road', 'Road & Bridge', 5, 35, {
    width: 5.6,
    length: 14.0,
    footprintRadius: 3.0,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'SPAN!',
  }),
  road_extension: g(19, 'road_extension', 'Road Extension', 'Widens an exposed corner or straight with extra driveable deck.', 'road', 'Road & Bridge', 4, 20, {
    width: 6.2,
    length: 8.0,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'WIDE LANE!',
  }),
  curved_platform: g(20, 'curved_platform', 'Curved Platform', 'Sweeping banked deck offering a smooth alternate racing arc.', 'road', 'Road & Bridge', 4, 25, {
    width: 6.4,
    length: 9.0,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'ARC LINE!',
  }),
  floating_platform: g(21, 'floating_platform', 'Floating Platform', 'Hovering turquoise island deck for mid-air stunt landings.', 'road', 'Road & Bridge', 4, 25, {
    width: 7.2,
    length: 7.2,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'SKY PAD!',
  }),
  vehicle_elevator: g(22, 'vehicle_elevator', 'Vehicle Elevator', 'Animated lift platform smoothly carrying cars between levels.', 'road', 'Road & Bridge', 4, 30, {
    width: 5.8,
    length: 6.4,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'GOING UP!',
  }),
  moving_shuttle: g(23, 'moving_shuttle', 'Moving Shuttle Platform', 'Glides back and forth predictably across air gaps.', 'road', 'Road & Bridge', 4, 30, {
    width: 5.8,
    length: 6.4,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'SHUTTLE!',
  }),
  banked_corner_module: g(24, 'banked_corner_module', 'Banked Corner Module', 'Tilted support deck helping vehicles hold high speed in turns.', 'road', 'Road & Bridge', 4, 25, {
    width: 6.4,
    length: 8.0,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'BANKED!',
  }),

  // D: Protection & Recovery
  shield_station: g(25, 'shield_station', 'Shield Station', 'Grants a protective energy bubble absorbing 1 eligible trap hit.', 'protection', 'Protection', 5, 25, {
    effectRadius: 3.4,
    word: 'SHIELDED!',
  }),
  stability_pad: g(26, 'stability_pad', 'Stability Pad', 'Damps violent spinning and stabilizes chassis balance for 4s.', 'protection', 'Protection', 3, 15, {
    effectRadius: 3.6,
    word: 'STABLE!',
  }),
  recovery_pad: g(27, 'recovery_pad', 'Recovery Pad', 'Gently rights tilted vehicles and trims runaway sideways slide.', 'protection', 'Protection', 4, 15, {
    effectRadius: 3.8,
    word: 'RECOVERED!',
  }),
  safety_net: g(28, 'safety_net', 'Safety Net', 'Springy sky-net catching vehicles beneath the road before a fall!', 'protection', 'Protection', 5, 35, {
    width: 9.0,
    length: 9.0,
    footprintRadius: 3.2,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'CAUGHT!',
  }),
  anti_slip_mat: g(29, 'anti_slip_mat', 'Anti-Slip Mat', 'Textured high-grip mat overriding ice and oil puddles underneath.', 'protection', 'Protection', 4, 20, {
    width: 6.0,
    length: 7.0,
    effectRadius: 4.0,
    word: 'CLEAN GRIP!',
  }),
  shock_absorber_pad: g(30, 'shock_absorber_pad', 'Shock Absorber Pad', 'Cushions hard landings and suppresses erratic bounce.', 'protection', 'Protection', 3, 15, {
    width: 6.0,
    length: 6.0,
    effectRadius: 3.8,
    word: 'SOFT LAND!',
  }),
  trap_jammer_zone: g(31, 'trap_jammer_zone', 'Trap Jammer Zone', 'Blue EM beacon suppressing nearby traps in a 9m radius.', 'protection', 'Protection', 5, 35, {
    effectRadius: 9.0,
    word: 'JAMMED!',
  }),
  safety_barrier: g(32, 'safety_barrier', 'Safety Barrier', 'Installable cushioned guardrail along exposed edges.', 'protection', 'Protection', 4, 15, {
    width: 2.0,
    length: 8.0,
    effectRadius: 3.0,
    word: 'GUARDED!',
  }),

  // E: Special & Strategic
  shortcut_portal: g(33, 'shortcut_portal', 'Shortcut Portal', 'Warps cars slightly ahead along a safe lane without skipping checkpoints.', 'special', 'Special', 5, 35, {
    effectRadius: 3.0,
    word: 'SHORTCUT!',
  }),
  low_gravity_ring: g(34, 'low_gravity_ring', 'Low-Gravity Ring', 'Grants 3.5s moon-gravity hop boost for long aerial shortcuts.', 'special', 'Special', 4, 20, {
    allowOffTrackGap: true,
    effectRadius: 3.6,
    word: 'LOW-G!',
  }),
  upright_gate: g(35, 'upright_gate', 'Upright Gate', 'Instantly levels pitch & roll after chaotic stunt jumps.', 'special', 'Special', 3, 15, {
    effectRadius: 3.4,
    word: 'UPRIGHT!',
  }),
  traction_bridge: g(36, 'traction_bridge', 'Traction Bridge', 'Elevated high-grip catwalk clearing messy slime, oil, or ice hazards.', 'special', 'Special', 4, 25, {
    width: 5.4,
    length: 9.0,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'SAFE WALK!',
  }),
  spring_step_platform: g(37, 'spring_step_platform', 'Spring Step Platform', 'Twin raised stepping-stone pads forming an alternate aerial path.', 'special', 'Special', 3, 25, {
    width: 5.2,
    length: 8.0,
    isDriveableSurface: true,
    allowOffTrackGap: true,
    word: 'STEP UP!',
  }),
  air_cushion_tunnel: g(38, 'air_cushion_tunnel', 'Air Cushion Tunnel', 'Upward air stream braking vertical fall speed cleanly onto track.', 'special', 'Special', 4, 20, {
    effectRadius: 4.5,
    word: 'CUSHION!',
  }),
  ghost_gate: g(39, 'ghost_gate', 'Ghost Gate', 'Phases past opponent vehicle collisions for 4s (roads stay solid!).', 'special', 'Special', 4, 25, {
    effectRadius: 3.5,
    word: 'GHOST!',
  }),
  rescue_beacon: g(40, 'rescue_beacon', 'Rescue Beacon', 'Creates a closer emergency respawn marker (still consumes 1 respawn).', 'special', 'Special', 4, 25, {
    effectRadius: 4.5,
    word: 'CHECKED!',
  }),
};
