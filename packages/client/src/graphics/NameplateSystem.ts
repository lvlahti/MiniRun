import * as THREE from 'three';
import { clamp } from '@rouzrun/shared';

export type NametagSize = 'small' | 'medium' | 'large';

export interface NametagSettings {
  visible: boolean;
  showOwn: boolean;
  size: NametagSize;
  maxDistance: number;
}

export interface NametagTarget {
  id: string;
  name: string;
  position: { x: number; y: number; z: number };
  color: string;
  isLocal?: boolean;
}

const STORAGE_KEY = 'rouzrun_nametag_settings_v1';

export const DEFAULT_NAMETAG_SETTINGS: NametagSettings = {
  visible: true,
  showOwn: false,
  size: 'medium',
  maxDistance: 70,
};

const SIZE_MUL: Record<NametagSize, number> = {
  small: 0.78,
  medium: 1.0,
  large: 1.26,
};

/**
 * Detects whether a username contains Persian or Arabic Unicode script characters.
 */
export function containsPersianOrArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

/**
 * Returns text direction ('rtl' or 'ltr') for mixed/English/Persian usernames.
 */
export function detectUsernameDirection(text: string): 'rtl' | 'ltr' {
  return containsPersianOrArabic(text) ? 'rtl' : 'ltr';
}

interface PlateEntry {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  lastText: string;
  lastColor: string;
  lastSize: NametagSize;
  aspect: number;
  currentOpacity: number;
  staggerOffset: number;
}

interface ScreenRect {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  id: string;
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Floating cartoon nametag renderer displaying ONLY each player's exact username.
 * Features rounded translucent pill badges, player-color borders, bottom pointer
 * triangles, EN LTR / FA RTL shaping, raycast occlusion fading, and crowd stagger.
 */
export class NameplateSystem {
  readonly group = new THREE.Group();
  settings: NametagSettings = { ...DEFAULT_NAMETAG_SETTINGS };

  private entries = new Map<string, PlateEntry>();
  private raycaster = new THREE.Raycaster();
  private originScratch = new THREE.Vector3();
  private targetScratch = new THREE.Vector3();
  private dirScratch = new THREE.Vector3();
  private projScratch = new THREE.Vector3();
  private frameCounter = 0;
  private occlusionCache = new Map<string, boolean>();

  constructor() {
    this.group.name = 'FloatingNametags';
    this.loadSettings();
  }

  private loadSettings(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<NametagSettings>;
      if (typeof parsed.visible === 'boolean') this.settings.visible = parsed.visible;
      if (typeof parsed.showOwn === 'boolean') this.settings.showOwn = parsed.showOwn;
      if (parsed.size === 'small' || parsed.size === 'medium' || parsed.size === 'large') {
        this.settings.size = parsed.size;
      }
      if (typeof parsed.maxDistance === 'number' && Number.isFinite(parsed.maxDistance)) {
        this.settings.maxDistance = clamp(Math.round(parsed.maxDistance), 25, 140);
      }
    } catch {
      // ignore storage errors
    }
  }

  updateSettings(patch: Partial<NametagSettings>): void {
    this.settings = {
      ...this.settings,
      ...patch,
      maxDistance: clamp(Math.round(patch.maxDistance ?? this.settings.maxDistance), 25, 140),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      this.group.remove(entry.sprite);
      entry.material.dispose();
      entry.texture.dispose();
    }
    this.entries.clear();
    this.occlusionCache.clear();
  }

  private paintBadge(entry: PlateEntry, username: string, color: string): void {
    const cleanName = username.trim().slice(0, 24) || 'Player';
    const dir = detectUsernameDirection(cleanName);
    const canvas = entry.canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontSpec = `700 32px 'Vazirmatn', 'IRANSans', 'Tahoma', 'Nunito', system-ui, sans-serif`;
    ctx.font = fontSpec;
    ctx.direction = dir;
    const measuredW = Math.ceil(ctx.measureText(cleanName).width);
    const pillW = clamp(measuredW + 44, 108, 480);
    const pillH = 54;
    const pointerH = 12;
    const totalW = pillW + 12;
    const totalH = pillH + pointerH + 10;

    if (canvas.width !== totalW || canvas.height !== totalH) {
      canvas.width = totalW;
      canvas.height = totalH;
    }

    ctx.clearRect(0, 0, totalW, totalH);
    const px = (totalW - pillW) * 0.5;
    const py = 4;

    // Soft outer shadow
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 23, 0.48)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;

    // Rounded dark pill background
    drawRoundedPill(ctx, px, py, pillW, pillH, pillH * 0.48);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.restore();

    // Crisp player-color border
    drawRoundedPill(ctx, px, py, pillW, pillH, pillH * 0.48);
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = color || '#38bdf8';
    ctx.stroke();

    // Subtle bottom center pointer triangle
    const cx = totalW * 0.5;
    const triTop = py + pillH - 1;
    ctx.beginPath();
    ctx.moveTo(cx - 9, triTop);
    ctx.lineTo(cx + 9, triTop);
    ctx.lineTo(cx, triTop + pointerH);
    ctx.closePath();
    ctx.fillStyle = color || '#38bdf8';
    ctx.fill();

    // Exact player username only (no extra stats/badges/prefixes)
    ctx.font = fontSpec;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(cleanName, cx, py + pillH * 0.52, pillW - 24);

    entry.aspect = totalW / totalH;
    entry.texture.needsUpdate = true;
    entry.lastText = cleanName;
    entry.lastColor = color;
    entry.lastSize = this.settings.size;
  }

  private getOrCreateEntry(id: string, name: string, color: string): PlateEntry {
    let entry = this.entries.get(id);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 76;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = 25;
      this.group.add(sprite);
      entry = {
        sprite,
        material,
        texture,
        canvas,
        lastText: '',
        lastColor: '',
        lastSize: this.settings.size,
        aspect: 3.3,
        currentOpacity: 1,
        staggerOffset: 0,
      };
      this.entries.set(id, entry);
    }

    const cleanName = name.trim().slice(0, 24) || 'Player';
    if (
      entry.lastText !== cleanName ||
      entry.lastColor !== color ||
      entry.lastSize !== this.settings.size
    ) {
      this.paintBadge(entry, cleanName, color);
    }
    return entry;
  }

  update(
    targets: NametagTarget[],
    camera: THREE.Camera,
    occluders?: THREE.Object3D[]
  ): void {
    this.frameCounter++;
    if (!this.settings.visible) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    const activeIds = new Set<string>();
    const sizeMul = SIZE_MUL[this.settings.size] ?? 1.0;
    const maxDist = Math.max(25, this.settings.maxDistance);
    const fadeStart = maxDist * 0.72;
    const runOcclusion = Boolean(occluders && occluders.length > 0 && this.frameCounter % 2 === 0);

    // Collect screen positions for crowd anti-overlap stagger
    const projectedList: Array<{ entry: PlateEntry; dist: number; rect: ScreenRect; target: NametagTarget }> = [];

    for (const target of targets) {
      if (target.isLocal && !this.settings.showOwn) continue;
      activeIds.add(target.id);

      const entry = this.getOrCreateEntry(target.id, target.name, target.color);
      this.targetScratch.set(target.position.x, target.position.y + 1.85, target.position.z);
      const dist = camera.position.distanceTo(this.targetScratch);

      if (dist > maxDist || dist < 0.8) {
        entry.sprite.visible = false;
        continue;
      }

      // Check solid obstacle occlusion when track occluders are passed
      let occluded = this.occlusionCache.get(target.id) ?? false;
      if (runOcclusion && occluders) {
        this.originScratch.copy(camera.position);
        this.dirScratch.copy(this.targetScratch).sub(this.originScratch);
        const len = this.dirScratch.length();
        if (len > 1.5) {
          this.dirScratch.divideScalar(len);
          this.raycaster.set(this.originScratch, this.dirScratch);
          this.raycaster.near = 0.5;
          this.raycaster.far = Math.max(0.6, len - 1.2);
          const hits = this.raycaster.intersectObjects(occluders, true);
          occluded = hits.length > 0;
          this.occlusionCache.set(target.id, occluded);
        }
      }

      // Distance fade + occlusion smooth fade
      const distAlpha = dist <= fadeStart ? 1 : clamp(1 - (dist - fadeStart) / Math.max(4, maxDist - fadeStart), 0, 1);
      const goalOpacity = occluded ? 0.08 : distAlpha;
      entry.currentOpacity += (goalOpacity - entry.currentOpacity) * 0.25;

      if (entry.currentOpacity <= 0.03) {
        entry.sprite.visible = false;
        continue;
      }

      entry.sprite.visible = true;
      entry.material.opacity = entry.currentOpacity;

      // Clamped distance scaling (readable up close without towering, readable far)
      const worldHeight = clamp(0.46 + dist * 0.024, 0.55, 2.35) * sizeMul;
      const worldWidth = worldHeight * entry.aspect;
      entry.sprite.scale.set(worldWidth, worldHeight, 1);

      // Project into NDC for screen-space anti-overlap staggering
      this.projScratch.copy(this.targetScratch).project(camera);
      projectedList.push({
        entry,
        dist,
        target,
        rect: {
          id: target.id,
          cx: this.projScratch.x,
          cy: this.projScratch.y,
          hw: 0.085 * sizeMul,
          hh: 0.055 * sizeMul,
        },
      });
    }

    // Remove tags for vehicles no longer present
    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(entry.sprite);
        entry.material.dispose();
        entry.texture.dispose();
        this.entries.delete(id);
        this.occlusionCache.delete(id);
      }
    }

    // Sort front-to-back and stagger overlapping crowd nametags upward smoothly
    projectedList.sort((a, b) => a.dist - b.dist);
    const placed: ScreenRect[] = [];
    for (const item of projectedList) {
      let overlapTier = 0;
      for (let tier = 0; tier < 4; tier++) {
        const testY = item.rect.cy + tier * 0.075;
        const hits = placed.some(
          (p) => Math.abs(p.cx - item.rect.cx) < p.hw + item.rect.hw && Math.abs(p.cy - testY) < p.hh + item.rect.hh
        );
        if (!hits) {
          overlapTier = tier;
          item.rect.cy = testY;
          break;
        }
      }
      placed.push(item.rect);

      const desiredOffset = overlapTier * clamp(0.55 + item.dist * 0.02, 0.55, 1.9);
      item.entry.staggerOffset += (desiredOffset - item.entry.staggerOffset) * 0.25;
      item.entry.sprite.position.set(
        item.target.position.x,
        item.target.position.y + 1.85 + item.entry.staggerOffset,
        item.target.position.z
      );
    }
  }
}
