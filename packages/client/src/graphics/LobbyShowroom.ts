import * as THREE from 'three';
import { LIGHT_HEADLIGHTS, PlayerInfo, computeLobbySlotPositions } from '@rouzrun/shared';
import { attachOrUpdateVehicleFlag } from './FlagClothSystem.js';
import { VehicleRig, createVehicleMesh, syncVehicleLights } from './VehicleMeshFactory.js';
import type { NametagTarget } from './NameplateSystem.js';

interface ShowroomSlot {
  player: PlayerInfo;
  rig: VehicleRig;
  pedestal: THREE.Group;
  readyRing: THREE.Mesh;
  crown?: THREE.Mesh;
  targetPos: THREE.Vector3;
  targetYaw: number;
  appearScale: number;
  lastKey: string;
}

/**
 * Interactive 3D suspended multiplayer lobby showroom supporting 2–16 vehicles
 * with real vehicle models, animated flags, floating cartoon nametags,
 * click/row vehicle inspection, mouse orbit/zoom, and smooth live updates.
 */
export class LobbyShowroom {
  readonly group = new THREE.Group();
  private stageGroup = new THREE.Group();
  private slots = new Map<string, ShowroomSlot>();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  orbitYaw = 0.35;
  orbitPitch = 0.28;
  orbitZoom = 15.5;
  inspectedPlayerId: string | null = null;

  private camLook = new THREE.Vector3(0, 0.9, 0);
  private camPos = new THREE.Vector3(4, 5.2, 16);

  constructor() {
    this.buildStage();
    this.group.add(this.stageGroup);
    this.group.visible = false;
  }

  private buildStage(): void {
    // Suspended glowing two-tier cartoon platform
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(18.5, 16.5, 0.9, 48),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.2 })
    );
    deck.position.y = -0.45;
    deck.receiveShadow = true;

    const innerPad = new THREE.Mesh(
      new THREE.CylinderGeometry(14.5, 14.5, 0.14, 48),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55, metalness: 0.15 })
    );
    innerPad.position.y = 0.06;
    innerPad.receiveShadow = true;

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(18.4, 0.26, 12, 48),
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#38bdf8',
        emissiveIntensity: 0.55,
        roughness: 0.2,
      })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.04;

    const archBack = new THREE.Mesh(
      new THREE.TorusGeometry(15.2, 0.28, 12, 36, Math.PI),
      new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.35,
        roughness: 0.25,
      })
    );
    archBack.position.set(0, 0.2, -9.2);

    this.stageGroup.add(deck, innerPad, rim, archBack);
  }

  private customizationKey(p: PlayerInfo): string {
    const f = p.customization.flag;
    return [
      p.customization.modelId,
      p.customization.primaryColor,
      p.customization.secondaryColor,
      p.customization.wheelStyle,
      p.customization.spoilerStyle,
      p.customization.hatStyle,
      p.customization.nitroColor,
      f?.enabled ? `${f.shape}_${f.size}_${f.mountSide}_${f.poleColor}_${f.imageDataUrl.length}` : 'noflag',
    ].join('|');
  }

  syncPlayers(players: PlayerInfo[], localPlayerId: string | null): void {
    const activePlayers = players.filter((p) => !p.isSpectator).slice(0, 16);
    const poses = computeLobbySlotPositions(Math.max(1, activePlayers.length));
    const seen = new Set<string>();

    activePlayers.forEach((p, idx) => {
      seen.add(p.id);
      const pose = poses[idx] ?? poses[0];
      const cKey = this.customizationKey(p);
      let slot = this.slots.get(p.id);

      if (!slot || slot.lastKey !== cKey) {
        if (slot) {
          this.group.remove(slot.rig.root, slot.pedestal);
        }
        const rig = createVehicleMesh(p.customization);
        rig.root.userData.lobbyPlayerId = p.id;
        rig.root.traverse((obj) => {
          obj.userData.lobbyPlayerId = p.id;
        });

        const pedestal = new THREE.Group();
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(1.55, 1.72, 0.22, 22),
          new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5, metalness: 0.2 })
        );
        pad.position.y = 0.06;
        pad.receiveShadow = true;

        const readyRing = new THREE.Mesh(
          new THREE.TorusGeometry(1.62, 0.09, 8, 28),
          new THREE.MeshStandardMaterial({
            color: p.ready ? '#22c55e' : '#64748b',
            emissive: p.ready ? '#22c55e' : '#000000',
            emissiveIntensity: p.ready ? 0.75 : 0,
          })
        );
        readyRing.rotation.x = Math.PI / 2;
        readyRing.position.y = 0.16;
        pedestal.add(pad, readyRing);

        let crown: THREE.Mesh | undefined;
        if (p.isHost) {
          crown = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.28, 0),
            new THREE.MeshStandardMaterial({
              color: '#facc15',
              emissive: '#f59e0b',
              emissiveIntensity: 0.65,
            })
          );
          crown.position.y = 2.55;
          pedestal.add(crown);
        }

        rig.root.position.set(pose.x, pose.y, pose.z);
        rig.root.rotation.y = pose.yaw;
        pedestal.position.set(pose.x, pose.y - 0.15, pose.z);
        this.group.add(rig.root, pedestal);

        slot = {
          player: p,
          rig,
          pedestal,
          readyRing,
          crown,
          targetPos: new THREE.Vector3(pose.x, pose.y, pose.z),
          targetYaw: pose.yaw,
          appearScale: slot ? 1.0 : 0.1,
          lastKey: cKey,
        };
        this.slots.set(p.id, slot);
      } else {
        slot.player = p;
        slot.targetPos.set(pose.x, pose.y, pose.z);
        slot.targetYaw = pose.yaw;
        const ringMat = slot.readyRing.material as THREE.MeshStandardMaterial;
        ringMat.color.set(p.ready ? '#22c55e' : '#64748b');
        ringMat.emissive.set(p.ready ? '#22c55e' : '#000000');
        ringMat.emissiveIntensity = p.ready ? 0.75 : 0;
      }

      if (p.id === localPlayerId) {
        slot.rig.root.name = 'LocalLobbyVehicle';
      }
    });

    for (const [pid, slot] of this.slots.entries()) {
      if (!seen.has(pid)) {
        this.group.remove(slot.rig.root, slot.pedestal);
        this.slots.delete(pid);
        if (this.inspectedPlayerId === pid) this.inspectedPlayerId = null;
      }
    }
  }

  inspectPlayer(playerId: string | null): void {
    this.inspectedPlayerId = playerId && this.slots.has(playerId) ? playerId : null;
  }

  handleClick(ndcX: number, ndcY: number, camera: THREE.Camera): string | null {
    this.pointer.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointer, camera);
    const roots = Array.from(this.slots.values()).map((s) => s.rig.root);
    const hits = this.raycaster.intersectObjects(roots, true);
    if (hits.length > 0) {
      const pid = hits[0].object.userData.lobbyPlayerId as string | undefined;
      if (pid) {
        this.inspectPlayer(this.inspectedPlayerId === pid ? null : pid);
        return this.inspectedPlayerId;
      }
    }
    return null;
  }

  rotateOrbit(dx: number, dy: number): void {
    this.orbitYaw -= dx * 0.0065;
    this.orbitPitch = Math.max(0.12, Math.min(1.05, this.orbitPitch + dy * 0.005));
  }

  zoomOrbit(deltaY: number): void {
    this.orbitZoom = Math.max(5.5, Math.min(28, this.orbitZoom + deltaY * 0.008));
  }

  clear(): void {
    for (const s of this.slots.values()) {
      this.group.remove(s.rig.root, s.pedestal);
    }
    this.slots.clear();
    this.inspectedPlayerId = null;
  }

  update(dt: number, timeSec: number, camera: THREE.PerspectiveCamera, quality: string): void {
    if (!this.group.visible) return;
    const isLow = quality === 'low';
    const exp = 1 - Math.exp(-8 * dt);

    for (const slot of this.slots.values()) {
      slot.appearScale += (1 - slot.appearScale) * Math.min(1, 10 * dt);
      slot.rig.root.scale.setScalar(slot.appearScale);
      slot.rig.root.position.lerp(slot.targetPos, exp);
      slot.pedestal.position.set(slot.rig.root.position.x, slot.rig.root.position.y - 0.15, slot.rig.root.position.z);
      slot.rig.root.rotation.y += (slot.targetYaw - slot.rig.root.rotation.y) * exp;

      if (slot.crown) {
        slot.crown.rotation.y = timeSec * 2.2;
        slot.crown.position.y = 2.45 + Math.sin(timeSec * 3.0) * 0.12;
      }

      // Soft showroom headlights
      syncVehicleLights(slot.rig, LIGHT_HEADLIGHTS, timeSec, false, false);

      slot.rig.flagInstance = attachOrUpdateVehicleFlag(
        slot.rig.flagAnchor,
        slot.rig.flagInstance,
        slot.player.customization.modelId,
        slot.player.customization.flag,
        false
      );
      slot.rig.flagInstance?.update({
        dt,
        timeSec,
        speed: 6,
        yawDelta: 0,
        isBoosting: false,
        isGrounded: true,
        isBraking: false,
        distanceToCam: camera.position.distanceTo(slot.rig.root.position),
        windStrength: 1.5,
      });
    }

    // Smooth camera orbit / individual vehicle close-up inspection
    const targetSlot = this.inspectedPlayerId ? this.slots.get(this.inspectedPlayerId) : undefined;
    const desiredLook = targetSlot
      ? new THREE.Vector3(
          targetSlot.rig.root.position.x,
          targetSlot.rig.root.position.y + 0.75,
          targetSlot.rig.root.position.z
        )
      : new THREE.Vector3(0, 0.85, -1.0);
    const dist = targetSlot ? Math.min(7.5, Math.max(4.5, this.orbitZoom * 0.42)) : this.orbitZoom;
    const yaw = this.orbitYaw + (targetSlot ? 0 : Math.sin(timeSec * 0.16) * 0.18);
    const horiz = Math.cos(this.orbitPitch) * dist;
    const vert = Math.sin(this.orbitPitch) * dist;
    const desiredPos = new THREE.Vector3(
      desiredLook.x + Math.sin(yaw) * horiz,
      desiredLook.y + vert,
      desiredLook.z + Math.cos(yaw) * horiz
    );

    const camAlpha = 1 - Math.exp(-7 * dt);
    this.camLook.lerp(desiredLook, camAlpha);
    this.camPos.lerp(desiredPos, camAlpha);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    if (Math.abs(camera.fov - 52) > 0.2) {
      camera.fov += (52 - camera.fov) * camAlpha;
      camera.updateProjectionMatrix();
    }
  }

  getNametagTargets(localPlayerId: string | null): NametagTarget[] {
    if (!this.group.visible) return [];
    const list: NametagTarget[] = [];
    for (const [pid, slot] of this.slots.entries()) {
      list.push({
        id: pid,
        name: slot.player.name,
        position: {
          x: slot.rig.root.position.x,
          y: slot.rig.root.position.y,
          z: slot.rig.root.position.z,
        },
        color: slot.player.avatarColor || slot.player.customization.primaryColor || '#38bdf8',
        isLocal: pid === localPlayerId,
      });
    }
    return list;
  }
}
