import * as THREE from 'three';
import { TRAP_REGISTRY, TrapDynamicState, TrapId } from '@rouzrun/shared';
import { getChevronTexture, getHazardStripeTexture } from './Textures.js';

export interface TrapVisualRig {
  root: THREE.Group;
  movingPart?: THREE.Object3D;
  secondaryPart?: THREE.Object3D;
  projectileMesh?: THREE.Object3D;
  warningMat?: THREE.MeshBasicMaterial;
  dangerRing: THREE.Mesh;
  ownerRing: THREE.Mesh;
  trajectoryLine?: THREE.Line;
}

const tMatCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string | number, roughness = 0.45, metalness = 0.1, emissive?: string, emissiveIntensity = 0): THREE.MeshStandardMaterial {
  const key = `${color}_${roughness}_${metalness}_${emissive ?? ''}_${emissiveIntensity}`;
  let m = tMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
      emissiveIntensity,
    });
    tMatCache.set(key, m);
  }
  return m;
}

export function createTrapVisual(
  trapId: TrapId,
  ownerColor = '#ffca28',
  options?: { isGhost?: boolean; showGuides?: boolean }
): TrapVisualRig {
  const def = TRAP_REGISTRY[trapId];
  const root = new THREE.Group();
  let movingPart: THREE.Object3D | undefined;
  let secondaryPart: THREE.Object3D | undefined;
  let projectileMesh: THREE.Object3D | undefined;
  let warningMat: THREE.MeshBasicMaterial | undefined;
  let trajectoryLine: THREE.Line | undefined;

  const baseMat = mat('#334155', 0.6, 0.2);
  const hazardMat = new THREE.MeshStandardMaterial({
    map: getHazardStripeTexture(),
    roughness: 0.5,
  });

  switch (trapId) {
    case 'rotating_hammer': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 2.2, 12), baseMat);
      post.position.y = 1.1;
      post.castShadow = true;
      const armPivot = new THREE.Group();
      armPivot.position.y = 1.65;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3.2, 10), mat('#cbd5e1', 0.3, 0.5));
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = 1.6;
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.8, 14), mat('#ff3d00'));
      head.rotation.z = Math.PI / 2;
      head.position.z = 3.2;
      head.castShadow = true;
      armPivot.add(shaft, head);
      movingPart = armPivot;
      root.add(post, armPivot);
      break;
    }

    case 'spinning_blade': {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.16, 0.72), hazardMat);
      rail.position.y = 0.08;
      const motorL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.5, 0.9), baseMat);
      motorL.position.set(-3.1, 0.28, 0);
      const motorR = motorL.clone();
      motorR.position.x = 3.1;
      const bladeGroup = new THREE.Group();
      bladeGroup.position.y = 0.9;
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.18, 1.18, 0.14, 20),
        mat('#f1f5f9', 0.18, 0.78)
      );
      disc.rotation.x = Math.PI / 2;
      const innerDanger = new THREE.Mesh(
        new THREE.TorusGeometry(0.65, 0.09, 8, 18),
        mat('#ef4444', 0.25, 0.2, '#ef4444', 0.45)
      );
      const center = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.3, 12), mat('#ff3d00'));
      center.rotation.x = Math.PI / 2;
      bladeGroup.add(disc, innerDanger, center);
      for (let i = 0; i < 12; i++) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 4), mat('#ff5722', 0.3, 0.4));
        const a = (i / 12) * Math.PI * 2;
        tooth.position.set(Math.cos(a) * 1.24, Math.sin(a) * 1.24, 0);
        tooth.rotation.z = a - Math.PI / 2;
        bladeGroup.add(tooth);
      }
      movingPart = bladeGroup;
      root.add(rail, motorL, motorR, bladeGroup);
      break;
    }

    case 'wrecking_ball': {
      const pillarL = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.32, 6.2, 10), hazardMat);
      pillarL.position.set(-4.0, 3.1, 0);
      const pillarR = pillarL.clone();
      pillarR.position.x = 4.0;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.45, 0.45), hazardMat);
      beam.position.set(0, 6.2, 0);
      const pendulum = new THREE.Group();
      pendulum.position.set(0, 6.2, 0);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4.4, 8), mat('#94a3b8', 0.4, 0.6));
      chain.position.y = -2.2;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1.25, 16, 14), mat('#ffb300', 0.3, 0.4));
      ball.position.y = -4.6;
      ball.castShadow = true;
      pendulum.add(chain, ball);
      movingPart = pendulum;
      root.add(pillarL, pillarR, beam, pendulum);
      break;
    }

    case 'hydraulic_crusher': {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.2, 4.6), hazardMat);
      pad.position.y = 0.1;
      for (const [px, pz] of [[-2.1, -2.1], [2.1, -2.1], [-2.1, 2.1], [2.1, 2.1]]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 4.8, 8), baseMat);
        col.position.set(px, 2.4, pz);
        root.add(col);
      }
      const head = new THREE.Group();
      head.position.y = 3.8;
      const block = new THREE.Mesh(new THREE.BoxGeometry(4.1, 1.1, 4.1), mat('#ab47bc'));
      block.castShadow = true;
      const face = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.25, 3.9), hazardMat);
      face.position.y = -0.55;
      head.add(block, face);
      movingPart = head;
      root.add(pad, head);
      break;
    }

    case 'laser_barrier': {
      const emitter = new THREE.Group();
      emitter.position.y = 0.2;
      const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2.4, 10), baseMat);
      pL.position.set(-1.6, 1.2, 0);
      const pR = pL.clone();
      pR.position.x = 1.6;
      warningMat = new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.9 });
      const beam1 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.2, 10), warningMat);
      beam1.rotation.z = Math.PI / 2;
      beam1.position.y = 0.9;
      const beam2 = beam1.clone();
      beam2.position.y = 1.7;
      emitter.add(pL, pR, beam1, beam2);
      movingPart = emitter;
      root.add(emitter);
      break;
    }

    case 'wind_fan': {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 1.2), baseMat);
      stand.position.y = 0.15;
      const shroud = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.22, 12, 22), mat('#0288d1'));
      shroud.position.y = 1.55;
      const blades = new THREE.Group();
      blades.position.y = 1.55;
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.15, 0.08), mat('#e0f7fa'));
        b.rotation.z = (i * Math.PI) / 2;
        blades.add(b);
      }
      // Forward wind cone airflow streams matching directional cone (z+)
      const windRibbons = new THREE.Group();
      for (const sx of [-0.9, 0, 0.9]) {
        const streak = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.12, 6.0),
          new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.42 })
        );
        streak.position.set(sx, 1.25 + Math.abs(sx) * 0.25, 3.8);
        windRibbons.add(streak);
      }
      movingPart = blades;
      secondaryPart = windRibbons;
      root.add(stand, shroud, blades, windRibbons);
      break;
    }

    case 'spring_launcher': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.1, 0.25, 18), baseMat);
      base.position.y = 0.12;
      const padGroup = new THREE.Group();
      padGroup.position.y = 0.45;
      const spring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.18, 8, 16), mat('#cbd5e1', 0.3, 0.6));
      spring.rotation.x = Math.PI / 2;
      spring.position.y = -0.15;
      const topPad = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.28, 18), mat('#ffca28'));
      topPad.position.y = 0.18;
      padGroup.add(spring, topPad);
      movingPart = padGroup;
      root.add(base, padGroup);
      break;
    }

    case 'collapsing_platform': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.2, 5.2), hazardMat);
      frame.position.y = 0.06;
      const magmaPit = new THREE.Mesh(
        new THREE.BoxGeometry(4.7, 0.08, 4.7),
        mat('#dc2626', 0.2, 0.1, '#ff5722', 0.85)
      );
      magmaPit.position.y = 0.05;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.26, 4.8), mat('#ffa726'));
      deck.position.y = 0.22;
      movingPart = deck;
      root.add(frame, magmaPit, deck);
      break;
    }

    case 'oil_spill': {
      const puddle = new THREE.Mesh(
        new THREE.CircleGeometry(3.1, 22),
        new THREE.MeshStandardMaterial({ color: '#1e1b4b', roughness: 0.08, metalness: 0.6 })
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.y = 0.08;
      const rim = new THREE.Mesh(
        new THREE.RingGeometry(2.4, 3.15, 22),
        new THREE.MeshBasicMaterial({ color: '#6366f1', transparent: true, opacity: 0.45 })
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.y = 0.09;
      root.add(puddle, rim);
      break;
    }

    case 'ice_generator': {
      const ice = new THREE.Mesh(
        new THREE.BoxGeometry(6.0, 0.14, 6.4),
        new THREE.MeshStandardMaterial({ color: '#80deea', roughness: 0.05, metalness: 0.25, transparent: true, opacity: 0.85 })
      );
      ice.position.y = 0.09;
      const emitter = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 6), mat('#00bcd4'));
      emitter.position.set(-2.6, 0.7, 0);
      root.add(ice, emitter);
      break;
    }

    case 'rolling_boulder': {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.35, 10, 18, Math.PI), mat('#8d6e63'));
      arch.position.y = 0.2;
      const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45, 1), mat('#795548', 0.8, 0.05));
      boulder.position.y = 1.5;
      boulder.castShadow = true;
      projectileMesh = boulder;
      root.add(arch, boulder);
      break;
    }

    case 'boxing_glove': {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.5, 1.8), baseMat);
      box.position.y = 0.75;
      const armGroup = new THREE.Group();
      armGroup.position.set(0, 1.1, 0);
      const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 10), mat('#e2e8f0'));
      spring.rotation.x = Math.PI / 2;
      spring.position.z = 0.7;
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 12), mat('#e53935'));
      glove.scale.set(1, 0.95, 1.25);
      glove.position.z = 1.5;
      glove.castShadow = true;
      armGroup.add(spring, glove);
      movingPart = armGroup;
      root.add(box, armGroup);
      break;
    }

    case 'magnetic_pull': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 16), baseMat);
      base.position.y = 0.15;
      const magnet = new THREE.Group();
      magnet.position.y = 1.6;
      const uShape = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.32, 10, 18, Math.PI), mat('#ec407a'));
      uShape.rotation.z = Math.PI;
      const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.5, 0.65), mat('#e2e8f0'));
      tipL.position.set(-1.0, 0.2, 0);
      const tipR = tipL.clone();
      tipR.position.x = 1.0;
      magnet.add(uShape, tipL, tipR);
      movingPart = magnet;
      root.add(base, magnet);
      break;
    }

    case 'moving_wall': {
      const trackBar = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.16, 0.8), hazardMat);
      trackBar.position.y = 0.08;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 1.1), mat('#ffee58'));
      wall.position.y = 1.2;
      wall.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.45, 1.15), hazardMat);
      wall.add(stripe);
      movingPart = wall;
      root.add(trackBar, wall);
      break;
    }

    case 'rotating_road': {
      const disc = new THREE.Group();
      disc.position.y = 0.12;
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(3.6, 3.6, 0.2, 24),
        new THREE.MeshStandardMaterial({ color: '#26a69a', roughness: 0.4 })
      );
      const arrow = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.24, 0.8), mat('#fff59d'));
      const arrow2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.24, 5.8), mat('#fff59d'));
      disc.add(plate, arrow, arrow2);
      movingPart = disc;
      root.add(disc);
      break;
    }

    case 'reverse_conveyor': {
      const beltTex = getChevronTexture('#ef5350', '#fff59d');
      beltTex.repeat.set(1, 2);
      const belt = new THREE.Mesh(
        new THREE.BoxGeometry(5.0, 0.18, 6.6),
        new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.6 })
      );
      belt.position.y = 0.11;
      root.add(belt);
      break;
    }

    case 'anti_gravity': {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.9, 0.22, 10, 24),
        new THREE.MeshBasicMaterial({ color: '#b388ff' })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.2;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(2.9, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#7e57c2', transparent: true, opacity: 0.22 })
      );
      movingPart = dome;
      root.add(ring, dome);
      break;
    }

    case 'explosive_mine': {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.85, 14, 12), mat('#263238'));
      body.scale.set(1.2, 0.65, 1.2);
      body.position.y = 0.45;
      warningMat = new THREE.MeshBasicMaterial({ color: '#ff3d00' });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), warningMat);
      beacon.position.y = 0.98;
      for (let i = 0; i < 6; i++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.4, 8), mat('#ff5252'));
        const a = (i / 6) * Math.PI * 2;
        spike.position.set(Math.cos(a) * 0.9, 0.55, Math.sin(a) * 0.9);
        spike.rotation.z = -Math.cos(a) * 1.1;
        spike.rotation.x = Math.sin(a) * 1.1;
        root.add(spike);
      }
      movingPart = beacon;
      root.add(body, beacon);
      break;
    }

    case 'color_ball_cannon': {
      const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.1, 0.8, 12), baseMat);
      mount.position.y = 0.4;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 2.2, 14), mat('#29b6f6'));
      barrel.rotation.z = -Math.PI / 2.3;
      barrel.position.set(0.3, 1.15, 0);
      barrel.castShadow = true;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), mat('#ff4081'));
      ball.visible = false;
      projectileMesh = ball;
      root.add(mount, barrel, ball);
      break;
    }

    case 'teleport_portal': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.25, 1.2), baseMat);
      base.position.y = 0.12;
      const arch = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.26, 12, 24), mat('#e040fb', 0.2, 0.5));
      arch.position.y = 1.9;
      const vortex = new THREE.Mesh(
        new THREE.CircleGeometry(1.55, 22),
        new THREE.MeshBasicMaterial({ color: '#ea80fc', transparent: true, opacity: 0.55, side: THREE.DoubleSide })
      );
      vortex.position.y = 1.9;
      movingPart = vortex;
      root.add(base, arch, vortex);
      break;
    }

    // --- NEW TRAPS (#21 - #40) ---
    case 'pendulum_arm': {
      const frame = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.28, 10, 20, Math.PI), baseMat);
      frame.position.y = 0.3;
      const armPivot = new THREE.Group();
      armPivot.position.y = 3.2;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 2.3, 10), mat('#cbd5e1'));
      rod.position.y = -1.15;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.1), mat('#fb7185'));
      pad.position.y = -2.35;
      pad.castShadow = true;
      armPivot.add(rod, pad);
      movingPart = armPivot;
      root.add(frame, armPivot);
      break;
    }

    case 'seesaw_road': {
      const fulcrum = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 0.7, 3), hazardMat);
      fulcrum.rotation.z = Math.PI / 2;
      fulcrum.position.y = 0.35;
      const plank = new THREE.Group();
      plank.position.y = 0.65;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 6.4), mat('#f59e0b'));
      deck.receiveShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 6.42), mat('#fef3c7'));
      plank.add(deck, stripe);
      for (const sx of [-2.85, 2.85]) {
        const edgeSaw = new THREE.Mesh(
          new THREE.CylinderGeometry(0.95, 0.95, 0.14, 16),
          mat('#ef4444', 0.2, 0.4, '#ef4444', 0.35)
        );
        edgeSaw.rotation.z = Math.PI / 2;
        edgeSaw.position.set(sx, 0.72, 0);
        root.add(edgeSaw);
      }
      movingPart = plank;
      root.add(fulcrum, plank);
      break;
    }

    case 'punching_floor': {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.18, 3.6), hazardMat);
      plate.position.y = 0.09;
      const fist = new THREE.Group();
      fist.position.y = 0.12;
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.5, 12), mat('#94a3b8'));
      piston.position.y = -0.6;
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), mat('#ef4444'));
      glove.scale.set(1.1, 0.85, 1.1);
      glove.position.y = 0.35;
      glove.castShadow = true;
      fist.add(piston, glove);
      movingPart = fist;
      root.add(plate, fist);
      break;
    }

    case 'giant_bubble': {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 0.4, 14), mat('#38bdf8'));
      nozzle.position.y = 0.2;
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(1.7, 20, 16),
        new THREE.MeshStandardMaterial({
          color: '#7dd3fc',
          roughness: 0.08,
          metalness: 0.15,
          transparent: true,
          opacity: 0.55,
        })
      );
      bubble.position.y = 1.9;
      movingPart = bubble;
      root.add(nozzle, bubble);
      break;
    }

    case 'sticky_slime': {
      const blob = new THREE.Mesh(
        new THREE.CircleGeometry(3.2, 22),
        new THREE.MeshStandardMaterial({ color: '#84cc16', roughness: 0.25, metalness: 0.05 })
      );
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.08;
      const bubbles = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.35 + (i % 2) * 0.15, 10, 8), mat('#bef264'));
        b.position.set(Math.cos(i * 1.6) * 1.4, 0.15, Math.sin(i * 1.6) * 1.4);
        bubbles.add(b);
      }
      movingPart = bubbles;
      root.add(blob, bubbles);
      break;
    }

    case 'reverse_controls': {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(2.6, 2.8, 0.2, 24),
        new THREE.MeshStandardMaterial({ color: '#6d28d9', roughness: 0.35 })
      );
      pad.position.y = 0.1;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(2.1, 0.18, 10, 24),
        new THREE.MeshBasicMaterial({ color: '#e879f9' })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 1.25;
      const arrows = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 0.5), mat('#fde047'));
      arrows.position.y = 1.25;
      const pivot = new THREE.Group();
      pivot.add(halo, arrows);
      movingPart = pivot;
      root.add(pad, pivot);
      break;
    }

    case 'thunder_cloud': {
      const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.0, 0.25, 12), baseMat);
      emitter.position.y = 0.12;
      const cloud = new THREE.Group();
      cloud.position.y = 4.2;
      const cMat = mat('#64748b', 0.9, 0.02);
      for (const [cx, cy, cz, cr] of [
        [0, 0, 0, 1.15],
        [-0.95, -0.15, 0.1, 0.85],
        [0.95, -0.15, -0.1, 0.88],
      ]) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(cr, 12, 10), cMat);
        puff.position.set(cx, cy, cz);
        cloud.add(puff);
      }
      warningMat = new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.85 });
      const bolt = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.6, 5), warningMat);
      bolt.rotation.x = Math.PI;
      bolt.position.y = -2.0;
      cloud.add(bolt);
      movingPart = cloud;
      secondaryPart = bolt;
      root.add(emitter, cloud);
      break;
    }

    case 'water_cannon': {
      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.0, 0.8, 14), mat('#0284c7'));
      turret.position.y = 0.4;
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 2.0, 12), mat('#38bdf8'));
      barrel.rotation.z = Math.PI / 2.2;
      barrel.position.set(0.5, 1.05, 0);
      const jet = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.65, 5.2, 12),
        new THREE.MeshBasicMaterial({ color: '#bae6fd', transparent: true, opacity: 0.72 })
      );
      jet.rotation.z = Math.PI / 2;
      jet.position.set(3.2, 1.05, 0);
      movingPart = jet;
      root.add(turret, barrel, jet);
      break;
    }

    case 'giant_vacuum': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 1.9, 14), mat('#ec4899'));
      body.position.y = 0.95;
      const nozzle = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.6, 16, 1, true), mat('#f472b6', 0.35, 0.3));
      nozzle.rotation.z = -Math.PI / 2;
      nozzle.position.set(1.2, 1.15, 0);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.3, 0.12, 8, 22),
        new THREE.MeshBasicMaterial({ color: '#fbcfe8', transparent: true, opacity: 0.65 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.3;
      movingPart = ring;
      root.add(body, nozzle, ring);
      break;
    }

    case 'popup_pillars': {
      const base = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 2.4), hazardMat);
      base.position.y = 0.08;
      const pillars = new THREE.Group();
      for (let i = -1; i <= 1; i++) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 2.2, 12), mat('#f97316'));
        p.position.set(i * 1.9, 1.1, 0);
        p.castShadow = true;
        pillars.add(p);
      }
      movingPart = pillars;
      root.add(base, pillars);
      break;
    }

    case 'disappearing_tiles': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.16, 5.8), hazardMat);
      frame.position.y = 0.08;
      // Glowing laser grid underneath exposed pit
      for (let i = -2; i <= 2; i++) {
        const l1 = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 0.12), mat('#ef4444', 0.2, 0.1, '#ef4444', 0.9));
        l1.position.set(0, 0.06, i * 1.05);
        root.add(l1);
      }
      const tiles = new THREE.Group();
      for (let ix = -1; ix <= 1; ix += 2) {
        for (let iz = -1; iz <= 1; iz += 2) {
          const tile = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.24, 2.4), mat('#22d3ee'));
          tile.position.set(ix * 1.35, 0.22, iz * 1.35);
          tiles.add(tile);
        }
      }
      movingPart = tiles;
      root.add(frame, tiles);
      break;
    }

    case 'domino_chain': {
      const row = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const dom = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.1, 0.34), mat(i % 2 === 0 ? '#f8fafc' : '#334155'));
        dom.position.set(-1.5 + i * 1.0, 1.05, 0);
        dom.castShadow = true;
        row.add(dom);
      }
      movingPart = row;
      root.add(row);
      break;
    }

    case 'pinball_bumpers': {
      const group = new THREE.Group();
      for (const [bx, bz] of [
        [-1.85, 0],
        [0, 0.9],
        [1.85, 0],
      ] as Array<[number, number]>) {
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.92, 0.78, 1.05, 16),
          mat('#ef4444', 0.25, 0.3, '#ef4444', 0.45)
        );
        cap.position.set(bx, 0.52, bz);
        cap.castShadow = true;
        const arcRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.9, 0.14, 8, 18),
          mat('#a855f7', 0.2, 0.2, '#e879f9', 0.85)
        );
        arcRing.rotation.x = Math.PI / 2;
        arcRing.position.set(bx, 0.95, bz);
        const coilTip = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mat('#fef08a', 0.2, 0.1, '#facc15', 0.9));
        coilTip.position.set(bx, 1.25, bz);
        group.add(cap, arcRing, coilTip);
      }
      movingPart = group;
      root.add(group);
      break;
    }

    case 'rotating_turntable': {
      const disc = new THREE.Group();
      disc.position.y = 0.12;
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.6, 0.22, 24), mat('#8b5cf6'));
      const cross1 = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.26, 0.65), mat('#f472b6'));
      const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.26, 6.2), mat('#fde047'));
      disc.add(plate, cross1, cross2);
      movingPart = disc;
      root.add(disc);
      break;
    }

    case 'mini_tornado': {
      const funnel = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const r = 0.65 + i * 0.48;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.16, 8, 20),
          new THREE.MeshBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.78 })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.4 + i * 0.95;
        funnel.add(ring);
      }
      movingPart = funnel;
      root.add(funnel);
      break;
    }

    case 'bouncy_road_trap': {
      const matPad = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.32, 5.2), mat('#ec4899'));
      matPad.position.y = 0.16;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.2, 18), mat('#fef08a'));
      top.position.y = 0.36;
      movingPart = top;
      root.add(matPad, top);
      break;
    }

    case 'railroad_crossing': {
      const railBed = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.08, 2.4), mat('#334155'));
      railBed.position.y = 0.04;
      for (const rz of [-0.75, 0.75]) {
        const trackSteel = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.1, 0.16), mat('#cbd5e1', 0.25, 0.7));
        trackSteel.position.set(0, 0.1, rz);
        root.add(trackSteel);
      }
      const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 2.2, 10), baseMat);
      postL.position.set(-4.3, 1.1, 0);
      const postR = postL.clone();
      postR.position.x = 4.3;
      const barPivot = new THREE.Group();
      barPivot.position.set(-4.3, 1.65, 0);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.24, 0.24), hazardMat);
      bar.position.x = 4.3;
      barPivot.add(bar);
      warningMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 10), warningMat);
      light.position.set(-4.3, 2.35, 0);

      // Visible 3D Cartoon Express Locomotive (synced to projectilePos!)
      const train = new THREE.Group();
      const locoBody = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.7, 2.2), mat('#ef4444', 0.3, 0.2));
      locoBody.position.y = 0.95;
      locoBody.castShadow = true;
      const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 2.6, 14), mat('#1e293b', 0.35, 0.4));
      boiler.rotation.z = Math.PI / 2;
      boiler.position.set(1.1, 1.1, 0);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.1, 2.25), mat('#facc15', 0.3, 0.2));
      cab.position.set(-1.3, 1.25, 0);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.8, 10), mat('#1e293b'));
      stack.position.set(1.8, 2.15, 0);
      const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), mat('#fffbeb', 0.1, 0, '#fef08a', 0.9));
      headlight.position.set(2.45, 1.1, 0);
      train.add(locoBody, boiler, cab, stack, headlight);
      train.visible = false;
      projectileMesh = train;

      movingPart = barPivot;
      root.add(railBed, postL, postR, barPivot, light, train);
      break;
    }

    case 'foam_blaster': {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 1.4, 14), mat('#f43f5e'));
      tank.position.y = 0.7;
      const spout = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.2, 12), mat('#ffffff'));
      spout.position.y = 1.75;
      const cloud = new THREE.Mesh(
        new THREE.SphereGeometry(1.6, 14, 12),
        new THREE.MeshBasicMaterial({ color: '#fff1f2', transparent: true, opacity: 0.75 })
      );
      cloud.position.y = 1.9;
      movingPart = cloud;
      root.add(tank, spout, cloud);
      break;
    }

    case 'moving_drawbridge': {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.25, 0.6), baseMat);
      hinge.position.set(0, 0.12, -2.8);
      const leafPivot = new THREE.Group();
      leafPivot.position.set(0, 0.2, -2.6);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.28, 5.4), mat('#b45309'));
      bridge.position.z = 2.7;
      bridge.receiveShadow = true;
      leafPivot.add(bridge);
      for (let i = -2; i <= 2; i++) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 4), mat('#ef4444', 0.2, 0.4, '#ef4444', 0.35));
        tooth.position.set(i * 1.1, 0.55, 5.2);
        leafPivot.add(tooth);
      }
      movingPart = leafPivot;
      root.add(hinge, leafPivot);
      break;
    }

    case 'bowling_alley': {
      const rack = new THREE.Group();
      const pinPositions = [
        [0, -1.2],
        [-0.75, 0],
        [0.75, 0],
        [-1.4, 1.2],
        [0, 1.2],
        [1.4, 1.2],
      ];
      for (const [px, pz] of pinPositions) {
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 1.45, 10), mat('#f8fafc'));
        pin.position.set(px, 0.72, pz);
        pin.castShadow = true;
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 10), mat('#ef4444'));
        neck.position.set(px, 1.05, pz);
        rack.add(pin, neck);
      }
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), mat('#1e293b', 0.25, 0.4));
      ball.position.set(0, 0.95, 0);
      ball.visible = false;
      projectileMesh = ball;
      movingPart = rack;
      root.add(rack, ball);
      break;
    }
  }

  // Danger / Effect zone indicator ring (shapes + color distinguish deadly vs disruption traps)
  const isDeadly = def.lethality === 'deadly';
  const ringColor = isDeadly ? '#ef4444' : def.accentColor;
  const dangerRing = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(0.5, def.dangerRadius - (isDeadly ? 0.24 : 0.16)), def.dangerRadius, isDeadly ? 28 : 24),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: options?.showGuides ? (isDeadly ? 0.68 : 0.48) : isDeadly ? 0.24 : 0.12,
      side: THREE.DoubleSide,
    })
  );
  dangerRing.rotation.x = -Math.PI / 2;
  dangerRing.position.y = 0.06;
  root.add(dangerRing);

  if (isDeadly) {
    // Non-color danger signifier: 4 cardinal warning chevron spikes on the danger perimeter
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.2, 0.45, 4),
        mat('#ef4444', 0.25, 0.1, '#ef4444', 0.4)
      );
      spike.position.set(Math.cos(a) * (def.dangerRadius * 0.92), 0.24, Math.sin(a) * (def.dangerRadius * 0.92));
      root.add(spike);
    }
  }

  // Ownership ring
  const ownerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.22, 20),
    new THREE.MeshBasicMaterial({ color: ownerColor, side: THREE.DoubleSide })
  );
  ownerRing.rotation.x = -Math.PI / 2;
  ownerRing.position.y = 0.07;
  root.add(ownerRing);

  // Moving trajectory preview line for building mode
  if (options?.showGuides && def.isMovingObstacle) {
    const pts = [new THREE.Vector3(-4, 0.25, 0), new THREE.Vector3(4, 0.25, 0)];
    if (trapId === 'rolling_boulder') {
      pts[0].set(0, 0.5, 0);
      pts[1].set(0, 0.5, -18);
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    trajectoryLine = new THREE.Line(
      lineGeo,
      new THREE.LineDashedMaterial({ color: '#fde047', dashSize: 0.7, gapSize: 0.4 })
    );
    trajectoryLine.computeLineDistances();
    root.add(trajectoryLine);
  }

  if (options?.isGhost) {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = (obj as THREE.Mesh).material;
        if (m && !Array.isArray(m)) {
          const clone = m.clone();
          clone.transparent = true;
          clone.opacity = 0.55;
          (obj as THREE.Mesh).material = clone;
        }
      }
    });
  }

  return {
    root,
    movingPart,
    secondaryPart,
    projectileMesh,
    warningMat,
    dangerRing,
    ownerRing,
    trajectoryLine,
  };
}

export function setTrapGhostValidity(rig: TrapVisualRig, valid: boolean): void {
  const tint = new THREE.Color(valid ? '#22c55e' : '#ef4444');
  rig.root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      if (m && 'color' in m) {
        m.color.lerp(tint, 0.65);
      }
    }
  });
}

export function setEraserHighlight(root: THREE.Object3D, highlighted: boolean): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = (obj as THREE.Mesh).material;
      if (m && !Array.isArray(m) && 'emissive' in m) {
        const std = m as THREE.MeshStandardMaterial;
        if (highlighted) {
          if (std.userData.__origEmissive === undefined) {
            std.userData.__origEmissive = std.emissive.getHex();
            std.userData.__origEmissiveIntensity = std.emissiveIntensity;
          }
          std.emissive.set('#c084fc');
          std.emissiveIntensity = 0.85;
        } else if (std.userData.__origEmissive !== undefined) {
          std.emissive.setHex(std.userData.__origEmissive);
          std.emissiveIntensity = std.userData.__origEmissiveIntensity ?? 0;
        }
      }
    }
  });
}

export function updateTrapVisualAnimation(
  rig: TrapVisualRig,
  trapId: TrapId,
  dyn: TrapDynamicState | undefined,
  timeSec: number,
  worldPos: THREE.Vector3,
  worldRotY: number
): void {
  const t = dyn?.timer ?? timeSec;

  switch (trapId) {
    case 'rotating_hammer':
      if (rig.movingPart) rig.movingPart.rotation.y = t * 2.4;
      break;
    case 'spinning_blade':
      if (rig.movingPart) {
        rig.movingPart.position.x = Math.sin(t * 2.1) * 2.9;
        rig.movingPart.rotation.z = t * 11.0;
      }
      break;
    case 'wrecking_ball':
      if (rig.movingPart) {
        rig.movingPart.rotation.z = Math.sin(t * 2.0) * 0.85;
      }
      break;
    case 'hydraulic_crusher':
      if (rig.movingPart) {
        if (dyn?.state === 'active') rig.movingPart.position.y = 0.72;
        else if (dyn?.state === 'warning') rig.movingPart.position.y = 3.2 + Math.sin(timeSec * 35) * 0.12;
        else rig.movingPart.position.y = 3.8;
      }
      break;
    case 'laser_barrier':
      if (rig.movingPart) {
        rig.movingPart.position.x = Math.sin(t * 2.2) * 2.4;
        if (rig.warningMat) {
          rig.warningMat.opacity = dyn?.state === 'active' ? 0.98 : dyn?.state === 'warning' ? 0.35 + Math.sin(timeSec * 28) * 0.2 : 0.08;
        }
      }
      break;
    case 'wind_fan':
      if (rig.movingPart) rig.movingPart.rotation.z = timeSec * 12;
      if (rig.secondaryPart) {
        rig.secondaryPart.children.forEach((c, idx) => {
          c.position.z = 2.2 + ((timeSec * 8 + idx * 1.4) % 4.2);
        });
      }
      break;
    case 'spring_launcher':
      if (rig.movingPart) {
        rig.movingPart.position.y = 0.45 + Math.max(0, Math.sin(timeSec * 4)) * 0.25;
      }
      break;
    case 'collapsing_platform':
      if (rig.movingPart) {
        if (dyn?.state === 'cooldown') {
          rig.movingPart.visible = false;
        } else if (dyn?.state === 'warning') {
          rig.movingPart.visible = true;
          rig.movingPart.position.x = Math.sin(timeSec * 45) * 0.18;
        } else {
          rig.movingPart.visible = true;
          rig.movingPart.position.x = 0;
        }
      }
      break;
    case 'boxing_glove':
      if (rig.movingPart) {
        rig.movingPart.position.z = dyn?.state === 'active' ? 2.1 : dyn?.state === 'warning' ? -0.2 : 0;
      }
      break;
    case 'magnetic_pull':
      if (rig.movingPart) rig.movingPart.rotation.y = timeSec * 2.8;
      break;
    case 'moving_wall':
      if (rig.movingPart) rig.movingPart.position.x = Math.sin(t * 1.95) * 3.1;
      break;
    case 'rotating_road':
      if (rig.movingPart) rig.movingPart.rotation.y = timeSec * 1.65;
      break;
    case 'anti_gravity':
      if (rig.movingPart) rig.movingPart.rotation.y = timeSec * 1.2;
      break;
    case 'explosive_mine':
      if (rig.warningMat) {
        rig.warningMat.color.set(
          dyn?.state === 'warning' && Math.sin(timeSec * 28) > 0 ? '#ffffff' : '#ff3d00'
        );
      }
      rig.root.visible = dyn?.state !== 'cooldown';
      break;
    case 'rolling_boulder':
    case 'color_ball_cannon':
      if (rig.projectileMesh) {
        if (dyn?.projectileActive && dyn.projectilePos) {
          rig.projectileMesh.visible = true;
          // Convert world projectilePos into trap local space
          const dx = dyn.projectilePos.x - worldPos.x;
          const dy = dyn.projectilePos.y - worldPos.y;
          const dz = dyn.projectilePos.z - worldPos.z;
          const c = Math.cos(-worldRotY);
          const s = Math.sin(-worldRotY);
          rig.projectileMesh.position.set(dx * c + dz * s, dy, -dx * s + dz * c);
          rig.projectileMesh.rotation.x += 0.12;
        } else {
          rig.projectileMesh.visible = false;
        }
      }
      break;
    case 'teleport_portal':
      if (rig.movingPart) rig.movingPart.rotation.z = timeSec * 3.5;
      break;
    case 'pendulum_arm':
      if (rig.movingPart) rig.movingPart.rotation.z = Math.sin(t * 2.1) * 0.95;
      break;
    case 'seesaw_road':
      if (rig.movingPart) rig.movingPart.rotation.z = Math.sin(t * 1.45) * 0.24;
      break;
    case 'punching_floor':
      if (rig.movingPart) {
        rig.movingPart.position.y = dyn?.state === 'active' ? 1.5 : dyn?.state === 'warning' ? 0.35 + Math.sin(timeSec * 30) * 0.1 : 0.1;
      }
      break;
    case 'giant_bubble':
      if (rig.movingPart) {
        const s = dyn?.state === 'cooldown' ? 0.2 : 1.0 + Math.sin(timeSec * 3.2) * 0.12;
        rig.movingPart.scale.setScalar(s);
        rig.movingPart.position.y = 1.9 + Math.sin(timeSec * 2.0) * 0.35;
      }
      break;
    case 'sticky_slime':
      if (rig.movingPart) rig.movingPart.rotation.y = timeSec * 0.8;
      break;
    case 'reverse_controls':
      if (rig.movingPart) {
        rig.movingPart.rotation.y = -timeSec * 2.6;
        rig.movingPart.position.y = Math.sin(timeSec * 3) * 0.12;
      }
      break;
    case 'thunder_cloud':
      if (rig.movingPart) {
        rig.movingPart.position.x = Math.sin(t * 1.5) * 1.2;
      }
      if (rig.secondaryPart) {
        rig.secondaryPart.visible = dyn?.state === 'active' || dyn?.state === 'warning';
      }
      break;
    case 'water_cannon':
      if (rig.movingPart) {
        rig.movingPart.visible = dyn?.state !== 'cooldown';
        rig.movingPart.scale.setScalar(0.92 + Math.sin(timeSec * 14) * 0.1);
      }
      break;
    case 'giant_vacuum':
      if (rig.movingPart) {
        const p = 1.0 - ((timeSec * 1.5) % 1) * 0.55;
        rig.movingPart.scale.setScalar(p);
      }
      break;
    case 'popup_pillars':
      if (rig.movingPart) {
        rig.movingPart.position.y = dyn?.state === 'active' ? 0 : dyn?.state === 'warning' ? -0.9 : -1.9;
      }
      break;
    case 'disappearing_tiles':
      if (rig.movingPart) {
        rig.movingPart.visible = dyn?.state !== 'cooldown';
        if (dyn?.state === 'warning') {
          rig.movingPart.position.y = Math.sin(timeSec * 35) * 0.08;
        } else {
          rig.movingPart.position.y = 0;
        }
      }
      break;
    case 'domino_chain':
      if (rig.movingPart) {
        const tilt = dyn?.state === 'active' ? 0.85 : dyn?.state === 'warning' ? 0.15 : 0;
        rig.movingPart.rotation.z = -tilt;
      }
      break;
    case 'pinball_bumpers':
      if (rig.movingPart) {
        const pulse = dyn?.state === 'active' ? 1.25 : 1.0 + Math.sin(timeSec * 6) * 0.04;
        rig.movingPart.scale.setScalar(pulse);
      }
      break;
    case 'rotating_turntable':
      if (rig.movingPart) rig.movingPart.rotation.y = timeSec * 2.1;
      break;
    case 'mini_tornado':
      if (rig.movingPart) {
        rig.movingPart.rotation.y = timeSec * 7.5;
        rig.movingPart.position.x = Math.sin(t * 1.7) * 2.4;
      }
      break;
    case 'bouncy_road_trap':
      if (rig.movingPart) {
        rig.movingPart.position.y = 0.36 + Math.abs(Math.sin(timeSec * 5)) * 0.25;
      }
      break;
    case 'railroad_crossing':
      if (rig.movingPart) {
        rig.movingPart.rotation.z = dyn?.state === 'active' ? 0 : dyn?.state === 'warning' ? 0.35 : 1.2;
      }
      if (rig.warningMat) {
        rig.warningMat.color.set(Math.sin(timeSec * 14) > 0 ? '#ef4444' : '#7f1d1d');
      }
      if (rig.projectileMesh) {
        if (dyn?.projectileActive && dyn.projectilePos) {
          rig.projectileMesh.visible = true;
          const dx = dyn.projectilePos.x - worldPos.x;
          const dz = dyn.projectilePos.z - worldPos.z;
          const c = Math.cos(-worldRotY);
          const s = Math.sin(-worldRotY);
          rig.projectileMesh.position.set(dx * c + dz * s, 0, -dx * s + dz * c);
        } else {
          rig.projectileMesh.visible = false;
        }
      }
      break;
    case 'foam_blaster':
      if (rig.movingPart) {
        rig.movingPart.visible = dyn?.state === 'active' || dyn?.state === 'warning';
        rig.movingPart.scale.setScalar(dyn?.state === 'active' ? 1.35 : 0.75);
      }
      break;
    case 'moving_drawbridge':
      if (rig.movingPart) {
        rig.movingPart.rotation.x = dyn?.state === 'active' ? -0.95 : dyn?.state === 'warning' ? -0.2 : 0;
      }
      break;
    case 'bowling_alley':
      if (rig.projectileMesh) {
        if (dyn?.projectileActive && dyn.projectilePos) {
          rig.projectileMesh.visible = true;
          const dx = dyn.projectilePos.x - worldPos.x;
          const dy = dyn.projectilePos.y - worldPos.y;
          const dz = dyn.projectilePos.z - worldPos.z;
          const c = Math.cos(-worldRotY);
          const s = Math.sin(-worldRotY);
          rig.projectileMesh.position.set(dx * c + dz * s, dy, -dx * s + dz * c);
          rig.projectileMesh.rotation.x += 0.16;
        } else {
          rig.projectileMesh.visible = false;
        }
      }
      break;
  }
}
