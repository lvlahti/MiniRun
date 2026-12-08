import {
  ALL_GADGET_IDS,
  ALL_TRAP_IDS,
  ALL_WEATHER_KINDS,
  DraftInventoryItem,
  GADGET_REGISTRY,
  GadgetCategory,
  GadgetId,
  GameMode,
  TRAP_REGISTRY,
  TrapId,
  TrapTier,
  WEATHER_CONFIGS,
  WeatherKind,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { BuildToolKind } from '../engine/GameEngine.js';
import { renderItemThumbnail } from '../graphics/ItemThumbnailRenderer.js';

export type BuilderTab = 'traps' | 'gadgets' | 'eraser' | 'hand';

export interface BuilderUIState {
  round: number;
  totalRounds: number;
  timeLeftSec: number;
  credits: number;
  unlimitedBudget: boolean;
  gameMode: GameMode;
  activeTab: BuilderTab;
  activeTool: BuildToolKind;
  trapTierFilter: 'all' | TrapTier;
  trapLethalityFilter?: 'all' | 'deadly' | 'disruption';
  gadgetCategoryFilter: 'all' | GadgetCategory;
  searchQuery: string;
  selectedTrap: TrapId;
  selectedGadget: GadgetId;
  ghostRotDeg?: number;
  ghostSnapDeg?: 0 | 15 | 45;
  enabledTraps: TrapId[];
  enabledGadgets: GadgetId[];
  draftInventory: DraftInventoryItem[];
  ready: boolean;
  isPractice: boolean;
  practiceMaxSpeedKmh: number;
  practiceWeather?: WeatherKind;
  validityOk: boolean;
  validityReason?: string;
  hoveredEraseTarget?: { kind: 'trap' | 'gadget'; id: string; name: string; ownerName: string } | null;
}

export interface BuilderUICallbacks {
  onSelectTab: (tab: BuilderTab) => void;
  onSelectTrap: (id: TrapId) => void;
  onSelectGadget: (id: GadgetId) => void;
  onSelectEraser: () => void;
  onDiscardDraftItem: (uid: string) => void;
  onPreviewTrap: (id: TrapId) => void;
  onPreviewGadget: (id: GadgetId) => void;
  onFilterChange: (patch: {
    trapTierFilter?: 'all' | TrapTier;
    trapLethalityFilter?: 'all' | 'deadly' | 'disruption';
    gadgetCategoryFilter?: 'all' | GadgetCategory;
    searchQuery?: string;
  }) => void;
  onRotate: (dir: number) => void;
  onSetRotationDeg?: (deg: number) => void;
  onToggleSnap?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onReadyToggle: () => void;
  // Sandbox callbacks
  onSandboxChangeMap?: () => void;
  onSandboxMaxSpeed?: (kmh: number) => void;
  onSandboxClearTraps?: () => void;
  onSandboxClearGadgets?: () => void;
  onSandboxClearAll?: () => void;
  onSandboxWeather?: (w: WeatherKind) => void;
  onSandboxOpenRecords?: () => void;
  onExitPractice?: () => void;
}

export function renderBuilderUI(
  container: HTMLElement,
  state: BuilderUIState,
  audio: AudioManager,
  cb: BuilderUICallbacks
): void {
  const isDraftMode = !state.isPractice && state.gameMode === 'party_draft';
  const activeTitle =
    state.activeTool === 'eraser'
      ? '🧹 Universal Eraser'
      : state.activeTool === 'gadget'
      ? `#${GADGET_REGISTRY[state.selectedGadget].number} ${GADGET_REGISTRY[state.selectedGadget].name}`
      : `#${TRAP_REGISTRY[state.selectedTrap].number} ${TRAP_REGISTRY[state.selectedTrap].name}`;
  const activeDesc =
    state.activeTool === 'eraser'
      ? 'Hover any placed trap or gadget (yours or opponent!) and Left-Click to erase it.'
      : state.activeTool === 'gadget'
      ? GADGET_REGISTRY[state.selectedGadget].description
      : TRAP_REGISTRY[state.selectedTrap].description;

  const q = state.searchQuery.trim().toLowerCase();

  let cardsHtml = '';
  if (isDraftMode) {
    if (state.draftInventory.length === 0) {
      cardsHtml = `<div style="padding:14px;color:var(--text-muted);font-weight:700;">All drafted items placed! Click <b>✓ Ready!</b> when finished.</div>`;
    } else {
      cardsHtml = state.draftInventory
        .map((item) => {
          if (item.kind === 'eraser') {
            return `
              <div class="trap-card card-eraser ${state.activeTool === 'eraser' ? 'selected' : ''}" data-hand-kind="eraser" data-uid="${item.uid}" data-tip-kind="eraser" data-tip-id="eraser">
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
                  <span style="color:#d8b4fe;">🧹 ERASER</span>
                  <button class="btn btn-dark btn-xs hand-discard" data-uid="${item.uid}" title="Discard">✕</button>
                </div>
                <img src="${renderItemThumbnail('eraser', 'eraser')}" alt="Eraser" style="width:58px;height:58px;object-fit:contain;margin:2px auto;display:block;"/>
              </div>
            `;
          }
          if (item.kind === 'gadget') {
            const g = GADGET_REGISTRY[item.itemId as GadgetId];
            if (!g) return '';
            const sel = state.activeTool === 'gadget' && state.selectedGadget === g.id;
            return `
              <div class="trap-card card-gadget ${sel ? 'selected' : ''}" data-hand-kind="gadget" data-id="${g.id}" data-tip-kind="gadget" data-tip-id="${g.id}">
                <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
                  <span style="color:${g.accentColor};">🛠</span>
                  <div style="display:flex;gap:3px;">
                    <button class="btn btn-dark btn-xs bld-prev" data-pkind="gadget" data-pid="${g.id}">👁</button>
                    <button class="btn btn-dark btn-xs hand-discard" data-uid="${item.uid}">✕</button>
                  </div>
                </div>
                <img src="${renderItemThumbnail('gadget', g.id)}" alt="${g.name}" style="width:58px;height:58px;object-fit:contain;margin:2px auto;display:block;"/>
              </div>
            `;
          }
          const t = TRAP_REGISTRY[item.itemId as TrapId];
          if (!t) return '';
          const sel = state.activeTool === 'trap' && state.selectedTrap === t.id;
          return `
            <div class="trap-card ${sel ? 'selected' : ''}" data-hand-kind="trap" data-id="${t.id}" data-tip-kind="trap" data-tip-id="${t.id}">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
                <span style="color:${t.accentColor};">💣</span>
                <div style="display:flex;gap:3px;">
                  <button class="btn btn-dark btn-xs bld-prev" data-pkind="trap" data-pid="${t.id}">👁</button>
                  <button class="btn btn-dark btn-xs hand-discard" data-uid="${item.uid}">✕</button>
                </div>
              </div>
              <img src="${renderItemThumbnail('trap', t.id)}" alt="${t.name}" style="width:58px;height:58px;object-fit:contain;margin:2px auto;display:block;"/>
            </div>
          `;
        })
        .join('');
    }
  } else if (state.activeTab === 'gadgets') {
    cardsHtml = ALL_GADGET_IDS.filter((id) => state.enabledGadgets.includes(id))
      .map((id) => GADGET_REGISTRY[id])
      .filter((g) => state.gadgetCategoryFilter === 'all' || g.category === state.gadgetCategoryFilter)
      .filter((g) => !q || g.name.toLowerCase().includes(q) || g.description.toLowerCase().includes(q))
      .map((g) => {
        const canAfford = state.unlimitedBudget || state.credits >= g.cost;
        const sel = state.activeTool === 'gadget' && state.selectedGadget === g.id;
        return `
          <div class="trap-card card-gadget ${sel ? 'selected' : ''} ${canAfford ? '' : 'disabled'}" data-gadget="${g.id}" data-tip-kind="gadget" data-tip-id="${g.id}">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:900;">
              <span style="color:${g.accentColor};">#${g.number}</span>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="color:var(--accent-yellow);">${state.unlimitedBudget ? 'FREE' : `${g.cost}c`}</span>
                <button class="btn btn-dark btn-xs bld-prev" data-pkind="gadget" data-pid="${g.id}">👁</button>
              </div>
            </div>
            <img src="${renderItemThumbnail('gadget', g.id)}" alt="${g.name}" style="width:52px;height:52px;object-fit:contain;margin:2px auto;display:block;"/>
            <div style="font-weight:900;font-size:11.5px;line-height:1.15;text-align:center;">${g.name}</div>
          </div>
        `;
      })
      .join('');
  } else if (state.activeTab === 'eraser') {
    cardsHtml = `
      <div class="trap-card card-eraser selected" style="min-width:300px;" data-eraser="1">
        <div style="font-size:12px;font-weight:900;color:#d8b4fe;">🧹 UNIVERSAL ERASER TOOL ACTIVE</div>
        <div style="font-weight:900;font-size:15px;">Click any Trap or Gadget on the road!</div>
        <div style="font-size:11.5px;color:#cbd5e1;">Works on both traps and gadgets placed by you or opponents.</div>
      </div>
    `;
  } else {
    cardsHtml = ALL_TRAP_IDS.filter((id) => state.enabledTraps.includes(id))
      .map((id) => TRAP_REGISTRY[id])
      .filter((t) => state.trapTierFilter === 'all' || t.tier === state.trapTierFilter)
      .filter((t) => !state.trapLethalityFilter || state.trapLethalityFilter === 'all' || t.lethality === state.trapLethalityFilter)
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
      .map((t) => {
        const canAfford = state.unlimitedBudget || state.credits >= t.cost;
        const sel = state.activeTool === 'trap' && state.selectedTrap === t.id;
        return `
          <div class="trap-card ${sel ? 'selected' : ''} ${canAfford ? '' : 'disabled'}" data-trap="${t.id}" data-tip-kind="trap" data-tip-id="${t.id}">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:900;">
              <span style="color:${t.accentColor};">#${t.number}</span>
              <div style="display:flex;align-items:center;gap:4px;">
                <span style="color:var(--accent-yellow);">${state.unlimitedBudget ? 'FREE' : `${t.cost}c`}</span>
                <button class="btn btn-dark btn-xs bld-prev" data-pkind="trap" data-pid="${t.id}">👁</button>
              </div>
            </div>
            <img src="${renderItemThumbnail('trap', t.id)}" alt="${t.name}" style="width:52px;height:52px;object-fit:contain;margin:2px auto;display:block;"/>
            <div style="font-weight:900;font-size:11.5px;line-height:1.15;text-align:center;">${t.name}</div>
          </div>
        `;
      })
      .join('');
  }

  const validityBannerText =
    state.activeTool === 'eraser'
      ? state.hoveredEraseTarget
        ? `🧹 Erase ${state.hoveredEraseTarget.kind === 'trap' ? 'Trap' : 'Gadget'}: ${state.hoveredEraseTarget.name} (by ${state.hoveredEraseTarget.ownerName}) — Click to remove!`
        : '🧹 Hover over any placed Trap or Gadget to erase it'
      : state.validityOk
      ? '✓ Valid fair placement — Left Click to place!'
      : state.validityReason ?? 'Move cursor over track to place';

  container.innerHTML = `
    <div class="hud-layer">
      <div class="builder-header-stack">
        <div class="cartoon-panel builder-top interactive">
          <div>
            <div style="font-size:11px;color:var(--accent-cyan);font-weight:900;">
              ${state.isPractice ? 'UNLIMITED SANDBOX' : `ROUND ${state.round}/${state.totalRounds}`}
            </div>
            <div style="font-family:var(--font-display);font-size:20px;">
              ${isDraftMode ? 'DRAFT HAND BUILDER' : 'COURSE BUILDER'}
            </div>
          </div>
          <div class="hud-pill" id="bld-timer" style="border-color:var(--accent-yellow);">
            ⏱ ${state.isPractice ? '∞' : `${state.timeLeftSec}s`}
          </div>
          <div class="hud-pill" id="bld-credits" style="border-color:var(--accent-green);">
            💰 ${isDraftMode ? `${state.draftInventory.length} Left` : state.unlimitedBudget ? '∞ Free' : `${state.credits} Credits`}
          </div>
          <div style="display:flex;align-items:center;gap:4px;background:rgba(15,23,42,0.7);border:1.5px solid #475569;border-radius:10px;padding:3px 6px;">
            <button class="btn btn-dark btn-xs" id="bld-rot-l" title="Hold R to rotate left">↺ R</button>
            <span id="bld-rot-badge" style="font-size:12px;font-weight:900;color:var(--accent-cyan);min-width:96px;text-align:center;">
              Rotation: ${Math.round(state.ghostRotDeg ?? 0)}°
            </span>
            <input class="field-input" id="bld-rot-num" type="number" min="0" max="359" value="${Math.round(state.ghostRotDeg ?? 0)}" style="width:54px;padding:2px 4px;font-size:12px;" title="Exact degree (0-359)"/>
            <button class="btn btn-dark btn-xs" id="bld-rot-r" title="Hold E to rotate right">↻ E</button>
            <button class="btn ${(state.ghostSnapDeg ?? 0) === 0 ? 'btn-cyan' : 'btn-dark'} btn-xs" id="bld-snap-btn" title="Toggle rotation snap">
              ${(state.ghostSnapDeg ?? 0) === 0 ? 'Free 360°' : `Snap ${state.ghostSnapDeg}°`}
            </button>
          </div>
          <button class="btn btn-dark btn-sm" id="bld-undo">↩ Undo</button>
          <button class="btn btn-dark btn-sm" id="bld-redo">↪ Redo</button>
          <button class="btn btn-red btn-sm" id="bld-del">🗑 Del</button>
          <button class="btn ${state.ready ? 'btn-dark' : 'btn-green'}" id="bld-ready">
            ${state.isPractice ? '🚗 Test Drive!' : state.ready ? 'Waiting Others...' : '✓ Ready!'}
          </button>
        </div>

        ${
          state.isPractice
            ? `<div class="cartoon-panel builder-sandbox-bar interactive">
                <button class="btn btn-cyan btn-sm" id="sbx-map">🗺 Change Map</button>
                <label style="display:flex;align-items:center;gap:4px;font-size:12px;">⚡ Cap:
                  <select class="field-select" id="sbx-spd" style="padding:3px 6px;width:auto;">
                    ${[50, 80, 120, 160].map((v) => `<option value="${v}" ${state.practiceMaxSpeedKmh === v ? 'selected' : ''}>${v} km/h</option>`).join('')}
                  </select>
                </label>
                <label style="display:flex;align-items:center;gap:4px;font-size:12px;">🌤 Weather:
                  <select class="field-select" id="sbx-wx" style="padding:3px 6px;width:auto;">
                    ${ALL_WEATHER_KINDS.map((w) => `<option value="${w}" ${(state.practiceWeather ?? 'sunny') === w ? 'selected' : ''}>${WEATHER_CONFIGS[w].label}</option>`).join('')}
                  </select>
                </label>
                <button class="btn btn-dark btn-sm" id="sbx-rec">🏆 Records</button>
                <button class="btn btn-dark btn-sm" id="sbx-clr-t">Clear Traps</button>
                <button class="btn btn-dark btn-sm" id="sbx-clr-g">Clear Gadgets</button>
                <button class="btn btn-red btn-sm" id="sbx-clr-all">Clear All</button>
                <button class="btn btn-dark btn-sm" id="sbx-exit">🏠 Menu</button>
              </div>`
            : ''
        }

        <div class="builder-validity ${state.activeTool === 'eraser' ? (state.hoveredEraseTarget ? 'ok' : '') : state.validityOk ? 'ok' : 'bad'}" id="bld-valid">
          ${validityBannerText}
        </div>
      </div>

      <div class="cartoon-panel builder-bottom interactive">
        ${
          !isDraftMode
            ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-sm ${state.activeTab === 'traps' ? 'btn-red' : 'btn-dark'}" id="tab-traps">💣 Traps (${state.enabledTraps.length})</button>
                  <button class="btn btn-sm ${state.activeTab === 'gadgets' ? 'btn-cyan' : 'btn-dark'}" id="tab-gadgets">🛠 Gadgets (${state.enabledGadgets.length})</button>
                  <button class="btn btn-sm ${state.activeTab === 'eraser' ? 'btn-pink' : 'btn-dark'}" id="tab-eraser">🧹 Eraser</button>
                </div>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                  ${
                    state.activeTab === 'traps'
                      ? `<select class="field-select" id="bld-leth-filter" style="padding:4px 8px;width:auto;font-size:12px;">
                          <option value="all" ${(state.trapLethalityFilter ?? 'all') === 'all' ? 'selected' : ''}>All Types (40)</option>
                          <option value="deadly" ${state.trapLethalityFilter === 'deadly' ? 'selected' : ''}>💀 Deadly (20)</option>
                          <option value="disruption" ${state.trapLethalityFilter === 'disruption' ? 'selected' : ''}>⚡ Disruption (20)</option>
                        </select>
                        <select class="field-select" id="bld-tier-filter" style="padding:4px 8px;width:auto;font-size:12px;">
                          <option value="all" ${state.trapTierFilter === 'all' ? 'selected' : ''}>All Tiers</option>
                          <option value="basic" ${state.trapTierFilter === 'basic' ? 'selected' : ''}>Basic</option>
                          <option value="medium" ${state.trapTierFilter === 'medium' ? 'selected' : ''}>Medium</option>
                          <option value="powerful" ${state.trapTierFilter === 'powerful' ? 'selected' : ''}>Powerful</option>
                          <option value="extreme" ${state.trapTierFilter === 'extreme' ? 'selected' : ''}>Extreme</option>
                        </select>`
                      : state.activeTab === 'gadgets'
                      ? `<select class="field-select" id="bld-cat-filter" style="padding:4px 8px;width:auto;font-size:12px;">
                          <option value="all" ${state.gadgetCategoryFilter === 'all' ? 'selected' : ''}>All Categories</option>
                          <option value="air" ${state.gadgetCategoryFilter === 'air' ? 'selected' : ''}>Air & Ramps</option>
                          <option value="speed" ${state.gadgetCategoryFilter === 'speed' ? 'selected' : ''}>Speed & Boost</option>
                          <option value="road" ${state.gadgetCategoryFilter === 'road' ? 'selected' : ''}>Bridges & Recovery</option>
                          <option value="protection" ${state.gadgetCategoryFilter === 'protection' ? 'selected' : ''}>Protection</option>
                          <option value="special" ${state.gadgetCategoryFilter === 'special' ? 'selected' : ''}>Utility & Chaos</option>
                        </select>`
                      : ''
                  }
                  <input class="field-input" id="bld-search" value="${state.searchQuery}" placeholder="Search items..." style="padding:4px 8px;width:150px;font-size:12px;"/>
                </div>
              </div>`
            : ''
        }

        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-bottom:4px;">
          <div>
            <b style="color:var(--accent-yellow);font-size:14px;">${activeTitle}</b> — ${activeDesc}
          </div>
          <div style="color:var(--text-muted);font-size:11.5px;">
            WASD/Drag: Pan • Right-Drag: Orbit • Wheel: Zoom
          </div>
        </div>

        <div class="trap-strip">${cardsHtml}</div>
      </div>
      <div class="item-hover-tooltip" id="bld-tooltip" style="display:none;"></div>
    </div>
  `;

  container.querySelector('#bld-rot-l')!.addEventListener('click', () => cb.onRotate(-1));
  container.querySelector('#bld-rot-r')!.addEventListener('click', () => cb.onRotate(1));
  container.querySelector('#bld-rot-num')?.addEventListener('change', (e) => {
    const deg = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(deg)) cb.onSetRotationDeg?.(deg);
  });
  container.querySelector('#bld-snap-btn')?.addEventListener('click', () => {
    audio.playClick();
    cb.onToggleSnap?.();
  });
  container.querySelector('#bld-undo')!.addEventListener('click', cb.onUndo);
  container.querySelector('#bld-redo')!.addEventListener('click', cb.onRedo);
  container.querySelector('#bld-del')!.addEventListener('click', cb.onDeleteSelected);
  container.querySelector('#bld-ready')!.addEventListener('click', () => {
    audio.playClick();
    cb.onReadyToggle();
  });

  container.querySelector('#tab-traps')?.addEventListener('click', () => cb.onSelectTab('traps'));
  container.querySelector('#tab-gadgets')?.addEventListener('click', () => cb.onSelectTab('gadgets'));
  container.querySelector('#tab-eraser')?.addEventListener('click', () => {
    cb.onSelectTab('eraser');
    cb.onSelectEraser();
  });

  container.querySelector('#bld-leth-filter')?.addEventListener('change', (e) => {
    cb.onFilterChange({
      trapLethalityFilter: (e.target as HTMLSelectElement).value as 'all' | 'deadly' | 'disruption',
    });
  });
  container.querySelector('#bld-tier-filter')?.addEventListener('change', (e) => {
    cb.onFilterChange({ trapTierFilter: (e.target as HTMLSelectElement).value as 'all' | TrapTier });
  });
  container.querySelector('#bld-cat-filter')?.addEventListener('change', (e) => {
    cb.onFilterChange({ gadgetCategoryFilter: (e.target as HTMLSelectElement).value as 'all' | GadgetCategory });
  });
  container.querySelector('#bld-search')?.addEventListener('input', (e) => {
    cb.onFilterChange({ searchQuery: (e.target as HTMLInputElement).value });
  });

  const tipEl = container.querySelector('#bld-tooltip') as HTMLElement | null;
  container.querySelectorAll('[data-tip-kind]').forEach((el) => {
    el.addEventListener('pointerenter', () => {
      if (!tipEl) return;
      const hEl = el as HTMLElement;
      const k = hEl.dataset.tipKind;
      const id = hEl.dataset.tipId ?? '';
      let title = 'Universal Eraser';
      let badge = 'ERASER';
      let color = '#c084fc';
      let desc = 'Remove any single placed trap or gadget on the track.';
      if (k === 'trap') {
        const t = TRAP_REGISTRY[id as TrapId];
        if (!t) return;
        title = t.name;
        badge = `TRAP • ${t.tier.toUpperCase()}`;
        color = '#f43f5e';
        desc = t.description;
      } else if (k === 'gadget') {
        const g = GADGET_REGISTRY[id as GadgetId];
        if (!g) return;
        title = g.name;
        badge = `GADGET • ${g.category.toUpperCase()}`;
        color = '#14b8a6';
        desc = g.description;
      }
      tipEl.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;"><b>${title}</b><span style="font-size:10px;font-weight:900;padding:2px 7px;border-radius:999px;background:${color};color:#0f172a;">${badge}</span></div><div style="font-size:12px;color:#e2e8f0;">${desc}</div>`;
      tipEl.style.display = 'block';
      const r = hEl.getBoundingClientRect();
      tipEl.style.left = `${Math.min(window.innerWidth - 302, Math.max(12, r.left))}px`;
      tipEl.style.top = `${Math.max(12, r.top - 8)}px`;
      tipEl.style.transform = 'translateY(-100%)';
    });
    el.addEventListener('pointerleave', () => {
      if (tipEl) tipEl.style.display = 'none';
    });
  });

  // Preview buttons
  container.querySelectorAll('.bld-prev').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.playClick();
      const el = btn as HTMLElement;
      if (el.dataset.pkind === 'trap') cb.onPreviewTrap(el.dataset.pid as TrapId);
      else cb.onPreviewGadget(el.dataset.pid as GadgetId);
    });
  });

  // Discard drafted hand item
  container.querySelectorAll('.hand-discard').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.playClick();
      cb.onDiscardDraftItem((btn as HTMLElement).dataset.uid!);
    });
  });

  // Draft hand selection
  container.querySelectorAll('[data-hand-kind]').forEach((card) => {
    card.addEventListener('click', () => {
      audio.playClick();
      const el = card as HTMLElement;
      if (el.dataset.handKind === 'eraser') cb.onSelectEraser();
      else if (el.dataset.handKind === 'gadget') cb.onSelectGadget(el.dataset.id as GadgetId);
      else cb.onSelectTrap(el.dataset.id as TrapId);
    });
  });

  container.querySelectorAll('[data-trap]').forEach((card) => {
    card.addEventListener('click', () => {
      audio.playClick();
      cb.onSelectTrap((card as HTMLElement).dataset.trap as TrapId);
    });
  });

  container.querySelectorAll('[data-gadget]').forEach((card) => {
    card.addEventListener('click', () => {
      audio.playClick();
      cb.onSelectGadget((card as HTMLElement).dataset.gadget as GadgetId);
    });
  });

  // Sandbox toolbar handlers
  container.querySelector('#sbx-map')?.addEventListener('click', () => cb.onSandboxChangeMap?.());
  container.querySelector('#sbx-spd')?.addEventListener('change', (e) => {
    cb.onSandboxMaxSpeed?.(Number((e.target as HTMLSelectElement).value));
  });
  container.querySelector('#sbx-wx')?.addEventListener('change', (e) => {
    cb.onSandboxWeather?.((e.target as HTMLSelectElement).value as WeatherKind);
  });
  container.querySelector('#sbx-rec')?.addEventListener('click', () => cb.onSandboxOpenRecords?.());
  container.querySelector('#sbx-clr-t')?.addEventListener('click', () => cb.onSandboxClearTraps?.());
  container.querySelector('#sbx-clr-g')?.addEventListener('click', () => cb.onSandboxClearGadgets?.());
  container.querySelector('#sbx-clr-all')?.addEventListener('click', () => cb.onSandboxClearAll?.());
  container.querySelector('#sbx-exit')?.addEventListener('click', () => cb.onExitPractice?.());
}

export function updateBuilderRotationBadge(
  container: HTMLElement,
  deg: number
): void {
  const rounded = ((Math.round(deg) % 360) + 360) % 360;
  const el = container.querySelector('#bld-rot-badge');
  if (el) el.textContent = `Rotation: ${rounded}°`;
  const num = container.querySelector('#bld-rot-num') as HTMLInputElement | null;
  if (num && document.activeElement !== num) {
    num.value = String(rounded);
  }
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
    : reason ?? 'Move cursor onto track road to place';
}
