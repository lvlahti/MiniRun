import * as THREE from 'three';

export type NameplateSize = 'small' | 'medium' | 'large';

export interface NameplateSettings {
  visible: boolean;
  size: NameplateSize;
  maxDistance: number;
  showOwn: boolean;
  showPositionBadge: boolean;
}

const STORAGE_KEY = 'minirun_nameplate_settings';

export const DEFAULT_NAMEPLATE_SETTINGS: NameplateSettings = {
  visible: true,
  size: 'medium',
  maxDistance: 65,
  showOwn: false,
  showPositionBadge: true,
};

export function loadNameplateSettings(): NameplateSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NAMEPLATE_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      visible: parsed.visible ?? true,
      size:
        parsed.size === 'small' || parsed.size === 'large' || parsed.size === 'medium'
          ? parsed.size
          : 'medium',
      maxDistance:
        typeof parsed.maxDistance === 'number'
          ? Math.max(20, Math.min(140, parsed.maxDistance))
          : 65,
      showOwn: Boolean(parsed.showOwn ?? false),
      showPositionBadge: parsed.showPositionBadge ?? true,
    };
  } catch {
    return { ...DEFAULT_NAMEPLATE_SETTINGS };
  }
}

export function saveNameplateSettings(settings: NameplateSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues
  }
}

function containsPersianOrArabic(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

interface PlateEntry {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  texture: THREE.CanvasTexture;
  cacheKey: string;
}

export interface NameplateRenderTarget {
  playerId: string;
  name: string;
  color: string;
  position: { x: number; y: number; z: number };
  isLocal: boolean;
  isHost?: boolean;
  racePosition?: number;
  eliminated?: boolean;
  finished?: boolean;
  heightOffset?: number;
}

/**
 * High-contrast, cached 3D billboard nameplates with RTL Persian support,
 * distance scaling/fade, and vertical overlap staggering in packed races.
 */
export class NameplateSystem {
  private group = new THREE.Group();
  private entries = new Map<string, PlateEntry>();
  settings: NameplateSettings = loadNameplateSettings();
  private scratchScreen = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.group.name = 'Nameplates';
    this.scene.add(this.group);
  }

  setSettings(next: NameplateSettings): void {
    this.settings = { ...next };
    saveNameplateSettings(this.settings);
  }

  private drawBadgeTexture(
    name: string,
    accentColor: string,
    badgeLabel: string,
    size: NameplateSize
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const isRtl = containsPersianOrArabic(name);
    const fontFamily = isRtl
      ? '"IRANSans", "Vazirmatn", "Nunito", sans-serif'
      : '"Fredoka", "Nunito", "Vazirmatn", sans-serif';
    const fontSize = size === 'small' ? 34 : size === 'large' ? 46 : 40;
    ctx.font = `800 ${fontSize}px ${fontFamily}`;

    const cleanName = name.slice(0, 20);
    const fullLabel = badgeLabel ? `${badgeLabel} ${cleanName}` : cleanName;
    const textWidth = ctx.measureText(fullLabel).width;
    const pillW = Math.min(484, Math.max(152, textWidth + 68));
    const pillH = 74;
    const x = (canvas.width - pillW) * 0.5;
    const y = 18;
    const r = 24;

    // Drop shadow
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    this.roundRect(ctx, x + 3, y + 6, pillW, pillH, r);
    ctx.fill();
    ctx.restore();

    // Pill background gradient
    const grad = ctx.createLinearGradient(x, y, x, y + pillH);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.90)');
    grad.addColorStop(1, 'rgba(30, 41, 59, 0.92)');
    ctx.fillStyle = grad;
    this.roundRect(ctx, x, y, pillW, pillH, r);
    ctx.fill();

    // Accent border & subtle top gloss
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = accentColor || '#38bdf8';
    this.roundRect(ctx, x, y, pillW, pillH, r);
    ctx.stroke();

    // Color dot indicator (or left accent tab)
    ctx.fillStyle = accentColor || '#38bdf8';
    ctx.beginPath();
    ctx.arc(x + 26, y + pillH * 0.5, 9, 0, Math.PI * 2);
    ctx.fill();

    // Pointer notch
    ctx.fillStyle = accentColor || '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(canvas.width * 0.5 - 10, y + pillH);
    ctx.lineTo(canvas.width * 0.5 + 10, y + pillH);
    ctx.lineTo(canvas.width * 0.5, y + pillH + 14);
    ctx.closePath();
    ctx.fill();

    // Crisp text with outline
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const textCenterX = x + 14 + (pillW - 14) * 0.5;
    const textCenterY = y + pillH * 0.5 + 2;
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)';
    ctx.strokeText(fullLabel, textCenterX, textCenterY, pillW - 50);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(fullLabel, textCenterX, textCenterY, pillW - 50);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private roundRect(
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

  update(targets: NameplateRenderTarget[], camera: THREE.Camera): void {
    if (!this.settings.visible) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    const activeIds = new Set<string>();
    const placedScreen: Array<{ sx: number; sy: number; dist: number; entry: PlateEntry }> = [];
    const baseScale =
      this.settings.size === 'small' ? 3.2 : this.settings.size === 'large' ? 4.8 : 4.0;
    const maxDist = this.settings.maxDistance;

    // Sort closest first so crowd stagger pushes background plates gently up
    const ordered = [...targets]
      .map((t) => ({
        t,
        dist: Math.hypot(
          t.position.x - camera.position.x,
          t.position.y - camera.position.y,
          t.position.z - camera.position.z
        ),
      }))
      .sort((a, b) => a.dist - b.dist);

    for (const { t, dist } of ordered) {
      if (t.isLocal && !this.settings.showOwn) continue;
      if (t.eliminated) continue;
      if (dist > maxDist) continue;

      activeIds.add(t.playerId);
      const badge = t.finished
        ? '🏁'
        : this.settings.showPositionBadge && t.racePosition
        ? `#${t.racePosition}`
        : t.isHost
        ? '👑'
        : '';
      const key = `${t.name}|${t.color}|${badge}|${this.settings.size}`;

      let entry = this.entries.get(t.playerId);
      if (!entry) {
        const tex = this.drawBadgeTexture(t.name, t.color, badge, this.settings.size);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: true,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.renderOrder = 15;
        this.group.add(sprite);
        entry = { sprite, material: mat, texture: tex, cacheKey: key };
        this.entries.set(t.playerId, entry);
      } else if (entry.cacheKey !== key) {
        entry.texture.dispose();
        entry.texture = this.drawBadgeTexture(t.name, t.color, badge, this.settings.size);
        entry.material.map = entry.texture;
        entry.material.needsUpdate = true;
        entry.cacheKey = key;
      }

      const baseY = t.position.y + (t.heightOffset ?? 2.35);
      this.scratchScreen.set(t.position.x, baseY, t.position.z).project(camera);

      // Crowd anti-overlap: check already placed nameplates in normalized screen coords
      let liftOffset = 0;
      for (const prev of placedScreen) {
        const dx = Math.abs(this.scratchScreen.x - prev.sx);
        const dy = Math.abs(this.scratchScreen.y - prev.sy);
        if (dx < 0.14 && dy < 0.08) {
          liftOffset += 0.72;
        }
      }

      const distScale = Math.max(0.65, Math.min(1.45, 0.78 + dist * 0.015));
      const w = baseScale * distScale;
      const h = w * 0.25;
      entry.sprite.scale.set(w, h, 1);
      entry.sprite.position.set(t.position.x, baseY + liftOffset, t.position.z);

      const fadeStart = maxDist * 0.74;
      const alpha =
        dist <= fadeStart
          ? 1
          : Math.max(0.05, 1 - (dist - fadeStart) / Math.max(1, maxDist - fadeStart));
      entry.material.opacity = alpha;
      entry.sprite.visible = true;

      placedScreen.push({
        sx: this.scratchScreen.x,
        sy: this.scratchScreen.y + liftOffset * 0.04,
        dist,
        entry,
      });
    }

    for (const [pid, entry] of this.entries.entries()) {
      if (!activeIds.has(pid)) {
        entry.sprite.visible = false;
      }
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      this.group.remove(entry.sprite);
      entry.material.dispose();
      entry.texture.dispose();
    }
    this.entries.clear();
  }

  dispose(): void {
    this.clear();
    this.scene.remove(this.group);
  }
}
