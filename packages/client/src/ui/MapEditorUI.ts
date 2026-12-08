import {
  ConnectedEditMode,
  CustomMapProject,
  DEFAULT_ROAD_THICKNESS,
  EDITOR_MAX_JSON_BYTES,
  EDITOR_MAX_PIECES,
  EDITOR_PIECE_CATALOG,
  EditorPieceCategory,
  EditorPieceInstance,
  EditorPieceKind,
  MAX_ROAD_THICKNESS,
  MIN_ROAD_THICKNESS,
  MapTheme,
  RoadValidationIssue,
  TrackDefinition,
  Vec3,
  clamp,
  compileCustomMapProject,
  createDefaultEditorPiece,
  createEmptyMapProject,
  duplicatePiecesGroup,
  findBestMagneticSnap,
  getPieceConnectors,
  migrateCustomMapProject,
  validateCustomMapProject,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { GameEngine } from '../engine/GameEngine.js';
import { EditorCameraSnapshot, EditorViewPreset } from '../graphics/CameraController.js';
import { EditorSnapSettings } from '../graphics/EditorViewportController.js';
import { getRoadPieceThumbnail } from '../graphics/RoadThumbnailRenderer.js';
import { t } from '../i18n/i18n.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { showToast } from './Toast.js';

export const CUSTOM_MAPS_STORAGE_KEY = 'rouzrun_custom_maps_v1';
const CUSTOM_MAPS_V1_BACKUP_KEY = 'rouzrun_custom_maps_v1_backup';

export type TestDriveSpawnChoice = 'start_grid' | 'selected_piece' | 'selected_checkpoint';

const CATEGORY_ORDER: Array<{ id: EditorPieceCategory; icon: string; fallbackLabel: string }> = [
  { id: 'straight', icon: '🛣️', fallbackLabel: 'Straight' },
  { id: 'curves', icon: '↪️', fallbackLabel: 'Curves' },
  { id: 'intersections', icon: '➕', fallbackLabel: 'Junctions' },
  { id: 'ramps', icon: '📐', fallbackLabel: 'Ramps' },
  { id: 'bridges', icon: '🌉', fallbackLabel: 'Bridges' },
  { id: 'start_finish', icon: '🏁', fallbackLabel: 'Start/Finish' },
  { id: 'checkpoints', icon: '🚩', fallbackLabel: 'Checkpoints' },
  { id: 'stunts', icon: '🌀', fallbackLabel: 'Stunts' },
  { id: 'gameplay', icon: '⚡', fallbackLabel: 'Gameplay' },
  { id: 'decor', icon: '🌲', fallbackLabel: 'Decor' },
];

const THEME_LABELS: Record<MapTheme, string> = {
  sky_islands: 'Sky Islands',
  candy_chaos: 'Candy Chaos',
  lava_factory: 'Lava Factory',
  neon_city: 'Neon City',
  frozen_madness: 'Frozen Madness',
  jungle_ruins: 'Jungle Ruins',
  space_station: 'Space Station',
  toy_room: 'Toy Room',
  pirate_island: 'Pirate Island',
  cartoon_city: 'Cartoon City',
};

function injectEditorStylesOnce(): void {
  if (typeof document === 'undefined' || document.getElementById('rr-pro-editor-styles')) return;
  const style = document.createElement('style');
  style.id = 'rr-pro-editor-styles';
  style.textContent = `
    .rr-ed-root { position:fixed; inset:0; pointer-events:none; display:flex; flex-direction:column; justify-content:space-between; font-family:inherit; z-index:20; color:#f8fafc; }
    .rr-ed-bar { pointer-events:auto; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; background:rgba(15,23,42,0.92); backdrop-filter:blur(10px); border-bottom:1px solid rgba(148,163,184,0.22); flex-wrap:wrap; }
    .rr-ed-group { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
    .rr-ed-mid { flex:1; display:flex; justify-content:space-between; align-items:stretch; overflow:hidden; position:relative; min-height:0; }
    .rr-ed-sidebar { pointer-events:auto; width:264px; max-width:28vw; background:rgba(15,23,42,0.9); backdrop-filter:blur(10px); border-right:1px solid rgba(148,163,184,0.2); display:flex; flex-direction:column; transition:width .18s ease, transform .18s ease; overflow:hidden; }
    .rr-ed-sidebar.collapsed { width:44px; }
    .rr-ed-right { pointer-events:auto; width:260px; max-width:28vw; background:rgba(15,23,42,0.9); backdrop-filter:blur(10px); border-left:1px solid rgba(148,163,184,0.2); display:flex; flex-direction:column; overflow-y:auto; padding:10px; gap:10px; }
    .rr-ed-cats { display:flex; flex-wrap:wrap; gap:4px; padding:8px; border-bottom:1px solid rgba(148,163,184,0.16); }
    .rr-ed-cat-btn { padding:4px 7px; font-size:11px; border-radius:7px; border:1px solid rgba(148,163,184,0.25); background:rgba(30,41,59,0.75); color:#cbd5e1; cursor:pointer; white-space:nowrap; }
    .rr-ed-cat-btn.active { background:#0284c7; color:#fff; border-color:#38bdf8; font-weight:700; }
    .rr-ed-palette { flex:1; overflow-y:auto; padding:8px; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; align-content:start; }
    .rr-ed-tile { display:flex; flex-direction:column; gap:4px; background:rgba(30,41,59,0.85); border:1.5px solid rgba(148,163,184,0.24); border-radius:10px; padding:6px; cursor:grab; user-select:none; transition:border-color .14s, transform .12s; touch-action:none; }
    .rr-ed-tile:hover { border-color:#38bdf8; transform:translateY(-1px); }
    .rr-ed-tile img { width:100%; height:66px; object-fit:cover; border-radius:6px; pointer-events:none; background:#0f172a; }
    .rr-ed-tile-title { font-size:11px; font-weight:600; color:#e2e8f0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:center; }
    .rr-ed-camhud { pointer-events:auto; position:absolute; top:10px; left:10px; max-width:calc(100% - 166px); flex-wrap:wrap; display:flex; align-items:center; gap:5px; padding:5px 9px; border-radius:12px; background:rgba(15,23,42,0.86); border:1px solid rgba(148,163,184,0.25); font-size:12px; }
    .rr-ed-viewcube { pointer-events:auto; position:absolute; top:10px; right:10px; display:flex; flex-direction:column; gap:4px; align-items:center; padding:6px; border-radius:10px; background:rgba(15,23,42,0.86); border:1px solid rgba(56,189,248,0.35); }
    .rr-ed-cursorpill { pointer-events:none; position:absolute; bottom:10px; left:50%; transform:translateX(-50%); padding:4px 12px; border-radius:999px; background:rgba(15,23,42,0.85); border:1px solid rgba(148,163,184,0.3); font-size:11px; color:#cbd5e1; }
    .rr-ed-dragbadge { position:fixed; pointer-events:none; z-index:999; padding:4px 9px; border-radius:8px; background:rgba(15,23,42,0.92); border:1.5px solid #38bdf8; color:#fff; font-size:12px; font-weight:700; display:none; box-shadow:0 8px 24px rgba(0,0,0,0.45); transform:translate(14px, 14px); }
    .rr-ed-btn { padding:5px 10px; border-radius:8px; border:1px solid rgba(148,163,184,0.3); background:rgba(30,41,59,0.9); color:#f8fafc; font-size:12px; font-weight:600; cursor:pointer; }
    .rr-ed-btn:hover { border-color:#38bdf8; }
    .rr-ed-btn.primary { background:linear-gradient(135deg,#0284c7,#2563eb); border-color:#38bdf8; }
    .rr-ed-btn.success { background:linear-gradient(135deg,#16a34a,#15803d); border-color:#4ade80; }
    .rr-ed-btn.danger { background:rgba(220,38,38,0.85); border-color:#f87171; }
    .rr-ed-btn.active { background:#0284c7; border-color:#7dd3fc; }
    .rr-ed-input, .rr-ed-select { background:#0f172a; color:#f8fafc; border:1px solid rgba(148,163,184,0.32); border-radius:6px; padding:4px 7px; font-size:12px; }
    .rr-ed-card { background:rgba(30,41,59,0.72); border:1px solid rgba(148,163,184,0.2); border-radius:10px; padding:8px; display:flex; flex-direction:column; gap:6px; }
    .rr-ed-row { display:flex; align-items:center; justify-content:space-between; gap:6px; font-size:12px; }
    .rr-ed-issue { text-align:left; width:100%; padding:5px 7px; border-radius:6px; font-size:11px; cursor:pointer; border:1px solid rgba(255,255,255,0.12); background:rgba(15,23,42,0.8); color:#e2e8f0; }
    .rr-ed-issue.error { border-color:#f87171; color:#fecaca; }
    .rr-ed-issue.warning { border-color:#fbbf24; color:#fef08a; }
    .rr-ed-status { padding:4px 10px; border-radius:999px; font-size:11px; font-weight:800; cursor:pointer; }
    .rr-ed-status.ready { background:rgba(22,163,74,0.25); border:1px solid #4ade80; color:#86efac; }
    .rr-ed-status.warnings { background:rgba(217,119,6,0.28); border:1px solid #fbbf24; color:#fde68a; }
    .rr-ed-status.invalid { background:rgba(220,38,38,0.28); border:1px solid #f87171; color:#fecaca; }
  `;
  document.head.appendChild(style);
}

export function loadSavedCustomMaps(): CustomMapProject[] {
  try {
    const rawStr = localStorage.getItem(CUSTOM_MAPS_STORAGE_KEY);
    if (!rawStr) return [];
    const parsed = JSON.parse(rawStr);
    if (!Array.isArray(parsed)) return [];
    let needsMigrationBackup = false;
    const migrated: CustomMapProject[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      if (!item.schemaVersion || item.schemaVersion < 2) needsMigrationBackup = true;
      migrated.push(migrateCustomMapProject(item as CustomMapProject));
    }
    if (needsMigrationBackup && !localStorage.getItem(CUSTOM_MAPS_V1_BACKUP_KEY)) {
      localStorage.setItem(CUSTOM_MAPS_V1_BACKUP_KEY, rawStr);
    }
    return migrated;
  } catch {
    return [];
  }
}

export function saveCustomMapProjects(list: CustomMapProject[]): void {
  try {
    localStorage.setItem(CUSTOM_MAPS_STORAGE_KEY, JSON.stringify(list.slice(0, 24)));
  } catch {
    // ignore storage quota errors
  }
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class MapEditorController {
  project: CustomMapProject;
  private undoStack: EditorPieceInstance[][] = [];
  private redoStack: EditorPieceInstance[][] = [];

  private activeCategory: EditorPieceCategory = 'straight';
  private searchQuery = '';
  private sidebarCollapsed = false;

  snapSettings: EditorSnapSettings = {
    roadSnapEnabled: true,
    snapDistanceM: 7.5,
    gridSnapEnabled: false,
    gridSizeM: 2,
    angleSnapDeg: 15,
    connectedMode: 'preserve_connected',
    bypassSnap: false,
    defaultElevationY: 14,
  };

  private spawnChoice: TestDriveSpawnChoice = 'start_grid';
  private container: HTMLElement | null = null;
  private paletteDragKind: EditorPieceKind | null = null;
  private paletteDragStartX = 0;
  private paletteDragStartY = 0;
  private paletteDragMoved = false;
  private dragBadgeEl: HTMLDivElement | null = null;
  private cursorPillEl: HTMLDivElement | null = null;
  private lastDropCoord: Vec3 | null = null;
  private lastDropYaw = 0;
  private lastDropValid = true;
  private lastDropWidth = 15;
  private lastDropBanking = 0;
  private lastCompiledTrack: TrackDefinition;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;

  constructor(
    private engine: GameEngine,
    private audio: AudioManager,
    private net: NetworkClient,
    private onTestDrive: (
      track: TrackDefinition,
      spawnOverride?: { position: Vec3; yaw: number },
      returnToEditor?: () => void
    ) => void,
    private onExit: () => void,
    initialProject?: CustomMapProject
  ) {
    injectEditorStylesOnce();
    const saved = loadSavedCustomMaps();
    this.project = initialProject
      ? migrateCustomMapProject(structuredClone(initialProject))
      : saved[0]
        ? structuredClone(saved[0])
        : createEmptyMapProject();

    this.lastCompiledTrack = compileCustomMapProject(this.project);
    this.engine.editorViewport.setSelection(
      this.project.pieces[0] ? [this.project.pieces[0].id] : [],
      this.project.pieces[0]?.id ?? null
    );

    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundPointerMove = this.handleWindowPointerMove.bind(this);
    this.boundPointerUp = this.handleWindowPointerUp.bind(this);
  }

  private bindViewportCallbacks(): void {
    this.engine.getEditorSnapSettings = () => ({ ...this.snapSettings });

    this.engine.editorViewport.onSelectionChange = () => {
      if (this.container) {
        this.engine.editorViewport.syncProjectVisuals(this.project);
        this.renderRightInspectorOnly();
      }
    };

    this.engine.editorViewport.onLiveDragPieces = (livePieces) => {
      this.project.pieces = livePieces;
      this.project.updatedAt = Date.now();
      this.lastCompiledTrack = compileCustomMapProject(this.project);
      this.engine.refreshCustomMapEditor(this.project, this.lastCompiledTrack);
      this.renderRightInspectorOnly();
    };

    this.engine.editorViewport.onCommitDrag = (beforePieces, afterPieces) => {
      this.undoStack.push(beforePieces);
      if (this.undoStack.length > 50) this.undoStack.shift();
      this.redoStack.length = 0;
      this.project.pieces = afterPieces;
      this.project.updatedAt = Date.now();
      this.rebuildAndSync(true);
    };

    this.engine.editorViewport.onCursorWorldMove = (pos, state) => {
      if (!this.cursorPillEl) return;
      const badge = state === 'snapped' ? '🧲 SNAPPED' : state === 'invalid' ? '⛔ OVERLAP' : '📍 FREE';
      this.cursorPillEl.textContent = `${badge} · X:${pos.x.toFixed(1)}  Y:${pos.y.toFixed(1)}  Z:${pos.z.toFixed(1)}  (Alt = bypass snap)`;
    };
  }

  private unbindListeners(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
  }

  private pushUndoSnapshot(): void {
    this.undoStack.push(structuredClone(this.project.pieces));
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(structuredClone(this.project.pieces));
    this.project.pieces = prev;
    this.project.updatedAt = Date.now();
    this.rebuildAndSync(false);
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(structuredClone(this.project.pieces));
    this.project.pieces = next;
    this.project.updatedAt = Date.now();
    this.rebuildAndSync(false);
  }

  private rebuildAndSync(preserveCam = true): void {
    this.lastCompiledTrack = compileCustomMapProject(this.project);
    this.engine.enterCustomMapEditor(this.project, this.lastCompiledTrack, preserveCam);
    this.renderUIContents();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.container) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
      e.preventDefault();
      this.redo();
    } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD') {
      e.preventDefault();
      this.duplicateSelected();
    } else if (e.code === 'Delete' || e.code === 'Backspace') {
      e.preventDefault();
      this.deleteSelected();
    } else if (e.code === 'KeyF') {
      e.preventDefault();
      this.engine.editorViewport.focusSelection(this.project, this.engine.camCtrl);
    } else if (e.code === 'Home') {
      e.preventDefault();
      this.engine.editorViewport.frameAll(this.project, this.engine.camCtrl);
    } else if (e.code === 'Escape') {
      if (this.paletteDragKind) {
        this.cancelPaletteDrag();
      } else {
        this.engine.editorViewport.setSelection([], null);
        this.engine.editorViewport.syncProjectVisuals(this.project);
        this.renderRightInspectorOnly();
      }
    }
  }

  private handleWindowPointerMove(e: PointerEvent): void {
    if (!this.paletteDragKind || !this.container) return;
    const dist = Math.hypot(e.clientX - this.paletteDragStartX, e.clientY - this.paletteDragStartY);
    if (dist > 6) this.paletteDragMoved = true;

    if (this.dragBadgeEl) {
      this.dragBadgeEl.style.display = this.paletteDragMoved ? 'block' : 'none';
      this.dragBadgeEl.style.left = `${e.clientX}px`;
      this.dragBadgeEl.style.top = `${e.clientY}px`;
    }

    const canvas = this.engine.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const overSidebar = e.clientX < (this.sidebarCollapsed ? 48 : 268);
    if (!overSidebar && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
      const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const selected = this.getPrimarySelectedPiece();
      const baseYaw = selected?.rotationY ?? 0;
      const dropRes = this.engine.editorViewport.updatePaletteDragPreview(
        this.paletteDragKind,
        ndcX,
        ndcY,
        this.engine.camera,
        this.project,
        {
          ...this.snapSettings,
          bypassSnap: e.altKey,
          defaultElevationY: selected?.position.y ?? 14,
        },
        baseYaw
      );
      this.lastDropCoord = dropRes.position;
      this.lastDropYaw = dropRes.rotationY;
      this.lastDropValid = dropRes.valid;
      this.lastDropWidth = dropRes.width;
      this.lastDropBanking = dropRes.bankingDeg;
      if (this.dragBadgeEl) {
        this.dragBadgeEl.style.borderColor = !dropRes.valid ? '#ef4444' : dropRes.snapped ? '#22c55e' : '#eab308';
      }
    } else {
      this.lastDropCoord = null;
      this.engine.editorViewport.clearGhostPreview();
    }
  }

  private handleWindowPointerUp(e: PointerEvent): void {
    if (!this.paletteDragKind) return;
    const kind = this.paletteDragKind;
    const moved = this.paletteDragMoved;
    const dropCoord = this.lastDropCoord;
    const dropYaw = this.lastDropYaw;
    const dropValid = this.lastDropValid;
    const dropWidth = this.lastDropWidth;
    const dropBank = this.lastDropBanking;

    this.cancelPaletteDrag();

    if (!moved) {
      // Quick click fallback: snap onto primary selected piece exit (or insert near camera target)
      this.insertPieceSmart(kind);
      return;
    }

    if (dropCoord && dropValid) {
      if (this.project.pieces.length >= EDITOR_MAX_PIECES) {
        showToast(t('editor.maxPieces'), 'error');
        return;
      }
      this.pushUndoSnapshot();
      const piece = createDefaultEditorPiece(kind, {
        position: { ...dropCoord },
        rotationY: dropYaw,
        width: dropWidth,
        bankingDeg: dropBank,
      });
      this.project.pieces.push(piece);
      this.project.updatedAt = Date.now();
      this.engine.editorViewport.setSelection([piece.id], piece.id);
      this.audio.playClick();
      this.rebuildAndSync(true);
    }
  }

  private cancelPaletteDrag(): void {
    this.paletteDragKind = null;
    this.paletteDragMoved = false;
    this.lastDropCoord = null;
    if (this.dragBadgeEl) this.dragBadgeEl.style.display = 'none';
    this.engine.editorViewport.clearGhostPreview();
  }

  private insertPieceSmart(kind: EditorPieceKind): void {
    if (this.project.pieces.length >= EDITOR_MAX_PIECES) {
      showToast(t('editor.maxPieces'), 'error');
      return;
    }
    this.pushUndoSnapshot();
    const sel = this.getPrimarySelectedPiece() ?? this.project.pieces[this.project.pieces.length - 1];
    let pos: Vec3 = {
      x: this.engine.camCtrl.buildTarget.x,
      y: this.snapSettings.defaultElevationY,
      z: this.engine.camCtrl.buildTarget.z,
    };
    let yaw = 0;
    let width = EDITOR_PIECE_CATALOG[kind].defaultWidth;
    let bankingDeg = 0;

    if (sel) {
      const exitConn = getPieceConnectors(sel).find((c) => c.role === 'exit') ?? getPieceConnectors(sel)[0];
      if (exitConn) {
        pos = { ...exitConn.position };
        yaw = exitConn.yaw;
        const snap = findBestMagneticSnap({
          candidatePos: pos,
          existingPieces: this.project.pieces,
          maxDist: this.snapSettings.snapDistanceM,
        });
        if (snap.snapped) {
          pos = snap.position;
          yaw = snap.rotationY;
          width = snap.width || width;
          bankingDeg = snap.bankingDeg || 0;
        }
      }
    }

    const created = createDefaultEditorPiece(kind, {
      position: pos,
      rotationY: yaw,
      width,
      bankingDeg,
    });
    this.project.pieces.push(created);
    this.project.updatedAt = Date.now();
    this.engine.editorViewport.setSelection([created.id], created.id);
    this.audio.playClick();
    this.rebuildAndSync(true);
  }

  private getPrimarySelectedPiece(): EditorPieceInstance | null {
    const id = this.engine.editorViewport.getPrimarySelectedId();
    if (!id) return null;
    return this.project.pieces.find((p) => p.id === id) ?? null;
  }

  private duplicateSelected(): void {
    const ids = this.engine.editorViewport.getSelectedIds();
    if (ids.length === 0) return;
    if (this.project.pieces.length + ids.length > EDITOR_MAX_PIECES) {
      showToast(t('editor.maxPieces'), 'error');
      return;
    }
    this.pushUndoSnapshot();
    const cloned = duplicatePiecesGroup(this.project.pieces, new Set(ids), { x: 18, y: 0, z: 18 });
    this.project.pieces.push(...cloned);
    this.project.updatedAt = Date.now();
    const newIds = cloned.map((p) => p.id);
    this.engine.editorViewport.setSelection(newIds, newIds[0] ?? null);
    this.rebuildAndSync(true);
  }

  private deleteSelected(): void {
    const ids = new Set(this.engine.editorViewport.getSelectedIds());
    if (ids.size === 0) return;
    this.pushUndoSnapshot();
    this.project.pieces = this.project.pieces.filter((p) => !ids.has(p.id));
    this.project.updatedAt = Date.now();
    const fallback = this.project.pieces[this.project.pieces.length - 1]?.id ?? null;
    this.engine.editorViewport.setSelection(fallback ? [fallback] : [], fallback);
    this.rebuildAndSync(true);
  }

  private snapSelectedToNearest(): void {
    const sel = this.getPrimarySelectedPiece();
    if (!sel) return;
    const snap = findBestMagneticSnap({
      candidatePos: sel.position,
      existingPieces: this.project.pieces,
      excludeIds: new Set([sel.id]),
      maxDist: Math.max(18, this.snapSettings.snapDistanceM * 2),
    });
    if (!snap.snapped) {
      showToast('No compatible road socket within range', 'info');
      return;
    }
    this.pushUndoSnapshot();
    sel.position = { ...snap.position };
    sel.rotationY = snap.rotationY;
    sel.width = snap.width || sel.width;
    sel.bankingDeg = snap.bankingDeg || sel.bankingDeg;
    this.project.updatedAt = Date.now();
    this.rebuildAndSync(true);
  }

  private launchTestDrive(): void {
    const validation = validateCustomMapProject(this.project);
    if (validation.status === 'invalid' || !validation.compiledTrack) {
      showToast(validation.reason ?? t('editor.invalidMap'), 'error');
      return;
    }

    let spawnOverride: { position: Vec3; yaw: number } | undefined;
    const sel = this.getPrimarySelectedPiece();
    if (this.spawnChoice === 'selected_piece' && sel) {
      spawnOverride = { position: { ...sel.position }, yaw: sel.rotationY };
    } else if (this.spawnChoice === 'selected_checkpoint') {
      const cpPiece =
        sel?.kind === 'checkpoint'
          ? sel
          : this.project.pieces.find((p) => p.kind === 'checkpoint');
      if (cpPiece) {
        spawnOverride = { position: { ...cpPiece.position }, yaw: cpPiece.rotationY };
      }
    }

    const camSnap: EditorCameraSnapshot = this.engine.camCtrl.captureEditorSnapshot();
    const selectedIds = this.engine.editorViewport.getSelectedIds();
    const primaryId = this.engine.editorViewport.getPrimarySelectedId();
    const uiParent = this.container?.parentElement ?? document.getElementById('ui-layer') ?? document.body;

    this.unbindListeners();
    this.container = null;

    this.onTestDrive(validation.compiledTrack, spawnOverride, () => {
      // Exact session restoration when returning from Test Drive
      this.render(uiParent, true, camSnap, selectedIds, primaryId);
    });
  }

  render(
    parent: HTMLElement,
    preserveCam = false,
    restoreCam?: EditorCameraSnapshot,
    restoreSelectionIds?: string[],
    restorePrimaryId?: string | null
  ): void {
    this.unbindListeners();
    parent.innerHTML = '';

    const root = document.createElement('div');
    root.className = 'rr-ed-root';
    root.id = 'map-editor-root';
    parent.appendChild(root);
    this.container = root;

    this.bindViewportCallbacks();
    if (restoreSelectionIds) {
      this.engine.editorViewport.setSelection(restoreSelectionIds, restorePrimaryId ?? null);
    }

    this.lastCompiledTrack = compileCustomMapProject(this.project);
    this.engine.enterCustomMapEditor(this.project, this.lastCompiledTrack, preserveCam || Boolean(restoreCam));
    if (restoreCam) {
      this.engine.camCtrl.restoreEditorSnapshot(restoreCam);
    }

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);

    this.renderUIContents();
  }

  private renderUIContents(): void {
    const root = this.container;
    if (!root) return;

    const validation = validateCustomMapProject(this.project);
    const statusLabel =
      validation.status === 'ready'
        ? `✓ ${t('editor.readyToDrive')}`
        : validation.status === 'warnings'
          ? `⚠ ${validation.issues.length} Warning${validation.issues.length > 1 ? 's' : ''}`
          : `✕ Invalid (${validation.issues.length})`;

    const thicknessVal = clamp(
      this.project.roadThickness ?? DEFAULT_ROAD_THICKNESS,
      MIN_ROAD_THICKNESS,
      MAX_ROAD_THICKNESS
    );

    const preset = this.engine.camCtrl.editorViewPreset;

    root.innerHTML = `
      <div class="rr-ed-bar">
        <div class="rr-ed-group">
          <button class="rr-ed-btn" id="ed-back">← ${escapeHtml(t('common.back'))}</button>
          <input class="rr-ed-input" id="ed-map-name" value="${escapeHtml(this.project.name)}" style="width:155px;font-weight:700;" />
          <select class="rr-ed-select" id="ed-theme">
            ${(Object.keys(THEME_LABELS) as MapTheme[]).map((th) => `<option value="${th}" ${th === this.project.theme ? 'selected' : ''}>${escapeHtml(THEME_LABELS[th])}</option>`).join('')}
          </select>
          <select class="rr-ed-select" id="ed-diff">
            ${(['Easy', 'Medium', 'Hard', 'Wild'] as const).map((d) => `<option value="${d}" ${d === this.project.difficulty ? 'selected' : ''}>${d.toUpperCase()}</option>`).join('')}
          </select>
          <label style="font-size:11px;display:flex;align-items:center;gap:4px;" title="Volumetric road deck thickness">
            Slab <input type="range" id="ed-thickness" min="${MIN_ROAD_THICKNESS}" max="${MAX_ROAD_THICKNESS}" step="0.05" value="${thicknessVal}" style="width:62px;" />
            <span id="ed-thickness-val">${thicknessVal.toFixed(2)}m</span>
          </label>
        </div>

        <div class="rr-ed-group">
          <button class="rr-ed-btn ${this.snapSettings.roadSnapEnabled ? 'active' : ''}" id="ed-road-snap" title="Magnetic Road Connector Snap (Hold Alt to bypass)">🧲 Snap</button>
          <input type="range" id="ed-snap-dist" min="2" max="14" step="0.5" value="${this.snapSettings.snapDistanceM}" style="width:52px;" title="Magnetic Snap Distance" />
          <button class="rr-ed-btn ${this.snapSettings.gridSnapEnabled ? 'active' : ''}" id="ed-grid-snap" title="Grid XZ Snap">▦ Grid ${this.snapSettings.gridSizeM}m</button>
          <select class="rr-ed-select" id="ed-angle-snap" title="Angle Snap">
            <option value="0" ${this.snapSettings.angleSnapDeg === 0 ? 'selected' : ''}>Angle Free</option>
            <option value="5" ${this.snapSettings.angleSnapDeg === 5 ? 'selected' : ''}>5°</option>
            <option value="15" ${this.snapSettings.angleSnapDeg === 15 ? 'selected' : ''}>15°</option>
            <option value="45" ${this.snapSettings.angleSnapDeg === 45 ? 'selected' : ''}>45°</option>
          </select>
          <select class="rr-ed-select" id="ed-conn-mode" title="Connected Piece Edit Mode">
            <option value="selected_only" ${this.snapSettings.connectedMode === 'selected_only' ? 'selected' : ''}>Edit: Selected Only</option>
            <option value="preserve_connected" ${this.snapSettings.connectedMode === 'preserve_connected' ? 'selected' : ''}>Edit: Preserve Connected</option>
            <option value="move_section" ${this.snapSettings.connectedMode === 'move_section' ? 'selected' : ''}>Edit: Move Chain</option>
          </select>
        </div>

        <div class="rr-ed-group">
          <button class="rr-ed-btn" id="ed-undo" title="Undo (Ctrl+Z)" ${this.undoStack.length === 0 ? 'disabled' : ''}>↶ ${this.undoStack.length}</button>
          <button class="rr-ed-btn" id="ed-redo" title="Redo (Ctrl+Y)" ${this.redoStack.length === 0 ? 'disabled' : ''}>↷ ${this.redoStack.length}</button>
          <span class="rr-ed-status ${validation.status}" id="ed-val-pill">${escapeHtml(statusLabel)}</span>
          <button class="rr-ed-btn" id="ed-save">💾 Save</button>
          <button class="rr-ed-btn" id="ed-export">⬇ JSON</button>
          <button class="rr-ed-btn" id="ed-import">⬆ Import</button>
          <input type="file" id="ed-import-file" accept=".json" style="display:none;" />
          <button class="rr-ed-btn primary" id="ed-publish">🌐 Publish</button>
          <select class="rr-ed-select" id="ed-test-spawn" title="Test Drive Spawn">
            <option value="start_grid" ${this.spawnChoice === 'start_grid' ? 'selected' : ''}>Spawn: Start</option>
            <option value="selected_piece" ${this.spawnChoice === 'selected_piece' ? 'selected' : ''}>Spawn: Selected</option>
            <option value="selected_checkpoint" ${this.spawnChoice === 'selected_checkpoint' ? 'selected' : ''}>Spawn: Checkpoint</option>
          </select>
          <button class="rr-ed-btn success" id="ed-test">▶ ${escapeHtml(t('editor.testDrive'))}</button>
        </div>
      </div>

      <div class="rr-ed-mid">
        <aside class="rr-ed-sidebar ${this.sidebarCollapsed ? 'collapsed' : ''}" id="ed-sidebar">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:8px;border-bottom:1px solid rgba(148,163,184,0.16);gap:6px;">
            <button class="rr-ed-btn" id="ed-collapse-left" title="Toggle Library">${this.sidebarCollapsed ? '»' : '«'}</button>
            ${
              this.sidebarCollapsed
                ? ''
                : `<input class="rr-ed-input" id="ed-search" placeholder="Search track pieces..." value="${escapeHtml(this.searchQuery)}" style="flex:1;" />`
            }
          </div>
          ${
            this.sidebarCollapsed
              ? ''
              : `
                <div class="rr-ed-cats" id="ed-cats">
                  ${CATEGORY_ORDER.map(
                    (c) => `
                    <button class="rr-ed-cat-btn ${this.activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">
                      ${c.icon} ${escapeHtml(c.fallbackLabel)}
                    </button>`
                  ).join('')}
                </div>
                <div class="rr-ed-palette" id="ed-palette"></div>
              `
          }
        </aside>

        <div style="flex:1;position:relative;pointer-events:none;">
          <div class="rr-ed-camhud">
            <span>🎥</span>
            ${(['perspective', 'top', 'front', 'side', 'free'] as EditorViewPreset[]).map(
              (p) =>
                `<button class="rr-ed-btn ${preset === p ? 'active' : ''}" data-cam="${p}" style="padding:3px 7px;font-size:11px;">${p.toUpperCase()}</button>`
            ).join('')}
            <button class="rr-ed-btn" id="ed-focus" style="padding:3px 7px;font-size:11px;" title="Focus Selected (F)">🎯 F</button>
            <button class="rr-ed-btn" id="ed-frame" style="padding:3px 7px;font-size:11px;" title="Frame Entire Track (Home)">⛶ Home</button>
          </div>

          <div class="rr-ed-viewcube" title="View Cube Presets · Right-Drag Orbit · Middle-Drag Pan · WASD+Shift Fly">
            <button class="rr-ed-btn" data-cam="top" style="padding:2px 8px;font-size:10px;">TOP</button>
            <div style="display:flex;gap:3px;">
              <button class="rr-ed-btn" data-cam="side" style="padding:2px 6px;font-size:10px;">SIDE</button>
              <button class="rr-ed-btn" data-cam="perspective" style="padding:2px 6px;font-size:10px;">ISO</button>
              <button class="rr-ed-btn" data-cam="front" style="padding:2px 6px;font-size:10px;">FRONT</button>
            </div>
            <span style="font-size:10px;color:#94a3b8;">RMB Orbit · MMB Pan</span>
          </div>

          <div class="rr-ed-cursorpill" id="ed-cursor-pill">
            Drag piece from left library into 3D viewport · Click road to select · Shift+Click multi-select
          </div>
        </div>

        <aside class="rr-ed-right" id="ed-right-panel"></aside>
      </div>

      <div class="rr-ed-dragbadge" id="ed-drag-badge"></div>
    `;

    this.dragBadgeEl = root.querySelector('#ed-drag-badge');
    this.cursorPillEl = root.querySelector('#ed-cursor-pill');

    this.populatePaletteTiles();
    this.renderRightInspectorOnly();
    this.wireHeaderAndCameraEvents(root);
  }

  private populatePaletteTiles(): void {
    const paletteEl = this.container?.querySelector('#ed-palette');
    if (!paletteEl) return;

    const q = this.searchQuery.trim().toLowerCase();
    const entries = Object.values(EDITOR_PIECE_CATALOG).filter((entry) => {
      if (q) {
        return (
          entry.name.toLowerCase().includes(q) ||
          entry.kind.toLowerCase().includes(q) ||
          entry.category.toLowerCase().includes(q)
        );
      }
      return entry.category === this.activeCategory;
    });

    paletteEl.innerHTML = entries
      .map((entry) => {
        const thumbUrl = getRoadPieceThumbnail(entry.kind, this.project.theme);
        return `
          <div class="rr-ed-tile" data-piece-kind="${entry.kind}" title="${escapeHtml(entry.name)} — Drag into viewport or click to insert">
            <img src="${thumbUrl}" alt="${escapeHtml(entry.name)}" draggable="false" />
            <div class="rr-ed-tile-title">${escapeHtml(entry.name)}</div>
          </div>
        `;
      })
      .join('');

    paletteEl.querySelectorAll<HTMLElement>('.rr-ed-tile').forEach((tile) => {
      tile.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const kind = tile.dataset.pieceKind as EditorPieceKind;
        this.paletteDragKind = kind;
        this.paletteDragStartX = e.clientX;
        this.paletteDragStartY = e.clientY;
        this.paletteDragMoved = false;
        if (this.dragBadgeEl) {
          this.dragBadgeEl.textContent = EDITOR_PIECE_CATALOG[kind]?.name ?? kind;
        }
      });
    });
  }

  private renderRightInspectorOnly(): void {
    const rightEl = this.container?.querySelector('#ed-right-panel');
    if (!rightEl) return;

    const selectedIds = this.engine.editorViewport.getSelectedIds();
    const sel = this.getPrimarySelectedPiece();
    const validation = validateCustomMapProject(this.project);
    const catEntry = sel ? EDITOR_PIECE_CATALOG[sel.kind] : null;

    rightEl.innerHTML = `
      <div class="rr-ed-card">
        <div class="rr-ed-row">
          <strong>${selectedIds.length > 1 ? `Multi-Select (${selectedIds.length})` : sel ? escapeHtml(catEntry?.name ?? sel.kind) : 'No Piece Selected'}</strong>
          <span style="font-size:11px;color:#94a3b8;">${this.project.pieces.length}/${EDITOR_MAX_PIECES}</span>
        </div>
        ${
          sel
            ? `
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;">
            <label style="font-size:11px;">X<input class="rr-ed-input" id="insp-x" type="number" step="0.5" value="${sel.position.x.toFixed(1)}" style="width:100%;" /></label>
            <label style="font-size:11px;">Y (Elev)<input class="rr-ed-input" id="insp-y" type="number" step="0.5" value="${sel.position.y.toFixed(1)}" style="width:100%;" /></label>
            <label style="font-size:11px;">Z<input class="rr-ed-input" id="insp-z" type="number" step="0.5" value="${sel.position.z.toFixed(1)}" style="width:100%;" /></label>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:5px;">
            <label style="font-size:11px;">Yaw (°)<input class="rr-ed-input" id="insp-yaw" type="number" step="5" value="${Math.round((sel.rotationY * 180) / Math.PI)}" style="width:100%;" /></label>
            <label style="font-size:11px;">Width (m)<input class="rr-ed-input" id="insp-w" type="number" step="0.5" min="6" max="26" value="${sel.width.toFixed(1)}" style="width:100%;" /></label>
            <label style="font-size:11px;">Length (m)<input class="rr-ed-input" id="insp-len" type="number" step="1" min="4" max="180" value="${sel.length.toFixed(1)}" style="width:100%;" /></label>
            <label style="font-size:11px;">Bank (°)<input class="rr-ed-input" id="insp-bank" type="number" step="2" min="-28" max="28" value="${sel.bankingDeg}" style="width:100%;" /></label>
            <label style="font-size:11px;">ΔElev (m)<input class="rr-ed-input" id="insp-elevd" type="number" step="0.5" min="-36" max="36" value="${sel.elevationDelta}" style="width:100%;" /></label>
            <label style="font-size:11px;">Radius (m)<input class="rr-ed-input" id="insp-rad" type="number" step="1" min="10" max="110" value="${sel.radius || 28}" style="width:100%;" /></label>
          </div>
          ${
            sel.kind === 'sign_arrow'
              ? `<label class="rr-ed-row">Sign Text <input class="rr-ed-input" id="insp-sign" value="${escapeHtml(sel.label ?? 'GO ->')}" style="width:140px;" /></label>`
              : ''
          }
          <div class="rr-ed-group">
            <button class="rr-ed-btn" id="insp-snap" style="flex:1;">🧲 Snap Nearest</button>
            <button class="rr-ed-btn" id="insp-dup" style="flex:1;">⎘ Duplicate</button>
            <button class="rr-ed-btn danger" id="insp-del">🗑️</button>
          </div>
        `
            : `<div style="font-size:11px;color:#94a3b8;">Click a piece in the 3D viewport to inspect, drag 3D arrows/rings to reshape, or Shift+Click to multi-select.</div>`
        }
      </div>

      <div class="rr-ed-card">
        <div class="rr-ed-row">
          <strong>Track Validation</strong>
          <span style="font-size:11px;color:#94a3b8;">
            ${validation.compiledTrack ? `${Math.round(validation.compiledTrack.routeLengthMeters ?? 0)}m · ${validation.compiledTrack.checkpoints.length} CP` : ''}
          </span>
        </div>
        ${
          validation.issues.length === 0
            ? `<div style="font-size:11px;color:#86efac;">All checks passed: Start Gate, Finish Gate, and continuous drivable route verified.</div>`
            : validation.issues
                .map(
                  (issue: RoadValidationIssue, idx: number) => `
                <button class="rr-ed-issue ${issue.severity}" data-issue-idx="${idx}">
                  ${issue.severity === 'error' ? '⛔' : '⚠️'} ${escapeHtml(issue.message)}
                  ${issue.position ? '<span style="opacity:0.75;"> (Click to focus)</span>' : ''}
                </button>`
                )
                .join('')
        }
      </div>
    `;

    // Wire Inspector fields
    if (sel) {
      const bindNum = (selector: string, apply: (v: number) => void) => {
        const el = rightEl.querySelector<HTMLInputElement>(selector);
        el?.addEventListener('change', () => {
          const val = Number(el.value);
          if (!Number.isFinite(val)) return;
          this.pushUndoSnapshot();
          apply(val);
          this.project.updatedAt = Date.now();
          this.rebuildAndSync(true);
        });
      };

      bindNum('#insp-x', (v) => (sel.position.x = v));
      bindNum('#insp-y', (v) => (sel.position.y = clamp(v, -12, 160)));
      bindNum('#insp-z', (v) => (sel.position.z = v));
      bindNum('#insp-yaw', (v) => (sel.rotationY = (v * Math.PI) / 180));
      bindNum('#insp-w', (v) => (sel.width = clamp(v, 6, 26)));
      bindNum('#insp-len', (v) => (sel.length = clamp(v, 4, 180)));
      bindNum('#insp-bank', (v) => (sel.bankingDeg = clamp(v, -28, 28)));
      bindNum('#insp-elevd', (v) => (sel.elevationDelta = clamp(v, -36, 36)));
      bindNum('#insp-rad', (v) => (sel.radius = clamp(v, 10, 110)));

      rightEl.querySelector<HTMLInputElement>('#insp-sign')?.addEventListener('change', (ev) => {
        this.pushUndoSnapshot();
        sel.label = (ev.target as HTMLInputElement).value.slice(0, 24);
        this.rebuildAndSync(true);
      });
      rightEl.querySelector('#insp-snap')?.addEventListener('click', () => this.snapSelectedToNearest());
      rightEl.querySelector('#insp-dup')?.addEventListener('click', () => this.duplicateSelected());
      rightEl.querySelector('#insp-del')?.addEventListener('click', () => this.deleteSelected());
    }

    rightEl.querySelectorAll<HTMLButtonElement>('[data-issue-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.issueIdx);
        const issue = validation.issues[idx];
        if (!issue) return;
        if (issue.pieceId) {
          this.engine.editorViewport.setSelection([issue.pieceId], issue.pieceId);
          this.engine.editorViewport.syncProjectVisuals(this.project);
          this.renderRightInspectorOnly();
        }
        if (issue.position) {
          this.engine.camCtrl.focusBuildingOn(issue.position.x, issue.position.y, issue.position.z);
        }
      });
    });
  }

  private wireHeaderAndCameraEvents(root: HTMLElement): void {
    root.querySelector('#ed-back')?.addEventListener('click', () => {
      this.unbindListeners();
      this.container = null;
      this.engine.clearEditorOverlay();
      this.onExit();
    });

    root.querySelector<HTMLInputElement>('#ed-map-name')?.addEventListener('change', (e) => {
      this.project.name = (e.target as HTMLInputElement).value.trim().slice(0, 36) || 'Custom Track';
      this.project.updatedAt = Date.now();
    });

    root.querySelector<HTMLSelectElement>('#ed-theme')?.addEventListener('change', (e) => {
      this.project.theme = (e.target as HTMLSelectElement).value as MapTheme;
      this.project.updatedAt = Date.now();
      this.rebuildAndSync(true);
    });

    root.querySelector<HTMLSelectElement>('#ed-diff')?.addEventListener('change', (e) => {
      this.project.difficulty = (e.target as HTMLSelectElement).value as 'Easy' | 'Medium' | 'Hard' | 'Wild';
      this.project.updatedAt = Date.now();
    });

    const thickInput = root.querySelector<HTMLInputElement>('#ed-thickness');
    thickInput?.addEventListener('input', () => {
      const val = Number(thickInput.value);
      this.project.roadThickness = clamp(val, MIN_ROAD_THICKNESS, MAX_ROAD_THICKNESS);
      const label = root.querySelector('#ed-thickness-val');
      if (label) label.textContent = `${this.project.roadThickness.toFixed(2)}m`;
    });
    thickInput?.addEventListener('change', () => this.rebuildAndSync(true));

    root.querySelector('#ed-road-snap')?.addEventListener('click', () => {
      this.snapSettings.roadSnapEnabled = !this.snapSettings.roadSnapEnabled;
      this.renderUIContents();
    });
    root.querySelector<HTMLInputElement>('#ed-snap-dist')?.addEventListener('change', (e) => {
      this.snapSettings.snapDistanceM = clamp(Number((e.target as HTMLInputElement).value), 2, 14);
    });
    root.querySelector('#ed-grid-snap')?.addEventListener('click', () => {
      this.snapSettings.gridSnapEnabled = !this.snapSettings.gridSnapEnabled;
      this.renderUIContents();
    });
    root.querySelector<HTMLSelectElement>('#ed-angle-snap')?.addEventListener('change', (e) => {
      this.snapSettings.angleSnapDeg = Number((e.target as HTMLSelectElement).value) as 0 | 5 | 15 | 45;
    });
    root.querySelector<HTMLSelectElement>('#ed-conn-mode')?.addEventListener('change', (e) => {
      this.snapSettings.connectedMode = (e.target as HTMLSelectElement).value as ConnectedEditMode;
    });

    root.querySelector('#ed-undo')?.addEventListener('click', () => this.undo());
    root.querySelector('#ed-redo')?.addEventListener('click', () => this.redo());
    root.querySelector('#ed-save')?.addEventListener('click', () => {
      const existing = loadSavedCustomMaps().filter((p) => p.id !== this.project.id);
      existing.unshift(structuredClone(this.project));
      saveCustomMapProjects(existing);
      showToast('Custom map saved locally!', 'success');
    });

    root.querySelector('#ed-export')?.addEventListener('click', () => {
      const json = JSON.stringify(this.project, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.project.name.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    const importFileInput = root.querySelector<HTMLInputElement>('#ed-import-file');
    root.querySelector('#ed-import')?.addEventListener('click', () => importFileInput?.click());
    importFileInput?.addEventListener('change', async () => {
      const file = importFileInput.files?.[0];
      if (!file) return;
      if (file.size > EDITOR_MAX_JSON_BYTES) {
        showToast('JSON exceeds max size (256 KB)', 'error');
        return;
      }
      try {
        const parsed = migrateCustomMapProject(JSON.parse(await file.text()) as CustomMapProject);
        this.pushUndoSnapshot();
        this.project = parsed;
        this.engine.editorViewport.setSelection(
          parsed.pieces[0] ? [parsed.pieces[0].id] : [],
          parsed.pieces[0]?.id ?? null
        );
        this.rebuildAndSync(false);
        showToast('Imported custom map JSON!', 'success');
      } catch {
        showToast('Invalid custom map JSON', 'error');
      }
    });

    root.querySelector('#ed-publish')?.addEventListener('click', async () => {
      const check = validateCustomMapProject(this.project);
      if (check.status === 'invalid' || !check.compiledTrack) {
        showToast(check.reason ?? t('editor.invalidMap'), 'error');
        return;
      }
      try {
        const resp = await fetch(`${this.net.apiBase}/api/maps`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ track: check.compiledTrack, project: this.project }),
        });
        const data = (await resp.json()) as { ok?: boolean; error?: string };
        if (resp.ok && data.ok !== false) {
          showToast('Published to Community Maps!', 'success');
        } else {
          showToast(data.error ?? 'Publish failed (sign in or check server limits)', 'error');
        }
      } catch {
        showToast('Publish failed', 'error');
      }
    });

    root.querySelector<HTMLSelectElement>('#ed-test-spawn')?.addEventListener('change', (e) => {
      this.spawnChoice = (e.target as HTMLSelectElement).value as TestDriveSpawnChoice;
    });
    root.querySelector('#ed-test')?.addEventListener('click', () => this.launchTestDrive());

    // Sidebar collapse, search & category switching
    root.querySelector('#ed-collapse-left')?.addEventListener('click', () => {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      this.renderUIContents();
    });
    root.querySelector<HTMLInputElement>('#ed-search')?.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.populatePaletteTiles();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCategory = btn.dataset.cat as EditorPieceCategory;
        this.searchQuery = '';
        this.renderUIContents();
      });
    });

    // Camera preset buttons + View Cube + Focus/Frame
    root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.engine.camCtrl.setEditorViewPreset(btn.dataset.cam as EditorViewPreset);
        this.renderUIContents();
      });
    });
    root.querySelector('#ed-focus')?.addEventListener('click', () =>
      this.engine.editorViewport.focusSelection(this.project, this.engine.camCtrl)
    );
    root.querySelector('#ed-frame')?.addEventListener('click', () =>
      this.engine.editorViewport.frameAll(this.project, this.engine.camCtrl)
    );
  }
}
