import {
  COLOR_PALETTE,
  HAT_STYLES,
  HORN_IDS,
  NITRO_COLORS,
  SPOILER_STYLES,
  TIRE_SMOKE_COLORS,
  VEHICLE_MODEL_LIST,
  VICTORY_ANIMS,
  VehicleCategory,
  VehicleCustomization,
  WHEEL_STYLES,
  createDefaultFlagConfig,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { openFlagEditorModal } from './FlagEditorUI.js';

let activeCategory: VehicleCategory | 'all' = 'all';

export function renderGarageUI(
  container: HTMLElement,
  custom: VehicleCustomization,
  audio: AudioManager,
  onChange: (next: VehicleCustomization) => void,
  onBack: () => void
): void {
  const renderSwatches = (
    colors: string[],
    active: string,
    key: 'primaryColor' | 'secondaryColor' | 'nitroColor' | 'tireSmokeColor'
  ) =>
    colors
      .map(
        (c) =>
          `<button class="swatch ${active === c ? 'active' : ''}" data-key="${key}" data-val="${c}" style="background:${c};"></button>`
      )
      .join('');

  const filteredModels = VEHICLE_MODEL_LIST.filter(
    (m) => activeCategory === 'all' || m.category === activeCategory
  );
  const flagCfg = custom.flag ?? createDefaultFlagConfig();

  container.innerHTML = `
    <div class="cartoon-panel garage-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">
          Vehicle Garage (${VEHICLE_MODEL_LIST.length} Rides)
        </h2>
        <button class="btn btn-green btn-sm" id="gar-done">✓ Done</button>
      </div>

      <div style="display:flex;gap:5px;flex-wrap:wrap;">
        ${(
          [
            ['all', `All (${VEHICLE_MODEL_LIST.length})`],
            ['racers', '🏎️ Racers'],
            ['street', '🚘 Street'],
            ['utility', '🚒 Utility'],
            ['wacky', '🍌 Wacky'],
          ] as Array<[VehicleCategory | 'all', string]>
        )
          .map(
            ([k, lbl]) =>
              `<button class="btn btn-xs ${activeCategory === k ? 'btn-cyan' : 'btn-dark'} gar-cat" data-cat="${k}">${lbl}</button>`
          )
          .join('')}
      </div>

      <div class="garage-vehicle-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;flex:0 0 auto;min-height:175px;max-height:220px;overflow-y:auto;padding-right:2px;align-content:start;">
        ${filteredModels
          .map(
            (m) => `
          <button class="btn btn-xs ${custom.modelId === m.id ? 'btn-primary' : 'btn-dark'} gar-model-btn" data-model="${m.id}" style="text-align:left;padding:6px 8px;display:grid;gap:2px;">
            <b style="font-size:12px;">${m.name}</b>
            <span style="font-size:10px;opacity:0.78;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${m.tagline}</span>
          </button>
        `
          )
          .join('')}
      </div>

      <div style="background:rgba(15,23,42,0.65);border:2px solid #334155;border-radius:12px;padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:8px;">
          ${
            flagCfg.imageDataUrl
              ? `<img src="${flagCfg.imageDataUrl}" alt="Flag" style="width:48px;height:24px;border-radius:4px;border:1.5px solid #94a3b8;object-fit:cover;"/>`
              : `<span style="font-size:20px;">🚩</span>`
          }
          <div>
            <b style="font-size:13px;">Custom Roof/Rear Flag</b>
            <div style="font-size:11px;color:var(--text-muted);">${flagCfg.enabled ? `${flagCfg.shape} • ${flagCfg.size}` : 'Disabled'}</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <label style="font-size:11.5px;display:flex;align-items:center;gap:4px;">
            <input type="checkbox" id="gar-flag-en" ${flagCfg.enabled ? 'checked' : ''} ${flagCfg.imageDataUrl ? '' : 'disabled'}/> On
          </label>
          <button class="btn btn-cyan btn-xs" id="gar-flag-edit">🎨 Draw Flag</button>
        </div>
      </div>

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
        <div style="font-size:13px;font-weight:800;margin-bottom:4px;">Turbo Flame Color</div>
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

  container.querySelectorAll('.gar-cat').forEach((btn) =>
    btn.addEventListener('click', () => {
      audio.playClick();
      activeCategory = (btn as HTMLElement).dataset.cat as VehicleCategory | 'all';
      renderGarageUI(container, custom, audio, onChange, onBack);
    })
  );

  container.querySelectorAll('.gar-model-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      audio.playClick();
      update({ modelId: (btn as HTMLElement).dataset.model as VehicleCustomization['modelId'] });
    })
  );

  container.querySelector('#gar-flag-en')?.addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    update({ flag: { ...flagCfg, enabled: checked } });
  });

  container.querySelector('#gar-flag-edit')?.addEventListener('click', () => {
    audio.playClick();
    openFlagEditorModal(custom.flag, audio, (savedFlag) => {
      update({ flag: savedFlag });
    });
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
