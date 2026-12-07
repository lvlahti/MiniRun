import { ALL_TRAP_IDS, TRAP_REGISTRY, TrapId } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';

export interface BuilderUIState {
  round: number;
  totalRounds: number;
  timeLeftSec: number;
  credits: number;
  unlimitedBudget: boolean;
  selectedTrap: TrapId;
  enabledTraps: TrapId[];
  ready: boolean;
  isPractice: boolean;
  validityOk: boolean;
  validityReason?: string;
}

export interface BuilderUICallbacks {
  onSelectTrap: (id: TrapId) => void;
  onRotate: (dir: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onReadyToggle: () => void;
}

export function renderBuilderUI(
  container: HTMLElement,
  state: BuilderUIState,
  audio: AudioManager,
  cb: BuilderUICallbacks
): void {
  const activeDef = TRAP_REGISTRY[state.selectedTrap];

  container.innerHTML = `
    <div class="hud-layer">
      <div class="builder-header-stack">
        <div class="cartoon-panel builder-top interactive">
          <div>
            <div style="font-size:11px;color:var(--accent-cyan);font-weight:900;">ROUND ${state.round}/${state.totalRounds}</div>
            <div style="font-family:var(--font-display);font-size:20px;">TRAP BUILDER</div>
          </div>
          <div class="hud-pill" id="bld-timer" style="border-color:var(--accent-yellow);">
            ⏱ ${state.isPractice ? 'FREE' : `${state.timeLeftSec}s`}
          </div>
          <div class="hud-pill" id="bld-credits" style="border-color:var(--accent-green);">
            💰 ${state.unlimitedBudget ? '∞' : state.credits} Credits
          </div>
          <button class="btn btn-dark btn-sm" id="bld-rot-l">↺ Q</button>
          <button class="btn btn-dark btn-sm" id="bld-rot-r">↻ E</button>
          <button class="btn btn-dark btn-sm" id="bld-undo">↩ Undo</button>
          <button class="btn btn-dark btn-sm" id="bld-redo">↪ Redo</button>
          <button class="btn btn-red btn-sm" id="bld-del">🗑 Del</button>
          <button class="btn ${state.ready ? 'btn-dark' : 'btn-green'}" id="bld-ready">
            ${state.isPractice ? '🏁 Start Test Race!' : state.ready ? 'Waiting Others...' : '✓ Ready!'}
          </button>
        </div>

        <div class="builder-validity ${state.validityOk ? 'ok' : 'bad'}" id="bld-valid">
          ${state.validityOk ? '✓ Valid fair placement — Left Click to place!' : state.validityReason ?? 'Move cursor over track to place trap'}
        </div>
      </div>

      <div class="cartoon-panel builder-bottom interactive">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;">
          <div>
            <b style="color:var(--accent-yellow);font-size:15px;">#${activeDef.number} ${activeDef.name}</b>
            — ${activeDef.description}
          </div>
          <div style="color:var(--text-muted);">
            WASD/Drag: Pan • Right-Drag: Orbit • Wheel: Zoom • Danger: ${'🔥'.repeat(activeDef.dangerLevel)}
          </div>
        </div>

        <div class="trap-strip">
          ${ALL_TRAP_IDS.filter((id) => state.enabledTraps.includes(id))
            .map((id) => {
              const t = TRAP_REGISTRY[id];
              const canAfford = state.unlimitedBudget || state.credits >= t.cost;
              return `
              <div class="trap-card ${state.selectedTrap === id ? 'selected' : ''} ${canAfford ? '' : 'disabled'}" data-trap="${id}">
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
                  <span style="color:${t.accentColor};">#${t.number} ${t.tier.toUpperCase()}</span>
                  <span style="color:var(--accent-yellow);">${t.cost}c</span>
                </div>
                <div style="font-weight:900;font-size:13px;line-height:1.15;">${t.name}</div>
                <div style="font-size:11px;color:var(--text-muted);">${t.supportsManualTrigger ? '⚡ Manual/Auto' : '⚙ Auto'}</div>
              </div>
            `;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;

  container.querySelector('#bld-rot-l')!.addEventListener('click', () => cb.onRotate(-1));
  container.querySelector('#bld-rot-r')!.addEventListener('click', () => cb.onRotate(1));
  container.querySelector('#bld-undo')!.addEventListener('click', cb.onUndo);
  container.querySelector('#bld-redo')!.addEventListener('click', cb.onRedo);
  container.querySelector('#bld-del')!.addEventListener('click', cb.onDeleteSelected);
  container.querySelector('#bld-ready')!.addEventListener('click', () => {
    audio.playClick();
    cb.onReadyToggle();
  });

  container.querySelectorAll('.trap-card').forEach((card) => {
    card.addEventListener('click', () => {
      audio.playClick();
      cb.onSelectTrap((card as HTMLElement).dataset.trap as TrapId);
    });
  });
}

export function updateBuilderBanner(
  container: HTMLElement,
  valid: boolean,
  reason?: string
): void {
  const el = container.querySelector('#bld-valid');
  if (!el) return;
  el.className = `builder-validity ${valid ? 'ok' : 'bad'}`;
  el.textContent = valid
    ? '✓ Valid fair placement — Left Click to place!'
    : reason ?? 'Move cursor onto track road to place trap';
}
