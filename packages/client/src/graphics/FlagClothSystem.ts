import * as THREE from 'three';
import { VEHICLE_CATALOG, VehicleFlagConfig } from '@rouzrun/shared';

const COLS = 8;
const ROWS = 5;

function createProceduralFlagDataUrl(shapeColor = '#ef4444'): string {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = shapeColor;
  ctx.fillRect(0, 0, 64, 32);
  return c.toDataURL('image/png');
}

export interface ClothParticle {
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  pinned: boolean;
}

export class VehicleFlagInstance {
  readonly group = new THREE.Group();
  private clothMesh: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private positions: Float32Array;
  private particles: ClothParticle[] = [];
  private restDx: number;
  private restDy: number;
  private prevSpeed = 0;
  private texture: THREE.Texture | null = null;
  private material: THREE.MeshStandardMaterial;
  private configKey: string;
  private lastLodSimTime = 0;

  constructor(private config: VehicleFlagConfig) {
    this.configKey = JSON.stringify(config);
    const scaleMul = config.size === 'sm' ? 0.78 : config.size === 'lg' ? 1.24 : 1.0;
    const poleH = 1.45 * scaleMul;
    const flagW = 1.15 * scaleMul;
    const flagH = 0.58 * scaleMul;

    this.restDx = flagW / (COLS - 1);
    this.restDy = flagH / (ROWS - 1);

    // Pole & finial ball
    const poleGeo = new THREE.CylinderGeometry(0.032, 0.04, poleH, 8);
    const poleMat = new THREE.MeshStandardMaterial({
      color: config.poleColor || '#e2e8f0',
      roughness: 0.35,
      metalness: 0.45,
    });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = poleH * 0.5;
    pole.castShadow = true;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), poleMat);
    tip.position.y = poleH + 0.03;
    this.group.add(pole, tip);

    // Cloth grid particles (x along backward -Z axis, y along pole top)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const y = poleH - r * this.restDy;
        const z = -c * this.restDx;
        this.particles.push({
          x: 0,
          y,
          z,
          px: 0,
          py: y,
          pz: z,
          pinned: c === 0,
        });
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(COLS * ROWS * 3);
    const uvs = new Float32Array(COLS * ROWS * 2);
    const indices: number[] = [];

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const idx = r * COLS + c;
        const u = c / (COLS - 1);
        let v = 1 - r / (ROWS - 1);
        // Subtle vertex tapering/notch for pennant & swallowtail silhouettes
        if (config.shape === 'pennant' && c > 0) {
          const mid = 0.5;
          v = mid + (v - mid) * (1 - u * 0.85);
        }
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;
        if (r < ROWS - 1 && c < COLS - 1) {
          const a = r * COLS + c;
          const b = a + 1;
          const d = (r + 1) * COLS + c;
          const e = d + 1;
          indices.push(a, d, b, b, d, e);
        }
      }
    }

    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geo.setIndex(indices);

    this.material = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.65,
      metalness: 0.05,
      side: THREE.DoubleSide,
      transparent: config.shape !== 'rect',
      alphaTest: config.shape === 'rect' ? 0 : 0.15,
    });

    this.loadCanvasTexture(config);

    this.clothMesh = new THREE.Mesh(this.geo, this.material);
    this.clothMesh.castShadow = false;
    this.group.add(this.clothMesh);
    this.writeVertices();
  }

  private loadCanvasTexture(config: VehicleFlagConfig): void {
    const src = config.imageDataUrl || createProceduralFlagDataUrl();
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, 256, 128);

      if (config.shape === 'pennant') {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(256, 64);
        ctx.lineTo(0, 128);
        ctx.closePath();
        ctx.clip();
      } else if (config.shape === 'swallowtail') {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(256, 0);
        ctx.lineTo(204, 64);
        ctx.lineTo(256, 128);
        ctx.lineTo(0, 128);
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(img, 0, 0, 256, 128);

      if (this.texture) this.texture.dispose();
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      this.texture = tex;
      this.material.map = tex;
      this.material.needsUpdate = true;
    };
    img.src = src;
  }

  matchesConfig(cfg: VehicleFlagConfig): boolean {
    return this.configKey === JSON.stringify(cfg);
  }

  update(params: {
    dt: number;
    timeSec: number;
    speed: number;
    yawDelta: number;
    isBoosting: boolean;
    isGrounded: boolean;
    isBraking: boolean;
    distanceToCam: number;
    windStrength?: number;
  }): void {
    const dt = Math.min(0.033, Math.max(0.004, params.dt));
    // Distance LOD: >45m simulates every ~66ms with lightweight wave
    if (params.distanceToCam > 45 && params.timeSec - this.lastLodSimTime < 0.065) {
      return;
    }
    this.lastLodSimTime = params.timeSec;

    const accel = (params.speed - this.prevSpeed) / dt;
    this.prevSpeed = params.speed;

    const boostBonus = params.isBoosting ? 18 : 0;
    const baseBreeze = (params.windStrength ?? 1.0) * 4.5;
    const windBack = -(baseBreeze + Math.abs(params.speed) * 1.15 + Math.max(0, accel) * 0.35 + boostBonus);
    const windSide = -params.yawDelta * 36 + Math.sin(params.timeSec * 7.5) * (1.8 + params.speed * 0.14);
    const windUp = params.isGrounded ? 1.5 : -6.5;
    const flutterAmp = 1.6 + Math.min(8, params.speed * 0.28) + (params.isBoosting ? 4.2 : 0);

    const damping = params.isBraking ? 0.88 : 0.92;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.pinned) continue;
      const col = i % COLS;
      const vx = (p.x - p.px) * damping;
      const vy = (p.y - p.py) * damping;
      const vz = (p.z - p.pz) * damping;

      p.px = p.x;
      p.py = p.y;
      p.pz = p.z;

      const flutter = Math.sin(params.timeSec * 14 - col * 0.9) * flutterAmp;
      p.x += vx + (windSide + flutter) * dt * dt * 10;
      p.y += vy + (windUp - 9.8 * 0.45) * dt * dt * 10;
      p.z += vz + windBack * dt * dt * 10;
    }

    // Constraint relaxation (3 iterations for crisp non-stretchy cloth)
    const relax = (a: ClothParticle, b: ClothParticle, rest: number) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 0.0001;
      const diff = (d - rest) / d;
      if (a.pinned && b.pinned) return;
      if (a.pinned) {
        b.x -= dx * diff;
        b.y -= dy * diff;
        b.z -= dz * diff;
      } else if (b.pinned) {
        a.x += dx * diff;
        a.y += dy * diff;
        a.z += dz * diff;
      } else {
        a.x += dx * diff * 0.5;
        a.y += dy * diff * 0.5;
        a.z += dz * diff * 0.5;
        b.x -= dx * diff * 0.5;
        b.y -= dy * diff * 0.5;
        b.z -= dz * diff * 0.5;
      }
    };

    for (let iter = 0; iter < 3; iter++) {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const p = this.particles[r * COLS + c];
          if (c < COLS - 1) relax(p, this.particles[r * COLS + (c + 1)], this.restDx);
          if (r < ROWS - 1) relax(p, this.particles[(r + 1) * COLS + c], this.restDy);
        }
      }
    }

    this.writeVertices();
  }

  private writeVertices(): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
    this.texture?.dispose();
  }
}

export function attachOrUpdateVehicleFlag(
  anchor: THREE.Object3D,
  current: VehicleFlagInstance | null,
  modelId: string,
  flag: VehicleFlagConfig | undefined,
  isLocal: boolean
): VehicleFlagInstance | null {
  const showOpp =
    typeof localStorage === 'undefined' ||
    localStorage.getItem('minirun_show_opponent_flags') !== 'false';
  const enabled = Boolean(flag?.enabled && flag.imageDataUrl && (isLocal || showOpp));

  if (!enabled || !flag) {
    if (current) {
      anchor.remove(current.group);
      current.dispose();
    }
    return null;
  }

  if (current && current.matchesConfig(flag)) {
    return current;
  }

  if (current) {
    anchor.remove(current.group);
    current.dispose();
  }

  const inst = new VehicleFlagInstance(flag);
  const def = VEHICLE_CATALOG[modelId as keyof typeof VEHICLE_CATALOG];
  const xSide = flag.mountSide === 'left' ? -0.58 : flag.mountSide === 'right' ? 0.58 : 0;
  if (def?.flagMountOffset) {
    inst.group.position.set(xSide, 0, 0);
  } else {
    inst.group.position.set(xSide, 0, 0);
  }
  anchor.add(inst.group);
  return inst;
}
