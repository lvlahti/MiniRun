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
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private pool: Particle[] = [];
  private active: Particle[] = [];
  private sharedGeo = new THREE.SphereGeometry(0.35, 7, 6);
  private skidMarks: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private skidGeo = new THREE.PlaneGeometry(0.45, 0.9);
  private popupContainer: HTMLElement | null = null;

  constructor(maxParticles = 240) {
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
    scale = 0.9,
    life = 0.55,
    gravity = -4
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.pool.pop();
      if (!p) break;
      p.mesh.visible = true;
      p.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.6,
        pos.y + Math.random() * 0.3,
        pos.z + (Math.random() - 0.5) * 0.6
      );
      (p.mesh.material as THREE.MeshBasicMaterial).color.set(color);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.95;
      p.vx = (Math.random() - 0.5) * speed * 2;
      p.vy = Math.random() * speed + 1.2;
      p.vz = (Math.random() - 0.5) * speed * 2;
      p.life = life;
      p.maxLife = life;
      p.scaleStart = scale;
      p.gravity = gravity;
      p.mesh.scale.setScalar(scale);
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
      new THREE.MeshBasicMaterial({ color: '#1e293b', transparent: true, opacity: 0.45 })
    );
    mesh.position.set(x, y - 0.48, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.rotation.x = -Math.PI / 2;
    this.group.add(mesh);
    this.skidMarks.push({ mesh, life: 4.0 });
  }

  emitConfettiBurst(pos: { x: number; y: number; z: number }): void {
    const colors = ['#ff3b30', '#ffea00', '#00e676', '#00e5ff', '#e040fb', '#ff9100'];
    for (const c of colors) {
      this.emit(pos, c, 5, 11, 0.75, 1.5, -6);
    }
  }

  spawnComicPopup(
    worldPos: { x: number; y: number; z: number },
    word: string,
    camera: THREE.Camera,
    color = '#ffea00'
  ): void {
    if (!this.popupContainer) return;
    const v = new THREE.Vector3(worldPos.x, worldPos.y + 2.3, worldPos.z).project(camera);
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
      p.mesh.scale.setScalar(p.scaleStart * ratio);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
    }

    for (let i = this.skidMarks.length - 1; i >= 0; i--) {
      const s = this.skidMarks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.skidMarks.splice(i, 1);
      } else {
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.45, s.life * 0.15);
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
