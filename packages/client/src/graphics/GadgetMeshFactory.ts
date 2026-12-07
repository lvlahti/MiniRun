import * as THREE from 'three';
import { GADGET_REGISTRY, GadgetDynamicState, GadgetId } from '@rouzrun/shared';
import { getChevronTexture } from './Textures.js';

export interface GadgetVisualRig {
  root: THREE.Group;
  movingPart?: THREE.Object3D;
  effectRing: THREE.Mesh;
  ownerRing: THREE.Mesh;
  trajectoryLine?: THREE.Line;
}

function gMat(color: string | number, roughness = 0.35, metalness = 0.12): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

/**
 * Builds distinct, bright helpful green/cyan/blue cartoon 3D meshes for all 40 gadgets.
 */
export function createGadgetVisual(
  gadgetId: GadgetId,
  ownerColor = '#22c55e',
  options?: { isGhost?: boolean; showGuides?: boolean }
): GadgetVisualRig {
  const def = GADGET_REGISTRY[gadgetId];
  const root = new THREE.Group();
  let movingPart: THREE.Object3D | undefined;
  let trajectoryLine: THREE.Line | undefined;

  const colMain = def.accentColor;
  const trimMat = gMat('#f8fafc', 0.3, 0.2);
  const deckMat = gMat('#0f766e', 0.55, 0.15);
  const boostMat = new THREE.MeshStandardMaterial({
    map: getChevronTexture('#22c55e'),
    emissive: '#10b981',
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });

  switch (gadgetId) {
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
      const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
      geo.rotateY(Math.PI / 2);
      geo.translate(-w * 0.5, 0, 0);
      const mesh = new THREE.Mesh(geo, gMat(colMain));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.85, 0.08, len * 0.8), boostMat);
      strip.position.set(0, h * 0.48, 0);
      strip.rotation.x = -Math.atan2(h, len);
      root.add(mesh, strip);
      break;
    }

    case 'vertical_launch_pad':
    case 'directional_launcher':
    case 'trampoline_platform': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.25, 18), trimMat);
      base.position.y = 0.12;
      const spring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.22, 8, 18), gMat('#cbd5e1', 0.25, 0.5));
      spring.rotation.x = Math.PI / 2;
      spring.position.y = 0.45;
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.9, 1.9, 0.22, 18),
        gMat(colMain, 0.3, 0.15)
      );
      pad.position.y = 0.72;
      if (gadgetId === 'directional_launcher') {
        pad.rotation.x = -0.35;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 14; i++) {
          const t = i / 14;
          pts.push(new THREE.Vector3(0, 0.8 + t * 8.5 - t * t * 5.2, t * 14));
        }
        trajectoryLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: '#38bdf8' })
        );
        root.add(trajectoryLine);
      }
      movingPart = pad;
      root.add(base, spring, pad);
      break;
    }

    case 'air_booster_ring':
    case 'low_gravity_ring': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.2, 8), trimMat);
      post.position.y = 1.1;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.3, 0.26, 12, 26),
        new THREE.MeshStandardMaterial({
          color: colMain,
          emissive: colMain,
          emissiveIntensity: 0.45,
          roughness: 0.25,
        })
      );
      ring.position.y = 2.6;
      movingPart = ring;
      root.add(post, ring);
      break;
    }

    case 'double_jump_station':
    case 'glider_gate':
    case 'upright_gate':
    case 'ghost_gate':
    case 'shield_station':
    case 'nitro_refill_station': {
      const archL = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 3.2, 10), trimMat);
      archL.position.set(-2.2, 1.6, 0);
      const archR = archL.clone();
      archR.position.x = 2.2;
      const archTop = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.48, 0.55),
        new THREE.MeshStandardMaterial({ color: colMain, emissive: colMain, emissiveIntensity: 0.35 })
      );
      archTop.position.y = 3.2;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.65, 0),
        new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: colMain, emissiveIntensity: 0.6 })
      );
      orb.position.y = 1.85;
      movingPart = orb;
      root.add(archL, archR, archTop, orb);
      break;
    }

    case 'speed_booster_pad':
    case 'turbo_strip':
    case 'grip_pad':
    case 'drift_assist_pad':
    case 'brake_assist_zone':
    case 'steering_assist_zone':
    case 'stability_pad':
    case 'recovery_pad':
    case 'anti_slip_mat':
    case 'shock_absorber_pad': {
      const matTex = gadgetId === 'speed_booster_pad' || gadgetId === 'turbo_strip'
        ? boostMat
        : new THREE.MeshStandardMaterial({
            color: colMain,
            emissive: colMain,
            emissiveIntensity: 0.22,
            roughness: 0.4,
          });
      const pad = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.14, def.length), matTex);
      pad.position.y = 0.08;
      pad.receiveShadow = true;
      const border = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.3, 0.09, def.length + 0.3), trimMat);
      border.position.y = 0.04;
      root.add(border, pad);
      break;
    }

    case 'tailwind_tunnel':
    case 'air_cushion_tunnel': {
      for (let i = -1; i <= 1; i++) {
        const hoop = new THREE.Mesh(
          new THREE.TorusGeometry(2.6, 0.22, 10, 22, Math.PI),
          new THREE.MeshStandardMaterial({ color: colMain, emissive: colMain, emissiveIntensity: 0.3 })
        );
        hoop.position.set(0, 0.1, i * 2.4);
        root.add(hoop);
      }
      break;
    }

    case 'small_bridge':
    case 'large_bridge':
    case 'road_extension':
    case 'curved_platform':
    case 'floating_platform':
    case 'banked_corner_module':
    case 'traction_bridge':
    case 'spring_step_platform':
    case 'safety_net': {
      const isNet = gadgetId === 'safety_net';
      const deckY = isNet ? -2.6 : gadgetId === 'traction_bridge' ? 0.35 : 0.05;
      const matSurface = isNet
        ? new THREE.MeshBasicMaterial({ color: '#38bdf8', wireframe: true })
        : gMat(colMain, 0.55);
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(def.width, isNet ? 0.18 : 0.42, def.length),
        matSurface
      );
      deck.position.y = deckY;
      if (gadgetId === 'banked_corner_module') deck.rotation.z = 0.14;
      deck.receiveShadow = !isNet;
      const railL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.55, def.length), trimMat);
      railL.position.set(-def.width * 0.48, deckY + 0.35, 0);
      const railR = railL.clone();
      railR.position.x = def.width * 0.48;
      root.add(deck, railL, railR);
      break;
    }

    case 'vehicle_elevator':
    case 'moving_shuttle': {
      const guide = new THREE.Mesh(new THREE.BoxGeometry(0.4, gadgetId === 'vehicle_elevator' ? 5.2 : 0.3, gadgetId === 'moving_shuttle' ? 11.0 : 0.4), trimMat);
      guide.position.y = gadgetId === 'vehicle_elevator' ? 2.5 : 0.1;
      const plat = new THREE.Mesh(new THREE.BoxGeometry(def.width, 0.4, def.length), deckMat);
      plat.position.y = 0.22;
      const rim = new THREE.Mesh(new THREE.BoxGeometry(def.width + 0.25, 0.15, def.length + 0.25), gMat(colMain));
      plat.add(rim);
      movingPart = plat;
      root.add(guide, plat);
      break;
    }

    case 'trap_jammer_zone':
    case 'rescue_beacon':
    case 'shortcut_portal': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 0.3, 16), trimMat);
      base.position.y = 0.15;
      const beacon = new THREE.Mesh(
        gadgetId === 'shortcut_portal'
          ? new THREE.TorusGeometry(1.7, 0.26, 12, 24)
          : new THREE.CylinderGeometry(0.28, 0.38, 2.4, 12),
        new THREE.MeshStandardMaterial({ color: colMain, emissive: colMain, emissiveIntensity: 0.55 })
      );
      beacon.position.y = gadgetId === 'shortcut_portal' ? 1.9 : 1.3;
      movingPart = beacon;
      root.add(base, beacon);
      break;
    }

    case 'safety_barrier': {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, def.length), gMat(colMain));
      wall.position.y = 0.55;
      wall.castShadow = true;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, def.length + 0.2), trimMat);
      top.position.y = 1.05;
      root.add(wall, top);
      break;
    }
  }

  // Helpful cyan/green zone ring + owner ring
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

  return { root, movingPart, effectRing, ownerRing, trajectoryLine };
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
    if (gadgetId === 'vehicle_elevator') {
      rig.movingPart.position.y = 0.22 + (dyn?.offsetY ?? ((Math.sin(t * 1.35) * 0.5 + 0.5) * 4.4));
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
      rig.movingPart.rotation.y = t * 2.4;
      rig.movingPart.position.y = 1.85 + Math.sin(t * 3.0) * 0.2;
    } else if (gadgetId === 'shortcut_portal') {
      rig.movingPart.rotation.z = t * 2.5;
    } else if (gadgetId === 'trap_jammer_zone' || gadgetId === 'rescue_beacon') {
      rig.movingPart.rotation.y = t * 2.0;
    }
  }
  void basePos;
}
