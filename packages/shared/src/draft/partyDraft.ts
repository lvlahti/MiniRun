import { ALL_GADGET_IDS, GADGET_REGISTRY } from '../data/gadgets.js';
import { ALL_TRAP_IDS, TRAP_REGISTRY } from '../data/traps.js';
import { TrackDefinition } from '../track/types.js';
import {
  DraftCard,
  DraftInventoryItem,
  DraftState,
  GadgetId,
  PlayerInfo,
  RoomSettings,
  TrapId,
} from '../types/game.js';

function shuffleCopy<T>(arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Generates an exact 9-card Party Draft pool in the canonical 3x3 layout:
 *   TRAP       GADGET       TRAP
 *   GADGET     ERASER       GADGET
 *   TRAP       GADGET       TRAP
 * Always 4 unique traps (indices 0,2,6,8), 4 unique gadgets (indices 1,3,5,7),
 * and 1 guaranteed Eraser at center index 4.
 */
export function createPartyDraftPool(params: {
  settings: RoomSettings;
  track?: TrackDefinition;
}): DraftCard[] {
  const { settings } = params;

  const allowedByCategory = ALL_TRAP_IDS.filter((id) => {
    const def = TRAP_REGISTRY[id];
    if (!def) return false;
    if (def.lethality === 'deadly' && settings.enableDeadlyTraps === false) return false;
    if (def.lethality === 'disruption' && settings.enableDisruptionTraps === false) return false;
    return true;
  });

  const configuredTraps =
    settings.enabledTraps && settings.enabledTraps.length > 0
      ? settings.enabledTraps.filter((id) => allowedByCategory.includes(id))
      : allowedByCategory;

  const trapPool = shuffleCopy(
    configuredTraps.length >= 4 ? configuredTraps : allowedByCategory.length >= 4 ? allowedByCategory : ALL_TRAP_IDS
  );
  const gadgetPool = shuffleCopy(
    (settings.enabledGadgets && settings.enabledGadgets.length >= 4
      ? settings.enabledGadgets
      : ALL_GADGET_IDS
    ).filter((id) => Boolean(GADGET_REGISTRY[id]))
  );

  // Deduplicate and take 4 of each
  const pickedTraps: TrapId[] = [];
  for (const id of trapPool) {
    if (!pickedTraps.includes(id)) pickedTraps.push(id);
    if (pickedTraps.length === 4) break;
  }
  for (const id of ALL_TRAP_IDS) {
    if (pickedTraps.length >= 4) break;
    if (!pickedTraps.includes(id)) pickedTraps.push(id);
  }

  const pickedGadgets: GadgetId[] = [];
  for (const id of gadgetPool) {
    if (!pickedGadgets.includes(id)) pickedGadgets.push(id);
    if (pickedGadgets.length === 4) break;
  }
  for (const id of ALL_GADGET_IDS) {
    if (pickedGadgets.length >= 4) break;
    if (!pickedGadgets.includes(id)) pickedGadgets.push(id);
  }

  const cards: DraftCard[] = new Array(9);
  const trapSlots = [0, 2, 6, 8];
  const gadgetSlots = [1, 3, 5, 7];

  trapSlots.forEach((slotIdx, i) => {
    const id = pickedTraps[i];
    const def = TRAP_REGISTRY[id];
    cards[slotIdx] = {
      index: slotIdx,
      kind: 'trap',
      itemId: id,
      name: def.name,
      description: def.description,
      categoryLabel: `${def.tier.toUpperCase()} TRAP`,
      scoreBadge: def.dangerLevel,
      claimedById: null,
      claimedByName: null,
      claimedByColor: null,
    };
  });

  gadgetSlots.forEach((slotIdx, i) => {
    const id = pickedGadgets[i];
    const def = GADGET_REGISTRY[id];
    cards[slotIdx] = {
      index: slotIdx,
      kind: 'gadget',
      itemId: id,
      name: def.name,
      description: def.description,
      categoryLabel: def.categoryLabel,
      scoreBadge: def.usefulness,
      claimedById: null,
      claimedByName: null,
      claimedByColor: null,
    };
  });

  // Center slot 4 is ALWAYS the guaranteed Eraser
  cards[4] = {
    index: 4,
    kind: 'eraser',
    itemId: 'eraser',
    name: 'Eraser',
    description: 'Removes any 1 placed trap or gadget (yours or an opponent’s)!',
    categoryLabel: 'UNIVERSAL ERASER',
    scoreBadge: 5,
    claimedById: null,
    claimedByName: null,
    claimedByColor: null,
  };

  return cards;
}

/**
 * Starts a round's Party Draft phase, rotating pick priority across rounds and
 * supporting both 2-9 player single-pool waves and 10-16 player dual-pool waves.
 */
export function startDraftPhase(params: {
  players: PlayerInfo[];
  settings: RoomSettings;
  track: TrackDefinition;
  round: number;
}): DraftState {
  const racers = params.players.filter((p) => !p.isSpectator);
  // Rotate starting order each round so extra-card eligibility stays fair
  const rot = racers.length > 0 ? (params.round - 1) % racers.length : 0;
  const ordered = [...racers.slice(rot), ...racers.slice(0, rot)];

  const inventories: Record<string, DraftInventoryItem[]> = {};
  for (const p of racers) {
    inventories[p.id] = [];
  }

  // Only up to 9 racers compete in Pool 1 if 10..16 players are present;
  // players outside the first 9 receive priority in Pool 2!
  const eligible =
    ordered.length <= 9 ? ordered.map((p) => p.id) : ordered.slice(0, 9).map((p) => p.id);

  return {
    round: params.round,
    poolNumber: 1,
    waveNumber: 1,
    method: params.settings.draftMethod ?? 'competitive',
    cards: createPartyDraftPool({ settings: params.settings, track: params.track }),
    waveTimeLeftSec: params.settings.draftDurationSec ?? 15,
    eligiblePlayerIds: eligible,
    claimedThisWave: [],
    currentTurnPlayerId:
      (params.settings.draftMethod ?? 'competitive') === 'turn_based'
        ? eligible[0] ?? null
        : null,
    playerInventories: inventories,
  };
}

function advanceDraftWaveOrPool(
  draft: DraftState,
  players: PlayerInfo[],
  settings: RoomSettings,
  track: TrackDefinition
): { completed: boolean } {
  const activeRacers = players.filter((p) => !p.isSpectator);
  const rot = activeRacers.length > 0 ? (draft.round - 1) % activeRacers.length : 0;
  const ordered = [...activeRacers.slice(rot), ...activeRacers.slice(0, rot)];

  const remainingCards = draft.cards.filter((c) => c.claimedById === null);

  if (remainingCards.length > 0) {
    // Next wave in current 9-card pool!
    draft.waveNumber += 1;
    draft.claimedThisWave = [];
    // Rotate wave order so fairness holds across extra items
    const waveRot = (draft.waveNumber - 1) % Math.max(1, draft.eligiblePlayerIds.length);
    const waveOrder = [
      ...draft.eligiblePlayerIds.slice(waveRot),
      ...draft.eligiblePlayerIds.slice(0, waveRot),
    ];
    draft.eligiblePlayerIds = waveOrder;
    draft.waveTimeLeftSec = Math.max(8, Math.round((settings.draftDurationSec ?? 15) * 0.75));
    draft.currentTurnPlayerId =
      draft.method === 'turn_based' ? draft.eligiblePlayerIds[0] ?? null : null;
    return { completed: false };
  }

  // Current 9-card pool exhausted. If 10..16 racers and still on Pool 1, start Pool 2!
  if (ordered.length > 9 && draft.poolNumber === 1) {
    draft.poolNumber = 2;
    draft.waveNumber = 1;
    draft.cards = createPartyDraftPool({ settings, track });
    draft.claimedThisWave = [];
    // Prioritize players who got 0 items from Pool 1, then fill remaining slots fairly
    const zeroItemPlayers = ordered
      .filter((p) => (draft.playerInventories[p.id]?.length ?? 0) === 0)
      .map((p) => p.id);
    const otherPlayers = ordered
      .filter((p) => (draft.playerInventories[p.id]?.length ?? 0) > 0)
      .map((p) => p.id);
    draft.eligiblePlayerIds = [...zeroItemPlayers, ...otherPlayers].slice(0, 9);
    draft.waveTimeLeftSec = settings.draftDurationSec ?? 15;
    draft.currentTurnPlayerId =
      draft.method === 'turn_based' ? draft.eligiblePlayerIds[0] ?? null : null;
    return { completed: false };
  }

  draft.eligiblePlayerIds = [];
  draft.currentTurnPlayerId = null;
  return { completed: true };
}

/**
 * Atomically validates and claims a card from the active 9-card draft pool.
 */
export function claimDraftCard(params: {
  draft: DraftState;
  player: PlayerInfo;
  cardIndex: number;
  allPlayers: PlayerInfo[];
  settings: RoomSettings;
  track: TrackDefinition;
}): { ok: boolean; reason?: string; completed: boolean } {
  const { draft, player, cardIndex, allPlayers, settings, track } = params;

  if (player.isSpectator) {
    return { ok: false, reason: 'Spectators cannot draft items.', completed: false };
  }
  if (!draft.eligiblePlayerIds.includes(player.id)) {
    return { ok: false, reason: 'Wait for your wave / pool turn!', completed: false };
  }
  if (draft.claimedThisWave.includes(player.id)) {
    return { ok: false, reason: 'You already claimed an item this wave.', completed: false };
  }
  if (draft.method === 'turn_based' && draft.currentTurnPlayerId !== player.id) {
    return { ok: false, reason: 'It is not your turn to pick yet.', completed: false };
  }

  const card = draft.cards[cardIndex];
  if (!card) {
    return { ok: false, reason: 'Invalid card slot.', completed: false };
  }
  if (card.claimedById !== null) {
    return {
      ok: false,
      reason: `Already claimed by ${card.claimedByName ?? 'another racer'}!`,
      completed: false,
    };
  }

  // Atomic assignment
  card.claimedById = player.id;
  card.claimedByName = player.name;
  card.claimedByColor = player.avatarColor;
  draft.claimedThisWave.push(player.id);

  if (!draft.playerInventories[player.id]) {
    draft.playerInventories[player.id] = [];
  }
  draft.playerInventories[player.id].push({
    uid: `di_${draft.round}_${draft.poolNumber}_${card.index}_${player.id}`,
    kind: card.kind,
    itemId: card.itemId,
    placedCount: 0,
  });

  // Turn-based pointer advance within current wave
  if (draft.method === 'turn_based') {
    const nextTurn = draft.eligiblePlayerIds.find((id) => !draft.claimedThisWave.includes(id));
    draft.currentTurnPlayerId = nextTurn ?? null;
  }

  const remainingCardsCount = draft.cards.filter((c) => c.claimedById === null).length;
  const waveDone =
    remainingCardsCount === 0 ||
    draft.claimedThisWave.length >= draft.eligiblePlayerIds.length;

  if (waveDone) {
    const adv = advanceDraftWaveOrPool(draft, allPlayers, settings, track);
    return { ok: true, completed: adv.completed };
  }

  return { ok: true, completed: false };
}

/**
 * Handles wave timer expiration so inactive or disconnected players never freeze a match.
 */
export function resolveDraftWaveTimeout(params: {
  draft: DraftState;
  allPlayers: PlayerInfo[];
  settings: RoomSettings;
  track: TrackDefinition;
}): { completed: boolean } {
  const { draft, allPlayers, settings, track } = params;

  const unclaimedCards = draft.cards.filter((c) => c.claimedById === null);
  const unpickedEligible = draft.eligiblePlayerIds.filter(
    (id) => !draft.claimedThisWave.includes(id)
  );

  // Auto-assign to connected players who timed out (preferring Trap/Gadget over unused skips for bots)
  for (const pid of unpickedEligible) {
    if (unclaimedCards.length === 0) break;
    const p = allPlayers.find((x) => x.id === pid);
    if (!p || !p.connected) {
      draft.claimedThisWave.push(pid);
      continue;
    }
    const pick = unclaimedCards.shift()!;
    pick.claimedById = p.id;
    pick.claimedByName = p.name;
    pick.claimedByColor = p.avatarColor;
    draft.claimedThisWave.push(p.id);
    if (!draft.playerInventories[p.id]) draft.playerInventories[p.id] = [];
    draft.playerInventories[p.id].push({
      uid: `di_${draft.round}_${draft.poolNumber}_${pick.index}_${p.id}`,
      kind: pick.kind,
      itemId: pick.itemId,
      placedCount: 0,
    });
  }

  return advanceDraftWaveOrPool(draft, allPlayers, settings, track);
}
