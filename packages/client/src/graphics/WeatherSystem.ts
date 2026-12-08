import * as THREE from 'three';
import { WEATHER_CONFIGS, WeatherKind } from '@rouzrun/shared';

/**
 * Pooled atmospheric weather particle + lighting controller (Rain, Snow, Fog, Sunset, Cloudy, Night, Sunny).
 * Reuses a fixed BufferGeometry pool around the active camera with zero per-frame allocations.
 */
export class WeatherSystem {
  readonly group = new THREE.Group();
  weather: WeatherKind = 'sunny';
  intensity = 0.75;
  particlesEnabled = true;
  reducedMotion = false;

  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private snowPoints: THREE.Points;
  private snowPositions: Float32Array;
  private starsPoints: THREE.Points;

  private readonly rainCount = 520;
  private readonly snowCount = 380;

  constructor() {
    this.rainPositions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 70;
      this.rainPositions[i * 3 + 1] = Math.random() * 28;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainPoints = new THREE.Points(
      rainGeo,
      new THREE.PointsMaterial({
        color: '#bae6fd',
        size: 0.24,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    );
    this.rainPoints.visible = false;
    this.rainPoints.frustumCulled = false;

    this.snowPositions = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * 72;
      this.snowPositions[i * 3 + 1] = Math.random() * 28;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 72;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    this.snowPoints = new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({
        color: '#ffffff',
        size: 0.34,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    this.snowPoints.visible = false;
    this.snowPoints.frustumCulled = false;

    // Night star canopy dome
    const starPos = new Float32Array(300 * 3);
    for (let i = 0; i < 300; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI * 0.42;
      const r = 340;
      starPos[i * 3] = Math.cos(th) * Math.cos(ph) * r;
      starPos[i * 3 + 1] = Math.sin(ph) * r + 20;
      starPos[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starsPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#fef9c3', size: 1.5, transparent: true, opacity: 0.82 })
    );
    this.starsPoints.visible = false;

    this.group.add(this.rainPoints, this.snowPoints, this.starsPoints);
  }

  applyWeather(
    weather: WeatherKind,
    intensity: number,
    scene: THREE.Scene,
    lights: { hemi?: THREE.HemisphereLight; sun?: THREE.DirectionalLight }
  ): void {
    this.weather = weather;
    this.intensity = Math.max(0.2, Math.min(1.0, intensity));
    const spec = WEATHER_CONFIGS[weather] ?? WEATHER_CONFIGS.sunny;

    if (lights.hemi) {
      lights.hemi.intensity = 1.05 * spec.ambientIntensityMul;
    }
    if (lights.sun) {
      lights.sun.intensity = 1.65 * spec.sunIntensityMul;
      if (weather === 'sunset') {
        lights.sun.color.set('#fdba74');
        lights.sun.position.set(140, 62, -95);
      } else if (weather === 'night') {
        lights.sun.color.set('#93c5fd');
        lights.sun.position.set(-70, 140, 60);
      } else {
        lights.sun.color.set('#fff6db');
        lights.sun.position.set(90, 140, 70);
      }
    }

    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.density = spec.fogDensity * (0.75 + this.intensity * 0.45);
      if (spec.skyTintHorizon) {
        scene.fog.color.set(spec.skyTintHorizon);
        scene.background = new THREE.Color(spec.skyTintHorizon);
      }
    }

    this.rainPoints.visible = this.particlesEnabled && weather === 'rainy';
    this.snowPoints.visible = this.particlesEnabled && weather === 'snowy';
    this.starsPoints.visible = weather === 'night';
  }

  update(dt: number, camPos: THREE.Vector3, timeSec: number): void {
    this.starsPoints.position.set(camPos.x, 0, camPos.z);

    if (!this.particlesEnabled || this.reducedMotion) {
      this.rainPoints.visible = false;
      this.snowPoints.visible = false;
      return;
    }

    if (this.weather === 'rainy') {
      this.rainPoints.visible = true;
      this.snowPoints.visible = false;
      this.rainPoints.position.set(camPos.x, Math.max(0, camPos.y - 8), camPos.z);
      const speedY = 34 + this.intensity * 14;
      for (let i = 0; i < this.rainCount; i++) {
        let y = this.rainPositions[i * 3 + 1] - speedY * dt;
        if (y < -4) y += 30;
        this.rainPositions[i * 3 + 1] = y;
      }
      (this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    } else if (this.weather === 'snowy') {
      this.rainPoints.visible = false;
      this.snowPoints.visible = true;
      this.snowPoints.position.set(camPos.x, Math.max(0, camPos.y - 8), camPos.z);
      const fallY = 5.5 + this.intensity * 3.5;
      for (let i = 0; i < this.snowCount; i++) {
        let x = this.snowPositions[i * 3] + Math.sin(timeSec * 1.4 + i) * 1.4 * dt;
        let y = this.snowPositions[i * 3 + 1] - fallY * dt;
        if (y < -4) y += 30;
        if (x > 36) x -= 72;
        if (x < -36) x += 72;
        this.snowPositions[i * 3] = x;
        this.snowPositions[i * 3 + 1] = y;
      }
      (this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
      this.snowPoints.visible = false;
    }
  }
}
