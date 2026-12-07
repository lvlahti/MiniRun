import {
  CrashHighlight,
  MatchAward,
  MatchResultData,
  PlayerInfo,
  RoundPlayerResult,
  RoundResultData,
  VehicleNetState,
} from '../types/game.js';

export interface RoundScoreInput {
  players: PlayerInfo[];
  vehicles: Map<string, VehicleNetState>;
  /** trapHitsByOwner: ownerId -> Map<victimId, count> */
  trapHitsByOwner: Map<string, Map<string, number>>;
  highlights: CrashHighlight[];
  round: number;
  totalRounds: number;
  removedTrapsCount: number;
}

const FINISH_POINTS_BY_PLACE = [100, 75, 50];
const OTHER_FINISHER_POINTS = 30;
const TRAP_HIT_POINTS = 10;
const MAX_TRAP_POINTS_PER_ROUND = 40;
const NO_FALL_BONUS = 20;
const STUNT_POINTS = 5;
const NEAR_MISS_POINTS = 2;
const MAX_STYLE_BONUS_PER_ROUND = 25;

/**
 * Computes authoritative round scores following all RouzRun fairness rules:
 * - Reaching the finish line is paramount (100/75/50/30).
 * - Trap points (+10/hit, max 40) are ONLY awarded if the trap owner finishes!
 * - If nobody finishes, 0 trap points are awarded.
 * - No-fall bonus (+20) for finishers with 0 falls.
 * - Stunt & near-miss bonus capped at 25/round.
 */
export function computeRoundResults(input: RoundScoreInput): RoundResultData {
  const racers = input.players.filter((p) => !p.isSpectator);
  const finishedList = racers
    .map((p) => ({ player: p, v: input.vehicles.get(p.id) }))
    .filter((item) => item.v && item.v.finished)
    .sort((a, b) => (a.v!.finishTimeMs || 0) - (b.v!.finishTimeMs || 0));

  const nobodyFinished = finishedList.length === 0;
  const finishPlaceMap = new Map<string, number>();
  finishedList.forEach((item, idx) => finishPlaceMap.set(item.player.id, idx + 1));

  const results: RoundPlayerResult[] = racers.map((p) => {
    const v = input.vehicles.get(p.id);
    const finished = Boolean(v?.finished);
    const finishOrder = finishPlaceMap.get(p.id) ?? 0;

    let finishPoints = 0;
    if (finished) {
      finishPoints =
        finishOrder <= FINISH_POINTS_BY_PLACE.length
          ? FINISH_POINTS_BY_PLACE[finishOrder - 1]
          : OTHER_FINISHER_POINTS;
    }

    const victimHits = input.trapHitsByOwner.get(p.id);
    let totalHitsDealt = 0;
    if (victimHits) {
      for (const c of victimHits.values()) totalHitsDealt += c;
    }

    // Critical fairness rule: Trap points only awarded if owner finishes AND someone finished!
    const rawTrapPts = finished && !nobodyFinished ? totalHitsDealt * TRAP_HIT_POINTS : 0;
    const trapPoints = Math.min(MAX_TRAP_POINTS_PER_ROUND, rawTrapPts);

    const noFallBonus = finished && (v?.fallsCount ?? 0) === 0 ? NO_FALL_BONUS : 0;
    const rawStuntPts = (v?.stuntsCount ?? 0) * STUNT_POINTS;
    const rawNearMissPts = (v?.nearMissCount ?? 0) * NEAR_MISS_POINTS;
    const combinedStyle = Math.min(MAX_STYLE_BONUS_PER_ROUND, rawStuntPts + rawNearMissPts);
    const stuntPoints = Math.min(combinedStyle, rawStuntPts);
    const nearMissPoints = Math.max(0, combinedStyle - stuntPoints);

    const totalRoundPoints =
      finishPoints + trapPoints + noFallBonus + stuntPoints + nearMissPoints;

    return {
      playerId: p.id,
      playerName: p.name,
      avatarColor: p.avatarColor,
      finished,
      finishOrder,
      finishTimeMs: v?.finishTimeMs ?? 0,
      finishPoints,
      trapPoints,
      noFallBonus,
      stuntPoints,
      nearMissPoints,
      totalRoundPoints,
      cumulativeScore: p.totalScore + totalRoundPoints,
      crashes: v?.crashesCount ?? 0,
      falls: v?.fallsCount ?? 0,
      stunts: v?.stuntsCount ?? 0,
      trapHitsDealt: totalHitsDealt,
    };
  });

  results.sort((a, b) => {
    if (b.totalRoundPoints !== a.totalRoundPoints) return b.totalRoundPoints - a.totalRoundPoints;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return a.finishTimeMs - b.finishTimeMs;
  });

  return {
    round: input.round,
    totalRounds: input.totalRounds,
    results,
    highlights: input.highlights.slice(-5),
    nobodyFinished,
    removedTrapsCount: input.removedTrapsCount,
  };
}

/**
 * Computes final match standings with tie-breakers and funny awards.
 */
export function computeMatchResults(
  players: PlayerInfo[],
  matchStats: Map<
    string,
    {
      crashes: number;
      falls: number;
      stunts: number;
      trapHitsDealt: number;
      bestFinishTimeMs: number;
    }
  >
): MatchResultData {
  const racers = players.filter((p) => !p.isSpectator);

  const standings: RoundPlayerResult[] = racers
    .map((p) => {
      const stats = matchStats.get(p.id) ?? {
        crashes: 0,
        falls: 0,
        stunts: 0,
        trapHitsDealt: 0,
        bestFinishTimeMs: 0,
      };
      return {
        playerId: p.id,
        playerName: p.name,
        avatarColor: p.avatarColor,
        finished: p.finishesCount > 0,
        finishOrder: 0,
        finishTimeMs: p.totalFinishTimeMs,
        finishPoints: 0,
        trapPoints: 0,
        noFallBonus: 0,
        stuntPoints: 0,
        nearMissPoints: 0,
        totalRoundPoints: p.totalScore,
        cumulativeScore: p.totalScore,
        crashes: stats.crashes,
        falls: stats.falls,
        stunts: stats.stunts,
        trapHitsDealt: stats.trapHitsDealt,
      };
    })
    .sort((a, b) => {
      if (b.cumulativeScore !== a.cumulativeScore) return b.cumulativeScore - a.cumulativeScore;
      const pa = racers.find((r) => r.id === a.playerId)!;
      const pb = racers.find((r) => r.id === b.playerId)!;
      if (pb.finishesCount !== pa.finishesCount) return pb.finishesCount - pa.finishesCount;
      return (pa.totalFinishTimeMs || Infinity) - (pb.totalFinishTimeMs || Infinity);
    });

  standings.forEach((s, idx) => {
    s.finishOrder = idx + 1;
  });

  const awards: MatchAward[] = [];
  if (standings.length > 0) {
    const pickBest = (
      title: string,
      subtitle: string,
      icon: string,
      selector: (s: RoundPlayerResult) => number,
      formatter: (val: number) => string
    ) => {
      const sorted = [...standings].sort((a, b) => selector(b) - selector(a));
      const top = sorted[0];
      if (top && selector(top) > 0) {
        awards.push({
          title,
          subtitle,
          icon,
          playerId: top.playerId,
          playerName: top.playerName,
          valueLabel: formatter(selector(top)),
        });
      }
    };

    pickBest('Trap King', 'Most opponents bonked by traps', '👑', (s) => s.trapHitsDealt, (v) => `${v} hits`);
    pickBest('Stunt Master', 'Highest airtime flair', '🦅', (s) => s.stunts, (v) => `${v} stunts`);
    pickBest('Most Unlucky', 'Ate the most chaos on track', '🤕', (s) => s.crashes + s.falls, (v) => `${v} mishaps`);
    pickBest('Chaos Champion', 'Overall points leader', '🏆', (s) => s.cumulativeScore, (v) => `${v} pts`);
  }

  const winner = standings[0];
  return {
    standings,
    awards,
    winnerId: winner?.playerId ?? '',
    winnerName: winner?.playerName ?? 'Nobody',
  };
}
