import * as THREE from 'three';
import {
  GADGET_REGISTRY,
  GadgetDynamicState,
  GadgetId,
  TRAP_REGISTRY,
  TrapDynamicState,
  TrapId,
  createDefaultCustomization,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import {
  GadgetVisualRig,
  createGadgetVisual,
  updateGadgetVisualAnimation,
} from '../graphics/GadgetMeshFactory.js';
import {
  TrapVisualRig,
  createTrapVisual,
  updateTrapVisualAnimation,
} from '../graphics/TrapMeshFactory.js';
import { createVehicleMesh } from '../graphics/VehicleMeshFactory.js';

export class ItemPreviewModal {
  private overlay: HTMLDivElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private rafId = 0;

  constructor(private audio: AudioManager) {}

  openTrap(trapId: TrapId): void {
    const def = TRAP_REGISTRY[trapId];
    if (!def) return;
    this.openInternal({
      kind: 'trap',
      id: trapId,
      title: `#${def.number} ${def.name}`,
      subtitle: `${def.tier.toUpperCase()} TRAP • ${def.cost} Credits • Danger ${'🔥'.repeat(def.dangerLevel)}`,
      description: def.description,
      radius: def.dangerRadius,
      cycleSec: def.cycleSec,
      accent: def.accentColor,
    });
  }

  openGadget(gadgetId: GadgetId): void {
    const def = GADGET_REGISTRY[gadgetId];
    if (!def) return;
    this.openInternal({
      kind: 'gadget',
      id: gadgetId,
      title: `#${def.number} ${def.name}`,
      subtitle: `${def.category.toUpperCase()} GADGET • ${def.cost} Credits`,
      description: def.description,
      radius: def.effectRadius,
      cycleSec: 3.0,
      accent: def.accentColor,
    });
  }

  private openInternal(info: {
    kind: 'trap' | 'gadget';
    id: TrapId | GadgetId;
    title: string;
    subtitle: string;
    description: string;
    radius: number;
    cycleSec: number;
    accent: string;
  }): void {
    this.close();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="cartoon-panel modal-card" style="width:min(620px,95vw);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <div>
            <div style="font-size:11px;font-weight:900;color:${info.accent};">${info.subtitle}</div>
            <h2 style="margin:0;font-family:var(--font-display);">${info.title}</h2>
          </div>
          <button class="btn btn-red btn-sm" id="ipv-close">✕ Close</button>
        </div>

        <div style="position:relative;border-radius:16px;overflow:hidden;border:2px solid rgba(255,255,255,0.2);background:#0f172a;">
          <canvas id="ipv-canvas" width="580" height="300" style="width:100%;height:280px;display:block;cursor:grab;"></canvas>
          <div style="position:absolute;bottom:8px;left:10px;background:rgba(15,23,42,0.75);padding:4px 10px;border-radius:99px;font-size:11px;color:#e2e8f0;">
            Drag to rotate • Range ${info.radius.toFixed(1)}m
          </div>
        </div>

        <p style="margin:10px 0;font-size:14px;color:#e2e8f0;">${info.description}</p>

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;">
          <div style="display:flex;gap:8px;">
            <button class="btn btn-primary btn-sm" id="ipv-play">⏸ Pause</button>
            <button class="btn btn-dark btn-sm" id="ipv-restart">↺ Restart Demo</button>
            <button class="btn btn-cyan btn-sm" id="ipv-zones">◎ Toggle Zone</button>
          </div>
          <button class="btn btn-green btn-sm" id="ipv-done">Got It!</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    this.overlay = overlay;

    const canvas = overlay.querySelector('#ipv-canvas') as HTMLCanvasElement;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(580, 280, false);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#1e293b');
    const camera = new THREE.PerspectiveCamera(48, 580 / 280, 0.2, 120);

    const hemi = new THREE.HemisphereLight('#c4ecff', '#475569', 1.1);
    const dir = new THREE.DirectionalLight('#fff5d6', 1.5);
    dir.position.set(10, 18, 12);
    scene.add(hemi, dir);

    // Floating preview road slab
    const roadSlab = new THREE.Mesh(
      new THREE.BoxGeometry(11, 0.6, 16),
      new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.78 })
    );
    roadSlab.position.y = -0.3;
    scene.add(roadSlab);

    let trapRig: TrapVisualRig | null = null;
    let gadgetRig: GadgetVisualRig | null = null;

    if (info.kind === 'trap') {
      trapRig = createTrapVisual(info.id as TrapId, '#f43f5e', { showGuides: true });
      scene.add(trapRig.root);
    } else {
      gadgetRig = createGadgetVisual(info.id as GadgetId, '#38bdf8', { showGuides: true });
      scene.add(gadgetRig.root);
    }

    // Mini demo cartoon car crossing the item
    const demoCar = createVehicleMesh(createDefaultCustomization(0));
    demoCar.root.scale.setScalar(0.8);
    scene.add(demoCar.root);

    let playing = true;
    let simTime = 0;
    let orbitYaw = 0.65;
    let orbitPitch = 0.55;
    let zonesVisible = true;
    let dragging = false;
    let lx = 0;
    let ly = 0;

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      orbitYaw -= (e.clientX - lx) * 0.01;
      orbitPitch = Math.max(0.2, Math.min(1.25, orbitPitch + (e.clientY - ly) * 0.01));
      lx = e.clientX;
      ly = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });

    const playBtn = overlay.querySelector('#ipv-play')!;
    playBtn.addEventListener('click', () => {
      playing = !playing;
      playBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
    });
    overlay.querySelector('#ipv-restart')!.addEventListener('click', () => {
      simTime = 0;
    });
    overlay.querySelector('#ipv-zones')!.addEventListener('click', () => {
      zonesVisible = !zonesVisible;
      if (trapRig) trapRig.dangerRing.visible = zonesVisible;
      if (gadgetRig) gadgetRig.effectRing.visible = zonesVisible;
    });

    const closeAll = () => {
      this.audio.playClick();
      this.close();
    };
    overlay.querySelector('#ipv-close')!.addEventListener('click', closeAll);
    overlay.querySelector('#ipv-done')!.addEventListener('click', closeAll);

    let lastNow = performance.now();
    const zeroVec = new THREE.Vector3();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      if (playing) {
        simTime += dt;
        const cyclePos = (simTime % 3.6) / 3.6;
        const carZ = -6.5 + cyclePos * 13;
        demoCar.root.position.set(0, 0.35, carZ);
        for (const w of demoCar.wheels) w.rotation.x += dt * 10;

        if (trapRig) {
          const cyclePhase = (simTime % Math.max(1.2, info.cycleSec)) / Math.max(1.2, info.cycleSec);
          const dyn: TrapDynamicState = {
            id: 'preview',
            timer: simTime,
            state: cyclePhase > 0.62 ? 'active' : cyclePhase > 0.42 ? 'warning' : 'idle',
            manualCooldown: 0,
            projectileActive: cyclePhase > 0.5,
            projectilePos: { x: 0, y: 0.9, z: -2 + (cyclePhase - 0.5) * 10 },
          };
          updateTrapVisualAnimation(trapRig, info.id as TrapId, dyn, simTime, zeroVec, 0);
        }
        if (gadgetRig) {
          const dyn: GadgetDynamicState = {
            id: 'preview',
            timer: simTime,
            state: 'active',
            cooldown: 0,
            offsetY: (Math.sin(simTime * 1.5) * 0.5 + 0.5) * 2.5,
            offsetZ: Math.sin(simTime * 1.5) * 3.0,
          };
          updateGadgetVisualAnimation(gadgetRig, info.id as GadgetId, dyn, simTime, zeroVec);
        }
      }

      const dist = 11.5;
      camera.position.set(
        Math.sin(orbitYaw) * Math.cos(orbitPitch) * dist,
        Math.sin(orbitPitch) * dist + 1.2,
        Math.cos(orbitYaw) * Math.cos(orbitPitch) * dist
      );
      camera.lookAt(0, 1.0, 0);
      renderer.render(scene, camera);
      this.rafId = requestAnimationFrame(loop);
    };

    this.rafId = requestAnimationFrame(loop);
  }

  close(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
  }
}
