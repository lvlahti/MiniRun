import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();
let maxAnisotropy = 8;

export function setTextureMaxAnisotropy(value: number): void {
  maxAnisotropy = Math.max(1, Math.min(16, value));
  for (const tex of cache.values()) {
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
  }
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  c: HTMLCanvasElement,
  key: string,
  repeat = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
}

export function getRoadTexture(theme: string): THREE.CanvasTexture {
  const key = `road_v3_${theme}`;
  if (cache.has(key)) return cache.get(key)!;

  const [c, ctx] = makeCanvas(1024, 1024);

  const roadPalettes: Record<string, { center: string; edge: string; dash: string; trim: string }> = {
    candy_chaos: { center: '#745244', edge: '#5f4135', dash: '#fff6db', trim: '#ffb3d1' },
    lava_factory: { center: '#3d4358', edge: '#2f3446', dash: '#ffcc66', trim: '#ff8a50' },
    cartoon_city: { center: '#475569', edge: '#334155', dash: '#fef08a', trim: '#f8fafc' },
    pirate_island: { center: '#7c5338', edge: '#5c3a24', dash: '#fde68a', trim: '#d97706' },
    frozen_madness: { center: '#4c6b8a', edge: '#37516d', dash: '#f0f9ff', trim: '#7dd3fc' },
    neon_city: { center: '#1e1b4b', edge: '#0f172a', dash: '#22d3ee', trim: '#f472b6' },
    toy_room: { center: '#ea580c', edge: '#c2410c', dash: '#fef9c3', trim: '#facc15' },
    space_station: { center: '#334155', edge: '#1e293b', dash: '#a5b4fc', trim: '#38bdf8' },
  };
  const pal = roadPalettes[theme] ?? { center: '#4b5572', edge: '#3e4761', dash: '#fff6b3', trim: '#93c5fd' };
  const centerCol = pal.center;
  const edgeCol = pal.edge;
  const dashCol = pal.dash;
  const trimCol = pal.trim;

  // Soft lateral crown gradient for clean velvety stylized road look (zero harsh noise!)
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, edgeCol);
  grad.addColorStop(0.18, centerCol);
  grad.addColorStop(0.5, centerCol);
  grad.addColorStop(0.82, centerCol);
  grad.addColorStop(1, edgeCol);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Ultra-soft painterly tire-track shading (low-contrast, zero speckles or moire)
  const laneShade = ctx.createLinearGradient(0, 0, 1024, 0);
  laneShade.addColorStop(0, 'rgba(255,255,255,0)');
  laneShade.addColorStop(0.32, 'rgba(255,255,255,0.035)');
  laneShade.addColorStop(0.5, 'rgba(255,255,255,0)');
  laneShade.addColorStop(0.68, 'rgba(255,255,255,0.035)');
  laneShade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = laneShade;
  ctx.fillRect(0, 0, 1024, 1024);

  // Soft pastel shoulder pinstripes inset cleanly from the curb
  ctx.fillStyle = trimCol;
  ctx.globalAlpha = 0.78;
  ctx.fillRect(46, 0, 14, 1024);
  ctx.fillRect(964, 0, 14, 1024);
  ctx.globalAlpha = 1;

  // Clean rounded-capsule center lane markings (2 long dashes per 1024 tile -> smooth & non-flickering)
  ctx.fillStyle = dashCol;
  ctx.globalAlpha = 0.9;
  drawRoundedRect(ctx, 498, 56, 28, 360, 14);
  drawRoundedRect(ctx, 498, 568, 28, 360, 14);
  ctx.globalAlpha = 1;

  return finalizeTexture(c, key, true);
}

/**
 * Clean, anti-moire alternating curb blocks (replaces harsh diagonal stripes).
 */
export function getCurbTexture(theme: string): THREE.CanvasTexture {
  const key = `curb_v3_${theme}`;
  if (cache.has(key)) return cache.get(key)!;

  const [c, ctx] = makeCanvas(512, 512);
  const curbPalettes: Record<string, [string, string]> = {
    candy_chaos: ['#ff7eb6', '#fff8f0'],
    lava_factory: ['#ff8a3d', '#e2e8f0'],
    cartoon_city: ['#ef4444', '#f8fafc'],
    pirate_island: ['#b45309', '#fde68a'],
    frozen_madness: ['#38bdf8', '#f0f9ff'],
    neon_city: ['#ec4899', '#22d3ee'],
    toy_room: ['#3b82f6', '#facc15'],
    space_station: ['#6366f1', '#e0e7ff'],
  };
  const [c1, c2] = curbPalettes[theme] ?? ['#ff6b6b', '#fffbeb'];

  ctx.fillStyle = c1;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = c2;
  ctx.fillRect(0, 256, 512, 256);

  // Subtle rounded inner highlight for playful toy-curb depth
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(40, 0, 120, 512);
  ctx.fillStyle = 'rgba(15,23,42,0.08)';
  ctx.fillRect(450, 0, 62, 512);

  return finalizeTexture(c, key, true);
}

export function getCheckerTexture(): THREE.CanvasTexture {
  const key = 'checker_v2';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(512, 512);
  const sz = 64;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#fffdf7' : '#1e293b';
      ctx.fillRect(x * sz, y * sz, sz, sz);
    }
  }
  return finalizeTexture(c, key, true);
}

export function getHazardStripeTexture(c1 = '#ffd600', c2 = '#212121'): THREE.CanvasTexture {
  const key = `hazard_v2_${c1}_${c2}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = c1;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = c2;
  for (let i = -256; i < 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 32, 0);
    ctx.lineTo(i + 288, 256);
    ctx.lineTo(i + 256, 256);
    ctx.closePath();
    ctx.fill();
  }
  return finalizeTexture(c, key, true);
}

export function getChevronTexture(bg = '#ef5350', arrow = '#fff59d'): THREE.CanvasTexture {
  const key = `chev_v2_${bg}_${arrow}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = arrow;
  ctx.lineWidth = 30;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 64; y <= 192; y += 128) {
    ctx.beginPath();
    ctx.moveTo(40, y - 40);
    ctx.lineTo(128, y + 36);
    ctx.lineTo(216, y - 40);
    ctx.stroke();
  }
  return finalizeTexture(c, key, true);
}

export function getNumberDecalTexture(num: number, bg = '#ffffff', fg = '#1e293b'): THREE.CanvasTexture {
  const key = `num_v2_${num}_${bg}_${fg}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 14;
  ctx.strokeStyle = fg;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = '900 112px Fredoka, Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), 128, 136);
  return finalizeTexture(c, key, false);
}
