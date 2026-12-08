import {
  EDITOR_PIECE_CATALOG,
  EditorPieceInstance,
  EditorPieceKind,
  MapTheme,
  createDefaultEditorPiece,
  getPieceSplinePoints,
} from '@rouzrun/shared';

interface ThemeThumbColors {
  bgTop: string;
  bgBottom: string;
  roadTop: string;
  roadSide: string;
  trim: string;
  accent: string;
}

const THEME_THUMB_COLORS: Record<MapTheme, ThemeThumbColors> = {
  sky_islands: {
    bgTop: '#bae6fd',
    bgBottom: '#eff6ff',
    roadTop: '#475569',
    roadSide: '#1e293b',
    trim: '#f8fafc',
    accent: '#22c55e',
  },
  candy_chaos: {
    bgTop: '#fbcfe8',
    bgBottom: '#fdf2f8',
    roadTop: '#6b7280',
    roadSide: '#374151',
    trim: '#f9a8d4',
    accent: '#a78bfa',
  },
  lava_factory: {
    bgTop: '#450a0a',
    bgBottom: '#1c1917',
    roadTop: '#334155',
    roadSide: '#0f172a',
    trim: '#f97316',
    accent: '#ef4444',
  },
  neon_city: {
    bgTop: '#312e81',
    bgBottom: '#0f172a',
    roadTop: '#1f2937',
    roadSide: '#090d16',
    trim: '#f472b6',
    accent: '#22d3ee',
  },
  frozen_madness: {
    bgTop: '#dbeafe',
    bgBottom: '#f0f9ff',
    roadTop: '#64748b',
    roadSide: '#334155',
    trim: '#bae6fd',
    accent: '#38bdf8',
  },
  jungle_ruins: {
    bgTop: '#bbf7d0',
    bgBottom: '#f0fdf4',
    roadTop: '#4b5563',
    roadSide: '#1f2937',
    trim: '#4ade80',
    accent: '#facc15',
  },
  space_station: {
    bgTop: '#1e1b4b',
    bgBottom: '#020617',
    roadTop: '#334155',
    roadSide: '#0f172a',
    trim: '#38bdf8',
    accent: '#c084fc',
  },
  toy_room: {
    bgTop: '#fde68a',
    bgBottom: '#fffbeb',
    roadTop: '#475569',
    roadSide: '#1e293b',
    trim: '#facc15',
    accent: '#fb7185',
  },
  pirate_island: {
    bgTop: '#fed7aa',
    bgBottom: '#fff7ed',
    roadTop: '#57534e',
    roadSide: '#292524',
    trim: '#fb923c',
    accent: '#f59e0b',
  },
  cartoon_city: {
    bgTop: '#bae6fd',
    bgBottom: '#fef3c7',
    roadTop: '#475569',
    roadSide: '#1e293b',
    trim: '#e2e8f0',
    accent: '#fb923c',
  },
};

const thumbCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 600;

function isoProject(
  x: number,
  y: number,
  z: number
): { sx: number; sy: number } {
  return {
    sx: x * 0.86 - z * 0.62,
    sy: -y * 0.92 + x * 0.28 + z * 0.44,
  };
}

function buildThumbnailSvgFallback(kind: EditorPieceKind, colors: ThemeThumbColors): string {
  const cat = EDITOR_PIECE_CATALOG[kind];
  const glyph = cat?.icon ?? '🛣️';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="84" viewBox="0 0 128 84"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${colors.bgTop}"/><stop offset="100%" stop-color="${colors.bgBottom}"/></linearGradient></defs><rect width="128" height="84" rx="10" fill="url(#g)"/><path d="M22 58 L76 22 L106 32 L52 68 Z" fill="${colors.roadSide}"/><path d="M22 52 L76 16 L106 26 L52 62 Z" fill="${colors.roadTop}" stroke="${colors.trim}" stroke-width="2"/><text x="64" y="48" text-anchor="middle" font-size="18">${glyph}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  fill: string,
  stroke?: string,
  lineWidth = 1.5
): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function renderSplineRoadThumbnail(
  ctx: CanvasRenderingContext2D,
  piece: EditorPieceInstance,
  w: number,
  h: number,
  colors: ThemeThumbColors
): void {
  const pts = getPieceSplinePoints(piece);
  const halfW = Math.max(4.5, piece.width * 0.5);
  const thick = Math.max(1.2, piece.width * 0.14);

  const leftTop: Array<{ sx: number; sy: number }> = [];
  const rightTop: Array<{ sx: number; sy: number }> = [];
  const leftBot: Array<{ sx: number; sy: number }> = [];
  const rightBot: Array<{ sx: number; sy: number }> = [];
  const centerTop: Array<{ sx: number; sy: number }> = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = tz / len;
    const nz = -tx / len;

    const l = isoProject(p.x - nx * halfW, p.y, p.z - nz * halfW);
    const r = isoProject(p.x + nx * halfW, p.y, p.z + nz * halfW);
    const lb = isoProject(p.x - nx * halfW, p.y - thick, p.z - nz * halfW);
    const rb = isoProject(p.x + nx * halfW, p.y - thick, p.z + nz * halfW);
    const c = isoProject(p.x, p.y + 0.08, p.z);
    leftTop.push(l);
    rightTop.push(r);
    leftBot.push(lb);
    rightBot.push(rb);
    centerTop.push(c);
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of [...leftTop, ...rightTop, ...leftBot, ...rightBot]) {
    if (pt.sx < minX) minX = pt.sx;
    if (pt.sx > maxX) maxX = pt.sx;
    if (pt.sy < minY) minY = pt.sy;
    if (pt.sy > maxY) maxY = pt.sy;
  }

  const spanX = Math.max(10, maxX - minX);
  const spanY = Math.max(10, maxY - minY);
  const scale = Math.min((w * 0.78) / spanX, (h * 0.72) / spanY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;

  const mapPt = (pt: { sx: number; sy: number }) => ({
    x: w * 0.5 + (pt.sx - cx) * scale,
    y: h * 0.54 + (pt.sy - cy) * scale,
  });

  // Volumetric side walls
  for (let i = 0; i < leftTop.length - 1; i++) {
    drawPolygon(
      ctx,
      [mapPt(leftTop[i]), mapPt(leftTop[i + 1]), mapPt(leftBot[i + 1]), mapPt(leftBot[i])],
      colors.roadSide
    );
    drawPolygon(
      ctx,
      [mapPt(rightTop[i]), mapPt(rightTop[i + 1]), mapPt(rightBot[i + 1]), mapPt(rightBot[i])],
      colors.roadSide
    );
  }

  // Front cap wall
  if (leftTop.length > 0) {
    const iEnd = leftTop.length - 1;
    drawPolygon(
      ctx,
      [mapPt(leftTop[iEnd]), mapPt(rightTop[iEnd]), mapPt(rightBot[iEnd]), mapPt(leftBot[iEnd])],
      colors.roadSide
    );
  }

  // Top road deck
  const deck = [
    ...leftTop.map(mapPt),
    ...rightTop.slice().reverse().map(mapPt),
  ];
  drawPolygon(ctx, deck, colors.roadTop, colors.trim, 2.2);

  // Center dashed line
  ctx.save();
  ctx.strokeStyle = piece.kind === 'jump_ramp' ? '#f97316' : colors.accent;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  for (let i = 0; i < centerTop.length; i++) {
    const p = mapPt(centerTop[i]);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.restore();

  // Kind-specific visual cues
  if (piece.kind === 'start_platform' || piece.kind === 'finish_line') {
    const mid = mapPt(centerTop[Math.floor(centerTop.length * 0.45)]);
    ctx.strokeStyle = piece.kind === 'start_platform' ? '#22c55e' : '#ef4444';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(mid.x - 16, mid.y + 4);
    ctx.lineTo(mid.x - 16, mid.y - 18);
    ctx.lineTo(mid.x + 16, mid.y - 24);
    ctx.lineTo(mid.x + 16, mid.y - 2);
    ctx.stroke();
  } else if (piece.kind === 'checkpoint') {
    const mid = mapPt(centerTop[Math.floor(centerTop.length * 0.5)]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(mid.x, mid.y - 8, 12, Math.PI, 0);
    ctx.stroke();
  } else if (piece.kind === 'road_hole') {
    const mid = mapPt(centerTop[Math.floor(centerTop.length * 0.5)]);
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.ellipse(mid.x, mid.y, 12, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderSpecialPieceThumbnail(
  ctx: CanvasRenderingContext2D,
  kind: EditorPieceKind,
  w: number,
  h: number,
  colors: ThemeThumbColors
): void {
  const cx = w * 0.5;
  const cy = h * 0.56;

  if (kind === 'cross_4way' || kind === 't_junction' || kind === 'y_split' || kind === 'y_merge' || kind === 'roundabout') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.56);
    ctx.fillStyle = colors.roadSide;
    ctx.strokeStyle = colors.trim;
    ctx.lineWidth = 3;

    if (kind === 'roundabout') {
      ctx.beginPath();
      ctx.arc(0, 8, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.roadTop;
      ctx.beginPath();
      ctx.arc(0, 0, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      for (let a = 0; a < 4; a++) {
        const ang = (a * Math.PI) / 2;
        ctx.fillStyle = colors.roadTop;
        ctx.fillRect(Math.cos(ang) * 34 - 11, Math.sin(ang) * 34 - 11, 22, 22);
      }
    } else if (kind === 'cross_4way') {
      ctx.fillRect(-16, -42, 32, 92);
      ctx.fillRect(-46, -10, 92, 32);
      ctx.fillStyle = colors.roadTop;
      ctx.fillRect(-16, -48, 32, 96);
      ctx.fillRect(-46, -16, 92, 32);
      ctx.strokeRect(-16, -48, 32, 96);
      ctx.strokeRect(-46, -16, 92, 32);
      ctx.fillRect(-17, -17, 34, 34);
    } else if (kind === 't_junction') {
      ctx.fillRect(-46, -14, 92, 32);
      ctx.fillRect(-16, -14, 32, 60);
      ctx.fillStyle = colors.roadTop;
      ctx.fillRect(-46, -20, 92, 32);
      ctx.fillRect(-16, -20, 32, 62);
      ctx.strokeRect(-46, -20, 92, 32);
      ctx.fillRect(-14, -18, 28, 30);
    } else {
      const dir = kind === 'y_merge' ? -1 : 1;
      ctx.fillStyle = colors.roadTop;
      ctx.lineCap = 'round';
      ctx.lineWidth = 22;
      ctx.strokeStyle = colors.roadSide;
      ctx.beginPath();
      ctx.moveTo(0, 36 * dir);
      ctx.lineTo(0, 0);
      ctx.lineTo(-34, -34 * dir);
      ctx.moveTo(0, 0);
      ctx.lineTo(34, -34 * dir);
      ctx.stroke();

      ctx.lineWidth = 18;
      ctx.strokeStyle = colors.roadTop;
      ctx.beginPath();
      ctx.moveTo(0, 32 * dir);
      ctx.lineTo(0, -4 * dir);
      ctx.lineTo(-34, -38 * dir);
      ctx.moveTo(0, -4 * dir);
      ctx.lineTo(34, -38 * dir);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Gameplay zones, pickup pad, moving platforms, decor
  const zoneColor =
    kind === 'zone_boost'
      ? '#22c55e'
      : kind === 'zone_ice'
        ? '#38bdf8'
        : kind === 'zone_oil'
          ? '#a855f7'
          : kind === 'zone_low_g'
            ? '#818cf8'
            : kind === 'zone_bounce'
              ? '#ec4899'
              : kind === 'zone_conveyor'
                ? '#f59e0b'
                : kind === 'powerup_pickup'
                  ? '#facc15'
                  : kind === 'sign_arrow'
                    ? '#f97316'
                    : '#16a34a';

  if (kind === 'powerup_pickup') {
    ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, 26, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 28);
    ctx.lineTo(cx + 22, cy - 6);
    ctx.lineTo(cx, cy + 16);
    ctx.lineTo(cx - 22, cy - 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, cy - 5);
    return;
  }

  if (kind === 'decor_tree') {
    ctx.fillStyle = '#78350f';
    ctx.fillRect(cx - 5, cy, 10, 22);
    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(cx - 5, cy - 16, 12, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (kind === 'sign_arrow') {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(cx - 4, cy, 8, 24);
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 26, cy - 26, 52, 30, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy - 11);
    ctx.lineTo(cx + 4, cy - 11);
    ctx.lineTo(cx + 4, cy - 18);
    ctx.lineTo(cx + 16, cy - 11);
    ctx.lineTo(cx + 4, cy - 4);
    ctx.lineTo(cx + 4, cy - 11);
    ctx.fill();
    return;
  }

  drawPolygon(
    ctx,
    [
      { x: cx - 34, y: cy + 6 },
      { x: cx + 6, y: cy - 18 },
      { x: cx + 38, y: cy - 2 },
      { x: cx - 2, y: cy + 22 },
    ],
    colors.roadSide
  );
  drawPolygon(
    ctx,
    [
      { x: cx - 34, y: cy },
      { x: cx + 6, y: cy - 24 },
      { x: cx + 38, y: cy - 8 },
      { x: cx - 2, y: cy + 16 },
    ],
    zoneColor,
    '#ffffff',
    2
  );
}

/**
 * Generates and caches a crisp isometric geometric preview image URL for an editor piece.
 * Uses Canvas2D with zero extra WebGL contexts and falls back cleanly in headless runtimes.
 */
export function getRoadPieceThumbnail(kind: EditorPieceKind, theme: MapTheme = 'sky_islands'): string {
  const key = `${theme}:${kind}:v2`;
  const cached = thumbCache.get(key);
  if (cached) return cached;

  const colors = THEME_THUMB_COLORS[theme] ?? THEME_THUMB_COLORS.sky_islands;

  if (typeof document === 'undefined') {
    const svgUrl = buildThumbnailSvgFallback(kind, colors);
    thumbCache.set(key, svgUrl);
    return svgUrl;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 104;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const svgUrl = buildThumbnailSvgFallback(kind, colors);
    thumbCache.set(key, svgUrl);
    return svgUrl;
  }

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, colors.bgTop);
  grad.addColorStop(1, colors.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle floor grid dots
  ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
  for (let gx = 16; gx < canvas.width; gx += 20) {
    for (let gy = 16; gy < canvas.height; gy += 20) {
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  const specialKinds: EditorPieceKind[] = [
    'cross_4way',
    't_junction',
    'y_split',
    'y_merge',
    'roundabout',
    'zone_boost',
    'zone_ice',
    'zone_oil',
    'zone_low_g',
    'zone_bounce',
    'zone_conveyor',
    'powerup_pickup',
    'sign_arrow',
    'decor_tree',
  ];

  if (specialKinds.includes(kind)) {
    renderSpecialPieceThumbnail(ctx, kind, canvas.width, canvas.height, colors);
  } else {
    const samplePiece = createDefaultEditorPiece(kind, { position: { x: 0, y: 12, z: 0 }, rotationY: 0.35 });
    renderSplineRoadThumbnail(ctx, samplePiece, canvas.width, canvas.height, colors);
  }

  const dataUrl = canvas.toDataURL('image/png');
  if (thumbCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = thumbCache.keys().next().value;
    if (firstKey) thumbCache.delete(firstKey);
  }
  thumbCache.set(key, dataUrl);
  return dataUrl;
}
