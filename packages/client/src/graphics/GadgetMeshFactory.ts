import * as THREE from 'three';
import {
  GADGET_REGISTRY,
  GadgetDynamicState,
  GadgetId,
  predictDirectionalLauncherTrajectory,
} from '@rouzrun/shared';
import { getChevronTexture } from './Textures.js';

export interface GadgetVisualRig {
  root: THREE.Group;
  movingPart?: THREE.Object3D;
  secondaryPart?: THREE.Object3D;
  effectRing: THREE.Mesh;
  ownerRing: THREE.Mesh;
  trajectoryLine?: THREE.Line;
}

const gMatCache = new Map<string, THREE.MeshStandardMaterial>();
function gMat(
  color: string | number,
  roughness = 0.35,
  metalness = 0.14,
  emissive?: string,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  const key = `${color}_${roughness}_${metalness}_${emissive ?? ''}_${emissiveIntensity}`;
  let m = gMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
      emissiveIntensity,
    });
    gMatCache.set(key, m);
  }
  return m;
}

/**
 * Remastered high-detail cartoon 3D models for all 40 helpful gadgets.
 * Materials are cached across instances so heavy courses remain 60 FPS smooth.
 */
export function createGadgetVisual(
  gadgetId: GadgetId,
  ownerColor = '#22c55e',
  options?: { isGhost?: boolean; showGuides?: boolean }
): GadgetVisualRig {
  const def = GADGET_REGISTRY[gadgetId];
  const root = new THREE.Group();
  let movingPart: THREE.Object3D | undefined;
  let secondaryPart: THREE.Object3D | undefined;
  let trajectoryLine: THREE.Line | undefined;

  const colMain = def.accentColor;
  const trimMat = gMat('#f8fafc', 0.28, 0.22);
  const frameMat = gMat('#1e293b', 0.55, 0.28);
  const deckMat = gMat('#0f766e', 0.45, 0.15);
  const boostMat = new THREE.MeshStandardMaterial({
    map: getChevronTexture('#22c55e'),
    emissive: '#10b981',
    emissiveIntensity: 0.38,
    roughness: 0.32,
  });

  switch (gadgetId) {
    // A: Air & Jumping (1..8)
    case 'mini_ramp':
    case 'mega_ramp': {
      const w = def.width;
      const len = def.length;
      const h = gadgetId === 'mega_ramp' ? 3.2 : 1.45;
      const shape = new THREE.Shape();
      shape.moveTo(-len * 0.5, 0);
      shape.lineTo(len * 0.5, 0);
      shape.lineTo(len * 0.5, h);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 });
      geo.rotateY(Math.PI / 2);
      geo.translate(-w * 0.5, 0, 0);
      const mesh = new THREE.Mesh(geo, gMat(colMain, 0.32, 0.12));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.08, len * 0.85), boostMat);
      strip.position.set(0, h * 0.49, 0);
      strip.rotation.x = -Math.atan2(h, len);
      // Rounded safety side lips + stunt stripes
      for (const sx of [-w * 0.46, w * 0.46]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, Math.hypot(len, h)), trimMat);
        rail.position.set(sx, h * 0.52, 0);
        rail.rotation.x = -Math.atan2(h, len);
        root.add(rail);
      }
      if (gadgetId === 'mega_ramp') {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(w * 0.52, 0.16, 8, 20, Math.PI), gMat('#facc15', 0.25, 0.3, '#facc15', 0.35));
        arch.position.set(0, h, len * 0.45);
        root.add(arch);
      }
      root.add(mesh, strip);
      break;
    }

    case 'vertical_launch_pad': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.35, 0.28, 20), frameMat);
      base.position.y = 0.14;
      const glowRim = new THREE.Mesh(
        new THREE.TorusGeometry(2.05, 0.12, 8, 24),
        gMat('#38bdf8', 0.2, 0.2, '#38bdf8', 0.7)
      );
      glowRim.rotation.x = Math.PI / 2;
      glowRim.position.y = 0.28;
      const spring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.22, 10, 20), trimMat);
      spring.rotation.x = Math.PI / 2;
      spring.position.y = 0.46;
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.85, 1.85, 0.22, 20),
        gMat('#0284c7', 0.25, 0.25, '#38bdf8', 0.25)
      );
      pad.position.y = 0.68;
      // Floating upward chevron arrows clearly communicating strictly VERTICAL launch
      const arrowGroup = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(
          new THREE.ConeGeometry(0.42, 0.55, 6),
          gMat('#7dd3fc', 0.2, 0.1, '#38bdf8', 0.75)
        );
        ring.position.y = 1.0 + i * 0.7;
        arrowGroup.add(ring);
      }
      movingPart = arrowGroup;
      secondaryPart = pad;
      root.add(base, glowRim, spring, pad, arrowGroup);
      break;
    }

    case 'directional_launcher': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.4, 0.26, 20), frameMat);
      base.position.y = 0.13;
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.5, 3.2), trimMat);
      cradle.position.y = 0.45;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.18, 3.1), boostMat);
      plate.position.set(0, 0.92, 0.1);
      plate.rotation.x = -0.34;
      // Bold forward launch chevron pointer + nose thruster
      const arrowHead = new THREE.Mesh(
        new THREE.ConeGeometry(0.7, 1.3, 4),
        gMat('#facc15', 0.2, 0.3, '#f59e0b', 0.55)
      );
      arrowHead.rotation.x = Math.PI / 2 - 0.34;
      arrowHead.position.set(0, 1.35, 1.45);
      movingPart = plate;
      root.add(base, cradle, plate, arrowHead);

      const traj = predictDirectionalLauncherTrajectory().map((pt) => new THREE.Vector3(pt.x, pt.y, pt.z));
      trajectoryLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(traj),
        new THREE.LineDashedMaterial({ color: '#38bdf8', dashSize: 0.75, gapSize: 0.45 })
      );
      trajectoryLine.computeLineDistances();
      root.add(trajectoryLine);
      break;
    }

    case 'trampoline_platform': {
      const frame = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.24, 10, 24), frameMat);
      frame.rotation.x = Math.PI / 2;
      frame.position.y = 0.42;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.42, 8), trimMat);
        leg.position.set(Math.cos(a) * 2.1, 0.21, Math.sin(a) * 2.1);
        root.add(leg);
      }
      const fabric = new THREE.Mesh(
        new THREE.CylinderGeometry(1.95, 1.95, 0.14, 22),
        gMat('#ec4899', 0.4, 0.08, '#f472b6', 0.25)
      );
      fabric.position.y = 0.42;
      const centerStar = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.16, 6), gMat('#fde047'));
      fabric.add(centerStar);
      movingPart = fabric;
      root.add(frame, fabric);
      break;
    }

    case 'air_booster_ring':
    case 'low_gravity_ring': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 0.25, 14), frameMat);
      base.position.y = 0.12;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.2, 10), trimMat);
      post.position.y = 1.1;
      const ringGroup = new THREE.Group();
      ringGroup.position.y = 2.65;
      const outer = new THREE.Mesh(
        new THREE.TorusGeometry(2.35, 0.25, 12, 28),
        gMat(colMain, 0.22, 0.35, colMain, 0.55)
      );
      ringGroup.add(outer);
      if (gadgetId === 'air_booster_ring') {
        for (let i = 0; i < 4; i++) {
          const fin = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 5), gMat('#fde047', 0.2, 0.2, '#facc15', 0.4));
          const a = (i / 4) * Math.PI * 2;
          fin.position.set(Math.cos(a) * 2.55, Math.sin(a) * 2.55, 0);
          fin.rotation.z = a - Math.PI / 2;
          ringGroup.add(fin);
        }
      } else {
        const inner = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.12, 8, 22), gMat('#c4b5fd', 0.2, 0.2, '#a78bfa', 0.6));
        inner.rotation.y = Math.PI / 4;
        ringGroup.add(inner);
      }
      movingPart = ringGroup;
      root.add(base, post, ringGroup);
      break;
    }

    case 'double_jump_station':
    case 'glider_gate':
    case 'upright_gate':
    case 'ghost_gate':
    case 'shield_station':
    case 'nitro_refill_station': {
      const padBase = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.18, 1.5), frameMat);
      padBase.position.y = 0.09;
      const archL = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 3.25, 12), trimMat);
      archL.position.set(-2.2, 1.62, 0);
      const archR = archL.clone();
      archR.position.x = 2.2;
      const archTop = new THREE.Mesh(
        new THREE.BoxGeometry(4.9, 0.44, 0.62),
        gMat(colMain, 0.25, 0.3, colMain, 0.42)
      );
      archTop.position.y = 3.25;

      const icon = new THREE.Group();
      icon.position.y = 1.9;
      if (gadgetId === 'glider_gate') {
        const wingL = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.9), gMat('#38bdf8', 0.25, 0.2, '#38bdf8', 0.35));
        wingL.position.x = -0.6;
        wingL.rotation.z = 0.22;
        const wingR = wingL.clone();
        wingR.position.x = 0.6;
        wingR.rotation.z = -0.22;
        icon.add(wingL, wingR);
      } else if (gadgetId === 'shield_station') {
        const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), gMat('#60a5fa', 0.15, 0.3, '#3b82f6', 0.65));
        const belt = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.1, 8, 20), trimMat);
        icon.add(orb, belt);
      } else if (gadgetId === 'ghost_gate') {
        const ghost = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.5, 0.55, 8, 14),
          new THREE.MeshStandardMaterial({ color: '#e2e8f0', emissive: '#a78bfa', emissiveIntensity: 0.45, transparent: true, opacity: 0.72 })
        );
        icon.add(ghost);
      } else if (gadgetId === 'nitro_refill_station') {
        for (const ox of [-0.36, 0.36]) {
          const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.05, 12), gMat('#22c55e', 0.2, 0.4, '#22c55e', 0.55));
          tank.position.x = ox;
          tank.rotation.z = ox * 0.25;
          icon.add(tank);
        }
      } else if (gadgetId === 'upright_gate') {
        const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.12, 8, 20), gMat('#a78bfa', 0.2, 0.3, '#a78bfa', 0.55));
        const core = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.9), trimMat);
        icon.add(gyro1, core);
      } else {
        // double_jump_station: stacked twin upward boost cones
        for (const cy of [-0.3, 0.35]) {
          const c = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.52, 6), gMat('#38bdf8', 0.2, 0.2, '#38bdf8', 0.6));
          c.position.y = cy;
          icon.add(c);
        }
      }
      movingPart = icon;
      root.add(padBase, archL, archR, archTop, icon);
      break;
    }

    // B: Speed & Control (9..16) + Protection/Shock Pads
    case 'speed_booster_pad':
    case 'turbo_strip': {
      const border = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.3, 0.1, def.length + 0.3), frameMat);
      border.position.y = 0.05;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.14, def.length), boostMat);
      pad.position.y = 0.09;
      pad.receiveShadow = true;
      for (const sx of [-def.width * 0.52, def.width * 0.52]) {
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, def.length), gMat('#22c55e', 0.2, 0.3, '#22c55e', 0.45));
        pylon.position.set(sx, 0.22, 0);
        root.add(pylon);
      }
      root.add(border, pad);
      break;
    }

    case 'grip_pad':
    case 'anti_slip_mat': {
      const matColor = gadgetId === 'grip_pad' ? '#16a34a' : '#2563eb';
      const base = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.14, def.length), gMat(matColor, 0.85, 0.05));
      base.position.y = 0.08;
      // High-grip herringbone tread ribs
      for (let i = -3; i <= 3; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.84, 0.08, 0.32), gMat('#0f172a', 0.9, 0.05));
        slat.position.set(0, 0.15, i * (def.length * 0.12));
        root.add(slat);
      }
      root.add(base);
      break;
    }

    case 'drift_assist_pad':
    case 'steering_assist_zone': {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.12, def.length), gMat(colMain, 0.35, 0.2, colMain, 0.22));
      plate.position.y = 0.07;
      for (const sx of [-def.width * 0.46, def.width * 0.46]) {
        const guide = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, def.length * 0.9, 10), trimMat);
        guide.rotation.x = Math.PI / 2;
        guide.position.set(sx, 0.26, 0);
        root.add(guide);
      }
      root.add(plate);
      break;
    }

    case 'brake_assist_zone': {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.12, def.length), gMat('#0284c7', 0.45, 0.15));
      strip.position.y = 0.07;
      for (let z = -1; z <= 1; z++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.88, 0.1, 0.35), gMat('#facc15'));
        bar.position.set(0, 0.14, z * 1.3);
        root.add(bar);
      }
      for (const sx of [-def.width * 0.48, def.width * 0.48]) {
        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.95, 10), gMat('#facc15'));
        bollard.position.set(sx, 0.48, 0);
        root.add(bollard);
      }
      root.add(strip);
      break;
    }

    case 'stability_pad':
    case 'recovery_pad': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(def.width * 0.52, def.width * 0.56, 0.18, 20), frameMat);
      base.position.y = 0.09;
      const surface = new THREE.Mesh(
        new THREE.CylinderGeometry(def.width * 0.45, def.width * 0.45, 0.2, 20),
        gMat(colMain, 0.25, 0.2, colMain, 0.35)
      );
      surface.position.y = 0.1;
      const crossA = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, 0.45), trimMat);
      crossA.position.y = 0.12;
      const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.24, 1.8), trimMat);
      crossB.position.y = 0.12;
      root.add(base, surface, crossA, crossB);
      break;
    }

    case 'shock_absorber_pad': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.16, def.length), frameMat);
      frame.position.y = 0.08;
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.88, 0.22, def.length * 0.88), gMat('#38bdf8', 0.4, 0.1));
      cushion.position.y = 0.32;
      for (const [cx, cz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) {
        const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.26, 10), trimMat);
        coil.position.set(cx, 0.18, cz);
        root.add(coil);
      }
      root.add(frame, cushion);
      break;
    }

    case 'tailwind_tunnel':
    case 'air_cushion_tunnel': {
      const floor = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.6, 0.12, def.length), frameMat);
      floor.position.y = 0.06;
      root.add(floor);
      for (let i = -1; i <= 1; i++) {
        const hoop = new THREE.Mesh(
          new THREE.TorusGeometry(2.65, 0.22, 10, 24, Math.PI),
          gMat(colMain, 0.25, 0.25, colMain, 0.4)
        );
        hoop.position.set(0, 0.12, i * 2.5);
        root.add(hoop);
      }
      break;
    }

    // C: Road Construction (17..24) + Bridges/Nets
    case 'small_bridge':
    case 'large_bridge':
    case 'traction_bridge': {
      const deckY = gadgetId === 'traction_bridge' ? 0.22 : 0.06;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(def.width, 0.34, def.length),
        gadgetId === 'traction_bridge' ? boostMat : deckMat
      );
      deck.position.y = deckY;
      deck.receiveShadow = true;
      for (const sx of [-def.width * 0.48, def.width * 0.48]) {
        const girder = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.65, def.length), trimMat);
        girder.position.set(sx, deckY + 0.38, 0);
        const postCount = gadgetId === 'large_bridge' ? 4 : 3;
        for (let i = 0; i < postCount; i++) {
          const pz = -def.length * 0.42 + (i / (postCount - 1)) * (def.length * 0.84);
          const truss = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.35, 0.28), gMat(colMain));
          truss.position.set(sx, deckY + 0.72, pz);
          root.add(truss);
        }
        root.add(girder);
      }
      root.add(deck);
      break;
    }

    case 'road_extension':
    case 'curved_platform':
    case 'floating_platform':
    case 'banked_corner_module': {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.36, def.length), gMat(colMain, 0.45, 0.12));
      deck.position.y = 0.02;
      if (gadgetId === 'banked_corner_module') deck.rotation.z = 0.14;
      deck.receiveShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.24, 0.16, def.length + 0.24), trimMat);
      trim.position.y = -0.1;
      if (gadgetId === 'floating_platform') {
        for (const [tx, tz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) {
          const pod = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.7, 10), gMat('#38bdf8', 0.2, 0.3, '#38bdf8', 0.6));
          pod.rotation.x = Math.PI;
          pod.position.set(tx, -0.45, tz);
          root.add(pod);
        }
      }
      root.add(deck, trim);
      break;
    }

    case 'spring_step_platform': {
      // Smooth continuous ramped stepping stone matching queryGadgetSurface!
      const shape = new THREE.Shape();
      shape.moveTo(-def.length * 0.5, 0);
      shape.lineTo(def.length * 0.5, 0);
      shape.lineTo(def.length * 0.5, 1.15);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: def.width, bevelEnabled: false });
      geo.rotateY(Math.PI / 2);
      geo.translate(-def.width * 0.5, 0, 0);
      const mesh = new THREE.Mesh(geo, gMat(colMain, 0.4, 0.15));
      mesh.receiveShadow = true;
      root.add(mesh);
      break;
    }

    case 'safety_net': {
      const deckY = -2.6;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.4, 0.2, def.length + 0.4), frameMat);
      frame.position.y = deckY;
      const net = new THREE.Mesh(
        new THREE.BoxGeometry(def.width - 0.2, 0.12, def.length - 0.2),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', wireframe: true })
      );
      net.position.y = deckY + 0.05;
      for (const [cx, cz] of [[-4.4, -4.4], [4.4, -4.4], [-4.4, 4.4], [4.4, 4.4]]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.4, 8), trimMat);
        pylon.position.set(cx, deckY + 0.7, cz);
        root.add(pylon);
      }
      root.add(frame, net);
      break;
    }

    case 'vehicle_elevator':
    case 'moving_shuttle': {
      const guide = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, gadgetId === 'vehicle_elevator' ? 5.2 : 0.3, gadgetId === 'moving_shuttle' ? 11.0 : 0.45),
        frameMat
      );
      guide.position.y = gadgetId === 'vehicle_elevator' ? 2.5 : 0.08;
      const plat = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.38, def.length), deckMat);
      plat.position.y = 0.2;
      const rim = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.28, 0.16, def.length + 0.28), gMat(colMain, 0.3, 0.2, colMain, 0.28));
      plat.add(rim);
      movingPart = plat;
      root.add(guide, plat);
      break;
    }

    case 'trap_jammer_zone':
    case 'rescue_beacon':
    case 'shortcut_portal': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 0.3, 18), frameMat);
      base.position.y = 0.15;
      const beaconGroup = new THREE.Group();
      beaconGroup.position.y = gadgetId === 'shortcut_portal' ? 1.9 : 1.5;
      if (gadgetId === 'shortcut_portal') {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.24, 12, 26), gMat(colMain, 0.2, 0.4, colMain, 0.6));
        const vortex = new THREE.Mesh(
          new THREE.CircleGeometry(1.5, 22),
          new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.45, side: THREE.DoubleSide })
        );
        beaconGroup.add(ring, vortex);
      } else if (gadgetId === 'trap_jammer_zone') {
        const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 2.1, 12), trimMat);
        const pulse = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.1, 8, 22), gMat('#60a5fa', 0.2, 0.2, '#60a5fa', 0.7));
        pulse.rotation.x = Math.PI / 2;
        pulse.position.y = 0.6;
        beaconGroup.add(dish, pulse);
      } else {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 2.2, 12), trimMat);
        const flagTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), gMat('#22c55e', 0.2, 0.3, '#22c55e', 0.65));
        flagTop.position.y = 1.25;
        beaconGroup.add(pole, flagTop);
      }
      movingPart = beaconGroup;
      root.add(base, beaconGroup);
      break;
    }

    case 'safety_barrier': {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.15, def.length), gMat(colMain, 0.35, 0.2));
      wall.position.y = 0.58;
      wall.castShadow = true;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.22, def.length + 0.2), trimMat);
      top.position.y = 1.12;
      root.add(wall, top);
      break;
    }
  }

  const effectRing = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(0.5, def.effectRadius - 0.16), def.effectRadius, 28),
    new THREE.MeshBasicMaterial({
      color: colMain,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: options?.showGuides ? 0.55 : 0.0,
    })
  );
  effectRing.rotation.x = -Math.PI / 2;
  effectRing.position.y = 0.06;

  const ownerRing = new THREE.Mesh(
    new THREE.RingGeometry(1.3, 1.55, 22),
    new THREE.MeshBasicMaterial({
      color: ownerColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: options?.isGhost ? 0.85 : 0.45,
    })
  );
  ownerRing.rotation.x = -Math.PI / 2;
  ownerRing.position.y = 0.05;
  root.add(effectRing, ownerRing);

  return { root, movingPart, secondaryPart, effectRing, ownerRing, trajectoryLine };
}

export function setGadgetGhostValidity(rig: GadgetVisualRig, valid: boolean): void {
  const color = valid ? '#22c55e' : '#ef4444';
  (rig.effectRing.material as THREE.MeshBasicMaterial).color.set(color);
  (rig.effectRing.material as THREE.MeshBasicMaterial).opacity = 0.72;
  (rig.ownerRing.material as THREE.MeshBasicMaterial).color.set(color);
}

export function updateGadgetVisualAnimation(
  rig: GadgetVisualRig,
  gadgetId: GadgetId,
  dyn: GadgetDynamicState | undefined,
  timeSec: number,
  basePos: THREE.Vector3
): void {
  const t = dyn?.timer ?? timeSec;
  if (rig.movingPart) {
    if (gadgetId === 'vertical_launch_pad') {
      rig.movingPart.position.y = ((timeSec * 1.8) % 1) * 0.45;
      if (rig.secondaryPart) {
        rig.secondaryPart.position.y = 0.68 + Math.sin(timeSec * 5) * 0.05;
      }
    } else if (gadgetId === 'directional_launcher') {
      rig.movingPart.position.y = 0.92 + Math.sin(timeSec * 4) * 0.04;
    } else if (gadgetId === 'trampoline_platform') {
      rig.movingPart.position.y = 0.42 + Math.sin(timeSec * 6) * 0.04;
    } else if (gadgetId === 'vehicle_elevator') {
      rig.movingPart.position.y = 0.2 + (dyn?.offsetY ?? (Math.sin(t * 1.35) * 0.5 + 0.5) * 4.4);
    } else if (gadgetId === 'moving_shuttle') {
      rig.movingPart.position.z = dyn?.offsetZ ?? Math.sin(t * 1.2) * 4.5;
    } else if (gadgetId === 'air_booster_ring' || gadgetId === 'low_gravity_ring') {
      rig.movingPart.rotation.z = t * 1.8;
    } else if (
      gadgetId === 'double_jump_station' ||
      gadgetId === 'glider_gate' ||
      gadgetId === 'upright_gate' ||
      gadgetId === 'ghost_gate' ||
      gadgetId === 'shield_station' ||
      gadgetId === 'nitro_refill_station'
    ) {
      rig.movingPart.rotation.y = t * 2.2;
      rig.movingPart.position.y = 1.9 + Math.sin(t * 3.0) * 0.18;
    } else if (gadgetId === 'shortcut_portal') {
      rig.movingPart.rotation.z = t * 2.5;
    } else if (gadgetId === 'trap_jammer_zone' || gadgetId === 'rescue_beacon') {
      rig.movingPart.rotation.y = t * 2.0;
    }
  }
  void basePos;
}
