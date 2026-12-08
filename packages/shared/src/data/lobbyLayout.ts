export interface LobbySlotPose {
  index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  tier: number;
}

/**
 * Computes deterministic non-overlapping 3D showroom slot poses for 2–16 players.
 * Guarantees >= 3.4m center-to-center spacing at all player counts.
 */
export function computeLobbySlotPositions(playerCount: number): LobbySlotPose[] {
  const count = Math.max(1, Math.min(16, Math.round(playerCount)));
  const poses: LobbySlotPose[] = [];

  if (count <= 6) {
    // Graceful front showroom semi-circle facing camera (+Z -> camera), >= 3.5m spacing
    const radius = Math.max(7.2, count * 1.65);
    const arcSpan = Math.min(Math.PI * 0.85, Math.max(0.85, (count - 1) * 0.56));
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : i / (count - 1) - 0.5;
      const ang = u * arcSpan;
      const x = Math.sin(ang) * radius;
      const z = -Math.cos(ang) * (radius * 0.65) + 1.8;
      poses.push({
        index: i,
        x: Number(x.toFixed(3)),
        y: i === 0 ? 0.25 : 0.15,
        z: Number(z.toFixed(3)),
        yaw: Number((-ang * 0.65).toFixed(3)),
        tier: 0,
      });
    }
    return poses;
  }

  // Two or three staggered crescent rows for 7–16 players
  const row1Count = Math.min(6, Math.ceil(count * 0.44));
  const row2Count = Math.min(6, count - row1Count);
  const row3Count = Math.max(0, count - row1Count - row2Count);
  const rows = row3Count > 0 ? [row1Count, row2Count, row3Count] : [row1Count, row2Count];

  let idx = 0;
  rows.forEach((rowLen, rowIdx) => {
    const rowSpacingX = 3.85;
    const width = (rowLen - 1) * rowSpacingX;
    const zBase = 2.6 - rowIdx * 4.4;
    const yBase = 0.15 + rowIdx * 0.45;
    for (let c = 0; c < rowLen; c++) {
      const x = -width * 0.5 + c * rowSpacingX;
      const curvePull = Math.abs(x) * 0.12;
      const yaw = -Math.atan2(x, 14);
      poses.push({
        index: idx++,
        x: Number(x.toFixed(3)),
        y: Number(yBase.toFixed(3)),
        z: Number((zBase - curvePull).toFixed(3)),
        yaw: Number(yaw.toFixed(3)),
        tier: rowIdx,
      });
    }
  });

  return poses;
}
