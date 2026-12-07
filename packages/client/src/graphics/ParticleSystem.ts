import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scaleStart: number;
  gravity: number;
  billow: boolean;
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private pool: Particle[] = [];
  private active: Particle[] = [];
  private sharedGeo = new THREE.SphereGeometry(0.35, 8, 7);
  private skidMarks: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private skidGeo = new THREE.PlaneGeometry(0.34, 0.8);
  private popupContainer: HTMLElement | null = null;

  constructor(maxParticles = 300) {
    for (let i = 0; i < maxParticles; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scaleStart: 1,
        gravity: 0,
        billow: false,
      });
    }
  }

  setPopupContainer(el: HTMLElement): void {
    this.popupContainer = el;
  }

  emit(
    pos: { x: number; y: number; z: number },
    color: string,
    count = 6,
    speed = 5,
    scale = 0.85,
    life = 0.55,
    gravity = -4,
    billow = true
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.pool.pop();
      if (!p) break;
      p.mesh.visible = true;
      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.5,
        pos.y + Math.random() * 0.25,
        pos.z + (Math.random() - 0.5) * 0.5
      );
      (p.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
      p.vx = (Math.random() - 0.5) * speed * 2;
      p.vy = Math.random() * speed + 1.1;
      p.vz = (Math.random() - 0.5) * speed * 2;
      p.life = life;
      p.maxLife = life;
      p.scaleStart = scale;
      p.gravity = gravity;
      p.billow = billow;
      p.mesh.scale.setScalar(scale * (billow ? 0.65 : 1));
      this.active.push(p);
    }
  }

  emitRingBurst(
    pos: { x: number; y: number; z: number },
    color = '#f8fafc',
    count = 10,
    radialSpeed = 5.2,
    scale = 0.55
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.pool.pop();
      if (!p) break;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.25;
      p.mesh.visible = true;
      p.mesh.position.set(
        pos.x + Math.cos(a) * 0.55,
        pos.y + 0.08,
        pos.z + Math.sin(a) * 0.55
      );
      (p.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
      p.vx = Math.cos(a) * radialSpeed;
      p.vy = 1.4 + Math.random() * 1.2;
      p.vz = Math.sin(a) * radialSpeed;
      p.life = 0.48;
      p.maxLife = 0.48;
      p.scaleStart = scale;
      p.gravity = -4.5;
      p.billow = true;
      p.mesh.scale.setScalar(scale * 0.7);
      this.active.push(p);
    }
  }

  emitDriftSparks(
    pos: { x: number; y: number; z: number },
    yaw: number,
    color = '#fde047'
  ): void {
    const backX = -Math.sin(yaw);
    const backZ = -Math.cos(yaw);
    for (let i = 0; i < 2; i++) {
      const p = this.pool.pop();
      if (!p) break;
      p.mesh.visible = true;
      p.mesh.position.set(
        pos.x + backX * 0.8 + (Math.random() - 0.5) * 0.7,
        pos.y + 0.12,
        pos.z + backZ * 0.8 + (Math.random() - 0.5) * 0.7
      );
      (p.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
      p.vx = backX * 6 + (Math.random() - 0.5) * 3.5;
      p.vy = 2.5 + Math.random() * 2.5;
      p.vz = backZ * 6 + (Math.random() - 0.5) * 3.5;
      p.life = 0.32;
      p.maxLife = 0.32;
      p.scaleStart = 0.3;
      p.gravity = -12;
      p.billow = false;
      p.mesh.scale.setScalar(0.3);
      this.active.push(p);
    }
  }

  emitSkidMark(x: number, y: number, z: number, yaw: number): void {
    if (this.skidMarks.length > 140) {
      const oldest = this.skidMarks.shift()!;
      this.group.remove(oldest.mesh);
      (oldest.mesh.material as THREE.Material).dispose();
    }
    const mesh = new THREE.Mesh(
      this.skidGeo,
      new THREE.MeshBasicMaterial({ color: '#1e293b', transparent: true, opacity: 0.34 })
    );
    mesh.position.set(x, y - 0.33, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.x = -Math.PI / 2;
    this.group.add(mesh);
    this.skidMarks.push({ mesh, life: 4.0 });
  }

  emitConfettiBurst(pos: { x: number; y: number; z: number }): void {
    const colors = ['#ff6b6b', '#fde047', '#4ade80', '#38bdf8', '#f472b6', '#fb923c'];
    for (const c of colors) {
      this.emit(pos, c, 5, 10, 0.65, 1.5, -6, false);
    }
  }

  spawnComicPopup(
    worldPos: { x: number; y: number; z: number },
    word: string,
    camera: THREE.Camera,
    color = '#ffea00'
  ): void {
    if (!this.popupContainer) return;
    const v = new THREE.Vector3(worldPos.x, worldPos.y + 1.8, worldPos.z).project(camera);
    if (v.z > 1) return;
    const x = (v.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-v.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement('div');
    el.className = 'comic-popup';
    el.textContent = word;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.color = color;
    this.popupContainer.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.active.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.vy += p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const ratio = p.life / p.maxLife;
      const s = p.billow
        ? p.scaleStart * (0.65 + (1 - ratio) * 0.85) * Math.min(1, ratio * 2.2)
        : p.scaleStart * ratio;
      p.mesh.scale.setScalar(Math.max(0.05, s));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, ratio * 1.15);
    }

    for (let i = this.skidMarks.length - 1; i >= 0; i--) {
      const s = this.skidMarks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.skidMarks.splice(i, 1);
      } else {
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.34, s.life * 0.12);
      }
    }
  }

  clear(): void {
    for (const p of this.active) {
      p.mesh.visible = false;
      this.pool.push(p);
    }
    this.active = [];
    for (const s of this.skidMarks) {
      this.group.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    }
    this.skidMarks = [];
  }
}
