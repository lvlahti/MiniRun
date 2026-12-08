import * as THREE from 'three';
import { TrackDefinition, clamp, lerp, queryTrackSurface } from '@rouzrun/shared';

export type CameraMode =
  | 'chase'
  | 'close'
  | 'wide'
  | 'cinematic'
  | 'building'
  | 'spectator'
  | 'garage'
  | 'podium';

export type SpectatorMode = 'spec_follow' | 'spec_free' | 'spec_cinematic' | 'spec_overhead';

export type EditorViewPreset = 'perspective' | 'top' | 'front' | 'side' | 'free';

export interface EditorCameraSnapshot {
  target: { x: number; y: number; z: number };
  yaw: number;
  pitch: number;
  zoom: number;
  preset: EditorViewPreset;
  freePos: { x: number; y: number; z: number };
  freeYaw: number;
  freePitch: number;
}

const ZOOM_STORAGE_KEY = 'minirun_cam_zoom_v1';
const FOV_STORAGE_KEY = 'minirun_cam_fov_v1';
const CINE_FALL_KEY = 'minirun_cine_fall_v1';
const CINE_SLOWMO_KEY = 'minirun_cine_slowmo_v1';

export class CameraController {
  mode: CameraMode = 'garage';
  spectatorMode: SpectatorMode = 'spec_follow';
  distanceMultiplier = 1.0;
  baseFov = 66;
  sensitivity = 1.0;
  shakeIntensity = 1.0;
  reducedMotion = false;
  cinematicFallsEnabled = true;
  cinematicSlowMoEnabled = true;

  // Building / spectator orbit state
  buildTarget = new THREE.Vector3(20, 14, 40);
  buildYaw = 0.6;
  buildPitch = 0.85;
  buildZoom = 56;
  editorViewPreset: EditorViewPreset = 'perspective';

  // Free spectator flight state
  freePos = new THREE.Vector3(0, 32, -16);
  freeYaw = 0;
  freePitch = -0.35;
  specOrbitYaw = 0;
  specOrbitPitch = 0.28;
  specZoom = 1.0;
  specPresetIndex = 0;

  // Local-only cinematic fall state
  fallCinematicActive = false;
  fallCinematicTimer = 0;
  private fallCinematicPos = new THREE.Vector3();

  private currentPos = new THREE.Vector3(0, 18, -12);
  private currentLook = new THREE.Vector3(0, 12, 10);
  private scratchDesiredPos = new THREE.Vector3();
  private scratchDesiredLook = new THREE.Vector3();
  private smoothedYaw = 0;
  private smoothedTargetY = 12;
  private desiredZoomScale = 1.0;
  private shakeTimer = 0;
  private shakeStrength = 0;
  private initializedChase = false;
  rearViewActive = false;
  private rearViewBlend = 0;

  constructor() {
    this.loadPreferences();
  }

  private loadPreferences(): void {
    try {
      const z = Number(localStorage.getItem(ZOOM_STORAGE_KEY));
      if (Number.isFinite(z) && z >= 0.6 && z <= 1.9) {
        this.distanceMultiplier = z;
        this.desiredZoomScale = z;
      }
      const fov = Number(localStorage.getItem(FOV_STORAGE_KEY));
      if (Number.isFinite(fov) && fov >= 55 && fov <= 90) {
        this.baseFov = fov;
      }
      const cf = localStorage.getItem(CINE_FALL_KEY);
      if (cf === '0' || cf === '1') this.cinematicFallsEnabled = cf === '1';
      const cs = localStorage.getItem(CINE_SLOWMO_KEY);
      if (cs === '0' || cs === '1') this.cinematicSlowMoEnabled = cs === '1';
    } catch {
      // ignore storage unavailable
    }
  }

  setBaseFov(fov: number): void {
    this.baseFov = clamp(Math.round(fov), 55, 90);
    try {
      localStorage.setItem(FOV_STORAGE_KEY, String(this.baseFov));
    } catch {
      // ignore
    }
  }

  setCinematicFallPrefs(enabled: boolean, slowMo: boolean): void {
    this.cinematicFallsEnabled = enabled;
    this.cinematicSlowMoEnabled = slowMo;
    try {
      localStorage.setItem(CINE_FALL_KEY, enabled ? '1' : '0');
      localStorage.setItem(CINE_SLOWMO_KEY, slowMo ? '1' : '0');
    } catch {
      // ignore
    }
  }

  adjustRaceZoom(deltaY: number): number {
    this.desiredZoomScale = clamp(this.desiredZoomScale + deltaY * 0.0009, 0.62, 1.9);
    if (this.mode === 'spectator' && this.spectatorMode === 'spec_follow') {
      this.specZoom = this.desiredZoomScale;
    }
    try {
      localStorage.setItem(ZOOM_STORAGE_KEY, this.desiredZoomScale.toFixed(3));
    } catch {
      // ignore
    }
    return this.desiredZoomScale;
  }

  getZoomScale(): number {
    return this.desiredZoomScale;
  }

  cycleRaceCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'close', 'wide', 'cinematic'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    return this.mode;
  }

  setSpectatorMode(m: SpectatorMode, track?: TrackDefinition): void {
    this.spectatorMode = m;
    if (m === 'spec_free') {
      this.freePos.copy(this.currentPos);
      this.freePos.y = Math.max(track?.fallLimitY ? track.fallLimitY + 12 : 16, this.freePos.y);
    }
  }

  rotateSpectatorLook(dx: number, dy: number): void {
    if (this.spectatorMode === 'spec_free') {
      this.freeYaw -= dx * 0.0045 * this.sensitivity;
      this.freePitch = clamp(this.freePitch - dy * 0.0045 * this.sensitivity, -1.4, 1.2);
    } else if (this.spectatorMode === 'spec_follow') {
      this.specOrbitYaw -= dx * 0.005 * this.sensitivity;
      this.specOrbitPitch = clamp(this.specOrbitPitch + dy * 0.004 * this.sensitivity, 0.05, 1.15);
    }
  }

  moveFreeSpectator(right: number, up: number, forward: number, sprint: boolean, dt: number): void {
    if (this.mode !== 'spectator' || this.spectatorMode !== 'spec_free') return;
    const spd = (sprint ? 56 : 24) * dt;
    const fx = -Math.sin(this.freeYaw) * Math.cos(this.freePitch);
    const fy = Math.sin(this.freePitch);
    const fz = -Math.cos(this.freeYaw) * Math.cos(this.freePitch);
    const rx = Math.cos(this.freeYaw);
    const rz = -Math.sin(this.freeYaw);

    this.freePos.x += (fx * forward + rx * right) * spd;
    this.freePos.y += (fy * forward + up) * spd;
    this.freePos.z += (fz * forward + rz * right) * spd;
  }

  triggerFallCinematic(pos: { x: number; y: number; z: number }): void {
    if (!this.cinematicFallsEnabled || this.reducedMotion) return;
    this.fallCinematicActive = true;
    this.fallCinematicTimer = 1.65;
    this.fallCinematicPos.set(pos.x, pos.y, pos.z);
  }

  skipFallCinematic(): void {
    this.fallCinematicActive = false;
    this.fallCinematicTimer = 0;
  }

  getVisualTimeScale(): number {
    if (this.fallCinematicActive && this.cinematicSlowMoEnabled && !this.reducedMotion) {
      return 0.42;
    }
    return 1.0;
  }

  snapToTarget(x: number, y: number, z: number, yaw: number): void {
    this.smoothedYaw = yaw;
    this.smoothedTargetY = y;
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    this.currentPos.set(x - fwdX * 6.0, y + 2.8, z - fwdZ * 6.0);
    this.currentLook.set(x + fwdX * 4.5, y + 0.72, z + fwdZ * 4.5);
    this.initializedChase = true;
  }

  triggerShake(strength: number, duration = 0.25): void {
    if (this.reducedMotion || this.shakeIntensity <= 0.01) return;
    this.shakeStrength = Math.max(this.shakeStrength, strength * this.shakeIntensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  focusBuildingOn(x: number, y: number, z: number): void {
    this.buildTarget.set(x, y, z);
    if (this.editorViewPreset === 'free') {
      const horiz = Math.cos(Math.max(0.3, this.buildPitch)) * Math.min(this.buildZoom, 48);
      const vert = Math.sin(Math.max(0.3, this.buildPitch)) * Math.min(this.buildZoom, 48);
      this.freePos.set(
        x + Math.sin(this.buildYaw) * horiz,
        y + Math.max(8, vert),
        z + Math.cos(this.buildYaw) * horiz
      );
      this.freeYaw = this.buildYaw;
      this.freePitch = -clamp(this.buildPitch * 0.72, 0.2, 1.1);
    }
    this.initializedChase = false;
  }

  frameBuildingBounds(
    min: { x: number; y: number; z: number },
    max: { x: number; y: number; z: number }
  ): void {
    const cx = (min.x + max.x) * 0.5;
    const cy = (min.y + max.y) * 0.5;
    const cz = (min.z + max.z) * 0.5;
    const span = Math.max(24, Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z));
    this.buildZoom = clamp(span * 0.85, 22, 240);
    this.focusBuildingOn(cx, cy, cz);
  }

  setEditorViewPreset(preset: EditorViewPreset): void {
    this.editorViewPreset = preset;
    if (preset === 'top') {
      this.buildYaw = 0;
      this.buildPitch = 1.54;
    } else if (preset === 'front') {
      this.buildYaw = 0;
      this.buildPitch = 0.14;
    } else if (preset === 'side') {
      this.buildYaw = Math.PI * 0.5;
      this.buildPitch = 0.14;
    } else if (preset === 'perspective') {
      this.buildYaw = 0.62;
      this.buildPitch = 0.76;
    } else if (preset === 'free') {
      this.freePos.copy(this.currentPos);
      this.freeYaw = this.buildYaw;
      this.freePitch = -clamp(this.buildPitch * 0.72, 0.12, 1.15);
    }
  }

  captureEditorSnapshot(): EditorCameraSnapshot {
    return {
      target: { x: this.buildTarget.x, y: this.buildTarget.y, z: this.buildTarget.z },
      yaw: this.buildYaw,
      pitch: this.buildPitch,
      zoom: this.buildZoom,
      preset: this.editorViewPreset,
      freePos: { x: this.freePos.x, y: this.freePos.y, z: this.freePos.z },
      freeYaw: this.freeYaw,
      freePitch: this.freePitch,
    };
  }

  restoreEditorSnapshot(snap: EditorCameraSnapshot): void {
    this.buildTarget.set(snap.target.x, snap.target.y, snap.target.z);
    this.buildYaw = snap.yaw;
    this.buildPitch = snap.pitch;
    this.buildZoom = snap.zoom;
    this.editorViewPreset = snap.preset;
    this.freePos.set(snap.freePos.x, snap.freePos.y, snap.freePos.z);
    this.freeYaw = snap.freeYaw;
    this.freePitch = snap.freePitch;
    this.initializedChase = false;
  }

  moveBuildingCamera(right: number, up: number, forward: number, sprint: boolean, dt: number): void {
    if (right === 0 && up === 0 && forward === 0) return;
    if (this.editorViewPreset === 'free') {
      const spd = (sprint ? 72 : 28) * dt;
      const fx = -Math.sin(this.freeYaw) * Math.cos(this.freePitch);
      const fy = Math.sin(this.freePitch);
      const fz = -Math.cos(this.freeYaw) * Math.cos(this.freePitch);
      const rx = Math.cos(this.freeYaw);
      const rz = -Math.sin(this.freeYaw);
      this.freePos.x += (fx * forward + rx * right) * spd;
      this.freePos.y += (fy * forward + up) * spd;
      this.freePos.z += (fz * forward + rz * right) * spd;
      return;
    }

    const spd = clamp(this.buildZoom * 0.55, 18, 120) * (sprint ? 2.3 : 1.0) * dt;
    const fx = -Math.sin(this.buildYaw);
    const fz = -Math.cos(this.buildYaw);
    const rx = Math.cos(this.buildYaw);
    const rz = -Math.sin(this.buildYaw);
    this.buildTarget.x += (fx * forward + rx * right) * spd;
    this.buildTarget.y += up * spd * 0.75;
    this.buildTarget.z += (fz * forward + rz * right) * spd;
  }

  panBuilding(dxScreen: number, dyScreen: number): void {
    if (this.editorViewPreset === 'free') {
      const panSpeed = 0.08 * this.sensitivity;
      const rx = Math.cos(this.freeYaw);
      const rz = -Math.sin(this.freeYaw);
      this.freePos.x -= rx * dxScreen * panSpeed;
      this.freePos.z -= rz * dxScreen * panSpeed;
      this.freePos.y += dyScreen * panSpeed;
      return;
    }
    const panSpeed = this.buildZoom * 0.0018 * this.sensitivity;
    const fx = -Math.sin(this.buildYaw);
    const fz = -Math.cos(this.buildYaw);
    const rx = Math.cos(this.buildYaw);
    const rz = -Math.sin(this.buildYaw);

    this.buildTarget.x += (-rx * dxScreen + fx * dyScreen) * panSpeed;
    this.buildTarget.z += (-rz * dxScreen + fz * dyScreen) * panSpeed;
  }

  rotateBuilding(dxScreen: number, dyScreen: number): void {
    if (this.editorViewPreset === 'free') {
      this.freeYaw -= dxScreen * 0.0045 * this.sensitivity;
      this.freePitch = clamp(this.freePitch - dyScreen * 0.0045 * this.sensitivity, -1.45, 1.3);
      return;
    }
    if (this.editorViewPreset === 'top') {
      this.editorViewPreset = 'perspective';
    }
    this.buildYaw -= dxScreen * 0.006 * this.sensitivity;
    this.buildPitch = clamp(this.buildPitch + dyScreen * 0.005 * this.sensitivity, 0.08, 1.54);
  }

  zoomBuilding(delta: number): void {
    if (this.editorViewPreset === 'free') {
      const step = -Math.sign(delta) * Math.min(18, Math.abs(delta) * 0.04);
      const fx = -Math.sin(this.freeYaw) * Math.cos(this.freePitch);
      const fy = Math.sin(this.freePitch);
      const fz = -Math.cos(this.freeYaw) * Math.cos(this.freePitch);
      this.freePos.x += fx * step;
      this.freePos.y += fy * step;
      this.freePos.z += fz * step;
      return;
    }
    this.buildZoom = clamp(this.buildZoom + delta * 0.065, 12, 260);
  }

  update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    timeSec: number,
    target?: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      speed: number;
      isBoosting: boolean;
      isDrifting?: boolean;
      driftAngle?: number;
      steerAngle?: number;
      isGrounded?: boolean;
      track?: TrackDefinition;
    }
  ): void {
    this.distanceMultiplier = lerp(this.distanceMultiplier, this.desiredZoomScale, 1 - Math.exp(-12 * dt));

    if (this.fallCinematicActive) {
      this.fallCinematicTimer -= dt;
      if (this.fallCinematicTimer <= 0) {
        this.fallCinematicActive = false;
      }
    }

    const desiredPos = this.scratchDesiredPos;
    const desiredLook = this.scratchDesiredLook;
    let desiredFov = this.baseFov;

    if (this.mode === 'garage') {
      this.initializedChase = false;
      const a = timeSec * 0.36;
      desiredPos.set(Math.sin(a) * 4.5, 1.85, Math.cos(a) * 4.5);
      desiredLook.set(0, 0.52, 0);
      desiredFov = 48;
    } else if (this.mode === 'podium') {
      this.initializedChase = false;
      desiredPos.set(0, 5.2, 13.5);
      desiredLook.set(0, 1.8, 0);
      desiredFov = 54;
    } else if (this.mode === 'building') {
      this.initializedChase = false;
      if (this.editorViewPreset === 'free') {
        desiredPos.copy(this.freePos);
        const fx = -Math.sin(this.freeYaw) * Math.cos(this.freePitch);
        const fy = Math.sin(this.freePitch);
        const fz = -Math.cos(this.freeYaw) * Math.cos(this.freePitch);
        desiredLook.set(this.freePos.x + fx * 18, this.freePos.y + fy * 18, this.freePos.z + fz * 18);
        desiredFov = 58;
      } else {
        const horiz = Math.cos(this.buildPitch) * this.buildZoom;
        const vert = Math.sin(this.buildPitch) * this.buildZoom;
        desiredPos.set(
          this.buildTarget.x + Math.sin(this.buildYaw) * horiz,
          this.buildTarget.y + vert,
          this.buildTarget.z + Math.cos(this.buildYaw) * horiz
        );
        desiredLook.copy(this.buildTarget);
        desiredFov = this.editorViewPreset === 'top' ? 46 : 54;
      }
    } else if (this.mode === 'spectator') {
      this.initializedChase = false;
      if (this.spectatorMode === 'spec_free') {
        desiredPos.copy(this.freePos);
        const fx = -Math.sin(this.freeYaw) * Math.cos(this.freePitch);
        const fy = Math.sin(this.freePitch);
        const fz = -Math.cos(this.freeYaw) * Math.cos(this.freePitch);
        desiredLook.set(this.freePos.x + fx * 15, this.freePos.y + fy * 15, this.freePos.z + fz * 15);
        desiredFov = this.baseFov + 4;
      } else if (this.spectatorMode === 'spec_overhead') {
        const cx = target?.x ?? this.buildTarget.x;
        const cy = target?.y ?? this.buildTarget.y;
        const cz = target?.z ?? this.buildTarget.z;
        desiredPos.set(cx + 4, cy + 56 * this.distanceMultiplier, cz - 14);
        desiredLook.set(cx, cy, cz);
        desiredFov = 52;
      } else if (this.spectatorMode === 'spec_cinematic') {
        const cams = target?.track?.spectatorCameras;
        if (cams && cams.length > 0) {
          const cam = cams[Math.floor(timeSec / 8 + this.specPresetIndex) % cams.length];
          const wobble = Math.sin(timeSec * 0.4) * 3.5;
          desiredPos.set(cam.position.x + wobble, cam.position.y, cam.position.z);
          desiredLook.set(
            target ? lerp(cam.lookAt.x, target.x, 0.55) : cam.lookAt.x,
            target ? lerp(cam.lookAt.y, target.y, 0.55) : cam.lookAt.y,
            target ? lerp(cam.lookAt.z, target.z, 0.55) : cam.lookAt.z
          );
        } else if (target) {
          const ang = timeSec * 0.35;
          desiredPos.set(target.x + Math.cos(ang) * 14, target.y + 6.5, target.z + Math.sin(ang) * 14);
          desiredLook.set(target.x, target.y + 0.8, target.z);
        } else {
          desiredPos.copy(this.freePos);
          desiredLook.copy(this.buildTarget);
        }
        desiredFov = 58;
      } else if (target) {
        // spec_follow
        const yaw = target.yaw + this.specOrbitYaw;
        const dist = 7.2 * this.distanceMultiplier;
        const h = 3.2 * this.distanceMultiplier + Math.sin(this.specOrbitPitch) * 2.5;
        desiredPos.set(
          target.x - Math.sin(yaw) * dist,
          target.y + h,
          target.z - Math.cos(yaw) * dist
        );
        desiredLook.set(target.x, target.y + 0.85, target.z);
        desiredFov = this.baseFov;
      } else {
        const horiz = Math.cos(this.buildPitch) * this.buildZoom;
        const vert = Math.sin(this.buildPitch) * this.buildZoom;
        desiredPos.set(
          this.buildTarget.x + Math.sin(this.buildYaw) * horiz,
          this.buildTarget.y + vert,
          this.buildTarget.z + Math.cos(this.buildYaw) * horiz
        );
        desiredLook.copy(this.buildTarget);
      }
    } else if (this.fallCinematicActive && target) {
      // Dramatic tumbling orbit around falling vehicle before respawn
      const orbitA = timeSec * 1.4;
      desiredPos.set(
        target.x + Math.cos(orbitA) * 7.5,
        Math.max(target.y + 4.5, this.fallCinematicPos.y + 2.5),
        target.z + Math.sin(orbitA) * 7.5
      );
      desiredLook.set(target.x, target.y, target.z);
      desiredFov = this.baseFov + 10;
    } else if (target) {
      if (!this.initializedChase) {
        this.snapToTarget(target.x, target.y, target.z, target.yaw);
      }

      let yawDiff = target.yaw - this.smoothedYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const yawRate = target.isDrifting ? 6.2 : 9.4;
      this.smoothedYaw += yawDiff * (1 - Math.exp(-yawRate * dt));

      const yRate = target.isGrounded === false ? 5.2 : 12.0;
      this.smoothedTargetY = lerp(this.smoothedTargetY, target.y, 1 - Math.exp(-yRate * dt));

      this.rearViewBlend = lerp(
        this.rearViewBlend,
        this.rearViewActive ? 1 : 0,
        1 - Math.exp(-18 * dt)
      );

      const effYaw = this.smoothedYaw + Math.PI * this.rearViewBlend;
      const fwdX = Math.sin(effYaw);
      const fwdZ = Math.cos(effYaw);
      const rightX = Math.cos(effYaw);
      const rightZ = -Math.sin(effYaw);

      const speedRatio = clamp(target.speed / 40, 0, 1.25);
      const driftSwing = target.isDrifting
        ? clamp((target.driftAngle ?? 0) * 1.45 - (target.steerAngle ?? 0) * 0.85, -1.35, 1.35)
        : 0;

      let distBack = (5.8 + speedRatio * 0.85) * this.distanceMultiplier;
      let height = (2.68 + speedRatio * 0.14) * this.distanceMultiplier;
      let lookAhead = 4.6 + speedRatio * 2.5;

      if (this.mode === 'close') {
        distBack = (4.15 + speedRatio * 0.45) * this.distanceMultiplier;
        height = 1.88 * this.distanceMultiplier;
      } else if (this.mode === 'wide') {
        distBack = (8.3 + speedRatio * 0.9) * this.distanceMultiplier;
        height = 3.95 * this.distanceMultiplier;
      } else if (this.mode === 'cinematic') {
        const sway = Math.sin(timeSec * 0.6) * 2.6;
        desiredPos.set(
          target.x - fwdX * 7.0 * this.distanceMultiplier + rightX * sway,
          this.smoothedTargetY + 3.6 * this.distanceMultiplier,
          target.z - fwdZ * 7.0 * this.distanceMultiplier + rightZ * sway
        );
        desiredLook.set(target.x + fwdX * 3.4, this.smoothedTargetY + 0.7, target.z + fwdZ * 3.4);
      }

      if (this.mode !== 'cinematic') {
        desiredPos.set(
          target.x - fwdX * distBack + rightX * driftSwing,
          this.smoothedTargetY + height,
          target.z - fwdZ * distBack + rightZ * driftSwing
        );
        desiredLook.set(
          target.x + fwdX * lookAhead,
          this.smoothedTargetY + 0.72,
          target.z + fwdZ * lookAhead
        );
      }

      // Camera ground/road collision avoidance
      if (target.track) {
        const camHit = queryTrackSurface(
          target.track,
          desiredPos.x,
          desiredPos.y + 1.5,
          desiredPos.z,
          4.0,
          0.3
        );
        if (camHit && desiredPos.y < camHit.surfaceY + 0.9) {
          desiredPos.y = camHit.surfaceY + 0.9;
        }
      }

      const speedFov = clamp(speedRatio, 0, 1.2) * 8.5;
      const boostFov = target.isBoosting && !this.reducedMotion ? 6.5 : 0;
      desiredFov = clamp(this.baseFov - 4 + speedFov + boostFov, 50, 102);
    }

    const posAlpha =
      this.rearViewBlend > 0.02
        ? 1 - Math.exp(-26 * dt)
        : this.mode === 'building' || this.mode === 'spectator'
        ? 1 - Math.exp(-15 * dt)
        : 1 - Math.exp(-18 * dt);
    const lookAlpha = this.rearViewBlend > 0.02 ? 1 - Math.exp(-28 * dt) : 1 - Math.exp(-20 * dt);
    this.currentPos.lerp(desiredPos, posAlpha);
    this.currentLook.lerp(desiredLook, lookAlpha);

    camera.position.copy(this.currentPos);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const s = this.shakeStrength * (this.shakeTimer / 0.25);
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      if (this.shakeTimer === 0) this.shakeStrength = 0;
    }

    camera.lookAt(this.currentLook);
    const nextFov = lerp(camera.fov, desiredFov, 1 - Math.exp(-7.5 * dt));
    if (Math.abs(camera.fov - nextFov) > 0.01) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  }
}
