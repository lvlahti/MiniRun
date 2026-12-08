import * as THREE from 'three';

interface DebrisPiece {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  isStar: boolean;
}

interface FlashWave {
  sphere: THREE.Mesh;
  ring: THREE.Mesh;
  life: number;
  maxLife: number;
}

/**
 * Pooled cosmetic-only cartoon vehicle destruction FX:
 * flying wheels, popping hood/panels, stars, sparks, smoke, and soft pastel shockwaves.
 * Zero gameplay collisions or per-frame GPU allocations.
 */
export class DestructionEffectSystem {
  readonly group = new THREE.Group();
  private debrisPool: DebrisPiece[] = [];
  private activeDebris: DebrisPiece[] = [];
  private wavePool: FlashWave[] = [];
  private activeWaves: FlashWave[] = [];

  private wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12);
  private panelGeo = new THREE.BoxGeometry(0.55, 0.14, 0.48);
  private starGeo = new THREE.OctahedronGeometry(0.24, 0);
  private smokeGeo = new THREE.SphereGeometry(0.38, 8, 7);
  private sphereGeo = new THREE.SphereGeometry(1.0, 14, 10);
  private ringGeo = new THREE.RingGeometry(0.65, 1.0, 24);

  enabled = true;

  constructor() {
    this.wheelGeo.rotateZ(Math.PI / 2);
    this.ringGeo.rotateX(-Math.PI / 2);

    // Pre-allocate pooled cosmetic fragments (wheels/panels/stars/smoke)
    for (let i = 0; i < 64; i++) {
      const isStar = i % 4 === 3;
      const geo =
        i % 4 === 0
          ? this.wheelGeo
          : i % 4 === 1
          ? this.panelGeo
          : i % 4 === 2
          ? this.smokeGeo
          : this.starGeo;
      const mat = new THREE.MeshStandardMaterial({
        color: isStar ? '#facc15' : '#ff6b6b',
        roughness: 0.4,
        metalness: 0.1,
        transparent: true,
        opacity: 1,
        emissive: isStar ? '#f59e0b' : '#000000',
        emissiveIntensity: isStar ? 0.6 : 0,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.debrisPool.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0,
        maxLife: 1,
        isStar,
      });
    }

    for (let i = 0; i < 6; i++) {
      const sphere = new THREE.Mesh(
        this.sphereGeo,
        new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.85 })
      );
      const ring = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({
          color: '#fb7185',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      sphere.visible = false;
      ring.visible = false;
      this.group.add(sphere, ring);
      this.wavePool.push({ sphere, ring, life: 0, maxLife: 0.45 });
    }
  }

  trigger(
    pos: { x: number; y: number; z: number },
    primaryColor = '#ff3b30',
    secondaryColor = '#ffffff'
  ): void {
    if (!this.enabled) return;

    const wave = this.wavePool.pop();
    if (wave) {
      wave.life = 0.46;
      wave.maxLife = 0.46;
      wave.sphere.position.set(pos.x, pos.y + 0.65, pos.z);
      wave.ring.position.set(pos.x, pos.y + 0.18, pos.z);
      wave.sphere.scale.setScalar(0.6);
      wave.ring.scale.setScalar(0.8);
      wave.sphere.visible = true;
      wave.ring.visible = true;
      (wave.sphere.material as THREE.MeshBasicMaterial).opacity = 0.72;
      (wave.ring.material as THREE.MeshBasicMaterial).opacity = 0.85;
      this.activeWaves.push(wave);
    }

    // Spawn 16 playful fragments (4 wheels + body panels + stars + cartoon smoke)
    for (let i = 0; i < 16; i++) {
      const d = this.debrisPool.pop();
      if (!d) break;
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 4.5 + Math.random() * 7.5;
      d.mesh.visible = true;
      d.mesh.position.set(
        pos.x + Math.cos(a) * 0.4,
        pos.y + 0.45 + Math.random() * 0.35,
        pos.z + Math.sin(a) * 0.4
      );
      d.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      d.vx = Math.cos(a) * spd;
      d.vy = 5.5 + Math.random() * 7.0;
      d.vz = Math.sin(a) * spd;
      d.rx = (Math.random() - 0.5) * 12;
      d.ry = (Math.random() - 0.5) * 12;
      d.rz = (Math.random() - 0.5) * 12;
      d.life = 0.85 + Math.random() * 0.45;
      d.maxLife = d.life;

      if (d.isStar) {
        d.mat.color.set('#facc15');
        d.mat.emissive.set('#f59e0b');
        d.mesh.scale.setScalar(1.0);
      } else if (i % 3 === 0) {
        d.mat.color.set('#1e293b');
        d.mat.emissive.set('#000000');
        d.mesh.scale.setScalar(0.9);
      } else if (i % 2 === 0) {
        d.mat.color.set(primaryColor);
        d.mat.emissive.set('#000000');
        d.mesh.scale.setScalar(1.0);
      } else {
        d.mat.color.set(secondaryColor);
        d.mat.emissive.set('#000000');
        d.mesh.scale.setScalar(1.1);
      }
      d.mat.opacity = 1;
      this.activeDebris.push(d);
    }
  }

  update(dt: number): void {
    for (let i = this.activeWaves.length - 1; i >= 0; i--) {
      const w = this.activeWaves[i];
      w.life -= dt;
      if (w.life <= 0) {
        w.sphere.visible = false;
        w.ring.visible = false;
        this.activeWaves.splice(i, 1);
        this.wavePool.push(w);
        continue;
      }
      const p = 1 - w.life / w.maxLife;
      w.sphere.scale.setScalar(0.6 + p * 2.4);
      w.ring.scale.setScalar(0.8 + p * 3.6);
      (w.sphere.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - p) * 0.65);
      (w.ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - p) * 0.85);
    }

    for (let i = this.activeDebris.length - 1; i >= 0; i--) {
      const d = this.activeDebris[i];
      d.life -= dt;
      if (d.life <= 0) {
        d.mesh.visible = false;
        this.activeDebris.splice(i, 1);
        this.debrisPool.push(d);
        continue;
      }
      d.vy -= 21 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      const alpha = Math.min(1, d.life / Math.max(0.25, d.maxLife * 0.45));
      d.mat.opacity = alpha;
    }
  }
}
