import * as THREE from 'three';
import { VEHICLE_CATALOG, VEHICLE_SCALE, VehicleCustomization, WheelStyle } from '@rouzrun/shared';
import { getNumberDecalTexture } from './Textures.js';

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Group[];
  frontSteerPivots: THREE.Group[];
  propeller?: THREE.Object3D;
  sirenLight?: THREE.Object3D;
  shieldMesh: THREE.Mesh;
  nitroFlames: THREE.Mesh[];
  brakeLights: THREE.Mesh[];
}

function toonMat(color: string | number, metalness = 0.08, roughness = 0.42): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
  });
}

function makeWheel(radius: number, style: WheelStyle, primaryColor: string): THREE.Group {
  const g = new THREE.Group();
  const width = style === 'offroad' ? radius * 0.85 : radius * 0.68;

  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, width, 18),
    toonMat('#1e293b', 0.05, 0.8)
  );
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  g.add(tire);

  const rimColor =
    style === 'neon' ? '#00e5ff' : style === 'retro' ? '#fef08a' : style === 'sport' ? primaryColor : '#e2e8f0';
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.04, 12),
    toonMat(rimColor, 0.3, 0.3)
  );
  rim.rotation.z = Math.PI / 2;
  g.add(rim);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.08, 10),
    toonMat('#334155', 0.4, 0.3)
  );
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  return g;
}

function addSpoiler(body: THREE.Group, style: VehicleCustomization['spoilerStyle'], secMat: THREE.Material, zBack: number, yTop: number): void {
  if (style === 'none') return;
  if (style === 'wing' || style === 'double') {
    const pylonL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.25), secMat);
    pylonL.position.set(-0.55, yTop + 0.15, zBack);
    const pylonR = pylonL.clone();
    pylonR.position.x = 0.55;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 0.42), secMat);
    blade.position.set(0, yTop + 0.36, zBack - 0.05);
    blade.rotation.x = 0.14;
    blade.castShadow = true;
    body.add(pylonL, pylonR, blade);
    if (style === 'double') {
      const blade2 = blade.clone();
      blade2.position.y += 0.22;
      blade2.scale.set(0.85, 1, 0.8);
      body.add(blade2);
    }
  } else if (style === 'ducktail') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 0.28), secMat);
    lip.position.set(0, yTop + 0.1, zBack + 0.05);
    lip.rotation.x = -0.45;
    body.add(lip);
  } else if (style === 'rocket') {
    for (const sx of [-0.42, 0.42]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.85, 12), secMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(sx, yTop + 0.22, zBack);
      body.add(pod);
    }
  }
}

function addHat(body: THREE.Group, hat: VehicleCustomization['hatStyle'], yRoof: number): THREE.Object3D | undefined {
  if (hat === 'none') return undefined;
  if (hat === 'crown') {
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.26, 0.28, 6),
      toonMat('#ffd600', 0.45, 0.25)
    );
    crown.position.set(0, yRoof + 0.16, 0);
    body.add(crown);
  } else if (hat === 'party') {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.65, 14),
      toonMat('#ff4081', 0.1, 0.4)
    );
    cone.position.set(0, yRoof + 0.32, 0);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), toonMat('#ffea00'));
    pom.position.set(0, yRoof + 0.66, 0);
    body.add(cone, pom);
  } else if (hat === 'propeller') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toonMat('#2979ff'));
    cap.position.set(0, yRoof, 0);
    const spinner = new THREE.Group();
    spinner.position.set(0, yRoof + 0.32, 0);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.14), toonMat('#ffea00'));
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.9), toonMat('#ff5252'));
    spinner.add(blade1, blade2);
    body.add(cap, spinner);
    return spinner;
  } else if (hat === 'horns') {
    for (const sx of [-0.32, 0.32]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 10), toonMat('#ff1744'));
      horn.position.set(sx, yRoof + 0.18, 0.1);
      horn.rotation.z = sx > 0 ? -0.35 : 0.35;
      body.add(horn);
    }
  } else if (hat === 'halo') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.06, 10, 20), new THREE.MeshBasicMaterial({ color: '#fff176' }));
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

  const primMat = toonMat(custom.primaryColor);
  const secMat = toonMat(custom.secondaryColor);
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#bae6fd',
    metalness: 0.25,
    roughness: 0.12,
  });
  const darkMat = toonMat('#1e293b', 0.2, 0.6);

  let yRoof = 1.25;
  let zBack = -1.6;
  let wheelBaseZ = 1.15;
  let trackHalfX = 0.96;
  let wheelRadius = def.wheelRadius / VEHICLE_SCALE;
  let sirenLight: THREE.Object3D | undefined;
  let propeller: THREE.Object3D | undefined;

  switch (custom.modelId) {
    case 'monster_truck': {
      wheelRadius = 0.72;
      trackHalfX = 1.12;
      wheelBaseZ = 1.28;
      yRoof = 1.85;
      zBack = -1.7;
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.65, 3.5), primMat);
      chassis.position.y = 0.95;
      chassis.castShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.65, 1.65), primMat);
      cab.position.set(0, 1.5, 0.15);
      cab.castShadow = true;
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.4, 1.35), glassMat);
      win.position.set(0, 1.52, 0.2);
      const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.26, 0.3), secMat);
      bumper.position.set(0, 0.78, 1.8);
      bodyGroup.add(chassis, cab, win, bumper);
      break;
    }

    case 'go_kart': {
      wheelRadius = 0.38;
      trackHalfX = 0.92;
      wheelBaseZ = 1.05;
      yRoof = 0.92;
      zBack = -1.35;
      const tray = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.24, 2.7), primMat);
      tray.position.y = 0.42;
      tray.castShadow = true;
      const nose = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.32, 0.9), secMat);
      nose.position.set(0, 0.52, 1.15);
      nose.rotation.x = 0.15;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.5), darkMat);
      seat.position.set(0, 0.72, -0.35);
      const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.45, 12), secMat);
      engine.position.set(0.32, 0.72, -0.95);
      bodyGroup.add(tray, nose, seat, engine);
      break;
    }

    case 'banana': {
      wheelRadius = 0.46;
      trackHalfX = 0.92;
      wheelBaseZ = 1.15;
      yRoof = 1.25;
      zBack = -1.6;
      const hull = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.58, 2.5, 8, 16),
        toonMat(custom.primaryColor === '#ffffff' ? '#fdd835' : custom.primaryColor)
      );
      hull.rotation.x = Math.PI / 2;
      hull.position.set(0, 0.78, 0);
      hull.castShadow = true;
      const tipF = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.85, 12), secMat);
      tipF.rotation.x = Math.PI / 2.6;
      tipF.position.set(0, 1.05, 1.75);
      const tipB = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.85, 12), secMat);
      tipB.rotation.x = -Math.PI / 2.6;
      tipB.position.set(0, 1.05, -1.75);
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 14), glassMat);
      seat.position.set(0, 1.08, -0.1);
      bodyGroup.add(hull, tipF, tipB, seat);
      break;
    }

    case 'shopping_cart': {
      wheelRadius = 0.42;
      trackHalfX = 0.94;
      wheelBaseZ = 1.05;
      yRoof = 1.55;
      zBack = -1.35;
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 2.7), secMat);
      base.position.y = 0.48;
      const basket = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.85, 2.1), primMat);
      basket.position.set(0, 1.05, 0.25);
      basket.castShadow = true;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 10), secMat);
      handle.rotation.z = Math.PI / 2;
      handle.position.set(0, 1.55, -1.15);
      bodyGroup.add(base, basket, handle);
      break;
    }

    case 'minibus': {
      wheelRadius = 0.48;
      trackHalfX = 0.98;
      wheelBaseZ = 1.25;
      yRoof = 1.78;
      zBack = -1.8;
      const busLower = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.72, 3.8), primMat);
      busLower.position.y = 0.8;
      busLower.castShadow = true;
      const busUpper = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.65, 3.65), secMat);
      busUpper.position.y = 1.45;
      busUpper.castShadow = true;
      const windows = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.42, 3.3), glassMat);
      windows.position.y = 1.42;
      bodyGroup.add(busLower, busUpper, windows);
      break;
    }

    case 'police': {
      yRoof = 1.42;
      zBack = -1.75;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.62, 3.7), primMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const doors = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.56, 1.6), secMat);
      doors.position.y = 0.68;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.52, 1.85), secMat);
      cabin.position.set(0, 1.18, -0.15);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.36, 1.6), glassMat);
      glass.position.set(0, 1.18, -0.15);
      const barGroup = new THREE.Group();
      barGroup.position.set(0, 1.52, -0.1);
      const redBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.28), new THREE.MeshBasicMaterial({ color: '#ff1744' }));
      redBar.position.x = -0.24;
      const blueBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.28), new THREE.MeshBasicMaterial({ color: '#2979ff' }));
      blueBar.position.x = 0.24;
      barGroup.add(redBar, blueBar);
      sirenLight = barGroup;
      bodyGroup.add(body, doors, cabin, glass, barGroup);
      break;
    }

    case 'toy_car': {
      yRoof = 1.38;
      zBack = -1.5;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 3.2), primMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.76, 14, 10), glassMat);
      dome.scale.set(1, 0.72, 1.25);
      dome.position.set(0, 1.04, -0.05);
      const key = new THREE.Group();
      key.position.set(0, 1.0, -1.75);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 8), secMat);
      stem.rotation.x = Math.PI / 2;
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 16), secMat);
      loop.position.z = -0.3;
      key.add(stem, loop);
      propeller = key;
      bodyGroup.add(body, dome, key);
      break;
    }

    case 'retro_racer': {
      yRoof = 1.12;
      zBack = -1.75;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.62, 2.4, 8, 14), primMat);
      body.rotation.x = Math.PI / 2;
      body.scale.set(1.25, 1, 0.75);
      body.position.y = 0.65;
      body.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.15, 3.4), secMat);
      stripe.position.set(0, 0.96, 0);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.34, 0.5), glassMat);
      screen.position.set(0, 1.06, 0.35);
      screen.rotation.x = -0.45;
      bodyGroup.add(body, stripe, screen);
      break;
    }

    case 'futuristic': {
      yRoof = 1.12;
      zBack = -1.75;
      const wedge = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.46, 3.85), primMat);
      wedge.position.y = 0.58;
      wedge.castShadow = true;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.42, 2.05), glassMat);
      canopy.position.set(0, 0.95, 0.05);
      const neonStrip = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 3.9), new THREE.MeshBasicMaterial({ color: custom.secondaryColor }));
      neonStrip.position.y = 0.58;
      bodyGroup.add(wedge, canopy, neonStrip);
      break;
    }

    case 'buggy': {
      yRoof = 1.38;
      zBack = -1.55;
      const tub = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.48, 3.2), primMat);
      tub.position.y = 0.62;
      tub.castShadow = true;
      const cage = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.08, 8, 14, Math.PI), secMat);
      cage.position.set(0, 0.84, 0);
      const cage2 = cage.clone();
      cage2.rotation.y = Math.PI / 2;
      bodyGroup.add(tub, cage, cage2);
      break;
    }

    case 'pickup': {
      yRoof = 1.5;
      zBack = -1.75;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.68, 3.8), primMat);
      body.position.y = 0.72;
      body.castShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.58, 1.45), primMat);
      cab.position.set(0, 1.24, 0.4);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.38, 1.2), glassMat);
      glass.position.set(0, 1.24, 0.45);
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.25, 1.3), secMat);
      bed.position.set(0, 0.98, -1.05);
      bodyGroup.add(body, cab, glass, bed);
      break;
    }

    case 'sports':
    default: {
      yRoof = 1.24;
      zBack = -1.72;
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.56, 3.7), primMat);
      body.position.y = 0.62;
      body.castShadow = true;
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.25, 1.3), secMat);
      hood.position.set(0, 0.82, 0.95);
      hood.rotation.x = 0.1;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.48, 1.7), glassMat);
      cabin.position.set(0, 1.05, -0.15);
      cabin.castShadow = true;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.14, 1.2), primMat);
      roof.position.set(0, 1.28, -0.2);
      bodyGroup.add(body, hood, cabin, roof);
      break;
    }
  }

  // Headlights + Brake lights + Racing number decal + Exhausts
  const hlMat = new THREE.MeshBasicMaterial({ color: '#fef9c3' });
  const blMat = new THREE.MeshBasicMaterial({ color: '#ff1744' });
  const brakeLights: THREE.Mesh[] = [];
  const nitroFlames: THREE.Mesh[] = [];

  for (const sx of [-0.58, 0.58]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.1), hlMat);
    hl.position.set(sx, 0.66, 1.82);
    bodyGroup.add(hl);

    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.1), blMat.clone());
    bl.position.set(sx, 0.68, zBack - 0.12);
    brakeLights.push(bl);
    bodyGroup.add(bl);

    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.35, 10), darkMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx * 0.7, 0.42, zBack - 0.18);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.9, 10),
      new THREE.MeshBasicMaterial({ color: custom.nitroColor, transparent: true, opacity: 0.9 })
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(sx * 0.7, 0.42, zBack - 0.72);
    flame.visible = false;
    nitroFlames.push(flame);
    bodyGroup.add(flame);
  }

  // Racing number decal on hood/roof
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(0.75, 0.75),
    new THREE.MeshBasicMaterial({
      map: getNumberDecalTexture(custom.racingNumber),
      transparent: true,
    })
  );
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(0, yRoof + 0.07, 0.25);
  bodyGroup.add(decal);

  addSpoiler(bodyGroup, custom.spoilerStyle, secMat, zBack, yRoof - 0.25);
  const hatSpinner = addHat(bodyGroup, custom.hatStyle, yRoof + 0.04);
  if (hatSpinner) propeller = hatSpinner;

  // 4 Oversized Wheels
  const wheels: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const wheelPositions: Array<[number, number, boolean]> = [
    [-trackHalfX, wheelBaseZ, true],
    [trackHalfX, wheelBaseZ, true],
    [-trackHalfX, -wheelBaseZ, false],
    [trackHalfX, -wheelBaseZ, false],
  ];

  for (const [wx, wz, isFront] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wheelRadius * 0.76, wz);
    const wheelMesh = makeWheel(wheelRadius, custom.wheelStyle, custom.primaryColor);
    pivot.add(wheelMesh);
    chassisGroup.add(pivot);
    wheels.push(wheelMesh);
    if (isFront) frontSteerPivots.push(pivot);
  }

  // Bubble shield overlay (for shield power-up)
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.35, 18, 14),
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.28,
      wireframe: false,
    })
  );
  shieldMesh.position.y = 0.9;
  shieldMesh.visible = false;
  chassisGroup.add(shieldMesh);

  return {
    root,
    bodyGroup,
    wheels,
    frontSteerPivots,
    propeller,
    sirenLight,
    shieldMesh,
    nitroFlames,
    brakeLights,
  };
}
