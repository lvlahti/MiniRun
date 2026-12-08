import * as THREE from 'three';

const SKY_VERTEX_SHADER = `
varying vec3 vWorldDir;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SKY_FRAGMENT_SHADER = `
uniform vec3 uTopColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uBottomColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
varying vec3 vWorldDir;

void main() {
  float h = clamp(vWorldDir.y, -1.0, 1.0);
  vec3 col;
  if (h >= 0.0) {
    float tMid = smoothstep(0.0, 0.28, h);
    float tTop = smoothstep(0.22, 0.85, h);
    col = mix(uHorizonColor, uMidColor, tMid);
    col = mix(col, uTopColor, tTop);
  } else {
    float tBot = smoothstep(0.0, -0.45, h);
    col = mix(uHorizonColor, uBottomColor, tBot);
  }

  float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
  float sunHalo = pow(sunDot, 12.0) * 0.28;
  float sunDisc = smoothstep(0.9965, 0.9985, sunDot) * 0.95;
  col += uSunColor * (sunHalo + sunDisc);

  gl_FragColor = vec4(col, 1.0);
}
`;

export interface ThemePalette {
  top: string;
  mid: string;
  horizon: string;
  bottom: string;
  sun: string;
  fog: string;
  mountain: string;
}

export const THEME_PALETTES: Record<string, ThemePalette> = {
  sky_islands: {
    top: '#2486f5',
    mid: '#6fd0ff',
    horizon: '#fff0cc',
    bottom: '#38bdf8',
    sun: '#fff6cc',
    fog: '#c4e6ff',
    mountain: '#9fd0f5',
  },
  cartoon_city: {
    top: '#2563eb',
    mid: '#60a5fa',
    horizon: '#fef3c7',
    bottom: '#93c5fd',
    sun: '#fffbeb',
    fog: '#bfdbfe',
    mountain: '#7dd3fc',
  },
  candy_chaos: {
    top: '#a855f7',
    mid: '#f4a4d4',
    horizon: '#fff1d0',
    bottom: '#f9a8d4',
    sun: '#fff4d6',
    fog: '#f8cce6',
    mountain: '#eab8e4',
  },
  pirate_island: {
    top: '#0284c7',
    mid: '#38bdf8',
    horizon: '#fde68a',
    bottom: '#0c4a6e',
    sun: '#fef08a',
    fog: '#bae6fd',
    mountain: '#0ea5e9',
  },
  frozen_madness: {
    top: '#1d4ed8',
    mid: '#93c5fd',
    horizon: '#f0f9ff',
    bottom: '#60a5fa',
    sun: '#ffffff',
    fog: '#dbeafe',
    mountain: '#bfdbfe',
  },
  lava_factory: {
    top: '#2b1846',
    mid: '#9b2c4b',
    horizon: '#fdba74',
    bottom: '#9a3412',
    sun: '#ffd89b',
    fog: '#783446',
    mountain: '#4e2742',
  },
  neon_city: {
    top: '#090d2c',
    mid: '#311b92',
    horizon: '#ec4899',
    bottom: '#0f172a',
    sun: '#22d3ee',
    fog: '#1e1b4b',
    mountain: '#3b0764',
  },
  toy_room: {
    top: '#0284c7',
    mid: '#7dd3fc',
    horizon: '#fef9c3',
    bottom: '#fde68a',
    sun: '#fef08a',
    fog: '#e0f2fe',
    mountain: '#bae6fd',
  },
  space_station: {
    top: '#020617',
    mid: '#0f172a',
    horizon: '#4f46e5',
    bottom: '#030712',
    sun: '#e0e7ff',
    fog: '#0f172a',
    mountain: '#1e1b4b',
  },
};

export class SkyEnvironment {
  readonly group = new THREE.Group();
  private skyMat: THREE.ShaderMaterial;
  private skyMesh: THREE.Mesh;
  private horizonGroup = new THREE.Group();
  private sparklesGroup = new THREE.Group();
  private sparkles: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  private clouds: Array<{ mesh: THREE.Object3D; baseY: number; phase: number }> = [];

  constructor() {
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color('#2486f5') },
        uMidColor: { value: new THREE.Color('#6fd0ff') },
        uHorizonColor: { value: new THREE.Color('#fff0cc') },
        uBottomColor: { value: new THREE.Color('#cfe9ff') },
        uSunDir: { value: new THREE.Vector3(0.45, 0.52, 0.35).normalize() },
        uSunColor: { value: new THREE.Color('#fff6cc') },
      },
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), this.skyMat);
    this.skyMesh.renderOrder = -10;
    this.group.add(this.skyMesh);
    this.group.add(this.horizonGroup);
    this.group.add(this.sparklesGroup);

    this.buildSparkles();
  }

  private buildSparkles(): void {
    const geo = new THREE.OctahedronGeometry(0.28, 0);
    const mat = new THREE.MeshBasicMaterial({ color: '#fff8c5', transparent: true, opacity: 0.72 });
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(geo, mat);
      const bx = (Math.random() - 0.5) * 240 + 25;
      const by = 12 + Math.random() * 24;
      const bz = (Math.random() - 0.5) * 240 + 20;
      m.position.set(bx, by, bz);
      this.sparklesGroup.add(m);
      this.sparkles.push({ mesh: m, baseX: bx, baseY: by, baseZ: bz, phase: i * 0.7 });
    }
  }

  applyTheme(theme: string, scene: THREE.Scene, isLowQuality = false): void {
    const p = THEME_PALETTES[theme] ?? THEME_PALETTES.sky_islands;
    this.skyMat.uniforms.uTopColor.value.set(p.top);
    this.skyMat.uniforms.uMidColor.value.set(p.mid);
    this.skyMat.uniforms.uHorizonColor.value.set(p.horizon);
    this.skyMat.uniforms.uBottomColor.value.set(p.bottom);
    this.skyMat.uniforms.uSunColor.value.set(p.sun);

    scene.background = new THREE.Color(p.fog);
    scene.fog = new THREE.FogExp2(p.fog, 0.00145);

    this.sparklesGroup.visible = !isLowQuality;
    this.rebuildHorizon(p);
  }

  applyWeatherTint(weather: string): void {
    if (weather === 'sunset') {
      this.skyMat.uniforms.uTopColor.value.set('#312e81');
      this.skyMat.uniforms.uMidColor.value.set('#c026d3');
      this.skyMat.uniforms.uHorizonColor.value.set('#fb923c');
      this.skyMat.uniforms.uSunColor.value.set('#fde047');
      this.skyMat.uniforms.uSunDir.value.set(0.65, 0.16, -0.5).normalize();
    } else if (weather === 'night') {
      this.skyMat.uniforms.uTopColor.value.set('#020617');
      this.skyMat.uniforms.uMidColor.value.set('#0f172a');
      this.skyMat.uniforms.uHorizonColor.value.set('#1e1b4b');
      this.skyMat.uniforms.uSunColor.value.set('#bfdbfe');
      this.skyMat.uniforms.uSunDir.value.set(-0.4, 0.65, 0.35).normalize();
    } else if (weather === 'rainy' || weather === 'cloudy') {
      this.skyMat.uniforms.uTopColor.value.set('#334155');
      this.skyMat.uniforms.uMidColor.value.set('#64748b');
      this.skyMat.uniforms.uHorizonColor.value.set('#cbd5e1');
    } else if (weather === 'snowy' || weather === 'foggy') {
      this.skyMat.uniforms.uTopColor.value.set('#64748b');
      this.skyMat.uniforms.uMidColor.value.set('#cbd5e1');
      this.skyMat.uniforms.uHorizonColor.value.set('#f1f5f9');
    } else {
      this.skyMat.uniforms.uSunDir.value.set(0.45, 0.52, 0.35).normalize();
    }
  }

  private rebuildHorizon(p: ThemePalette): void {
    this.horizonGroup.clear();
    this.clouds = [];

    // Distant soft pastel mountain islands circling the horizon
    const mMat = new THREE.MeshStandardMaterial({
      color: p.mountain,
      roughness: 0.95,
      metalness: 0,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.9,
      transparent: true,
      opacity: 0.7,
    });

    const ringCount = 14;
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2;
      const dist = 240 + (i % 3) * 32;
      const h = 38 + (i % 4) * 18;
      const r = 26 + (i % 3) * 10;

      const peak = new THREE.Group();
      peak.position.set(Math.cos(a) * dist + 25, -18, Math.sin(a) * dist + 20);
      const body = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), mMat);
      body.position.y = h * 0.5;
      peak.add(body);

      if (i % 2 === 0) {
        const snow = new THREE.Mesh(new THREE.ConeGeometry(r * 0.36, h * 0.32, 9), capMat);
        snow.position.y = h * 0.84;
        peak.add(snow);
      }
      this.horizonGroup.add(peak);
    }

    // Ring of large fluffy background clouds
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.15;
      const dist = 175 + (i % 2) * 38;
      const cg = new THREE.Group();
      const s = 5.2 + (i % 3) * 2.1;
      for (const [cx, cy, cz, cr] of [
        [0, 0, 0, 1.35],
        [1.15, -0.2, 0.2, 1.0],
        [-1.15, -0.2, -0.1, 1.05],
        [0.45, 0.45, -0.25, 0.9],
      ]) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(cr * s, 10, 8), cloudMat);
        puff.position.set(cx * s, cy * s, cz * s);
        cg.add(puff);
      }
      const by = 18 + (i % 4) * 7;
      cg.position.set(Math.cos(a) * dist + 25, by, Math.sin(a) * dist + 20);
      cg.rotation.y = -a;
      this.horizonGroup.add(cg);
      this.clouds.push({ mesh: cg, baseY: by, phase: i * 0.9 });
    }
  }

  update(timeSec: number, cameraPos: THREE.Vector3): void {
    // Keep sky dome centered around camera horizontally
    this.skyMesh.position.set(cameraPos.x, 0, cameraPos.z);

    for (const cl of this.clouds) {
      cl.mesh.position.y = cl.baseY + Math.sin(timeSec * 0.55 + cl.phase) * 1.4;
    }

    if (this.sparklesGroup.visible) {
      for (const sp of this.sparkles) {
        sp.mesh.position.y = sp.baseY + Math.sin(timeSec * 1.6 + sp.phase) * 1.1;
        sp.mesh.rotation.y = timeSec * 1.5 + sp.phase;
      }
    }
  }
}
