import { DEFAULT_VEHICLE_PHYSICS_CONFIG, VehicleNetState, VehiclePhysicsConfig } from '@rouzrun/shared';
import { PhysicsDebugVisualFlags } from '../graphics/PhysicsDebugRenderer.js';

export interface DebugTelemetrySnapshot {
  fps: number;
  frameTimeMs: number;
  p95FrameTimeMs: number;
  physicsTickHz: number;
  physicsSimMs: number;
  serverTickHz: number;
  pingMs: number;
  snapshotHz: number;
  predictionError: number;
  vehicle: VehicleNetState | null;
  mapName?: string;
  routeLengthMeters?: number;
  round?: number;
  totalRounds?: number;
  activePlayers?: number;
  activeTraps?: number;
  activeGadgets?: number;
  maxSpeedKmh?: number;
  cameraZoom?: number;
  spectatorMode?: string;
}

export function isDeveloperModeEnabled(): boolean {
  try {
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('debug') === '1') {
      localStorage.setItem('minirun_dev', '1');
      return true;
    }
    return import.meta.env.DEV || localStorage.getItem('minirun_dev') === '1';
  } catch {
    return Boolean(import.meta.env.DEV);
  }
}

/**
 * Optional F3 Developer Physics Debug & Live Local Tuning Panel.
 * Disabled in normal production sessions unless ?debug=1 or dev mode is explicitly enabled,
 * and never transmits client-side parameter overrides to authoritative multiplayer rooms.
 */
export class PhysicsDebugUI {
  visible = false;
  private el: HTMLDivElement | null = null;
  private statsEl: HTMLElement | null = null;

  constructor(
    private callbacks: {
      getVisualFlags: () => PhysicsDebugVisualFlags;
      onToggleVisualizer: (key: keyof PhysicsDebugVisualFlags, enabled: boolean) => void;
      getPhysicsOverrides: () => Partial<VehiclePhysicsConfig>;
      onChangePhysicsParam: (key: keyof VehiclePhysicsConfig, value: number) => void;
      onResetPhysics: () => void;
      onLoadTestArena: () => void;
    }
  ) {}

  toggle(): boolean {
    this.visible = !this.visible;
    if (this.visible) {
      this.mount();
    } else {
      this.unmount();
    }
    return this.visible;
  }

  private mount(): void {
    if (this.el) {
      this.el.style.display = 'block';
      return;
    }
    const panel = document.createElement('div');
    panel.id = 'f3-physics-debug';
    panel.style.cssText =
      'position:fixed;top:64px;left:14px;z-index:9999;width:360px;max-height:82vh;overflow-y:auto;' +
      'background:rgba(10,16,30,0.9);backdrop-filter:blur(8px);border:2px solid #38bdf8;' +
      'border-radius:12px;padding:10px 12px;color:#e2e8f0;font:11.5px/1.38 monospace;pointer-events:auto;';

    const flags = this.callbacks.getVisualFlags();
    const ov = { ...DEFAULT_VEHICLE_PHYSICS_CONFIG, ...this.callbacks.getPhysicsOverrides() };

    const sliders: Array<{ key: keyof VehiclePhysicsConfig; label: string; min: number; max: number; step: number }> = [
      { key: 'mass', label: 'Mass (kg)', min: 500, max: 1600, step: 20 },
      { key: 'maxSpeed', label: 'Max Speed (m/s)', min: 20, max: 60, step: 1 },
      { key: 'enginePeakTorque', label: 'Peak Torque (Nm)', min: 250, max: 950, step: 10 },
      { key: 'brakeForce', label: 'Brake Force (N)', min: 6000, max: 30000, step: 500 },
      { key: 'lateralTireGrip', label: 'Lateral Grip', min: 0.4, max: 2.5, step: 0.05 },
      { key: 'driftRearGripFactor', label: 'Drift Rear Grip', min: 0.15, max: 0.85, step: 0.02 },
      { key: 'suspensionStiffness', label: 'Susp Stiffness', min: 15000, max: 60000, step: 1000 },
      { key: 'suspensionDamping', label: 'Susp Damping', min: 1500, max: 9000, step: 200 },
      { key: 'jumpImpulse', label: 'Jump Impulse', min: 5, max: 16, step: 0.2 },
      { key: 'nitroExtraForce', label: 'Nitro Force', min: 2000, max: 18000, step: 500 },
    ];

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;border-bottom:1px solid #334155;padding-bottom:4px;">
        <strong style="color:#38bdf8;">F3 DEV PHYSICS TELEMETRY</strong>
        <button id="dbg-arena" style="background:#0284c7;color:#fff;border:none;border-radius:6px;padding:3px 7px;cursor:pointer;font:11px monospace;">Load Test Arena</button>
      </div>
      <div id="dbg-stats" style="white-space:pre;line-height:1.35;margin-bottom:8px;">Waiting for race tick...</div>
      <div style="border-top:1px solid #334155;padding-top:6px;margin-bottom:8px;">
        <div style="color:#facc15;font-weight:bold;margin-bottom:4px;">3D Visualizers</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          <label><input type="checkbox" data-vis="colliders" ${flags.colliders ? 'checked' : ''}/> Car Collider</label>
          <label><input type="checkbox" data-vis="wheelRays" ${flags.wheelRays ? 'checked' : ''}/> Wheel Rays</label>
          <label><input type="checkbox" data-vis="roadCollider" ${flags.roadCollider ? 'checked' : ''}/> Road Wire</label>
          <label><input type="checkbox" data-vis="centerOfMass" ${flags.centerOfMass ? 'checked' : ''}/> Center Mass</label>
          <label><input type="checkbox" data-vis="velocityVector" ${flags.velocityVector ? 'checked' : ''}/> Velocity Vec</label>
          <label><input type="checkbox" data-vis="checkpointFallBounds" ${flags.checkpointFallBounds ? 'checked' : ''}/> Checkpoints & Void</label>
        </div>
      </div>
      <div style="border-top:1px solid #334155;padding-top:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span style="color:#facc15;font-weight:bold;">Local Tuning (Practice Only)</span>
          <button id="dbg-reset" style="background:#334155;color:#fff;border:none;border-radius:6px;padding:2px 6px;cursor:pointer;font:10.5px monospace;">Reset</button>
        </div>
        <div style="display:grid;gap:4px;">
          ${sliders
            .map(
              (s) => `
            <label style="display:grid;grid-template-columns:130px 1fr 48px;align-items:center;gap:4px;">
              <span>${s.label}</span>
              <input type="range" class="dbg-tune" data-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${ov[s.key]}" />
              <span class="dbg-tval" data-key="${s.key}">${ov[s.key]}</span>
            </label>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    document.body.appendChild(panel);
    this.el = panel;
    this.statsEl = panel.querySelector('#dbg-stats');

    panel.querySelector('#dbg-arena')?.addEventListener('click', () => {
      this.callbacks.onLoadTestArena();
    });
    panel.querySelector('#dbg-reset')?.addEventListener('click', () => {
      this.callbacks.onResetPhysics();
      this.unmount();
      this.mount();
    });
    panel.querySelectorAll('input[data-vis]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        const inp = e.target as HTMLInputElement;
        this.callbacks.onToggleVisualizer(inp.dataset.vis as keyof PhysicsDebugVisualFlags, inp.checked);
      });
    });
    panel.querySelectorAll('.dbg-tune').forEach((rng) => {
      rng.addEventListener('input', (e) => {
        const inp = e.target as HTMLInputElement;
        const key = inp.dataset.key as keyof VehiclePhysicsConfig;
        const val = Number(inp.value);
        const lbl = panel.querySelector(`.dbg-tval[data-key="${key}"]`);
        if (lbl) lbl.textContent = String(val);
        this.callbacks.onChangePhysicsParam(key, val);
      });
    });
  }

  private unmount(): void {
    if (this.el) {
      this.el.remove();
      this.el = null;
      this.statsEl = null;
    }
  }

  update(t: DebugTelemetrySnapshot): void {
    if (!this.visible || !this.statsEl) return;
    const v = t.vehicle;
    const baseLines = [
      `FPS: ${t.fps.toFixed(0)}  Frame: ${t.frameTimeMs.toFixed(2)}ms (P95 ${t.p95FrameTimeMs.toFixed(2)}ms)`,
      `Phys: ${t.physicsTickHz}Hz (${t.physicsSimMs.toFixed(2)}ms)  Srv: ${t.serverTickHz}Hz  Snap: ${t.snapshotHz.toFixed(1)}Hz`,
      `Ping: ${t.pingMs}ms   PredErr: ${t.predictionError.toFixed(3)}m   Zoom: ${(t.cameraZoom ?? 1).toFixed(2)}x`,
      `Map: ${t.mapName ?? '?'} (${t.routeLengthMeters ?? '?'}m)  R${t.round ?? 1}/${t.totalRounds ?? 1}`,
      `Racers: ${t.activePlayers ?? 1}  Traps: ${t.activeTraps ?? 0}  Gadgets: ${t.activeGadgets ?? 0}  Cap: ${t.maxSpeedKmh ?? 80}km/h`,
    ];
    if (!v) {
      this.statsEl.textContent = [...baseLines, `Vehicle: inactive  Spec: ${t.spectatorMode ?? 'off'}`].join('\n');
      return;
    }
    const comp = (v.wheelCompression ?? [0, 0, 0, 0]).map((c) => c.toFixed(2)).join('/');
    const gearStr = v.gear === -1 ? 'R' : v.gear === 0 ? 'N' : String(v.gear ?? 1);
    const steerDeg = ((v.steerAngle * 180) / Math.PI).toFixed(1);
    const driftDeg = (((v.driftAngle ?? 0) * 180) / Math.PI).toFixed(1);
    this.statsEl.textContent = [
      ...baseLines,
      `Speed: ${(v.speed * 3.4).toFixed(1)} km/h (${v.speed.toFixed(2)} m/s)  Surface: ${v.surfaceType}`,
      `Engine: ${Math.round(v.rpm ?? 900)} RPM  Gear: ${gearStr}  Thr:${(v.throttle ?? 0).toFixed(2)} Brk:${(v.brake ?? 0).toFixed(2)}`,
      `Steer: ${steerDeg}°  Drift: ${driftDeg}°  Slip: ${(v.tireSlip ?? 0).toFixed(2)}  Respawns: ${v.remainingRespawns ?? 0}/${v.maxRespawns ?? 0}`,
      `Wheels: ${v.groundedWheels ?? (v.isGrounded ? 4 : 0)}/4  Susp: [${comp}]`,
      `Vel: (${v.velocity.x.toFixed(1)}, ${v.velocity.y.toFixed(1)}, ${v.velocity.z.toFixed(1)})`,
    ].join('\n');
  }
}
