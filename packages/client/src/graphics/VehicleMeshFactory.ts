import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  LIGHT_BRAKE,
  LIGHT_HAZARD,
  LIGHT_HEADLIGHTS,
  LIGHT_LEFT,
  LIGHT_REVERSE,
  LIGHT_RIGHT,
  VEHICLE_CATALOG,
  VEHICLE_SCALE,
  VehicleCustomization,
  WheelStyle,
} from '@rouzrun/shared';
import { getNumberDecalTexture } from './Textures.js';
import { createRearLicensePlateMesh, updateRearLicensePlateMesh } from './LicensePlateSystem.js';
import { VehicleFlagInstance, attachOrUpdateVehicleFlag } from './FlagClothSystem.js';

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  flagAnchor: THREE.Group;
  flagInstance: VehicleFlagInstance | null;
  plateAnchor: THREE.Group;
  plateMesh: THREE.Group;
  wheels: THREE.Group[];
  wheelMounts: THREE.Group[];
  wheelRestY: number[];
  frontSteerPivots: THREE.Group[];
  propeller?: THREE.Object3D;
  sirenLight?: THREE.Object3D;
  shieldMesh: THREE.Mesh;
  nitroFlames: THREE.Mesh[];
  brakeLights: THREE.Mesh[];
  headlights: THREE.Mesh[];
  reverseLights: THREE.Mesh[];
  leftSignals: THREE.Mesh[];
  rightSignals: THREE.Mesh[];
  headlightSpot?: THREE.SpotLight;
  headlightBeam?: THREE.Mesh;
}

function cuteMat(
  color: string | number,
  roughness = 0.28,
  metalness = 0.06
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
  });
}

function rBox(w: number, h: number, d: number, r = 0.18, segs = 4): RoundedBoxGeometry {
  const safeR = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  return new RoundedBoxGeometry(w, h, d, segs, safeR);
}

/**
 * Plump, toy-like wheel with rounded torus tire cushion, colorful dish rim, and glossy hub dome.
 */
function makeWheel(radius: number, style: WheelStyle, primaryColor: string): THREE.Group {
  const g = new THREE.Group();
  const width = style === 'offroad' ? radius * 0.86 : radius * 0.7;

  const tireMat = cuteMat('#222a3a', 0.65, 0.04);
  const coreTire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.88, radius * 0.88, width * 0.92, 20),
    tireMat
  );
  coreTire.rotation.z = Math.PI / 2;
  coreTire.castShadow = true;
  g.add(coreTire);

  // Rounded torus sidewall cushion for chubby cartoon tire silhouette
  const cushion = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.72, radius * 0.28, 12, 22),
    tireMat
  );
  cushion.rotation.y = Math.PI / 2;
  cushion.scale.set(1, 1, width / (radius * 0.56));
  cushion.castShadow = true;
  g.add(cushion);

  const rimColor =
    style === 'neon'
      ? '#22d3ee'
      : style === 'retro'
      ? '#fef08a'
      : style === 'sport'
      ? primaryColor
      : '#f8fafc';
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, width + 0.04, 16),
    cuteMat(rimColor, 0.22, 0.2)
  );
  rim.rotation.z = Math.PI / 2;
  g.add(rim);

  const hub = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 0.25, 12, 10),
    cuteMat('#475569', 0.25, 0.35)
  );
  hub.scale.set(width * 0.9, 1, 1);
  g.add(hub);

  return g;
}

/**
 * Adds cute glowing round eyes/headlights + friendly curved bumper smile at the front.
 */
function addCuteFace(
  body: THREE.Group,
  secMat: THREE.Material,
  zFront: number,
  yLights: number,
  eyeSpacing: number,
  eyeScale = 1.0
): void {
  const bezelMat = cuteMat('#f1f5f9', 0.2, 0.45);
  const glowMat = new THREE.MeshBasicMaterial({ color: '#fffbeb' });
  const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  for (const sx of [-eyeSpacing, eyeSpacing]) {
    const bezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2 * eyeScale, 0.22 * eyeScale, 0.14, 16),
      bezelMat
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(sx, yLights, zFront);

    const lens = new THREE.Mesh(
      new THREE.SphereGeometry(0.16 * eyeScale, 12, 10),
      glowMat
    );
    lens.scale.set(1, 1, 0.55);
    lens.position.set(sx, yLights, zFront + 0.04);

    // Cute anime-like eye shine dot
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.05 * eyeScale, 8, 8),
      shineMat
    );
    dot.position.set(sx + 0.05 * eyeScale, yLights + 0.05 * eyeScale, zFront + 0.11);

    body.add(bezel, lens, dot);
  }

  // Cheerful rounded front bumper
  const bumper = new THREE.Mesh(rBox(eyeSpacing * 2.5, 0.22, 0.28, 0.1, 3), secMat);
  bumper.position.set(0, yLights - 0.26, zFront + 0.04);
  body.add(bumper);

  // Cute round side mirrors
  for (const sx of [-eyeSpacing * 1.45, eyeSpacing * 1.45]) {
    const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), secMat);
    mirror.scale.set(1.1, 0.85, 0.7);
    mirror.position.set(sx, yLights + 0.34, zFront * 0.42);
    body.add(mirror);
  }
}

function addFenderArches(
  body: THREE.Group,
  mat: THREE.Material,
  trackHalfX: number,
  wheelBaseZ: number,
  yAxle: number,
  wheelRadius: number
): void {
  const archGeo = new THREE.TorusGeometry(wheelRadius * 1.05, 0.12, 8, 14, Math.PI);
  for (const [fx, fz] of [
    [-trackHalfX * 0.88, wheelBaseZ],
    [trackHalfX * 0.88, wheelBaseZ],
    [-trackHalfX * 0.88, -wheelBaseZ],
    [trackHalfX * 0.88, -wheelBaseZ],
  ]) {
    const arch = new THREE.Mesh(archGeo, mat);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(fx, yAxle + 0.06, fz);
    body.add(arch);
  }
}

function addSpoiler(
  body: THREE.Group,
  style: VehicleCustomization['spoilerStyle'],
  secMat: THREE.Material,
  zBack: number,
  yTop: number
): void {
  if (style === 'none') return;
  if (style === 'wing' || style === 'double') {
    const pylonL = new THREE.Mesh(rBox(0.12, 0.38, 0.24, 0.05, 2), secMat);
    pylonL.position.set(-0.52, yTop + 0.16, zBack);
    const pylonR = pylonL.clone();
    pylonR.position.x = 0.52;
    const blade = new THREE.Mesh(rBox(1.75, 0.12, 0.44, 0.05, 3), secMat);
    blade.position.set(0, yTop + 0.36, zBack - 0.05);
    blade.rotation.x = 0.14;
    blade.castShadow = true;
    body.add(pylonL, pylonR, blade);
    if (style === 'double') {
      const blade2 = blade.clone();
      blade2.position.y += 0.22;
      blade2.scale.set(0.85, 1, 0.82);
      body.add(blade2);
    }
  } else if (style === 'ducktail') {
    const lip = new THREE.Mesh(rBox(1.5, 0.24, 0.3, 0.1, 3), secMat);
    lip.position.set(0, yTop + 0.12, zBack + 0.06);
    lip.rotation.x = -0.42;
    body.add(lip);
  } else if (style === 'rocket') {
    for (const sx of [-0.42, 0.42]) {
      const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.58, 6, 12), secMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(sx, yTop + 0.22, zBack);
      body.add(pod);
    }
  }
}

function addHat(
  body: THREE.Group,
  hat: VehicleCustomization['hatStyle'],
  yRoof: number
): THREE.Object3D | undefined {
  if (hat === 'none') return undefined;
  if (hat === 'crown') {
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.28, 0.28, 8),
      cuteMat('#ffd600', 0.22, 0.35)
    );
    crown.position.set(0, yRoof + 0.14, 0);
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), cuteMat('#ff4081', 0.15, 0.2));
    gem.position.set(0, yRoof + 0.28, 0.22);
    body.add(crown, gem);
  } else if (hat === 'party') {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.65, 16),
      cuteMat('#ff4081', 0.35, 0.05)
    );
    cone.position.set(0, yRoof + 0.32, 0);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), cuteMat('#ffea00'));
    pom.position.set(0, yRoof + 0.66, 0);
    body.add(cone, pom);
  } else if (hat === 'propeller') {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      cuteMat('#38bdf8')
    );
    cap.position.set(0, yRoof - 0.02, 0);
    const spinner = new THREE.Group();
    spinner.position.set(0, yRoof + 0.32, 0);
    const blade1 = new THREE.Mesh(rBox(0.92, 0.06, 0.16, 0.02, 2), cuteMat('#ffea00'));
    const blade2 = new THREE.Mesh(rBox(0.16, 0.06, 0.92, 0.02, 2), cuteMat('#ff5252'));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), cuteMat('#ffffff'));
    spinner.add(blade1, blade2, knob);
    body.add(cap, spinner);
    return spinner;
  } else if (hat === 'horns') {
    for (const sx of [-0.32, 0.32]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.45, 12), cuteMat('#ff1744'));
      horn.position.set(sx, yRoof + 0.18, 0.1);
      horn.rotation.z = sx > 0 ? -0.35 : 0.35;
      body.add(horn);
    }
  } else if (hat === 'halo') {
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.07, 12, 24),
      new THREE.MeshBasicMaterial({ color: '#fff176' })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, yRoof + 0.35, 0);
    body.add(halo);
  }
  return undefined;
}

export function createVehicleMesh(custom: VehicleCustomization): VehicleRig {
  const def = VEHICLE_CATALOG[custom.modelId] ?? VEHICLE_CATALOG.sports;
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const chassisGroup = new THREE.Group();
  chassisGroup.scale.setScalar(VEHICLE_SCALE);
  chassisGroup.add(bodyGroup);
  root.add(chassisGroup);

  const primMat = cuteMat(custom.primaryColor, 0.26, 0.06);
  const secMat = cuteMat(custom.secondaryColor, 0.28, 0.08);
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#c7eeff',
    metalness: 0.18,
    roughness: 0.08,
  });
  const darkMat = cuteMat('#1e293b', 0.4, 0.15);

  let yRoof = 1.28;
  let zBack = -1.6;
  let wheelBaseZ = 1.15;
  let trackHalfX = 0.98;
  let wheelRadius = def.wheelRadius / VEHICLE_SCALE;
  let sirenLight: THREE.Object3D | undefined;
  let propeller: THREE.Object3D | undefined;

  switch (custom.modelId) {
    case 'monster_truck': {
      wheelRadius = 0.74;
      trackHalfX = 1.14;
      wheelBaseZ = 1.26;
      yRoof = 1.88;
      zBack = -1.68;
      const chassis = new THREE.Mesh(rBox(1.86, 0.74, 3.45, 0.28), primMat);
      chassis.position.y = 0.98;
      chassis.castShadow = true;
      const cab = new THREE.Mesh(rBox(1.52, 0.68, 1.75, 0.26), primMat);
      cab.position.set(0, 1.54, 0.08);
      cab.castShadow = true;
      const win = new THREE.Mesh(rBox(1.56, 0.42, 1.38, 0.16), glassMat);
      win.position.set(0, 1.54, 0.16);
      bodyGroup.add(chassis, cab, win);
      addCuteFace(bodyGroup, secMat, 1.74, 1.0, 0.56, 1.1);
      addFenderArches(bodyGroup, secMat, trackHalfX, wheelBaseZ, wheelRadius * 0.78, wheelRadius * 0.85);
      break;
    }

    case 'go_kart': {
      wheelRadius = 0.4;
      trackHalfX = 0.94;
      wheelBaseZ = 1.05;
      yRoof = 0.95;
      zBack = -1.35;
      const tray = new THREE.Mesh(rBox(1.36, 0.34, 2.7, 0.16), primMat);
      tray.position.y = 0.44;
      tray.castShadow = true;
      const nose = new THREE.Mesh(rBox(1.06, 0.36, 0.95, 0.16), secMat);
      nose.position.set(0, 0.54, 1.12);
      nose.rotation.x = 0.12;
      const seat = new THREE.Mesh(rBox(0.82, 0.62, 0.56, 0.2), darkMat);
      seat.position.set(0, 0.74, -0.32);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 16), darkMat);
      wheel.position.set(0, 0.88, 0.38);
      wheel.rotation.x = 0.4;
      const engine = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.25, 6, 12), secMat);
      engine.position.set(0.32, 0.74, -0.95);
      bodyGroup.add(tray, nose, seat, wheel, engine);
      addCuteFace(bodyGroup, secMat, 1.58, 0.56, 0.36, 0.85);
      break;
    }

    case 'banana': {
      wheelRadius = 0.48;
      trackHalfX = 0.94;
      wheelBaseZ = 1.14;
      yRoof = 1.28;
      zBack = -1.55;
      const hull = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.64, 2.35, 10, 18),
        cuteMat(custom.primaryColor === '#ffffff' ? '#fde047' : custom.primaryColor)
      );
      hull.rotation.x = Math.PI / 2;
      hull.position.set(0, 0.78, 0);
      hull.castShadow = true;
      const tipF = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.55, 8, 12), secMat);
      tipF.rotation.x = Math.PI / 2.6;
      tipF.position.set(0, 1.06, 1.65);
      const tipB = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.55, 8, 12), secMat);
      tipB.rotation.x = -Math.PI / 2.6;
      tipB.position.set(0, 1.06, -1.65);
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.54, 16, 12), glassMat);
      canopy.scale.set(1.0, 0.72, 1.35);
      canopy.position.set(0, 1.14, -0.05);
      bodyGroup.add(hull, tipF, tipB, canopy);
      addCuteFace(bodyGroup, secMat, 1.52, 0.76, 0.38, 0.95);
      break;
    }

    case 'shopping_cart': {
      wheelRadius = 0.44;
      trackHalfX = 0.96;
      wheelBaseZ = 1.05;
      yRoof = 1.56;
      zBack = -1.35;
      const base = new THREE.Mesh(rBox(1.5, 0.24, 2.7, 0.1), secMat);
      base.position.y = 0.48;
      const basket = new THREE.Mesh(rBox(1.52, 0.88, 2.15, 0.22), primMat);
      basket.position.set(0, 1.04, 0.22);
      basket.castShadow = true;
      const rim = new THREE.Mesh(rBox(1.6, 0.14, 2.24, 0.06), secMat);
      rim.position.set(0, 1.46, 0.22);
      const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 1.35, 6, 10), secMat);
      handle.rotation.z = Math.PI / 2;
      handle.position.set(0, 1.55, -1.12);
      bodyGroup.add(base, basket, rim, handle);
      addCuteFace(bodyGroup, secMat, 1.32, 0.9, 0.45, 0.95);
      break;
    }

    case 'minibus': {
      wheelRadius = 0.5;
      trackHalfX = 0.98;
      wheelBaseZ = 1.22;
      yRoof = 1.82;
      zBack = -1.78;
      const busLower = new THREE.Mesh(rBox(1.9, 0.82, 3.7, 0.32), primMat);
      busLower.position.y = 0.82;
      busLower.castShadow = true;
      const busUpper = new THREE.Mesh(rBox(1.82, 0.76, 3.5, 0.34), secMat);
      busUpper.position.y = 1.44;
      busUpper.castShadow = true;
      const windows = new THREE.Mesh(rBox(1.86, 0.42, 3.15, 0.16), glassMat);
      windows.position.y = 1.44;
      bodyGroup.add(busLower, busUpper, windows);
      addCuteFace(bodyGroup, secMat, 1.86, 0.84, 0.56, 1.15);
      break;
    }

    case 'police': {
      yRoof = 1.46;
      zBack = -1.72;
      const body = new THREE.Mesh(rBox(1.9, 0.74, 3.65, 0.28), primMat);
      body.position.y = 0.7;
      body.castShadow = true;
      const doors = new THREE.Mesh(rBox(1.94, 0.62, 1.58, 0.22), secMat);
      doors.position.y = 0.7;
      const cabin = new THREE.Mesh(rBox(1.56, 0.58, 1.85, 0.24), secMat);
      cabin.position.set(0, 1.18, -0.15);
      const glass = new THREE.Mesh(rBox(1.6, 0.38, 1.56, 0.14), glassMat);
      glass.position.set(0, 1.2, -0.15);
      const barGroup = new THREE.Group();
      barGroup.position.set(0, 1.54, -0.1);
      const redBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.22, 6, 10), new THREE.MeshBasicMaterial({ color: '#ff3b5c' }));
      redBar.rotation.z = Math.PI / 2;
      redBar.position.x = -0.24;
      const blueBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.22, 6, 10), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
      blueBar.rotation.z = Math.PI / 2;
      blueBar.position.x = 0.24;
      barGroup.add(redBar, blueBar);
      sirenLight = barGroup;
      bodyGroup.add(body, doors, cabin, glass, barGroup);
      addCuteFace(bodyGroup, secMat, 1.82, 0.72, 0.55, 1.0);
      addFenderArches(bodyGroup, primMat, trackHalfX, wheelBaseZ, wheelRadius * 0.78, wheelRadius);
      break;
    }

    case 'toy_car': {
      yRoof = 1.4;
      zBack = -1.5;
      const body = new THREE.Mesh(rBox(1.8, 0.72, 3.2, 0.32), primMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.82, 18, 14), glassMat);
      dome.scale.set(1, 0.76, 1.22);
      dome.position.set(0, 1.04, -0.04);
      const key = new THREE.Group();
      key.position.set(0, 1.0, -1.68);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 10), secMat);
      stem.rotation.x = Math.PI / 2;
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.09, 10, 18), secMat);
      loop.position.z = -0.32;
      key.add(stem, loop);
      propeller = key;
      bodyGroup.add(body, dome, key);
      addCuteFace(bodyGroup, secMat, 1.6, 0.7, 0.5, 1.05);
      break;
    }

    case 'retro_racer': {
      yRoof = 1.18;
      zBack = -1.72;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.68, 2.35, 10, 18), primMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(1.25, 1, 0.75);
      body.position.y = 0.68;
      body.castShadow = true;
      const stripe = new THREE.Mesh(rBox(0.42, 0.16, 3.35, 0.08), secMat);
      stripe.position.set(0, 0.98, 0);
      const screen = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 10), glassMat);
      screen.scale.set(1.05, 0.65, 1.1);
      screen.position.set(0, 1.06, 0.15);
      bodyGroup.add(body, stripe, screen);
      addCuteFace(bodyGroup, secMat, 1.72, 0.72, 0.44, 0.95);
      break;
    }

    case 'futuristic': {
      yRoof = 1.18;
      zBack = -1.72;
      const wedge = new THREE.Mesh(rBox(1.94, 0.56, 3.75, 0.26), primMat);
      wedge.position.y = 0.62;
      wedge.castShadow = true;
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.84, 18, 12), glassMat);
      canopy.scale.set(0.95, 0.56, 1.48);
      canopy.position.set(0, 0.95, 0.05);
      const neonStrip = new THREE.Mesh(
        rBox(2.0, 0.1, 3.8, 0.05),
        new THREE.MeshBasicMaterial({ color: custom.secondaryColor })
      );
      neonStrip.position.y = 0.62;
      bodyGroup.add(wedge, canopy, neonStrip);
      addCuteFace(bodyGroup, secMat, 1.88, 0.66, 0.55, 0.95);
      break;
    }

    case 'buggy': {
      yRoof = 1.4;
      zBack = -1.55;
      const tub = new THREE.Mesh(rBox(1.56, 0.56, 3.2, 0.24), primMat);
      tub.position.y = 0.64;
      tub.castShadow = true;
      const hood = new THREE.Mesh(rBox(1.36, 0.34, 1.2, 0.16), secMat);
      hood.position.set(0, 0.84, 0.9);
      hood.rotation.x = 0.1;
      const cage = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.09, 10, 18, Math.PI), secMat);
      cage.position.set(0, 0.86, 0);
      const cage2 = cage.clone();
      cage2.rotation.y = Math.PI / 2;
      bodyGroup.add(tub, hood, cage, cage2);
      addCuteFace(bodyGroup, secMat, 1.6, 0.68, 0.46, 0.95);
      break;
    }

    case 'pickup': {
      yRoof = 1.52;
      zBack = -1.72;
      const body = new THREE.Mesh(rBox(1.9, 0.74, 3.7, 0.28), primMat);
      body.position.y = 0.72;
      body.castShadow = true;
      const cab = new THREE.Mesh(rBox(1.7, 0.64, 1.48, 0.24), primMat);
      cab.position.set(0, 1.24, 0.38);
      cab.castShadow = true;
      const glass = new THREE.Mesh(rBox(1.74, 0.38, 1.24, 0.14), glassMat);
      glass.position.set(0, 1.24, 0.42);
      const bed = new THREE.Mesh(rBox(1.52, 0.26, 1.32, 0.12), secMat);
      bed.position.set(0, 0.98, -1.04);
      bodyGroup.add(body, cab, glass, bed);
      addCuteFace(bodyGroup, secMat, 1.85, 0.74, 0.56, 1.0);
      addFenderArches(bodyGroup, secMat, trackHalfX, wheelBaseZ, wheelRadius * 0.78, wheelRadius);
      break;
    }

    case 'mini_formula': {
      wheelRadius = 0.46;
      trackHalfX = 1.04;
      wheelBaseZ = 1.25;
      yRoof = 1.02;
      zBack = -1.62;
      const tub = new THREE.Mesh(rBox(0.95, 0.44, 3.2, 0.2), primMat);
      tub.position.y = 0.52;
      tub.castShadow = true;
      const nose = new THREE.Mesh(rBox(0.58, 0.26, 1.35, 0.14), secMat);
      nose.position.set(0, 0.48, 1.32);
      const frontWing = new THREE.Mesh(rBox(2.05, 0.12, 0.48, 0.05), secMat);
      frontWing.position.set(0, 0.34, 1.72);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 10, 18, Math.PI), darkMat);
      halo.rotation.x = Math.PI * 0.35;
      halo.position.set(0, 0.85, 0.15);
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), secMat);
      helmet.position.set(0, 0.92, -0.08);
      bodyGroup.add(tub, nose, frontWing, halo, helmet);
      addCuteFace(bodyGroup, secMat, 1.85, 0.48, 0.38, 0.92);
      break;
    }

    case 'mini_hatch': {
      wheelRadius = 0.46;
      trackHalfX = 0.96;
      wheelBaseZ = 1.04;
      yRoof = 1.42;
      zBack = -1.42;
      const body = new THREE.Mesh(rBox(1.88, 0.72, 3.1, 0.3), primMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const hatch = new THREE.Mesh(rBox(1.62, 0.62, 1.95, 0.28), primMat);
      hatch.position.set(0, 1.22, -0.2);
      const win = new THREE.Mesh(rBox(1.66, 0.36, 1.65, 0.14), glassMat);
      win.position.set(0, 1.24, -0.15);
      bodyGroup.add(body, hatch, win);
      addCuteFace(bodyGroup, secMat, 1.48, 0.7, 0.56, 1.0);
      addFenderArches(bodyGroup, secMat, trackHalfX, wheelBaseZ, wheelRadius * 0.78, wheelRadius);
      break;
    }

    case 'bubble_car': {
      wheelRadius = 0.45;
      trackHalfX = 0.94;
      wheelBaseZ = 0.98;
      yRoof = 1.48;
      zBack = -1.35;
      const pod = new THREE.Mesh(new THREE.SphereGeometry(1.15, 22, 16), primMat);
      pod.scale.set(0.88, 0.68, 1.25);
      pod.position.set(0, 0.8, 0);
      pod.castShadow = true;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.86, 20, 14), glassMat);
      dome.scale.set(0.92, 0.85, 1.08);
      dome.position.set(0, 1.12, 0.05);
      bodyGroup.add(pod, dome);
      addCuteFace(bodyGroup, secMat, 1.32, 0.72, 0.52, 0.95);
      break;
    }

    case 'retro_muscle': {
      wheelRadius = 0.5;
      trackHalfX = 1.02;
      wheelBaseZ = 1.22;
      yRoof = 1.26;
      zBack = -1.7;
      const body = new THREE.Mesh(rBox(1.98, 0.72, 3.85, 0.24), primMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const stripe = new THREE.Mesh(rBox(0.55, 0.76, 3.8, 0.1), secMat);
      stripe.position.y = 0.68;
      const blower = new THREE.Mesh(rBox(0.46, 0.3, 0.55, 0.08), darkMat);
      blower.position.set(0, 1.14, 0.98);
      const roof = new THREE.Mesh(rBox(1.62, 0.5, 1.45, 0.22), primMat);
      roof.position.set(0, 1.2, -0.2);
      const win = new THREE.Mesh(rBox(1.66, 0.3, 1.2, 0.12), glassMat);
      win.position.set(0, 1.2, -0.14);
      bodyGroup.add(body, stripe, blower, roof, win);
      addCuteFace(bodyGroup, secMat, 1.88, 0.72, 0.56, 1.05);
      break;
    }

    case 'drift_coupe': {
      wheelRadius = 0.48;
      trackHalfX = 1.04;
      wheelBaseZ = 1.18;
      yRoof = 1.24;
      zBack = -1.66;
      const body = new THREE.Mesh(rBox(2.02, 0.62, 3.7, 0.24), primMat);
      body.position.y = 0.64;
      body.castShadow = true;
      const splitter = new THREE.Mesh(rBox(2.06, 0.12, 0.5, 0.04), secMat);
      splitter.position.set(0, 0.34, 1.72);
      const cabin = new THREE.Mesh(rBox(1.56, 0.48, 1.55, 0.22), glassMat);
      cabin.position.set(0, 1.1, -0.14);
      const roof = new THREE.Mesh(rBox(1.44, 0.14, 1.25, 0.06), primMat);
      roof.position.set(0, 1.32, -0.18);
      bodyGroup.add(body, splitter, cabin, roof);
      addCuteFace(bodyGroup, secMat, 1.82, 0.64, 0.54, 1.0);
      addFenderArches(bodyGroup, secMat, trackHalfX, wheelBaseZ, wheelRadius * 0.78, wheelRadius);
      break;
    }

    case 'explorer_jeep': {
      wheelRadius = 0.56;
      trackHalfX = 1.04;
      wheelBaseZ = 1.18;
      yRoof = 1.66;
      zBack = -1.58;
      const chassis = new THREE.Mesh(rBox(1.9, 0.72, 3.55, 0.22), primMat);
      chassis.position.y = 0.78;
      chassis.castShadow = true;
      const cab = new THREE.Mesh(rBox(1.68, 0.66, 2.05, 0.18), primMat);
      cab.position.set(0, 1.38, -0.2);
      const win = new THREE.Mesh(rBox(1.72, 0.4, 1.75, 0.12), glassMat);
      win.position.set(0, 1.38, -0.15);
      const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.28, 16), darkMat);
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 0.92, -1.85);
      bodyGroup.add(chassis, cab, win, spare);
      addCuteFace(bodyGroup, secMat, 1.72, 0.82, 0.56, 1.02);
      break;
    }

    case 'camper_van': {
      wheelRadius = 0.5;
      trackHalfX = 1.02;
      wheelBaseZ = 1.22;
      yRoof = 1.84;
      zBack = -1.66;
      const vanLower = new THREE.Mesh(rBox(1.95, 0.78, 3.75, 0.28), primMat);
      vanLower.position.y = 0.72;
      vanLower.castShadow = true;
      const vanUpper = new THREE.Mesh(rBox(1.88, 0.74, 3.55, 0.28), secMat);
      vanUpper.position.y = 1.38;
      const win = new THREE.Mesh(rBox(1.92, 0.36, 3.1, 0.14), glassMat);
      win.position.y = 1.4;
      const surfboard = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.75, 6, 12), cuteMat('#facc15'));
      surfboard.rotation.x = Math.PI / 2;
      surfboard.scale.set(1.2, 1.0, 0.3);
      surfboard.position.set(0, 1.88, -0.1);
      bodyGroup.add(vanLower, vanUpper, win, surfboard);
      addCuteFace(bodyGroup, secMat, 1.84, 0.72, 0.56, 1.02);
      break;
    }

    case 'fire_truck': {
      wheelRadius = 0.54;
      trackHalfX = 1.04;
      wheelBaseZ = 1.24;
      yRoof = 1.86;
      zBack = -1.7;
      const hull = new THREE.Mesh(rBox(1.98, 0.9, 3.85, 0.24), primMat);
      hull.position.y = 0.84;
      hull.castShadow = true;
      const cab = new THREE.Mesh(rBox(1.86, 0.72, 1.4, 0.22), primMat);
      cab.position.set(0, 1.46, 0.92);
      const win = new THREE.Mesh(rBox(1.9, 0.38, 0.95, 0.12), glassMat);
      win.position.set(0, 1.48, 0.98);
      const ladder = new THREE.Mesh(rBox(0.65, 0.18, 2.3, 0.05), secMat);
      ladder.position.set(0, 1.46, -0.78);
      ladder.rotation.x = -0.14;
      const sirenBar = new THREE.Mesh(rBox(1.1, 0.22, 0.35, 0.08), cuteMat('#ef4444'));
      sirenBar.position.set(0, 1.9, 0.95);
      sirenLight = sirenBar;
      bodyGroup.add(hull, cab, win, ladder, sirenBar);
      addCuteFace(bodyGroup, secMat, 1.88, 0.86, 0.56, 1.05);
      break;
    }

    case 'delivery_van': {
      wheelRadius = 0.5;
      trackHalfX = 1.0;
      wheelBaseZ = 1.2;
      yRoof = 1.78;
      zBack = -1.64;
      const cab = new THREE.Mesh(rBox(1.85, 1.0, 1.35, 0.25), primMat);
      cab.position.set(0, 0.88, 1.05);
      const box = new THREE.Mesh(rBox(1.96, 1.22, 2.35, 0.2), secMat);
      box.position.set(0, 1.06, -0.58);
      box.castShadow = true;
      const win = new THREE.Mesh(rBox(1.88, 0.38, 0.85, 0.12), glassMat);
      win.position.set(0, 1.15, 1.18);
      bodyGroup.add(cab, box, win);
      addCuteFace(bodyGroup, secMat, 1.7, 0.72, 0.54, 1.0);
      break;
    }

    case 'electric_bolt': {
      wheelRadius = 0.47;
      trackHalfX = 0.98;
      wheelBaseZ = 1.14;
      yRoof = 1.2;
      zBack = -1.58;
      const pod = new THREE.Mesh(rBox(1.88, 0.58, 3.5, 0.28), primMat);
      pod.position.y = 0.62;
      pod.castShadow = true;
      const glass = new THREE.Mesh(new THREE.SphereGeometry(0.82, 18, 12), glassMat);
      glass.scale.set(0.95, 0.62, 1.38);
      glass.position.set(0, 0.98, 0);
      const lightbar = new THREE.Mesh(rBox(1.4, 0.1, 0.2, 0.04), cuteMat('#38bdf8', 0.15, 0.4));
      lightbar.position.set(0, 0.74, 1.72);
      bodyGroup.add(pod, glass, lightbar);
      addCuteFace(bodyGroup, secMat, 1.72, 0.62, 0.54, 1.0);
      break;
    }

    case 'duck_mobile': {
      wheelRadius = 0.48;
      trackHalfX = 0.98;
      wheelBaseZ = 1.12;
      yRoof = 1.48;
      zBack = -1.52;
      const duckMat = cuteMat(custom.primaryColor === '#ffffff' ? '#facc15' : custom.primaryColor);
      const body = new THREE.Mesh(new THREE.SphereGeometry(1.12, 20, 14), duckMat);
      body.scale.set(0.86, 0.65, 1.38);
      body.position.set(0, 0.78, 0);
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), duckMat);
      head.position.set(0, 1.34, 0.78);
      const bill = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.45, 6, 10), cuteMat('#f97316'));
      bill.rotation.x = Math.PI / 2;
      bill.scale.set(1.25, 1.0, 0.55);
      bill.position.set(0, 1.24, 1.38);
      const wingL = new THREE.Mesh(rBox(0.25, 0.46, 1.1, 0.1), secMat);
      wingL.position.set(-0.92, 0.82, -0.1);
      const wingR = wingL.clone();
      wingR.position.x = 0.92;
      bodyGroup.add(body, head, bill, wingL, wingR);
      addCuteFace(bodyGroup, secMat, 1.34, 1.36, 0.38, 0.85);
      break;
    }

    case 'dino_mobile': {
      wheelRadius = 0.5;
      trackHalfX = 1.0;
      wheelBaseZ = 1.18;
      yRoof = 1.54;
      zBack = -1.6;
      const body = new THREE.Mesh(rBox(1.84, 0.78, 3.55, 0.34), primMat);
      body.position.y = 0.76;
      body.castShadow = true;
      const snout = new THREE.Mesh(rBox(1.36, 0.56, 1.1, 0.24), primMat);
      snout.position.set(0, 1.02, 1.35);
      for (let s = 0; s < 4; s++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.48, 8), secMat);
        spike.position.set(0, 1.32 - s * 0.08, 0.45 - s * 0.52);
        bodyGroup.add(spike);
      }
      bodyGroup.add(body, snout);
      addCuteFace(bodyGroup, secMat, 1.82, 1.04, 0.52, 0.98);
      break;
    }

    case 'sports':
    default: {
      yRoof = 1.28;
      zBack = -1.68;
      // Chubby rounded toy sports car silhouette
      const body = new THREE.Mesh(rBox(1.92, 0.66, 3.65, 0.3), primMat);
      body.position.y = 0.66;
      body.castShadow = true;
      const hood = new THREE.Mesh(rBox(1.54, 0.24, 1.35, 0.12), secMat);
      hood.position.set(0, 0.9, 0.95);
      hood.rotation.x = 0.08;
      // Plump rounded bubble cabin
      const cabin = new THREE.Mesh(new THREE.SphereGeometry(0.84, 18, 14), glassMat);
      cabin.scale.set(0.96, 0.66, 1.26);
      cabin.position.set(0, 1.06, -0.14);
      cabin.castShadow = true;
      const roof = new THREE.Mesh(rBox(1.32, 0.2, 1.28, 0.1), primMat);
      roof.position.set(0, 1.36, -0.16);
      bodyGroup.add(body, hood, cabin, roof);
      addCuteFace(bodyGroup, secMat, 1.82, 0.7, 0.56, 1.05);
      addFenderArches(bodyGroup, primMat, trackHalfX, wheelBaseZ, wheelRadius * 0.78, wheelRadius);
      break;
    }
  }

  // Cute round rosy taillights, crisp reverse lights, amber turn signals & rounded dual exhausts
  const blMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  const revMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    emissive: '#ffffff',
    emissiveIntensity: 0.0,
    roughness: 0.2,
  });
  const sigLeftMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.0,
    roughness: 0.25,
  });
  const sigRightMat = sigLeftMat.clone();
  const hlMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fef08a',
    emissiveIntensity: 0.35,
    roughness: 0.15,
  });

  const brakeLights: THREE.Mesh[] = [];
  const reverseLights: THREE.Mesh[] = [];
  const leftSignals: THREE.Mesh[] = [];
  const rightSignals: THREE.Mesh[] = [];
  const headlights: THREE.Mesh[] = [];
  const nitroFlames: THREE.Mesh[] = [];

  // Integrated glowing headlights + front corner turn signals
  const hlZ = Math.max(0.85, (def.length / VEHICLE_SCALE) * 0.44);
  for (const sx of [-0.56, 0.56]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), hlMat);
    hl.scale.set(1, 1, 0.5);
    hl.position.set(sx, 0.7, hlZ);
    headlights.push(hl);
    bodyGroup.add(hl);

    const fSig = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.12, 0.12),
      sx < 0 ? sigRightMat : sigLeftMat
    );
    fSig.position.set(sx * 1.42, 0.68, hlZ - 0.12);
    if (sx < 0) rightSignals.push(fSig);
    else leftSignals.push(fSig);
    bodyGroup.add(fSig);
  }

  for (const sx of [-0.56, 0.56]) {
    const blBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.1, 14), secMat);
    blBezel.rotation.x = Math.PI / 2;
    blBezel.position.set(sx, 0.68, zBack - 0.12);
    const bl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), blMat.clone());
    bl.scale.set(1, 1, 0.5);
    bl.position.set(sx, 0.68, zBack - 0.16);
    brakeLights.push(bl);
    bodyGroup.add(blBezel, bl);

    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.08), revMat);
    rev.position.set(sx * 0.64, 0.68, zBack - 0.14);
    reverseLights.push(rev);
    bodyGroup.add(rev);

    const rSig = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.12, 0.09),
      sx < 0 ? sigRightMat : sigLeftMat
    );
    rSig.position.set(sx * 1.38, 0.68, zBack - 0.12);
    if (sx < 0) rightSignals.push(rSig);
    else leftSignals.push(rSig);
    bodyGroup.add(rSig);

    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 0.36, 12),
      cuteMat('#cbd5e1', 0.25, 0.6)
    );
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx * 0.68, 0.42, zBack - 0.18);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.95, 12),
      new THREE.MeshBasicMaterial({ color: custom.nitroColor, transparent: true, opacity: 0.92 })
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(sx * 0.68, 0.42, zBack - 0.74);
    flame.visible = false;
    nitroFlames.push(flame);
    bodyGroup.add(flame);
  }

  // Crisp racing number decal
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74, 0.74),
    new THREE.MeshBasicMaterial({
      map: getNumberDecalTexture(custom.racingNumber),
      transparent: true,
    })
  );
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(0, yRoof + 0.15, 0.2);
  bodyGroup.add(decal);

  addSpoiler(bodyGroup, custom.spoilerStyle, secMat, zBack, yRoof - 0.24);
  const hatSpinner = addHat(bodyGroup, custom.hatStyle, yRoof + 0.08);
  if (hatSpinner) propeller = hatSpinner;

  // 4 Chubby Oversized Wheels with individual vertical suspension mounts
  const wheels: THREE.Group[] = [];
  const wheelMounts: THREE.Group[] = [];
  const wheelRestY: number[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const wheelPositions: Array<[number, number, boolean]> = [
    [-trackHalfX, wheelBaseZ, true],
    [trackHalfX, wheelBaseZ, true],
    [-trackHalfX, -wheelBaseZ, false],
    [trackHalfX, -wheelBaseZ, false],
  ];

  for (const [wx, wz, isFront] of wheelPositions) {
    const restY = wheelRadius * 0.76;
    const pivot = new THREE.Group();
    pivot.position.set(wx, restY, wz);
    const wheelMesh = makeWheel(wheelRadius, custom.wheelStyle, custom.primaryColor);
    pivot.add(wheelMesh);
    chassisGroup.add(pivot);
    wheels.push(wheelMesh);
    wheelMounts.push(pivot);
    wheelRestY.push(restY);
    if (isFront) frontSteerPivots.push(pivot);
  }

  // Bubble shield overlay (for shield power-up)
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.35, 20, 16),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.26,
    })
  );
  shieldMesh.position.y = 0.9;
  shieldMesh.visible = false;
  chassisGroup.add(shieldMesh);

  // Rear flagpole mount anchor (scaled inversely back to world-size cloth simulation)
  const flagAnchor = new THREE.Group();
  const rawOffset = def.flagMountOffset;
  flagAnchor.position.set(
    rawOffset.x / VEHICLE_SCALE,
    rawOffset.y / VEHICLE_SCALE,
    rawOffset.z / VEHICLE_SCALE
  );
  flagAnchor.scale.setScalar(1 / VEHICLE_SCALE);
  bodyGroup.add(flagAnchor);

  const flagInstance = attachOrUpdateVehicleFlag(
    flagAnchor,
    null,
    custom.modelId,
    custom.flag,
    true
  );

  // Personalized 3D Rear License Plate mounted firmly onto bodyGroup
  const plateAnchor = new THREE.Group();
  const pOff = def.plateMountOffset ?? { x: 0, y: 0.38, z: -1.3 };
  plateAnchor.position.set(
    pOff.x / VEHICLE_SCALE,
    pOff.y / VEHICLE_SCALE,
    Math.min(zBack - 0.22, pOff.z / VEHICLE_SCALE)
  );
  const plateMesh = createRearLicensePlateMesh(custom.licensePlate || 'Driver');
  plateAnchor.add(plateMesh);
  bodyGroup.add(plateAnchor);

  // Lightweight local-only headlight beam cone (subtle ground glow without multi-vehicle light cost)
  const headlightBeam = new THREE.Mesh(
    new THREE.ConeGeometry(2.4, 8.5, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#fef9c3',
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  headlightBeam.rotation.x = -Math.PI / 2 + 0.08;
  headlightBeam.position.set(0, 0.58, hlZ + 4.2);
  headlightBeam.visible = false;
  bodyGroup.add(headlightBeam);

  return {
    root,
    bodyGroup,
    flagAnchor,
    flagInstance,
    plateAnchor,
    plateMesh,
    wheels,
    wheelMounts,
    wheelRestY,
    frontSteerPivots,
    propeller,
    sirenLight,
    shieldMesh,
    nitroFlames,
    brakeLights,
    headlights,
    reverseLights,
    leftSignals,
    rightSignals,
    headlightBeam,
  };
}

export function syncVehiclePlateAndLights(
  rig: VehicleRig,
  username: string,
  lightFlags: number,
  timeSec: number,
  isLocal: boolean,
  dynamicLightingEnabled = true
): void {
  updateRearLicensePlateMesh(rig.plateMesh, username);

  const headsOn = (lightFlags & LIGHT_HEADLIGHTS) !== 0;
  const brakeOn = (lightFlags & LIGHT_BRAKE) !== 0;
  const revOn = (lightFlags & LIGHT_REVERSE) !== 0;
  const hazOn = (lightFlags & LIGHT_HAZARD) !== 0;
  const blinkPulse = Math.floor(timeSec * 2.4) % 2 === 0;
  const leftOn = ((lightFlags & LIGHT_LEFT) !== 0 || hazOn) && blinkPulse;
  const rightOn = ((lightFlags & LIGHT_RIGHT) !== 0 || hazOn) && blinkPulse;

  for (const h of rig.headlights) {
    const m = h.material as THREE.MeshStandardMaterial;
    m.emissiveIntensity = headsOn ? 1.85 : 0.25;
  }
  if (rig.headlightBeam) {
    rig.headlightBeam.visible = headsOn && isLocal && dynamicLightingEnabled;
  }
  if (rig.headlightSpot) {
    rig.headlightSpot.intensity = headsOn && isLocal && dynamicLightingEnabled ? 3.2 : 0;
  }
  for (const b of rig.brakeLights) {
    const m = b.material as THREE.MeshStandardMaterial;
    if (m.emissive) {
      m.emissiveIntensity = brakeOn ? 2.2 : headsOn ? 0.55 : 0.12;
    }
  }
  for (const r of rig.reverseLights) {
    const m = r.material as THREE.MeshStandardMaterial;
    m.emissiveIntensity = revOn ? 2.0 : 0.0;
  }
  for (const s of rig.leftSignals) {
    const m = s.material as THREE.MeshStandardMaterial;
    m.emissiveIntensity = leftOn ? 2.2 : 0.0;
  }
  for (const s of rig.rightSignals) {
    const m = s.material as THREE.MeshStandardMaterial;
    m.emissiveIntensity = rightOn ? 2.2 : 0.0;
  }
}
