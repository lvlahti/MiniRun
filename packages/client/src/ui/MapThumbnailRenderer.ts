import { TrackDefinition, TrackSample } from '@rouzrun/shared';

const thumbCache = new Map<string, string>();

const THEME_THUMB_BG: Record<string, [string, string, string]> = {
  sky_islands: ['#2563eb', '#60a5fa', '#e0f2fe'],
  cartoon_city: ['#1d4ed8', '#60a5fa', '#fef3c7'],
  candy_chaos: ['#9333ea', '#f472b6', '#fce7f3'],
  pirate_island: ['#0369a1', '#38bdf8', '#fde68a'],
  frozen_madness: ['#1e40af', '#93c5fd', '#f0f9ff'],
  lava_factory: ['#3b0764', '#be123c', '#fb923c'],
  neon_city: ['#090d2c', '#311b92', '#ec4899'],
  toy_room: ['#0284c7', '#7dd3fc', '#fef9c3'],
  space_station: ['#020617', '#1e1b4b', '#4f46e5'],
};

const THEME_ROAD_STROKE: Record<string, string> = {
  sky_islands: '#64748b',
  cartoon_city: '#475569',
  candy_chaos: '#ec4899',
  pirate_island: '#b45309',
  frozen_madness: '#38bdf8',
  lava_factory: '#f97316',
  neon_city: '#22d3ee',
  toy_room: '#ea580c',
  space_station: '#818cf8',
};

export function renderMapThumbnailDataUrl(
  track: TrackDefinition,
  width = 280,
  height = 148
): string {
  const cacheKey = `${track.id}_${width}x${height}`;
  const cached = thumbCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const [cTop, cMid, cBot] = THEME_THUMB_BG[track.theme] ?? THEME_THUMB_BG.sky_islands;
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, cTop);
  grad.addColorStop(0.55, cMid);
  grad.addColorStop(1, cBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative stars/clouds
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 10; i++) {
    const cx = ((i * 53 + 29) % width);
    const cy = ((i * 37 + 17) % (height * 0.65));
    ctx.beginPath();
    ctx.arc(cx, cy, track.theme === 'space_station' ? 1.8 : 7 + (i % 3) * 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Compute bounding box from track samples or segments
  const pts: Array<{ x: number; z: number }> = [];
  if (track.samples && track.samples.length > 0) {
    for (const s of track.samples) pts.push({ x: s.position.x, z: s.position.z });
  } else {
    for (const seg of track.segments) {
      pts.push({ x: seg.start.x, z: seg.start.z }, { x: seg.end.x, z: seg.end.z });
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const pad = 22;
  const spanX = Math.max(20, maxX - minX);
  const spanZ = Math.max(20, maxZ - minZ);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
  const offsetX = (width - spanX * scale) * 0.5 - minX * scale;
  const offsetY = (height - spanZ * scale) * 0.5 - minZ * scale;

  const toCanvas = (x: number, z: number): [number, number] => [
    x * scale + offsetX,
    height - (z * scale + offsetY),
  ];

  // Draw ribbons
  if (track.samples && track.samples.length > 1) {
    const byRibbon = new Map<string, TrackSample[]>();
    for (const s of track.samples) {
      if (!byRibbon.has(s.ribbonId)) byRibbon.set(s.ribbonId, []);
      byRibbon.get(s.ribbonId)!.push(s);
    }

    for (const arr of byRibbon.values()) {
      const isAlt = Boolean(arr[0]?.isAlternate);
      ctx.beginPath();
      arr.forEach((s, idx) => {
        const [px, py] = toCanvas(s.position.x, s.position.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = isAlt ? 5 : 9;
      ctx.strokeStyle = 'rgba(15,23,42,0.5)';
      ctx.stroke();

      ctx.lineWidth = isAlt ? 3 : 6;
      ctx.strokeStyle = isAlt ? '#67e8f9' : THEME_ROAD_STROKE[track.theme] ?? '#f8fafc';
      ctx.stroke();
    }
  }

  // Checkpoints dots
  for (const cp of track.checkpoints) {
    const [cx, cy] = toCanvas(cp.position.x, cp.position.z);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Start & finish markers
  const startSeg = track.segments.find((s) => s.kind === 'start');
  if (startSeg) {
    const [sx, sy] = toCanvas(startSeg.start.x, startSeg.start.z);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const finSeg = track.segments.find((s) => s.kind === 'finish');
  if (finSeg) {
    const [fx, fy] = toCanvas(finSeg.end.x, finSeg.end.z);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(fx, fy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const url = canvas.toDataURL('image/png');
  thumbCache.set(cacheKey, url);
  return url;
}
