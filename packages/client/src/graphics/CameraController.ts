import * as THREE from 'three';
import { clamp, lerp } from '@rouzrun/shared';

export type CameraMode =
  | 'chase'
  | 'close'
  | 'wide'
  | 'cinematic'
  | 'building'
  | 'spectator'
  | 'garage'
  | 'podium';

export class CameraController {
  mode: CameraMode = 'garage';
  distanceMultiplier = 1.0;
  sensitivity = 1.0;
  reducedMotion = false;

  // Building / spectator orbit state
  buildTarget = new THREE.Vector3(20, 14, 40);
  buildYaw = 0.6;
  buildPitch = 0.85;
  buildZoom = 56;

  private currentPos = new THREE.Vector3(0, 18, -12);
  private currentLook = new THREE.Vector3(0, 12, 10);
  private shakeTimer = 0;
  private shakeStrength = 0;

  cycleRaceCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'close', 'wide', 'cinematic'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    return this.mode;
  }

  triggerShake(strength: number, duration = 0.25): void {
    if (this.reducedMotion) return;
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  focusBuildingOn(x: number, y: number, z: number): void {
    this.buildTarget.set(x, y, z);
  }

  panBuilding(dxScreen: number, dyScreen: number): void {
    const panSpeed = this.buildZoom * 0.0018 * this.sensitivity;
    const fx = -Math.sin(this.buildYaw);
    const fz = -Math.cos(this.buildYaw);
    const rx = Math.cos(this.buildYaw);
    const rz = -Math.sin(this.buildYaw);

    this.buildTarget.x += (-rx * dxScreen + fx * dyScreen) * panSpeed;
    this.buildTarget.z += (-rz * dxScreen + fz * dyScreen) * panSpeed;
  }

  rotateBuilding(dxScreen: number, dyScreen: number): void {
    this.buildYaw -= dxScreen * 0.006 * this.sensitivity;
    this.buildPitch = clamp(this.buildPitch + dyScreen * 0.005 * this.sensitivity, 0.35, 1.38);
  }

  zoomBuilding(delta: number): void {
    this.buildZoom = clamp(this.buildZoom + delta * 0.06, 18, 140);
  }

  update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    timeSec: number,
    target?: { x: number; y: number; z: number; yaw: number; speed: number; isBoosting: boolean }
  ): void {
    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();
    let desiredFov = 65;

    if (this.mode === 'garage') {
      const a = timeSec * 0.38;
      desiredPos.set(Math.sin(a) * 4.6, 1.9, Math.cos(a) * 4.6);
      desiredLook.set(0, 0.55, 0);
      desiredFov = 50;
    } else if (this.mode === 'podium') {
      desiredPos.set(0, 5.2, 13.5);
      desiredLook.set(0, 1.8, 0);
      desiredFov = 54;
    } else if (this.mode === 'building' || this.mode === 'spectator') {
      const horiz = Math.cos(this.buildPitch) * this.buildZoom;
      const vert = Math.sin(this.buildPitch) * this.buildZoom;
      desiredPos.set(
        this.buildTarget.x + Math.sin(this.buildYaw) * horiz,
        this.buildTarget.y + vert,
        this.buildTarget.z + Math.cos(this.buildYaw) * horiz
      );
      desiredLook.copy(this.buildTarget);
      desiredFov = 55;
    } else if (target) {
      const fwdX = Math.sin(target.yaw);
      const fwdZ = Math.cos(target.yaw);

      let distBack = 6.2 * this.distanceMultiplier;
      let height = 2.85 * this.distanceMultiplier;
      let lookAhead = 4.2;

      if (this.mode === 'close') {
        distBack = 4.4 * this.distanceMultiplier;
        height = 1.95 * this.distanceMultiplier;
      } else if (this.mode === 'wide') {
        distBack = 8.8 * this.distanceMultiplier;
        height = 4.2 * this.distanceMultiplier;
      } else if (this.mode === 'cinematic') {
        const sway = Math.sin(timeSec * 0.6) * 2.8;
        desiredPos.set(
          target.x - fwdX * 7.2 + Math.cos(target.yaw) * sway,
          target.y + 3.8,
          target.z - fwdZ * 7.2 - Math.sin(target.yaw) * sway
        );
        desiredLook.set(target.x + fwdX * 3.2, target.y + 0.7, target.z + fwdZ * 3.2);
      }

      if (this.mode !== 'cinematic') {
        desiredPos.set(
          target.x - fwdX * distBack,
          target.y + height,
          target.z - fwdZ * distBack
        );
        desiredLook.set(
          target.x + fwdX * lookAhead,
          target.y + 0.75,
          target.z + fwdZ * lookAhead
        );
      }

      const speedFov = clamp(target.speed / 40, 0, 1) * 11;
      const boostFov = target.isBoosting && !this.reducedMotion ? 8 : 0;
      desiredFov = 62 + speedFov + boostFov;
    }

    const smooth = this.mode === 'building' ? clamp(dt * 14, 0, 1) : clamp(dt * 8.5, 0, 1);
    this.currentPos.lerp(desiredPos, smooth);
    this.currentLook.lerp(desiredLook, smooth);

    camera.position.copy(this.currentPos);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const s = this.shakeStrength * (this.shakeTimer / 0.25);
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
      if (this.shakeTimer === 0) this.shakeStrength = 0;
    }

    camera.lookAt(this.currentLook);
    camera.fov = lerp(camera.fov, desiredFov, clamp(dt * 6, 0, 1));
    camera.updateProjectionMatrix();
  }
}
