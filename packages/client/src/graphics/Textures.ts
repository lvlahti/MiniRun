import * as THREE from 'three';

const cache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function getRoadTexture(theme: string): THREE.CanvasTexture {
  const key = `road_${theme}`;
  if (cache.has(key)) return cache.get(key)!;

  const [c, ctx] = makeCanvas(256, 256);
  const bg =
    theme === 'candy_chaos'
      ? '#5d4037'
      : theme === 'lava_factory'
      ? '#263238'
      : '#3b4252';
  const line =
    theme === 'candy_chaos'
      ? '#fff8e1'
      : theme === 'lava_factory'
      ? '#ffab40'
      : '#fef08a';
  const edge =
    theme === 'candy_chaos'
      ? '#ff80ab'
      : theme === 'lava_factory'
      ? '#ff5722'
      : '#60a5fa';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle cartoon speckles
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let i = 0; i < 60; i++) {
    ctx.fillRect((i * 43) % 256, (i * 71) % 256, 6, 6);
  }

  // Side accent stripes
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 14, 256);
  ctx.fillRect(242, 0, 14, 256);

  // Dashed center line
  ctx.fillStyle = line;
  ctx.fillRect(122, 16, 12, 88);
  ctx.fillRect(122, 144, 12, 88);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getCheckerTexture(): THREE.CanvasTexture {
  const key = 'checker';
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(256, 256);
  const sz = 32;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#111827';
      ctx.fillRect(x * sz, y * sz, sz, sz);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getHazardStripeTexture(c1 = '#ffd600', c2 = '#212121'): THREE.CanvasTexture {
  const key = `hazard_${c1}_${c2}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = c1;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = c2;
  for (let i = -128; i < 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i + 144, 128);
    ctx.lineTo(i + 128, 128);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getChevronTexture(bg = '#ef5350', arrow = '#fff59d'): THREE.CanvasTexture {
  const key = `chev_${bg}_${arrow}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = arrow;
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  for (let y = 32; y <= 96; y += 64) {
    ctx.beginPath();
    ctx.moveTo(20, y - 20);
    ctx.lineTo(64, y + 18);
    ctx.lineTo(108, y - 20);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getNumberDecalTexture(num: number, bg = '#ffffff', fg = '#111827'): THREE.CanvasTexture {
  const key = `num_${num}_${bg}_${fg}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = fg;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.font = '900 58px Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
