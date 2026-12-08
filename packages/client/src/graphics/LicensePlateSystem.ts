import * as THREE from 'three';

const PLATE_TEXTURE_CACHE = new Map<string, THREE.CanvasTexture>();
const MAX_CACHED_PLATES = 128;

export function containsPersianOrArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

export function detectUsernameDirection(username: string): 'rtl' | 'ltr' {
  return containsPersianOrArabic(username) ? 'rtl' : 'ltr';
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
}

/**
 * Generates or retrieves a cached high-resolution 512x128 license plate texture
 * for an exact in-game username. Determines text direction strictly from the
 * username's writing script (RTL for Persian/Arabic, LTR for Latin), never UI language.
 */
export function getCachedLicensePlateTexture(rawUsername: string): THREE.CanvasTexture {
  const safeName = (rawUsername || 'Driver').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 18) || 'Driver';
  const existing = PLATE_TEXTURE_CACHE.get(safeName);
  if (existing) return existing;

  if (PLATE_TEXTURE_CACHE.size >= MAX_CACHED_PLATES) {
    const oldestKey = PLATE_TEXTURE_CACHE.keys().next().value;
    if (oldestKey) {
      PLATE_TEXTURE_CACHE.get(oldestKey)?.dispose();
      PLATE_TEXTURE_CACHE.delete(oldestKey);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  // White/pearl retro-reflective plate surface inside dark bevel
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 128);

  const grad = ctx.createLinearGradient(0, 6, 0, 122);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#e2e8f0');
  ctx.fillStyle = grad;
  drawRoundedRect(ctx, 8, 8, 496, 112, 14);
  ctx.fill();

  // Blue country/league band on the far left ("MR")
  ctx.fillStyle = '#1d4ed8';
  drawRoundedRect(ctx, 10, 10, 52, 108, 10);
  ctx.fill();
  ctx.fillRect(42, 10, 20, 108);

  // Cute mini crest + "MR" label inside blue band
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(36, 40, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px "Fredoka", "Nunito", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MR', 36, 86);

  // Clean outer border & corner screw dots
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 10, 10, 492, 108, 12);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  for (const [sx, sy] of [
    [76, 22],
    [486, 22],
    [76, 106],
    [486, 106],
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Exact username rendered strictly with script-appropriate direction (no HTML/SVG injection)
  const dir = detectUsernameDirection(safeName);
  const availWidth = 398;
  let fontSize = dir === 'rtl' ? 54 : 52;
  const fontStack =
    dir === 'rtl'
      ? '"IRANSans", "Vazirmatn", "Nunito", sans-serif'
      : '"Fredoka", "Nunito", "Vazirmatn", sans-serif';

  while (fontSize > 24) {
    ctx.font = `800 ${fontSize}px ${fontStack}`;
    if (ctx.measureText(safeName).width <= availWidth) break;
    fontSize -= 2;
  }

  ctx.font = `800 ${fontSize}px ${fontStack}`;
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'middle';
  ctx.direction = dir;

  if (dir === 'rtl') {
    ctx.textAlign = 'right';
    ctx.fillText(safeName, 480, 66);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(safeName, 84, 66);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  PLATE_TEXTURE_CACHE.set(safeName, tex);
  return tex;
}

const plateFrameGeo = new THREE.BoxGeometry(1.16, 0.34, 0.06);
const plateFaceGeo = new THREE.PlaneGeometry(1.06, 0.27);
const plateFrameMat = new THREE.MeshStandardMaterial({
  color: '#1e293b',
  roughness: 0.45,
  metalness: 0.35,
});

/**
 * Builds the 3D physical rear license plate housing + face oriented toward rear (-Z).
 */
export function createRearLicensePlateMesh(username: string): THREE.Group {
  const g = new THREE.Group();
  g.name = 'RearLicensePlate';

  const frame = new THREE.Mesh(plateFrameGeo, plateFrameMat);
  const faceMat = new THREE.MeshBasicMaterial({
    map: getCachedLicensePlateTexture(username),
  });
  const face = new THREE.Mesh(plateFaceGeo, faceMat);
  face.rotation.y = Math.PI; // Faces backward behind the car (-Z)
  face.position.z = -0.034;

  g.add(frame, face);
  g.userData.lastUsername = username;
  g.userData.faceMesh = face;
  return g;
}

export function updateRearLicensePlateMesh(plateGroup: THREE.Group, username: string): void {
  const clean = (username || 'Driver').trim().slice(0, 18) || 'Driver';
  if (plateGroup.userData.lastUsername === clean) return;
  plateGroup.userData.lastUsername = clean;
  const face = plateGroup.userData.faceMesh as THREE.Mesh | undefined;
  if (face && face.material instanceof THREE.MeshBasicMaterial) {
    face.material.map = getCachedLicensePlateTexture(clean);
    face.material.needsUpdate = true;
  }
}
