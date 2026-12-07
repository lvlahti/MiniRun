import {
  MapTheme,
  TrackControlPoint,
  TrackDefinition,
  TrackRibbon,
  TrackSegment,
  compileTrackRibbons,
  validateTrackDefinition,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { GameEngine } from '../engine/GameEngine.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { showToast } from './Toast.js';

interface EditorPiece {
  kind: TrackSegment['kind'];
  length: number;
  dy: number;
  turnDeg: number;
  width: number;
}

export class MapEditorController {
  private pieces: EditorPiece[] = [
    { kind: 'start', length: 34, dy: 0, turnDeg: 0, width: 18 },
    { kind: 'road', length: 34, dy: 0, turnDeg: 0, width: 14 },
    { kind: 'road', length: 34, dy: 1.5, turnDeg: 35, width: 14 },
    { kind: 'ramp', length: 22, dy: 4.5, turnDeg: 0, width: 13 },
    { kind: 'platform', length: 28, dy: 0, turnDeg: 0, width: 16 },
    { kind: 'finish', length: 34, dy: 0, turnDeg: 0, width: 18 },
  ];
  private redoStack: EditorPiece[] = [];
  private name = 'My Sky Circuit';
  private theme: MapTheme = 'sky_islands';

  constructor(
    private engine: GameEngine,
    private audio: AudioManager,
    private net: NetworkClient,
    private onTestTrack: (track: TrackDefinition) => void,
    private onExit: () => void
  ) {}

  compileTrack(): TrackDefinition {
    let x = 0, y = 12, z = 0, yaw = 0;
    const total = this.pieces.length;
    const ribbons: TrackRibbon[] = [];
    let currentPts: TrackControlPoint[] = [];
    let ribbonStartIdx = 0;

    const flushRibbon = (endIdx: number) => {
      if (currentPts.length >= 2) {
        ribbons.push({
          id: `ed_r${ribbons.length}`,
          points: currentPts,
          progressStart: ribbonStartIdx / total,
          progressEnd: endIdx / total,
        });
      }
      currentPts = [];
    };

    this.pieces.forEach((p, idx) => {
      const isLandingAfterRamp = idx > 0 && this.pieces[idx - 1].kind === 'ramp';
      if (isLandingAfterRamp) {
        flushRibbon(idx);
        x += Math.sin(yaw) * 11;
        y -= 3.0;
        z += Math.cos(yaw) * 11;
        ribbonStartIdx = idx;
      }

      if (currentPts.length === 0) {
        currentPts.push({
          x,
          y,
          z,
          width: p.width,
          kind: p.kind,
          guardRails: p.kind === 'start' || p.kind === 'finish',
          isProtected: p.kind === 'start' || p.kind === 'finish' || p.kind === 'ramp' || p.kind === 'platform',
        });
      }

      yaw += (p.turnDeg * Math.PI) / 180;
      x += Math.sin(yaw) * p.length;
      y += p.dy;
      z += Math.cos(yaw) * p.length;

      currentPts.push({
        x,
        y,
        z,
        width: p.width,
        kind: p.kind,
        guardRails: p.kind === 'start' || p.kind === 'finish',
        isProtected: p.kind === 'start' || p.kind === 'finish' || p.kind === 'ramp' || p.kind === 'platform',
      });
    });
    flushRibbon(total);

    const { samples, segments } = compileTrackRibbons(ribbons, 2.0);
    const midIdx = Math.max(1, Math.floor(segments.length / 2));
    const cpSeg = segments[midIdx];
    const cpYaw = Math.atan2(cpSeg.end.x - cpSeg.start.x, cpSeg.end.z - cpSeg.start.z);

    return {
      id: `custom_${this.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      name: this.name,
      description: 'Custom spline track created in RouzRun Map Editor!',
      theme: this.theme,
      difficulty: 'Medium',
      fallLimitY: -12,
      ribbons,
      samples,
      segments,
      checkpoints: [
        {
          index: 1,
          position: {
            x: (cpSeg.start.x + cpSeg.end.x) * 0.5,
            y: (cpSeg.start.y + cpSeg.end.y) * 0.5,
            z: (cpSeg.start.z + cpSeg.end.z) * 0.5,
          },
          yaw: cpYaw,
          width: cpSeg.width,
          progress: (cpSeg.progressStart + cpSeg.progressEnd) * 0.5,
        },
      ],
      powerUpSpawns: segments
        .filter((s) => s.kind === 'road' || s.kind === 'bridge')
        .filter((_, idx) => idx % 8 === 0)
        .slice(0, 3)
        .map((s) => ({
          x: (s.start.x + s.end.x) * 0.5,
          y: (s.start.y + s.end.y) * 0.5 + 1.1,
          z: (s.start.z + s.end.z) * 0.5,
        })),
      decorations: [
        { kind: 'cloud', position: { x: 40, y: 26, z: 30 }, scale: 4.5, rotationY: 0.4 },
        { kind: 'balloon', position: { x: -30, y: 32, z: 50 }, scale: 2.2, rotationY: 0, color: '#ff5252' },
      ],
    };
  }

  render(container: HTMLElement): void {
    const track = this.compileTrack();
    this.engine.mode = 'lobby';
    this.engine.setTrack(track);
    const mid = track.segments[Math.floor(track.segments.length / 2)];
    this.engine.camCtrl.mode = 'building';
    this.engine.camCtrl.focusBuildingOn(mid.start.x, mid.start.y, mid.start.z);
    this.engine.camCtrl.buildZoom = 85;

    const validCheck = validateTrackDefinition(track);

    container.innerHTML = `
      <div class="hud-layer">
        <div class="builder-header-stack">
          <div class="cartoon-panel builder-top interactive">
            <input class="field-input" id="ed-name" value="${this.name}" maxlength="26" style="width:190px;padding:6px 10px;"/>
            <select class="field-select" id="ed-theme" style="width:160px;padding:6px;">
              <option value="sky_islands" ${this.theme === 'sky_islands' ? 'selected' : ''}>Sky Islands</option>
              <option value="candy_chaos" ${this.theme === 'candy_chaos' ? 'selected' : ''}>Candy Chaos</option>
              <option value="lava_factory" ${this.theme === 'lava_factory' ? 'selected' : ''}>Lava Factory</option>
            </select>
            <button class="btn btn-dark btn-sm" id="ed-undo">↩ Undo</button>
            <button class="btn btn-dark btn-sm" id="ed-redo">↪ Redo</button>
            <button class="btn btn-cyan btn-sm" id="ed-save">💾 Save Online</button>
            <button class="btn btn-green btn-sm" id="ed-test">🏎️ Test Drive</button>
            <button class="btn btn-red btn-sm" id="ed-exit">✕ Exit</button>
          </div>

          <div class="builder-validity ${validCheck.valid ? 'ok' : 'bad'}">
            ${validCheck.valid ? `✓ Valid Custom Track (${track.segments.length} segments)` : validCheck.reason}
          </div>
        </div>

        <div class="cartoon-panel builder-bottom interactive">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <b>Add Modular Piece:</b>
            <button class="btn btn-dark btn-sm ed-add" data-kind="road" data-turn="0" data-dy="0" data-w="14">+ Straight Road</button>
            <button class="btn btn-dark btn-sm ed-add" data-kind="road" data-turn="35" data-dy="0.5" data-w="14">+ Left Curve</button>
            <button class="btn btn-dark btn-sm ed-add" data-kind="road" data-turn="-35" data-dy="0.5" data-w="14">+ Right Curve</button>
            <button class="btn btn-cyan btn-sm ed-add" data-kind="bridge" data-turn="0" data-dy="0" data-w="10">+ Narrow Bridge</button>
            <button class="btn btn-primary btn-sm ed-add" data-kind="ramp" data-turn="0" data-dy="4.5" data-w="13">+ Stunt Ramp</button>
            <button class="btn btn-green btn-sm ed-add" data-kind="platform" data-turn="0" data-dy="0" data-w="16">+ Safe Island</button>
            <button class="btn btn-pink btn-sm ed-add" data-kind="finish" data-turn="0" data-dy="0" data-w="18">+ Finish Line</button>
          </div>
          <div style="font-size:12px;color:var(--text-muted);">
            Current Sequence: ${this.pieces.map((p, i) => `${i + 1}.${p.kind}`).join(' → ')}
          </div>
        </div>
      </div>
    `;

    container.querySelector('#ed-name')!.addEventListener('input', (e) => {
      this.name = (e.target as HTMLInputElement).value;
    });
    container.querySelector('#ed-theme')!.addEventListener('change', (e) => {
      this.theme = (e.target as HTMLSelectElement).value as MapTheme;
      this.render(container);
    });
    container.querySelector('#ed-undo')!.addEventListener('click', () => {
      if (this.pieces.length > 1) {
        this.redoStack.push(this.pieces.pop()!);
        this.render(container);
      }
    });
    container.querySelector('#ed-redo')!.addEventListener('click', () => {
      if (this.redoStack.length > 0) {
        this.pieces.push(this.redoStack.pop()!);
        this.render(container);
      }
    });
    container.querySelectorAll('.ed-add').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        const el = btn as HTMLElement;
        this.pieces.push({
          kind: el.dataset.kind as TrackSegment['kind'],
          length: el.dataset.kind === 'ramp' ? 22 : 32,
          dy: Number(el.dataset.dy),
          turnDeg: Number(el.dataset.turn),
          width: Number(el.dataset.w),
        });
        this.redoStack = [];
        this.render(container);
      });
    });

    container.querySelector('#ed-save')!.addEventListener('click', async () => {
      const built = this.compileTrack();
      const check = validateTrackDefinition(built);
      if (!check.valid) return showToast(check.reason ?? 'Invalid track', 'error');
      try {
        localStorage.setItem('rouzrun_custom_map', JSON.stringify(built));
        await fetch(`${this.net.apiBase}/api/maps`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ track: built, author: 'Player' }),
        });
        showToast('Custom track saved!', 'success');
      } catch {
        showToast('Saved locally to browser storage!', 'success');
      }
    });

    container.querySelector('#ed-test')!.addEventListener('click', () => {
      const built = this.compileTrack();
      const check = validateTrackDefinition(built);
      if (!check.valid) return showToast(check.reason ?? 'Invalid track', 'error');
      this.onTestTrack(built);
    });

    container.querySelector('#ed-exit')!.addEventListener('click', () => {
      this.audio.playClick();
      this.onExit();
    });
  }
}
