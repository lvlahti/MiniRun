import {
  COLOR_PALETTE,
  HAT_STYLES,
  HORN_IDS,
  NITRO_COLORS,
  SPOILER_STYLES,
  TIRE_SMOKE_COLORS,
  VEHICLE_MODEL_LIST,
  VICTORY_ANIMS,
  VehicleCustomization,
  WHEEL_STYLES,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';

export function renderGarageUI(
  container: HTMLElement,
  custom: VehicleCustomization,
  audio: AudioManager,
  onChange: (next: VehicleCustomization) => void,
  onBack: () => void
): void {
  const renderSwatches = (colors: string[], active: string, key: 'primaryColor' | 'secondaryColor' | 'nitroColor' | 'tireSmokeColor') =>
    colors
      .map(
        (c) =>
          `<button class="swatch ${active === c ? 'active' : ''}" data-key="${key}" data-val="${c}" style="background:${c};"></button>`
      )
      .join('');

  container.innerHTML = `
    <div class="cartoon-panel garage-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">Vehicle Garage</h2>
        <button class="btn btn-green btn-sm" id="gar-done">✓ Done</button>
      </div>

      <label>Cartoon Vehicle Model
        <select class="field-select" id="gar-model">
          ${VEHICLE_MODEL_LIST.map(
            (m) => `<option value="${m.id}" ${custom.modelId === m.id ? 'selected' : ''}>${m.name} — ${m.tagline}</option>`
          ).join('')}
        </select>
      </label>

      <div>
        <div style="font-size:13px;font-weight:800;margin-bottom:4px;">Primary Body Color</div>
        <div class="swatch-row">${renderSwatches(COLOR_PALETTE, custom.primaryColor, 'primaryColor')}</div>
      </div>

      <div>
        <div style="font-size:13px;font-weight:800;margin-bottom:4px;">Secondary Trim Color</div>
        <div class="swatch-row">${renderSwatches(COLOR_PALETTE, custom.secondaryColor, 'secondaryColor')}</div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <label>Wheels
          <select class="field-select" id="gar-wheel">
            ${WHEEL_STYLES.map((w) => `<option value="${w}" ${custom.wheelStyle === w ? 'selected' : ''}>${w}</option>`).join('')}
          </select>
        </label>
        <label>Spoiler
          <select class="field-select" id="gar-spoiler">
            ${SPOILER_STYLES.map((s) => `<option value="${s}" ${custom.spoilerStyle === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </label>
        <label>Vehicle Hat
          <select class="field-select" id="gar-hat">
            ${HAT_STYLES.map((h) => `<option value="${h}" ${custom.hatStyle === h ? 'selected' : ''}>${h}</option>`).join('')}
          </select>
        </label>
        <label>Victory Anim
          <select class="field-select" id="gar-vic">
            ${VICTORY_ANIMS.map((v) => `<option value="${v}" ${custom.victoryAnim === v ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </label>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <label>Racing # (1-99)
          <input class="field-input" id="gar-num" type="number" min="1" max="99" value="${custom.racingNumber}"/>
        </label>
        <label>Horn Sound
          <div style="display:flex;gap:6px;">
            <select class="field-select" id="gar-horn">
              ${HORN_IDS.map((h) => `<option value="${h}" ${custom.hornId === h ? 'selected' : ''}>${h}</option>`).join('')}
            </select>
            <button class="btn btn-cyan btn-sm" id="gar-test-horn">🔊</button>
          </div>
        </label>
      </div>

      <div>
        <div style="font-size:13px;font-weight:800;margin-bottom:4px;">Nitro Flame Color</div>
        <div class="swatch-row">${renderSwatches(NITRO_COLORS, custom.nitroColor, 'nitroColor')}</div>
      </div>

      <div>
        <div style="font-size:13px;font-weight:800;margin-bottom:4px;">Tire Smoke Color</div>
        <div class="swatch-row">${renderSwatches(TIRE_SMOKE_COLORS, custom.tireSmokeColor, 'tireSmokeColor')}</div>
      </div>
    </div>
  `;

  const update = (patch: Partial<VehicleCustomization>) => {
    const next = { ...custom, ...patch };
    onChange(next);
    renderGarageUI(container, next, audio, onChange, onBack);
  };

  container.querySelector('#gar-done')!.addEventListener('click', () => {
    audio.playClick();
    onBack();
  });

  container.querySelector('#gar-model')!.addEventListener('change', (e) => {
    update({ modelId: (e.target as HTMLSelectElement).value as VehicleCustomization['modelId'] });
  });
  container.querySelector('#gar-wheel')!.addEventListener('change', (e) => {
    update({ wheelStyle: (e.target as HTMLSelectElement).value as VehicleCustomization['wheelStyle'] });
  });
  container.querySelector('#gar-spoiler')!.addEventListener('change', (e) => {
    update({ spoilerStyle: (e.target as HTMLSelectElement).value as VehicleCustomization['spoilerStyle'] });
  });
  container.querySelector('#gar-hat')!.addEventListener('change', (e) => {
    update({ hatStyle: (e.target as HTMLSelectElement).value as VehicleCustomization['hatStyle'] });
  });
  container.querySelector('#gar-vic')!.addEventListener('change', (e) => {
    update({ victoryAnim: (e.target as HTMLSelectElement).value as VehicleCustomization['victoryAnim'] });
  });
  container.querySelector('#gar-horn')!.addEventListener('change', (e) => {
    update({ hornId: (e.target as HTMLSelectElement).value as VehicleCustomization['hornId'] });
  });
  container.querySelector('#gar-num')!.addEventListener('change', (e) => {
    const n = Math.max(1, Math.min(99, Number((e.target as HTMLInputElement).value) || 1));
    update({ racingNumber: n });
  });
  container.querySelector('#gar-test-horn')!.addEventListener('click', () => {
    audio.playHorn(custom.hornId);
  });

  container.querySelectorAll('.swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.playClick();
      const el = btn as HTMLElement;
      const key = el.dataset.key as 'primaryColor' | 'secondaryColor' | 'nitroColor' | 'tireSmokeColor';
      update({ [key]: el.dataset.val! });
    });
  });
}
