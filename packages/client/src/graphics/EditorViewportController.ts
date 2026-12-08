import * as THREE from 'three';
import {
  ConnectedEditMode,
  CustomMapProject,
  EDITOR_PIECE_CATALOG,
  EditorPieceInstance,
  EditorPieceKind,
  Vec3,
  applyConnectedPieceEdit,
  clamp,
  createDefaultEditorPiece,
  findBestMagneticSnap,
  getPieceConnectors,
  getPieceEndpoints,
  getPieceSplinePoints,
  translatePiecesGroup,
} from '@rouzrun/shared';
import { CameraController } from './CameraController.js';

export type EditorHandleKind =
  | 'move_xz'
  | 'move_x'
  | 'move_z'
  | 'elev_y'
  | 'rot_ring'
  | 'len_start'
  | 'len_end'
  | 'width_r'
  | 'bank_tilt'
  | 'curve_ctrl';

export interface EditorSnapSettings {
  roadSnapEnabled: boolean;
  snapDistanceM: number;
  gridSnapEnabled: boolean;
  gridSizeM: number;
  angleSnapDeg: 0 | 5 | 15 | 45;
  connectedMode: ConnectedEditMode;
  bypassSnap: boolean;
  defaultElevationY: number;
}

export interface PaletteDropResult {
  valid: boolean;
  snapped: boolean;
  position: Vec3;
  rotationY: number;
  width: number;
  bankingDeg: number;
  targetPieceId?: string;
  targetKey?: string;
}

interface ActiveDragState {
  kind: EditorHandleKind | 'piece_xz';
  primaryId: string;
  beforePieces: EditorPieceInstance[];
  workingPieces: EditorPieceInstance[];
  startPlanePoint: THREE.Vector3;
  startScreenNdcY: number;
  startPiece: EditorPieceInstance;
  prevExitPos: Vec3;
  prevExitYaw: number;
  moved: boolean;
  prevSnapTargetKey: string | null;
}

function snapNumber(value: number, step: number, enabled: boolean): number {
  if (!enabled || step <= 0) return value;
  return Math.round(value / step) * step;
}

function disposeGroupMeshes(group: THREE.Group): void {
  for (const child of group.children) {
    child.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !(mesh.geometry as { userData?: { shared?: boolean } }).userData?.shared) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!(m.userData as { shared?: boolean } | undefined)?.shared) {
            m.dispose();
          }
        }
      }
    });
  }
  group.clear();
}

function makePieceLocalPreviewMesh(
  piece: EditorPieceInstance,
  colorHex: string,
  opacity: number,
  thickness = 0.6
): THREE.Group {
  const g = new THREE.Group();
  const cat = EDITOR_PIECE_CATALOG[piece.kind];
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const wireMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: Math.min(0.9, opacity + 0.35),
    wireframe: true,
  });

  if (!cat || piece.kind === 'powerup_pickup' || piece.kind === 'decor_tree' || piece.kind === 'sign_arrow') {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(piece.width * 0.45, piece.width * 0.5, Math.max(1.2, thickness), 16), mat);
    cyl.position.set(piece.position.x, piece.position.y + 0.6, piece.position.z);
    g.add(cyl);
    return g;
  }

  const pts = getPieceSplinePoints(piece);
  if (pts.length >= 2) {
    const hw = Math.max(2.5, piece.width * 0.5);
    const positions: number[] = [];
    const indices: number[] = [];
    let vBase = 0;

    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      const rx = -dz / len;
      const rz = dx / len;
      const bankRad = ((cur.bankAngle ?? 0) * Math.PI) / 180;
      const dyBank = Math.sin(bankRad) * hw;

      positions.push(
        cur.x - rx * hw, cur.y - dyBank + 0.06, cur.z - rz * hw,
        cur.x + rx * hw, cur.y + dyBank + 0.06, cur.z + rz * hw,
        cur.x - rx * hw, cur.y - dyBank - thickness, cur.z - rz * hw,
        cur.x + rx * hw, cur.y + dyBank - thickness, cur.z + rz * hw
      );

      if (i > 0) {
        const a = vBase - 4;
        const b = vBase;
        // Top
        indices.push(a, b, b + 1, a, b + 1, a + 1);
        // Left side
        indices.push(a, a + 2, b + 2, a, b + 2, b);
        // Right side
        indices.push(a + 1, b + 1, b + 3, a + 1, b + 3, a + 3);
      }
      vBase += 4;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    const wire = new THREE.Mesh(geo, wireMat);
    g.add(mesh, wire);
  } else {
    const boxGeo = new THREE.BoxGeometry(piece.width, thickness, Math.max(8, piece.length));
    const box = new THREE.Mesh(boxGeo, mat);
    box.position.set(piece.position.x, piece.position.y - thickness * 0.45, piece.position.z + piece.length * 0.5);
    box.rotation.y = piece.rotationY;
    g.add(box);
  }
  return g;
}

/**
 * Owns 3D interactive overlays, magnetic drag-and-drop previews, visual socket
 * indicators, hit proxies, and direct 3D transform/resize/curve handles for the Map Editor.
 */
export class EditorViewportController {
  readonly root = new THREE.Group();
  private hitProxyGroup = new THREE.Group();
  private connectorGroup = new THREE.Group();
  private selectionGroup = new THREE.Group();
  private handlesGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private gridHelper: THREE.GridHelper;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -14);
  private intersectVec = new THREE.Vector3();

  private activeDrag: ActiveDragState | null = null;
  private prevPaletteSnapTargetKey: string | null = null;
  private hoveredPieceId: string | null = null;
  private hoveredHandle: EditorHandleKind | null = null;

  private primarySelectedId: string | null = null;
  private selectedIds = new Set<string>();

  // Shared lightweight geometries & materials
  private sharedConnGeo = new THREE.SphereGeometry(0.68, 12, 10);
  private sharedSnapRingGeo = new THREE.TorusGeometry(1.35, 0.16, 10, 24);
  private matEntry = new THREE.MeshBasicMaterial({ color: '#22d3ee' });
  private matExit = new THREE.MeshBasicMaterial({ color: '#3b82f6' });
  private matSide = new THREE.MeshBasicMaterial({ color: '#a855f7' });
  private matMatched = new THREE.MeshBasicMaterial({ color: '#22c55e', transparent: true, opacity: 0.72 });
  private matSnapRing = new THREE.MeshBasicMaterial({ color: '#22c55e' });

  onSelectionChange?: (selectedIds: string[], primaryId: string | null) => void;
  onLiveDragPieces?: (pieces: EditorPieceInstance[]) => void;
  onCommitDrag?: (
    beforePieces: EditorPieceInstance[],
    afterPieces: EditorPieceInstance[],
    primaryId: string
  ) => void;
  onCursorWorldMove?: (pos: Vec3, snapState: 'snapped' | 'free' | 'invalid') => void;

  constructor() {
    this.root.name = 'EditorViewportController';
    (this.sharedConnGeo as unknown as { userData: { shared: boolean } }).userData = { shared: true };
    (this.sharedSnapRingGeo as unknown as { userData: { shared: boolean } }).userData = { shared: true };
    this.matEntry.userData = { shared: true };
    this.matExit.userData = { shared: true };
    this.matSide.userData = { shared: true };
    this.matMatched.userData = { shared: true };
    this.matSnapRing.userData = { shared: true };

    this.gridHelper = new THREE.GridHelper(640, 64, '#38bdf8', '#1e293b');
    this.gridHelper.position.y = 13.88;
    const gridMat = this.gridHelper.material as THREE.Material | THREE.Material[];
    const mats = Array.isArray(gridMat) ? gridMat : [gridMat];
    for (const m of mats) {
      m.transparent = true;
      m.opacity = 0.22;
    }

    this.root.add(
      this.gridHelper,
      this.hitProxyGroup,
      this.connectorGroup,
      this.selectionGroup,
      this.handlesGroup,
      this.ghostGroup
    );
  }

  dispose(): void {
    disposeGroupMeshes(this.hitProxyGroup);
    disposeGroupMeshes(this.connectorGroup);
    disposeGroupMeshes(this.selectionGroup);
    disposeGroupMeshes(this.handlesGroup);
    disposeGroupMeshes(this.ghostGroup);
    this.root.clear();
  }

  isDragging(): boolean {
    return this.activeDrag !== null;
  }

  getSelectedIds(): string[] {
    return [...this.selectedIds];
  }

  getPrimarySelectedId(): string | null {
    return this.primarySelectedId;
  }

  setSelection(ids: string[], primaryId: string | null = ids[0] ?? null): void {
    this.selectedIds = new Set(ids);
    this.primarySelectedId = primaryId && this.selectedIds.has(primaryId) ? primaryId : ids[0] ?? null;
  }

  setGridElevation(y: number, visible = true): void {
    this.gridHelper.visible = visible;
    this.gridHelper.position.y = y - 0.12;
  }

  /**
   * Rebuilds hit proxies, connector beacons, selection highlights, and 3D handles for the current project.
   */
  syncProjectVisuals(project: CustomMapProject): void {
    disposeGroupMeshes(this.hitProxyGroup);
    disposeGroupMeshes(this.connectorGroup);
    disposeGroupMeshes(this.selectionGroup);
    disposeGroupMeshes(this.handlesGroup);

    // Prune stale selections cleanly without moving camera
    const existingSet = new Set(project.pieces.map((p) => p.id));
    for (const id of [...this.selectedIds]) {
      if (!existingSet.has(id)) this.selectedIds.delete(id);
    }
    if (this.primarySelectedId && !existingSet.has(this.primarySelectedId)) {
      this.primarySelectedId = [...this.selectedIds][0] ?? null;
    }

    const proxyMat = new THREE.MeshBasicMaterial({
      visible: false,
      depthWrite: false,
    });

    // Gather all connectors to detect matched sockets
    const allConns = project.pieces.flatMap((p) => getPieceConnectors(p));

    for (const piece of project.pieces) {
      const isPrimary = piece.id === this.primarySelectedId;
      const isSelected = this.selectedIds.has(piece.id);
      const isHover = piece.id === this.hoveredPieceId;

      // 1. Raycast hit-proxy geometry covering the piece
      const pts = getPieceSplinePoints(piece);
      if (pts.length >= 2) {
        const hw = Math.max(3, piece.width * 0.52);
        const start = pts[0];
        const end = pts[pts.length - 1];
        const mid = pts[Math.floor(pts.length * 0.5)];
        const segLen = Math.max(8, Math.hypot(end.x - start.x, end.z - start.z) * 1.04);
        const segYaw = Math.atan2(end.x - start.x, end.z - start.z);
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(hw * 2, Math.max(2.6, Math.abs(end.y - start.y) + 2.6), Math.max(segLen, piece.length * 0.72)),
          proxyMat
        );
        box.position.set(mid.x, mid.y, mid.z);
        box.rotation.y = piece.angleDeg && Math.abs(piece.angleDeg) > 40 ? piece.rotationY : segYaw;
        box.userData = { editorPieceId: piece.id };
        this.hitProxyGroup.add(box);

        // Add intermediate proxies for curved / spiral pieces so clicking anywhere on the curve selects accurately
        if (pts.length >= 6) {
          for (let k = 1; k < pts.length - 1; k += Math.max(2, Math.floor(pts.length / 4))) {
            const p = pts[k];
            const sub = new THREE.Mesh(new THREE.BoxGeometry(hw * 1.9, 2.8, hw * 1.8), proxyMat);
            sub.position.set(p.x, p.y, p.z);
            sub.userData = { editorPieceId: piece.id };
            this.hitProxyGroup.add(sub);
          }
        }
      } else {
        const r = Math.max(4.5, piece.width * 0.6);
        const box = new THREE.Mesh(new THREE.BoxGeometry(r * 2, 4.5, Math.max(r * 2, piece.length)), proxyMat);
        box.position.set(piece.position.x, piece.position.y + 1.0, piece.position.z);
        box.rotation.y = piece.rotationY;
        box.userData = { editorPieceId: piece.id };
        this.hitProxyGroup.add(box);
      }

      // 2. Selection / hover highlight outline
      if (isSelected || isHover) {
        const color = isPrimary ? '#fbbf24' : isSelected ? '#38bdf8' : '#94a3b8';
        const selMesh = makePieceLocalPreviewMesh(
          piece,
          color,
          isPrimary ? 0.24 : 0.14,
          project.roadThickness ?? 0.6
        );
        this.selectionGroup.add(selMesh);
      }

      // 3. Visual connector nodes
      const conns = getPieceConnectors(piece);
      for (const c of conns) {
        const mat = c.role === 'entry' ? this.matEntry : c.role === 'exit' ? this.matExit : this.matSide;
        const orb = new THREE.Mesh(this.sharedConnGeo, mat);
        orb.position.set(c.position.x, c.position.y + 0.35, c.position.z);
        orb.scale.setScalar(c.role === 'side' ? 0.65 : isSelected ? 1.1 : 0.82);
        this.connectorGroup.add(orb);

        // Matched ring if another piece's socket touches within 2.3m & 1.8m height
        const matched = allConns.some(
          (other) =>
            other.ownerId !== c.ownerId &&
            Math.hypot(other.position.x - c.position.x, other.position.z - c.position.z) < 2.3 &&
            Math.abs(other.position.y - c.position.y) < 1.8
        );
        if (matched && c.role !== 'side') {
          const halo = new THREE.Mesh(this.sharedSnapRingGeo, this.matMatched);
          halo.rotation.x = Math.PI / 2;
          halo.position.set(c.position.x, c.position.y + 0.28, c.position.z);
          halo.scale.setScalar(0.65);
          this.connectorGroup.add(halo);
        }
      }

      // 4. Direct 3D handles on primary selected piece
      if (isPrimary) {
        this.buildHandlesForPiece(piece);
      }
    }
  }

  private buildHandlesForPiece(piece: EditorPieceInstance): void {
    const px = piece.position.x;
    const py = piece.position.y + 0.5;
    const pz = piece.position.z;

    const addHandle = (
      mesh: THREE.Object3D,
      kind: EditorHandleKind,
      pos: Vec3,
      rotY = 0
    ): void => {
      mesh.position.set(pos.x, pos.y, pos.z);
      mesh.rotation.y = rotY;
      mesh.traverse((o) => {
        o.userData = { editorHandleKind: kind, editorPieceId: piece.id };
      });
      this.handlesGroup.add(mesh);
    };

    const isHoverH = (k: EditorHandleKind) => this.hoveredHandle === k;

    // Ground XZ move ring + translucent disc
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(2.8, 2.8, 0.25, 24),
      new THREE.MeshBasicMaterial({
        color: isHoverH('move_xz') ? '#67e8f9' : '#22d3ee',
        transparent: true,
        opacity: isHoverH('move_xz') ? 0.55 : 0.34,
      })
    );
    addHandle(disc, 'move_xz', { x: px, y: py + 0.1, z: pz });

    // 360° Rotation Ring around pivot
    const rotRing = new THREE.Mesh(
      new THREE.TorusGeometry(Math.max(4.6, piece.width * 0.44), isHoverH('rot_ring') ? 0.34 : 0.24, 10, 40),
      new THREE.MeshBasicMaterial({ color: isHoverH('rot_ring') ? '#4ade80' : '#10b981' })
    );
    rotRing.rotation.x = Math.PI / 2;
    addHandle(rotRing, 'rot_ring', { x: px, y: py + 0.22, z: pz });

    // Elevation Y vertical arrow
    const elevGroup = new THREE.Group();
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 3.6, 10),
      new THREE.MeshBasicMaterial({ color: isHoverH('elev_y') ? '#7dd3fc' : '#0ea5e9' })
    );
    stem.position.y = 1.8;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.68, 1.35, 12),
      new THREE.MeshBasicMaterial({ color: '#bae6fd' })
    );
    tip.position.y = 4.0;
    elevGroup.add(stem, tip);
    addHandle(elevGroup, 'elev_y', { x: px, y: py + 0.2, z: pz });

    // X and Z Axis arrows
    const arrowX = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.4, 10),
      new THREE.MeshBasicMaterial({ color: isHoverH('move_x') ? '#fca5a5' : '#ef4444' })
    );
    arrowX.rotation.z = -Math.PI / 2;
    addHandle(arrowX, 'move_x', { x: px + 4.4, y: py + 0.6, z: pz });

    const arrowZ = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.4, 10),
      new THREE.MeshBasicMaterial({ color: isHoverH('move_z') ? '#93c5fd' : '#3b82f6' })
    );
    arrowZ.rotation.x = Math.PI / 2;
    addHandle(arrowZ, 'move_z', { x: px, y: py + 0.6, z: pz + 4.4 });

    // Start & End Resize Handles (for linear / curve / ramp / bridge pieces)
    const eps = getPieceEndpoints(piece);
    const cat = EDITOR_PIECE_CATALOG[piece.kind];
    if (cat && !['gameplay', 'decor', 'intersections'].includes(cat.category)) {
      const endSphere = new THREE.Mesh(
        new THREE.SphereGeometry(isHoverH('len_end') ? 0.98 : 0.78, 14, 12),
        new THREE.MeshBasicMaterial({ color: '#fb923c' })
      );
      addHandle(endSphere, 'len_end', {
        x: eps.exit.position.x,
        y: eps.exit.position.y + 1.0,
        z: eps.exit.position.z,
      });

      const startSphere = new THREE.Mesh(
        new THREE.SphereGeometry(isHoverH('len_start') ? 0.92 : 0.72, 14, 12),
        new THREE.MeshBasicMaterial({ color: '#facc15' })
      );
      addHandle(startSphere, 'len_start', {
        x: eps.entry.position.x,
        y: eps.entry.position.y + 1.0,
        z: eps.entry.position.z,
      });
    }

    // Width Handle on right side
    if (cat && cat.category !== 'decor') {
      const hw = piece.width * 0.5 + 1.2;
      const midX = (eps.entry.position.x + eps.exit.position.x) * 0.5;
      const midY = (eps.entry.position.y + eps.exit.position.y) * 0.5;
      const midZ = (eps.entry.position.z + eps.exit.position.z) * 0.5;
      const rx = Math.cos(piece.rotationY);
      const rz = -Math.sin(piece.rotationY);

      const widthTab = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.75, 1.8),
        new THREE.MeshBasicMaterial({ color: isHoverH('width_r') ? '#f472b6' : '#ec4899' })
      );
      addHandle(
        widthTab,
        'width_r',
        { x: midX + rx * hw, y: midY + 0.8, z: midZ + rz * hw },
        piece.rotationY
      );

      // Banking Tilt handle above left side
      const bankTab = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.75, 0),
        new THREE.MeshBasicMaterial({ color: isHoverH('bank_tilt') ? '#bef264' : '#84cc16' })
      );
      addHandle(
        bankTab,
        'bank_tilt',
        { x: midX - rx * hw, y: midY + 1.4, z: midZ - rz * hw },
        piece.rotationY
      );
    }

    // Curvature handle for curved / spiral / banked / S-curve pieces
    if (
      Math.abs(piece.angleDeg) > 0 ||
      piece.kind.startsWith('curve_') ||
      piece.kind === 's_curve' ||
      piece.kind === 'double_s' ||
      piece.kind === 'banked_curve'
    ) {
      const pts = getPieceSplinePoints(piece);
      const midPt = pts[Math.floor(pts.length * 0.5)] ?? piece.position;
      const curveKnob = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.9, 0),
        new THREE.MeshBasicMaterial({ color: isHoverH('curve_ctrl') ? '#c4b5fd' : '#8b5cf6' })
      );
      addHandle(curveKnob, 'curve_ctrl', { x: midPt.x, y: midPt.y + 2.3, z: midPt.z });
    }
  }

  /**
   * Computes a world drop coordinate from mouse NDC onto either existing road proxies or the active elevation plane.
   */
  private pickWorldPoint(
    ndcX: number,
    ndcY: number,
    camera: THREE.Camera,
    planeY: number
  ): THREE.Vector3 {
    this.pointerNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    this.dragPlane.set(new THREE.Vector3(0, 1, 0), -planeY);
    const out = new THREE.Vector3(0, planeY, 0);
    this.raycaster.ray.intersectPlane(this.dragPlane, out);
    // Clamp extreme horizon raycasts so dragging near sky doesn't fling miles away
    out.x = clamp(out.x, -900, 900);
    out.z = clamp(out.z, -900, 900);
    return out;
  }

  /**
   * Live Ghost Preview while dragging a piece from the sidebar palette into the 3D viewport.
   */
  updatePaletteDragPreview(
    kind: EditorPieceKind,
    ndcX: number,
    ndcY: number,
    camera: THREE.Camera,
    project: CustomMapProject,
    snapOpts: EditorSnapSettings,
    preferredYaw = 0
  ): PaletteDropResult {
    disposeGroupMeshes(this.ghostGroup);
    const hitPt = this.pickWorldPoint(ndcX, ndcY, camera, snapOpts.defaultElevationY);
    let candPos: Vec3 = {
      x: snapNumber(hitPt.x, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap),
      y: snapOpts.defaultElevationY,
      z: snapNumber(hitPt.z, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap),
    };
    let yaw = preferredYaw;
    if (snapOpts.angleSnapDeg > 0 && !snapOpts.bypassSnap) {
      const stepRad = (snapOpts.angleSnapDeg * Math.PI) / 180;
      yaw = Math.round(yaw / stepRad) * stepRad;
    }

    const cat = EDITOR_PIECE_CATALOG[kind];
    const allowRoadSnap =
      snapOpts.roadSnapEnabled &&
      !snapOpts.bypassSnap &&
      cat &&
      cat.category !== 'decor';

    let snapped = false;
    let width = cat?.defaultWidth ?? 15;
    let bankingDeg = 0;
    let targetPieceId: string | undefined;
    let targetKey: string | undefined;

    if (allowRoadSnap) {
      const snap = findBestMagneticSnap({
        candidatePos: candPos,
        existingPieces: project.pieces,
        maxDist: snapOpts.snapDistanceM,
        bypassSnap: snapOpts.bypassSnap,
        prevTargetKey: this.prevPaletteSnapTargetKey,
      });
      if (snap.snapped) {
        snapped = true;
        candPos = { ...snap.position };
        yaw = snap.rotationY;
        width = snap.width || width;
        bankingDeg = snap.bankingDeg || 0;
        targetPieceId = snap.targetPieceId;
        targetKey = snap.targetKey;
        this.prevPaletteSnapTargetKey = snap.targetKey ?? null;
      } else {
        this.prevPaletteSnapTargetKey = null;
      }
    } else {
      this.prevPaletteSnapTargetKey = null;
    }

    const previewPiece = createDefaultEditorPiece(kind, {
      position: candPos,
      rotationY: yaw,
      width,
      bankingDeg,
    });

    // Overlap sanity check (same exact spot as non-snapped existing piece pivot)
    const tooCloseOverlap =
      !snapped &&
      project.pieces.some(
        (other) =>
          Math.hypot(other.position.x - candPos.x, other.position.z - candPos.z) < 2.2 &&
          Math.abs(other.position.y - candPos.y) < 1.2 &&
          cat.category !== 'gameplay' &&
          cat.category !== 'decor'
      );

    const valid = !tooCloseOverlap;
    const tintColor = !valid ? '#ef4444' : snapped ? '#22c55e' : '#eab308';
    const previewMesh = makePieceLocalPreviewMesh(previewPiece, tintColor, 0.56, project.roadThickness ?? 0.6);
    this.ghostGroup.add(previewMesh);

    if (snapped) {
      const ring = new THREE.Mesh(this.sharedSnapRingGeo, this.matSnapRing);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(candPos.x, candPos.y + 0.35, candPos.z);
      ring.scale.setScalar(1.35);
      this.ghostGroup.add(ring);
    }

    this.onCursorWorldMove?.(candPos, !valid ? 'invalid' : snapped ? 'snapped' : 'free');
    return { valid, snapped, position: candPos, rotationY: yaw, width, bankingDeg, targetPieceId, targetKey };
  }

  clearGhostPreview(): void {
    disposeGroupMeshes(this.ghostGroup);
    this.prevPaletteSnapTargetKey = null;
  }

  /**
   * Handles left-click / left-drag inside the 3D viewport: checks 3D handles first, then road pieces.
   */
  beginPointerDown(
    ndcX: number,
    ndcY: number,
    camera: THREE.Camera,
    project: CustomMapProject,
    shiftKey: boolean
  ): { consumed: boolean } {
    this.pointerNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerNdc, camera);

    // 1. Check 3D Handles
    const handleHits = this.raycaster.intersectObjects(this.handlesGroup.children, true);
    if (handleHits.length > 0) {
      const hData = handleHits[0].object.userData as {
        editorHandleKind?: EditorHandleKind;
        editorPieceId?: string;
      };
      if (hData.editorHandleKind && hData.editorPieceId) {
        const targetPiece = project.pieces.find((p) => p.id === hData.editorPieceId);
        if (targetPiece) {
          const eps = getPieceEndpoints(targetPiece);
          const hitPlanePt = this.pickWorldPoint(ndcX, ndcY, camera, targetPiece.position.y);
          this.activeDrag = {
            kind: hData.editorHandleKind,
            primaryId: targetPiece.id,
            beforePieces: structuredClone(project.pieces),
            workingPieces: structuredClone(project.pieces),
            startPlanePoint: hitPlanePt,
            startScreenNdcY: ndcY,
            startPiece: structuredClone(targetPiece),
            prevExitPos: { ...eps.exit.position },
            prevExitYaw: eps.exit.yaw,
            moved: false,
            prevSnapTargetKey: null,
          };
          return { consumed: true };
        }
      }
    }

    // 2. Check Road Hit Proxies
    const pieceHits = this.raycaster.intersectObjects(this.hitProxyGroup.children, true);
    if (pieceHits.length > 0) {
      const pData = pieceHits[0].object.userData as { editorPieceId?: string };
      if (pData.editorPieceId) {
        const id = pData.editorPieceId;
        if (shiftKey) {
          if (this.selectedIds.has(id)) {
            this.selectedIds.delete(id);
            if (this.primarySelectedId === id) {
              this.primarySelectedId = [...this.selectedIds][0] ?? null;
            }
          } else {
            this.selectedIds.add(id);
            this.primarySelectedId = id;
          }
          this.onSelectionChange?.([...this.selectedIds], this.primarySelectedId);
          return { consumed: true };
        }

        if (!this.selectedIds.has(id)) {
          this.selectedIds = new Set([id]);
        }
        this.primarySelectedId = id;
        this.onSelectionChange?.([...this.selectedIds], this.primarySelectedId);

        const targetPiece = project.pieces.find((p) => p.id === id);
        if (targetPiece) {
          const eps = getPieceEndpoints(targetPiece);
          const hitPlanePt = this.pickWorldPoint(ndcX, ndcY, camera, targetPiece.position.y);
          this.activeDrag = {
            kind: 'piece_xz',
            primaryId: id,
            beforePieces: structuredClone(project.pieces),
            workingPieces: structuredClone(project.pieces),
            startPlanePoint: hitPlanePt,
            startScreenNdcY: ndcY,
            startPiece: structuredClone(targetPiece),
            prevExitPos: { ...eps.exit.position },
            prevExitYaw: eps.exit.yaw,
            moved: false,
            prevSnapTargetKey: null,
          };
          return { consumed: true };
        }
      }
    }

    // Clicked empty sky/void -> clear selection unless Shift held
    if (!shiftKey && this.selectedIds.size > 0) {
      this.selectedIds.clear();
      this.primarySelectedId = null;
      this.onSelectionChange?.([], null);
    }
    return { consumed: false };
  }

  /**
   * Updates hover highlight when idle, or applies smooth direct handle/piece manipulation during drag.
   */
  handlePointerMove(
    ndcX: number,
    ndcY: number,
    camera: THREE.Camera,
    project: CustomMapProject,
    snapOpts: EditorSnapSettings
  ): boolean {
    if (!this.activeDrag) {
      this.pointerNdc.set(ndcX, ndcY);
      this.raycaster.setFromCamera(this.pointerNdc, camera);
      const hHits = this.raycaster.intersectObjects(this.handlesGroup.children, true);
      const nextHandle = (hHits[0]?.object.userData as { editorHandleKind?: EditorHandleKind } | undefined)?.editorHandleKind ?? null;
      const pHits = nextHandle ? [] : this.raycaster.intersectObjects(this.hitProxyGroup.children, true);
      const nextPiece = (pHits[0]?.object.userData as { editorPieceId?: string } | undefined)?.editorPieceId ?? null;
      if (nextHandle !== this.hoveredHandle || nextPiece !== this.hoveredPieceId) {
        this.hoveredHandle = nextHandle;
        this.hoveredPieceId = nextPiece;
        this.syncProjectVisuals(project);
      }
      return false;
    }

    const drag = this.activeDrag;
    const basePiece = drag.startPiece;
    const nextPieces = structuredClone(drag.beforePieces);
    const edited = nextPieces.find((p) => p.id === drag.primaryId);
    if (!edited) return false;

    const planePt = this.pickWorldPoint(ndcX, ndcY, camera, basePiece.position.y);
    const dx = planePt.x - drag.startPlanePoint.x;
    const dz = planePt.z - drag.startPlanePoint.z;
    const screenDy = ndcY - drag.startScreenNdcY;

    let didSnap = false;
    disposeGroupMeshes(this.ghostGroup);

    if (drag.kind === 'piece_xz' || drag.kind === 'move_xz') {
      if (Math.hypot(dx, dz) > 0.15) drag.moved = true;

      if (this.selectedIds.size > 1 && drag.kind === 'piece_xz') {
        // Group XZ translation
        const deltaX = snapNumber(dx, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap);
        const deltaZ = snapNumber(dz, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap);
        translatePiecesGroup(nextPieces, new Set(this.selectedIds), deltaX, 0, deltaZ);
        drag.workingPieces = nextPieces;
        this.onLiveDragPieces?.(nextPieces);
        this.onCursorWorldMove?.(edited.position, 'free');
        return true;
      }

      let targetX = snapNumber(basePiece.position.x + dx, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap);
      let targetZ = snapNumber(basePiece.position.z + dz, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap);
      let targetY = basePiece.position.y;
      let targetYaw = basePiece.rotationY;

      if (snapOpts.roadSnapEnabled && !snapOpts.bypassSnap) {
        const snap = findBestMagneticSnap({
          candidatePos: { x: targetX, y: targetY, z: targetZ },
          existingPieces: nextPieces,
          excludeIds: new Set([edited.id]),
          maxDist: snapOpts.snapDistanceM,
          bypassSnap: snapOpts.bypassSnap,
          prevTargetKey: drag.prevSnapTargetKey,
        });
        if (snap.snapped) {
          didSnap = true;
          targetX = snap.position.x;
          targetY = snap.position.y;
          targetZ = snap.position.z;
          targetYaw = snap.rotationY;
          drag.prevSnapTargetKey = snap.targetKey ?? null;
          const ring = new THREE.Mesh(this.sharedSnapRingGeo, this.matSnapRing);
          ring.rotation.x = Math.PI / 2;
          ring.position.set(targetX, targetY + 0.38, targetZ);
          this.ghostGroup.add(ring);
        } else {
          drag.prevSnapTargetKey = null;
        }
      }

      edited.position.x = targetX;
      edited.position.y = targetY;
      edited.position.z = targetZ;
      edited.rotationY = targetYaw;
    } else if (drag.kind === 'move_x') {
      drag.moved = true;
      edited.position.x = snapNumber(basePiece.position.x + dx, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap);
    } else if (drag.kind === 'move_z') {
      drag.moved = true;
      edited.position.z = snapNumber(basePiece.position.z + dz, snapOpts.gridSizeM, snapOpts.gridSnapEnabled && !snapOpts.bypassSnap);
    } else if (drag.kind === 'elev_y') {
      drag.moved = true;
      const rawY = clamp(basePiece.position.y + screenDy * 32, -8, 140);
      edited.position.y = snapOpts.gridSnapEnabled && !snapOpts.bypassSnap ? Math.round(rawY * 2) / 2 : Number(rawY.toFixed(2));
    } else if (drag.kind === 'rot_ring') {
      drag.moved = true;
      const ang = Math.atan2(planePt.x - basePiece.position.x, planePt.z - basePiece.position.z);
      const startAng = Math.atan2(drag.startPlanePoint.x - basePiece.position.x, drag.startPlanePoint.z - basePiece.position.z);
      let nextYaw = basePiece.rotationY + (ang - startAng);
      if (snapOpts.angleSnapDeg > 0 && !snapOpts.bypassSnap) {
        const step = (snapOpts.angleSnapDeg * Math.PI) / 180;
        nextYaw = Math.round(nextYaw / step) * step;
      }
      edited.rotationY = nextYaw;
    } else if (drag.kind === 'len_end') {
      drag.moved = true;
      const vx = planePt.x - basePiece.position.x;
      const vz = planePt.z - basePiece.position.z;
      const nextLen = clamp(Math.hypot(vx, vz), 8, 180);
      edited.length = Number(nextLen.toFixed(1));
      if (Math.abs(vx) + Math.abs(vz) > 1.5 && Math.abs(basePiece.angleDeg) < 2) {
        let nextYaw = Math.atan2(vx, vz);
        if (snapOpts.angleSnapDeg > 0 && !snapOpts.bypassSnap) {
          const step = (snapOpts.angleSnapDeg * Math.PI) / 180;
          nextYaw = Math.round(nextYaw / step) * step;
        }
        edited.rotationY = nextYaw;
      }
    } else if (drag.kind === 'len_start') {
      drag.moved = true;
      const eps = getPieceEndpoints(basePiece);
      const ex = eps.exit.position.x;
      const ez = eps.exit.position.z;
      const vx = ex - planePt.x;
      const vz = ez - planePt.z;
      const nextLen = clamp(Math.hypot(vx, vz), 8, 180);
      edited.position.x = planePt.x;
      edited.position.z = planePt.z;
      edited.length = Number(nextLen.toFixed(1));
      if (Math.abs(vx) + Math.abs(vz) > 1.5) {
        edited.rotationY = Math.atan2(vx, vz);
      }
    } else if (drag.kind === 'width_r') {
      drag.moved = true;
      const eps = getPieceEndpoints(basePiece);
      const midX = (eps.entry.position.x + eps.exit.position.x) * 0.5;
      const midZ = (eps.entry.position.z + eps.exit.position.z) * 0.5;
      const rx = Math.cos(basePiece.rotationY);
      const rz = -Math.sin(basePiece.rotationY);
      const sideProj = (planePt.x - midX) * rx + (planePt.z - midZ) * rz;
      edited.width = Number(clamp(Math.abs(sideProj) * 2, 6, 26).toFixed(1));
    } else if (drag.kind === 'bank_tilt') {
      drag.moved = true;
      edited.bankingDeg = Math.round(clamp(basePiece.bankingDeg + screenDy * 65, -28, 28));
    } else if (drag.kind === 'curve_ctrl') {
      drag.moved = true;
      if (edited.kind === 's_curve' || edited.kind === 'double_s') {
        edited.radius = Number(clamp((basePiece.radius || 28) + dx * 0.8 + dz * 0.8, 12, 95).toFixed(1));
      } else {
        const deltaBend = clamp((dx - dz) * 2.2, -160, 160);
        edited.angleDeg = Math.round(clamp((basePiece.angleDeg || 45) + deltaBend, -180, 180));
        edited.radius = Number(clamp((basePiece.radius || 28) + screenDy * 40, 14, 100).toFixed(1));
      }
    }

    if (drag.kind !== 'piece_xz' || this.selectedIds.size <= 1) {
      applyConnectedPieceEdit(
        nextPieces,
        edited.id,
        drag.prevExitPos,
        drag.prevExitYaw,
        snapOpts.connectedMode
      );
    }

    drag.workingPieces = nextPieces;
    this.onLiveDragPieces?.(nextPieces);
    this.onCursorWorldMove?.(edited.position, didSnap ? 'snapped' : 'free');
    return true;
  }

  finishPointerUp(): boolean {
    if (!this.activeDrag) return false;
    const drag = this.activeDrag;
    this.activeDrag = null;
    disposeGroupMeshes(this.ghostGroup);
    if (drag.moved) {
      this.onCommitDrag?.(drag.beforePieces, drag.workingPieces, drag.primaryId);
    }
    return true;
  }

  focusSelection(project: CustomMapProject, camCtrl: CameraController): void {
    const piece = project.pieces.find((p) => p.id === this.primarySelectedId) ?? project.pieces[0];
    if (!piece) return;
    camCtrl.focusBuildingOn(piece.position.x, piece.position.y, piece.position.z);
  }

  frameAll(project: CustomMapProject, camCtrl: CameraController): void {
    if (project.pieces.length === 0) {
      camCtrl.focusBuildingOn(0, 14, 16);
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (const p of project.pieces) {
      const pts = getPieceSplinePoints(p);
      const list = pts.length > 0 ? pts : [p.position];
      for (const pt of list) {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.z < minZ) minZ = pt.z;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
        if (pt.z > maxZ) maxZ = pt.z;
      }
    }
    camCtrl.frameBuildingBounds({ x: minX, y: minY, z: minZ }, { x: maxX, y: maxY, z: maxZ });
  }
}
