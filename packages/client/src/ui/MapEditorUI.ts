import {
  CustomMapProject,
  EDITOR_PIECE_CATALOG,
  EditorPieceCategory,
  EditorPieceInstance,
  EditorPieceKind,
  MapTheme,
  TrackDefinition,
  compileCustomMapProject,
  createDefaultEditorPiece,
  createEmptyMapProject,
  findBestEndpointSnap,
  getPieceEndpoints,
  validateCustomMapProject,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { GameEngine } from '../engine/GameEngine.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { showToast } from './Toast.js';

const PIECE_CATEGORIES: Array<{ key: EditorPieceCategory | 'all'; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'roads', label: 'Roads' },
  { key: 'curves', label: 'Curves' },
  { key: 'junctions', label: 'Junctions' },
  { key: 'elevation', label: 'Stunts' },
  { key: 'hazards', label: 'Hazards' },
  { key: 'special', label: 'Zones' },
];

export class MapEditorController {
  private project: CustomMapProject = createEmptyMapProject();
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private selectedPieceId: string | null = 'pc_start';
  private activeCategory: EditorPieceCategory | 'all' = 'all';
  private searchQuery = '';
  private snapEnabled = true;
  private gridEnabled = true;
  private unlocked = false;
  private configured = true;
  private lockError = '';
  private myMapsOpen = false;
  private serverMaps: Array<{ id: string; name: string; author: string; theme?: string; version: number; project?: CustomMapProject; definition: TrackDefinition }> = [];

  constructor(
    private engine: GameEngine,
    private audio: AudioManager,
    private net: NetworkClient,
    private onTestTrack: (track: TrackDefinition) => void,
    private onExit: () => void
  ) {
    // Seed a clean starter 3-piece layout in empty sky so Start + Grid are immediately visible
    const p1 = createDefaultEditorPiece('straight_med', { id: 'pc_1', position: { x: 0, y: 14, z: 32 }, rotationY: 0 });
    const p2 = createDefaultEditorPiece('checkpoint', { id: 'pc_cp', position: { x: 0, y: 14, z: 74 }, rotationY: 0 });
    const p3 = createDefaultEditorPiece('finish_line', { id: 'pc_fin', position: { x: 0, y: 14, z: 94 }, rotationY: 0 });
    this.project.pieces.push(p1, p2, p3);
    this.selectedPieceId = 'pc_1';
  }

  private pushUndoSnapshot(): void {
    this.undoStack.push(JSON.stringify(this.project));
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
  }

  private syncViewport(): void {
    const compiled = compileCustomMapProject(this.project);
    const sel = this.project.pieces.find((p) => p.id === this.selectedPieceId) ?? null;
    const ep = sel ? getPieceEndpoints(sel) : null;
    this.engine.enterEditorScene(compiled, {
      showGrid: this.gridEnabled,
      highlight: sel ? sel.position : null,
      handles: ep ? { start: ep.entry.position, end: ep.exit.position } : null,
      snapPoint: ep ? ep.exit.position : null,
    });
    if (sel) {
      this.engine.camCtrl.focusBuildingOn(sel.position.x, sel.position.y + 2, sel.position.z);
    } else {
      this.engine.camCtrl.focusBuildingOn(0, 14, 30);
    }
  }

  async render(container: HTMLElement): Promise<void> {
    try {
      const res = await fetch(`${this.net.apiBase}/api/editor/status`, { credentials: 'include' });
      const data = (await res.json()) as { configured?: boolean; unlocked?: boolean };
      this.configured = Boolean(data.configured);
      this.unlocked = Boolean(data.unlocked);
    } catch {
      this.unlocked = false;
    }

    if (!this.unlocked) {
      this.renderAuthGate(container);
      return;
    }

    await this.refreshServerMaps();
    this.syncViewport();
    this.renderWorkspace(container);
  }

  private async refreshServerMaps(): Promise<void> {
    try {
      const res = await fetch(`${this.net.apiBase}/api/maps`, { credentials: 'include' });
      if (res.ok) {
        this.serverMaps = await res.json();
      }
    } catch {
      // ignore offline
    }
  }

  private renderAuthGate(container: HTMLElement): void {
    this.engine.enterEditorScene(compileCustomMapProject(this.project), { showGrid: true });
    this.engine.camCtrl.focusBuildingOn(0, 14, 35);

    container.innerHTML = `
      <div class="modal-overlay">
        <div class="cartoon-panel modal-card" style="width:min(460px,94vw);text-align:center;">
          <h2 style="margin:0 0 8px;font-family:var(--font-display);color:var(--accent-yellow);">
            🔒 Map Editor Authorization
          </h2>
          <p style="font-size:13px;color:var(--text-muted);margin:0 0 14px;">
            ${
              this.configured
                ? 'Enter the server Map Editor access code to create, edit, and publish custom tracks.'
                : 'Map Editor access code is not configured on the server (set MAP_EDITOR_ACCESS_CODE in shared/.env).'
            }
          </p>
          ${
            this.configured
              ? `<div style="display:grid;gap:10px;">
                   <input class="field-input" id="ed-code-in" type="password" placeholder="Access Code" autocomplete="off" style="text-align:center;font-size:18px;"/>
                   ${this.lockError ? `<div style="color:#f87171;font-size:12.5px;font-weight:800;">${this.lockError}</div>` : ''}
                   <div style="display:flex;gap:8px;justify-content:center;">
                     <button class="btn btn-green" id="ed-unlock-btn">🔓 Unlock Editor</button>
                     <button class="btn btn-dark" id="ed-gate-exit">← Back</button>
                   </div>
                 </div>`
              : `<button class="btn btn-dark" id="ed-gate-exit">← Back to Menu</button>`
          }
        </div>
      </div>
    `;

    container.querySelector('#ed-gate-exit')?.addEventListener('click', () => {
      this.engine.clearEditorOverlay();
      this.onExit();
    });

    const submitUnlock = async () => {
      const code = (container.querySelector('#ed-code-in') as HTMLInputElement | null)?.value ?? '';
      this.lockError = '';
      try {
        const res = await fetch(`${this.net.apiBase}/api/editor/unlock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ code }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (res.ok && data.ok) {
          this.unlocked = true;
          showToast('Map Editor unlocked!', 'success');
          await this.refreshServerMaps();
          this.syncViewport();
          this.renderWorkspace(container);
        } else {
          this.lockError = data.error ?? 'Access denied.';
          this.renderAuthGate(container);
        }
      } catch {
        this.lockError = 'Could not reach server.';
        this.renderAuthGate(container);
      }
    };

    container.querySelector('#ed-unlock-btn')?.addEventListener('click', submitUnlock);
    container.querySelector('#ed-code-in')?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') submitUnlock();
    });
  }

  private addPiece(kind: EditorPieceKind, container: HTMLElement): void {
    this.pushUndoSnapshot();
    const sel = this.project.pieces.find((p) => p.id === this.selectedPieceId);
    const seedPos = sel
      ? getPieceEndpoints(sel).exit.position
      : this.project.pieces.length > 0
      ? getPieceEndpoints(this.project.pieces[this.project.pieces.length - 1]).exit.position
      : { x: 0, y: 14, z: 0 };

    const piece = createDefaultEditorPiece(kind, { position: { ...seedPos } });
    if (this.snapEnabled && this.project.pieces.length > 0) {
      const snap = findBestEndpointSnap(seedPos, this.project.pieces, undefined, 24);
      if (snap.snapped) {
        piece.position = snap.position;
        piece.rotationY = snap.rotationY;
        piece.width = snap.width;
      }
    }
    this.project.pieces.push(piece);
    this.selectedPieceId = piece.id;
    this.syncViewport();
    this.renderWorkspace(container);
  }

  private renderWorkspace(container: HTMLElement): void {
    const sel = this.project.pieces.find((p) => p.id === this.selectedPieceId) ?? null;
    const validation = validateCustomMapProject(this.project);
    const q = this.searchQuery.trim().toLowerCase();
    const catalogEntries = Object.values(EDITOR_PIECE_CATALOG)
      .filter((e) => this.activeCategory === 'all' || e.category === this.activeCategory)
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.kind.includes(q));

    container.innerHTML = `
      <div class="hud-layer" style="pointer-events:none;">
        <!-- TOP TOOLBAR -->
        <div class="cartoon-panel interactive" style="position:absolute;top:10px;left:10px;right:10px;padding:8px 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;z-index:120;">
          <input class="field-input" id="me-name" value="${this.project.name}" maxlength="32" style="width:185px;padding:5px 8px;font-weight:800;"/>
          <select class="field-select" id="me-theme" style="width:145px;padding:5px 8px;">
            ${(['sky_islands', 'cartoon_city', 'candy_chaos', 'pirate_island', 'frozen_madness', 'lava_factory', 'neon_city', 'toy_room', 'space_station'] as MapTheme[])
              .map((th) => `<option value="${th}" ${this.project.theme === th ? 'selected' : ''}>${th.replace(/_/g, ' ')}</option>`)
              .join('')}
          </select>
          <button class="btn btn-dark btn-xs" id="me-new">📄 New</button>
          <button class="btn btn-dark btn-xs" id="me-mymaps">📁 My Maps (${this.serverMaps.length})</button>
          <button class="btn btn-dark btn-xs" id="me-undo" ${this.undoStack.length === 0 ? 'disabled' : ''}>↩ Undo</button>
          <button class="btn btn-dark btn-xs" id="me-redo" ${this.redoStack.length === 0 ? 'disabled' : ''}>↪ Redo</button>
          <button class="btn ${this.snapEnabled ? 'btn-cyan' : 'btn-dark'} btn-xs" id="me-snap">🧲 Snap ${this.snapEnabled ? 'ON' : 'OFF'}</button>
          <button class="btn ${this.gridEnabled ? 'btn-cyan' : 'btn-dark'} btn-xs" id="me-grid">⊞ Grid ${this.gridEnabled ? 'ON' : 'OFF'}</button>
          <button class="btn btn-dark btn-xs" id="me-export">⬇ JSON</button>
          <button class="btn btn-dark btn-xs" id="me-import">⬆ Import</button>
          <input type="file" id="me-import-file" accept=".json,application/json" style="display:none;"/>
          <div style="margin-left:auto;display:flex;gap:6px;align-items:center;">
            <span class="badge-chip" style="background:${validation.valid ? '#14532d' : '#7f1d1d'};color:#fff;">
              ${validation.valid ? `✓ Ready (${validation.compiledTrack?.routeLengthMeters ?? 0}m)` : `⚠ ${validation.reason}`}
            </span>
            <button class="btn btn-primary btn-sm" id="me-test">🚗 Test Drive</button>
            <button class="btn btn-green btn-sm" id="me-save">💾 Save</button>
            <button class="btn btn-red btn-sm" id="me-exit">← Exit</button>
          </div>
        </div>

        <!-- LEFT PIECE LIBRARY -->
        <div class="cartoon-panel interactive" style="position:absolute;top:66px;left:10px;bottom:10px;width:236px;padding:10px;display:flex;flex-direction:column;gap:8px;overflow:hidden;z-index:110;">
          <input class="field-input" id="me-search" value="${this.searchQuery}" placeholder="Search pieces..." style="padding:5px 8px;font-size:12px;"/>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            ${PIECE_CATEGORIES.map(
              (c) => `<button class="btn btn-xs ${this.activeCategory === c.key ? 'btn-cyan' : 'btn-dark'} me-cat" data-cat="${c.key}">${c.label}</button>`
            ).join('')}
          </div>
          <div style="overflow-y:auto;display:grid;grid-template-columns:1fr 1fr;gap:5px;padding-right:2px;">
            ${catalogEntries
              .map(
                (e) => `
              <button class="btn btn-dark btn-xs me-add-piece" data-kind="${e.kind}" style="display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 4px;text-align:center;line-height:1.15;">
                <span style="font-size:16px;">${e.icon}</span>
                <span style="font-size:10.5px;">${e.name}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <!-- RIGHT PROPERTIES & TRACK HIERARCHY -->
        <div class="cartoon-panel interactive" style="position:absolute;top:66px;right:10px;bottom:10px;width:258px;padding:10px;display:flex;flex-direction:column;gap:8px;overflow-y:auto;z-index:110;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <b style="color:var(--accent-yellow);font-size:13px;">Pieces (${this.project.pieces.length})</b>
            <label style="font-size:11px;display:flex;align-items:center;gap:4px;">
              <input type="checkbox" id="me-adv" ${this.project.advancedSplineMode ? 'checked' : ''}/> Spline Mode
            </label>
          </div>
          <div style="max-height:150px;overflow-y:auto;display:grid;gap:3px;">
            ${this.project.pieces
              .map(
                (p, idx) => `
              <button class="btn btn-xs ${p.id === this.selectedPieceId ? 'btn-cyan' : 'btn-dark'} me-sel-piece" data-id="${p.id}" style="justify-content:space-between;display:flex;padding:4px 8px;">
                <span>#${idx + 1} ${EDITOR_PIECE_CATALOG[p.kind]?.name ?? p.kind}</span>
                <span style="opacity:0.7;">${p.width}m</span>
              </button>
            `
              )
              .join('')}
          </div>

          ${
            sel
              ? `<div style="border-top:1px solid rgba(148,163,184,0.25);padding-top:8px;display:grid;gap:6px;font-size:12px;">
                  <b style="color:var(--accent-cyan);">Selected: ${EDITOR_PIECE_CATALOG[sel.kind]?.name ?? sel.kind}</b>
                  <label>Length (<span id="me-len-v">${sel.length}</span>m)
                    <input type="range" id="me-len" min="8" max="120" step="2" value="${sel.length}"/>
                  </label>
                  <label>Width (<span id="me-wid-v">${sel.width}</span>m)
                    <input type="range" id="me-wid" min="6" max="26" step="1" value="${sel.width}"/>
                  </label>
                  <label>Elevation Δ (<span id="me-el-v">${sel.elevationDelta}</span>m)
                    <input type="range" id="me-el" min="-16" max="18" step="0.5" value="${sel.elevationDelta}"/>
                  </label>
                  <label>Banking (<span id="me-bnk-v">${sel.bankingDeg}</span>°)
                    <input type="range" id="me-bnk" min="-18" max="18" step="1" value="${sel.bankingDeg}"/>
                  </label>
                  <label>Yaw (<span id="me-rot-v">${Math.round((sel.rotationY * 180) / Math.PI)}</span>°)
                    <input type="range" id="me-rot" min="-180" max="180" step="5" value="${Math.round((sel.rotationY * 180) / Math.PI)}"/>
                  </label>
                  <label style="display:flex;align-items:center;gap:6px;">
                    <input type="checkbox" id="me-rails" ${sel.guardRails ? 'checked' : ''}/> Guardrails
                  </label>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    <button class="btn btn-cyan btn-xs" id="me-snap-sel">🧲 Snap to Prev</button>
                    <button class="btn btn-dark btn-xs" id="me-dup-sel">⧉ Duplicate</button>
                    <button class="btn btn-red btn-xs" id="me-del-sel">🗑 Delete</button>
                  </div>
                </div>`
              : ''
          }
          ${
            validation.warnings.length > 0
              ? `<div style="font-size:11px;color:#fbbf24;background:rgba(120,53,15,0.35);padding:6px;border-radius:8px;">
                  ${validation.warnings.join('<br/>')}
                </div>`
              : ''
          }
        </div>

        ${
          this.myMapsOpen
            ? `<div class="modal-overlay" style="pointer-events:auto;z-index:200;">
                 <div class="cartoon-panel modal-card" style="width:min(540px,94vw);max-height:80vh;overflow-y:auto;">
                   <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                     <h3 style="margin:0;color:var(--accent-yellow);">Saved Server Maps (${this.serverMaps.length})</h3>
                     <button class="btn btn-dark btn-sm" id="me-mm-close">✕</button>
                   </div>
                   <div style="display:grid;gap:8px;">
                     ${
                       this.serverMaps.length === 0
                         ? '<div style="color:var(--text-muted);font-size:13px;">No custom maps saved yet.</div>'
                         : this.serverMaps
                             .map(
                               (m) => `
                           <div class="player-row" style="justify-content:space-between;">
                             <div>
                               <b>${m.name}</b> <span class="badge-chip">v${m.version ?? 1}</span>
                               <div style="font-size:11px;color:var(--text-muted);">${m.theme} • by ${m.author}</div>
                             </div>
                             <div style="display:flex;gap:6px;">
                               <button class="btn btn-cyan btn-xs me-mm-load" data-id="${m.id}">Load</button>
                               <button class="btn btn-red btn-xs me-mm-del" data-id="${m.id}">🗑</button>
                             </div>
                           </div>
                         `
                             )
                             .join('')
                     }
                   </div>
                 </div>
               </div>`
            : ''
        }
      </div>
    `;

    this.wireWorkspaceEvents(container);
  }

  private wireWorkspaceEvents(container: HTMLElement): void {
    container.querySelector('#me-name')?.addEventListener('input', (e) => {
      this.project.name = (e.target as HTMLInputElement).value;
    });
    container.querySelector('#me-theme')?.addEventListener('change', (e) => {
      this.pushUndoSnapshot();
      this.project.theme = (e.target as HTMLSelectElement).value as MapTheme;
      this.syncViewport();
    });
    container.querySelector('#me-search')?.addEventListener('input', (e) => {
      this.searchQuery = (e.target as HTMLInputElement).value;
      this.renderWorkspace(container);
      const inp = container.querySelector('#me-search') as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    container.querySelectorAll('.me-cat').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.activeCategory = (btn as HTMLElement).dataset.cat as EditorPieceCategory | 'all';
        this.renderWorkspace(container);
      })
    );
    container.querySelectorAll('.me-add-piece').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.addPiece((btn as HTMLElement).dataset.kind as EditorPieceKind, container);
      })
    );
    container.querySelectorAll('.me-sel-piece').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.selectedPieceId = (btn as HTMLElement).dataset.id!;
        this.syncViewport();
        this.renderWorkspace(container);
      })
    );

    container.querySelector('#me-new')?.addEventListener('click', () => {
      this.pushUndoSnapshot();
      this.project = createEmptyMapProject();
      this.selectedPieceId = this.project.pieces[0]?.id ?? null;
      this.syncViewport();
      this.renderWorkspace(container);
    });
    container.querySelector('#me-undo')?.addEventListener('click', () => {
      const prev = this.undoStack.pop();
      if (!prev) return;
      this.redoStack.push(JSON.stringify(this.project));
      this.project = JSON.parse(prev);
      this.syncViewport();
      this.renderWorkspace(container);
    });
    container.querySelector('#me-redo')?.addEventListener('click', () => {
      const next = this.redoStack.pop();
      if (!next) return;
      this.undoStack.push(JSON.stringify(this.project));
      this.project = JSON.parse(next);
      this.syncViewport();
      this.renderWorkspace(container);
    });
    container.querySelector('#me-snap')?.addEventListener('click', () => {
      this.snapEnabled = !this.snapEnabled;
      this.renderWorkspace(container);
    });
    container.querySelector('#me-grid')?.addEventListener('click', () => {
      this.gridEnabled = !this.gridEnabled;
      this.syncViewport();
      this.renderWorkspace(container);
    });

    container.querySelector('#me-export')?.addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(this.project, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.project.id}.minirun.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    container.querySelector('#me-import')?.addEventListener('click', () => {
      (container.querySelector('#me-import-file') as HTMLInputElement).click();
    });
    container.querySelector('#me-import-file')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const txt = await file.text();
        const parsed = JSON.parse(txt) as CustomMapProject;
        if (!Array.isArray(parsed.pieces)) throw new Error('Invalid JSON');
        this.pushUndoSnapshot();
        this.project = parsed;
        this.selectedPieceId = parsed.pieces[0]?.id ?? null;
        this.syncViewport();
        this.renderWorkspace(container);
        showToast('Imported custom map JSON!', 'success');
      } catch {
        showToast('Invalid map JSON file.', 'error');
      }
    });

    container.querySelector('#me-mymaps')?.addEventListener('click', async () => {
      await this.refreshServerMaps();
      this.myMapsOpen = true;
      this.renderWorkspace(container);
    });
    container.querySelector('#me-mm-close')?.addEventListener('click', () => {
      this.myMapsOpen = false;
      this.renderWorkspace(container);
    });
    container.querySelectorAll('.me-mm-load').forEach((btn) =>
      btn.addEventListener('click', () => {
        const m = this.serverMaps.find((x) => x.id === (btn as HTMLElement).dataset.id);
        if (m?.project) {
          this.pushUndoSnapshot();
          this.project = JSON.parse(JSON.stringify(m.project));
          this.selectedPieceId = this.project.pieces[0]?.id ?? null;
          this.myMapsOpen = false;
          this.syncViewport();
          this.renderWorkspace(container);
          showToast(`Loaded "${m.name}"`, 'success');
        } else {
          showToast('Map has no editable project data.', 'error');
        }
      })
    );
    container.querySelectorAll('.me-mm-del').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = (btn as HTMLElement).dataset.id!;
        const res = await fetch(`${this.net.apiBase}/api/maps/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        if (res.ok) {
          showToast('Deleted map.', 'info');
          await this.refreshServerMaps();
          this.renderWorkspace(container);
        } else {
          showToast('Could not delete map.', 'error');
        }
      })
    );

    const bindPieceNum = (selId: string, valId: string, apply: (p: EditorPieceInstance, v: number) => void) => {
      container.querySelector(selId)?.addEventListener('input', (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        const p = this.project.pieces.find((x) => x.id === this.selectedPieceId);
        if (!p) return;
        apply(p, v);
        const lbl = container.querySelector(valId);
        if (lbl) lbl.textContent = String(v);
        this.syncViewport();
      });
    };
    bindPieceNum('#me-len', '#me-len-v', (p, v) => (p.length = v));
    bindPieceNum('#me-wid', '#me-wid-v', (p, v) => (p.width = v));
    bindPieceNum('#me-el', '#me-el-v', (p, v) => (p.elevationDelta = v));
    bindPieceNum('#me-bnk', '#me-bnk-v', (p, v) => (p.bankingDeg = v));
    bindPieceNum('#me-rot', '#me-rot-v', (p, v) => (p.rotationY = (v * Math.PI) / 180));

    container.querySelector('#me-rails')?.addEventListener('change', (e) => {
      const p = this.project.pieces.find((x) => x.id === this.selectedPieceId);
      if (p) {
        p.guardRails = (e.target as HTMLInputElement).checked;
        this.syncViewport();
      }
    });

    container.querySelector('#me-snap-sel')?.addEventListener('click', () => {
      const idx = this.project.pieces.findIndex((x) => x.id === this.selectedPieceId);
      if (idx <= 0) return;
      this.pushUndoSnapshot();
      const prevEnd = getPieceEndpoints(this.project.pieces[idx - 1]).exit;
      const cur = this.project.pieces[idx];
      cur.position = { ...prevEnd.position };
      cur.rotationY = prevEnd.yaw;
      cur.width = prevEnd.width;
      this.syncViewport();
      this.renderWorkspace(container);
    });

    container.querySelector('#me-dup-sel')?.addEventListener('click', () => {
      const sel = this.project.pieces.find((x) => x.id === this.selectedPieceId);
      if (!sel) return;
      this.addPiece(sel.kind, container);
    });

    container.querySelector('#me-del-sel')?.addEventListener('click', () => {
      if (this.project.pieces.length <= 1) return;
      this.pushUndoSnapshot();
      this.project.pieces = this.project.pieces.filter((x) => x.id !== this.selectedPieceId);
      this.selectedPieceId = this.project.pieces[0]?.id ?? null;
      this.syncViewport();
      this.renderWorkspace(container);
    });

    container.querySelector('#me-adv')?.addEventListener('change', (e) => {
      this.project.advancedSplineMode = (e.target as HTMLInputElement).checked;
      if (this.project.advancedSplineMode && (!this.project.advancedSplinePoints || this.project.advancedSplinePoints.length < 3)) {
        const compiled = compileCustomMapProject({ ...this.project, advancedSplineMode: false });
        this.project.advancedSplinePoints = compiled.ribbons?.[0]?.points ?? [];
      }
      this.syncViewport();
      this.renderWorkspace(container);
    });

    container.querySelector('#me-test')?.addEventListener('click', () => {
      const chk = validateCustomMapProject(this.project);
      if (!chk.valid || !chk.compiledTrack) {
        showToast(chk.reason ?? 'Fix map validation issues before test driving.', 'error');
        return;
      }
      this.engine.clearEditorOverlay();
      this.onTestTrack(chk.compiledTrack);
    });

    container.querySelector('#me-save')?.addEventListener('click', async () => {
      const chk = validateCustomMapProject(this.project);
      if (!chk.valid || !chk.compiledTrack) {
        showToast(chk.reason ?? 'Cannot save invalid map.', 'error');
        return;
      }
      try {
        this.project.updatedAt = Date.now();
        const res = await fetch(`${this.net.apiBase}/api/maps`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ project: this.project, track: chk.compiledTrack }),
        });
        const data = (await res.json()) as { ok?: boolean; version?: number; error?: string };
        if (res.ok && data.ok) {
          showToast(`Saved "${this.project.name}" (v${data.version ?? 1})!`, 'success');
          await this.refreshServerMaps();
        } else {
          showToast(data.error ?? 'Save failed.', 'error');
        }
      } catch {
        showToast('Network error saving custom map.', 'error');
      }
    });

    container.querySelector('#me-exit')?.addEventListener('click', () => {
      this.engine.clearEditorOverlay();
      this.onExit();
    });
  }
}
