import * as THREE from 'three';
import { TrackDefinition, VEHICLE_CATALOG, VehicleSimContext } from '@rouzrun/shared';

export interface PhysicsDebugVisualFlags {
  colliders: boolean;
  wheelRays: boolean;
  roadCollider: boolean;
  centerOfMass: boolean;
  velocityVector: boolean;
  trapGadgetZones: boolean;
  checkpointFallBounds: boolean;
}

/**
 * Lightweight 3D developer debug visualizer (disabled by default and zero allocations per frame).
 */
export class PhysicsDebugRenderer {
  readonly group = new THREE.Group();
  flags: PhysicsDebugVisualFlags = {
    colliders: true,
    wheelRays: true,
    roadCollider: false,
    centerOfMass: true,
    velocityVector: true,
    trapGadgetZones: false,
    checkpointFallBounds: false,
  };

  private vehicleColliderBox: THREE.LineSegments;
  private comSphere: THREE.Mesh;
  private velArrow: THREE.ArrowHelper;
  private wheelRays: THREE.Line[] = [];
  private wheelContactSpheres: THREE.Mesh[] = [];
  private roadPatchLines: THREE.LineSegments | null = null;
  private roadPatchTrackId = '';
  private boundsGroup = new THREE.Group();
  private boundsTrackKey = '';

  private scratchDir = new THREE.Vector3();

  constructor() {
    this.group.visible = false;

    const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.3, 0.9, 2.5));
    this.vehicleColliderBox = new THREE.LineSegments(
      boxGeo,
      new THREE.LineBasicMaterial({ color: '#22c55e' })
    );
    this.group.add(this.vehicleColliderBox);

    this.comSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 8),
      new THREE.MeshBasicMaterial({ color: '#facc15' })
    );
    this.group.add(this.comSphere);

    this.velArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(),
      1,
      0x38bdf8
    );
    this.group.add(this.velArrow);
    this.group.add(this.boundsGroup);

    const sphereGeo = new THREE.SphereGeometry(0.1, 8, 8);
    for (let i = 0; i < 4; i++) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, -0.5, 0),
      ]);
      const line = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ color: '#f472b6' })
      );
      this.wheelRays.push(line);
      this.group.add(line);

      const dot = new THREE.Mesh(
        sphereGeo,
        new THREE.MeshBasicMaterial({ color: '#22c55e' })
      );
      this.wheelContactSpheres.push(dot);
      this.group.add(dot);
    }
  }

  setVisible(vis: boolean): void {
    this.group.visible = vis;
  }

  update(ctx: VehicleSimContext | null, track: TrackDefinition): void {
    if (!this.group.visible || !ctx) return;

    const st = ctx.state;
    const model = VEHICLE_CATALOG[ctx.customization.modelId] ?? VEHICLE_CATALOG.sports;

    // 1. Vehicle collider wireframe
    this.vehicleColliderBox.visible = this.flags.colliders;
    if (this.flags.colliders) {
      this.vehicleColliderBox.position.set(st.position.x, st.position.y + 0.32, st.position.z);
      this.vehicleColliderBox.rotation.set(st.pitch, st.yaw, st.roll, 'YXZ');
      this.vehicleColliderBox.scale.set(model.width / 1.3, model.height / 0.9, model.length / 2.5);
    }

    // 2. Center of mass sphere
    this.comSphere.visible = this.flags.centerOfMass;
    if (this.flags.centerOfMass) {
      this.comSphere.position.set(st.position.x, st.position.y + 0.12, st.position.z);
    }

    // 3. Velocity direction & magnitude arrow
    const spd = Math.hypot(st.velocity.x, st.velocity.y, st.velocity.z);
    this.velArrow.visible = this.flags.velocityVector && spd > 0.2;
    if (this.velArrow.visible) {
      this.velArrow.position.set(st.position.x, st.position.y + 0.65, st.position.z);
      this.scratchDir.set(st.velocity.x, st.velocity.y, st.velocity.z).normalize();
      this.velArrow.setDirection(this.scratchDir);
      this.velArrow.setLength(Math.min(6, 0.8 + spd * 0.14), 0.35, 0.22);
    }

    // 4. Wheel suspension raycasts & contact points
    for (let i = 0; i < 4; i++) {
      const line = this.wheelRays[i];
      const dot = this.wheelContactSpheres[i];
      line.visible = this.flags.wheelRays;
      dot.visible = this.flags.wheelRays;
      if (!this.flags.wheelRays) continue;

      const wp = ctx.wheelWorldPoints[i];
      const cp = ctx.wheelContactPoints[i];
      const grounded = ctx.wheelGrounded[i];

      const posAttr = line.geometry.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, wp.x, wp.y + 0.18, wp.z);
      if (cp) {
        posAttr.setXYZ(1, cp.x, cp.y, cp.z);
        dot.position.set(cp.x, cp.y + 0.04, cp.z);
      } else {
        posAttr.setXYZ(1, wp.x, wp.y - 0.55, wp.z);
        dot.position.set(wp.x, wp.y - 0.55, wp.z);
      }
      posAttr.needsUpdate = true;

      (dot.material as THREE.MeshBasicMaterial).color.setHex(grounded ? 0x22c55e : 0xef4444);
    }

    // 5. Road collision wireframe overlay
    if (this.flags.roadCollider) {
      if (!this.roadPatchLines || this.roadPatchTrackId !== track.id) {
        if (this.roadPatchLines) this.group.remove(this.roadPatchLines);
        this.roadPatchLines = this.buildRoadWireframe(track);
        this.roadPatchTrackId = track.id;
        this.group.add(this.roadPatchLines);
      }
      this.roadPatchLines.visible = true;
    } else if (this.roadPatchLines) {
      this.roadPatchLines.visible = false;
    }

    // 6. Checkpoint bounds & Fall limit indicator
    if (this.flags.checkpointFallBounds) {
      if (this.boundsTrackKey !== track.id) {
        this.boundsGroup.clear();
        for (const cp of track.checkpoints) {
          const box = new THREE.LineSegments(
            new THREE.EdgesGeometry(new THREE.BoxGeometry(cp.width, 6, 2.2)),
            new THREE.LineBasicMaterial({ color: '#38bdf8' })
          );
          box.position.set(cp.position.x, cp.position.y + 3, cp.position.z);
          box.rotation.y = cp.yaw;
          this.boundsGroup.add(box);
        }
        const fallRing = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(360, 0.2, 360)),
          new THREE.LineBasicMaterial({ color: '#ef4444' })
        );
        fallRing.position.y = track.fallLimitY;
        this.boundsGroup.add(fallRing);
        this.boundsTrackKey = track.id;
      }
      this.boundsGroup.visible = true;
    } else {
      this.boundsGroup.visible = false;
    }
  }

  private buildRoadWireframe(track: TrackDefinition): THREE.LineSegments {
    const pts: number[] = [];
    for (const seg of track.segments) {
      const dx = seg.end.x - seg.start.x;
      const dz = seg.end.z - seg.start.z;
      const len = Math.hypot(dx, dz) || 1;
      const rx = (dz / len) * (seg.width * 0.5);
      const rz = (-dx / len) * (seg.width * 0.5);
      pts.push(
        seg.start.x - rx, seg.start.y + 0.06, seg.start.z - rz,
        seg.start.x + rx, seg.start.y + 0.06, seg.start.z + rz,
        seg.start.x - rx, seg.start.y + 0.06, seg.start.z - rz,
        seg.end.x - rx, seg.end.y + 0.06, seg.end.z - rz,
        seg.start.x + rx, seg.start.y + 0.06, seg.start.z + rz,
        seg.end.x + rx, seg.end.y + 0.06, seg.end.z + rz
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.45 })
    );
  }
}
