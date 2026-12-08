import {
  BUILTIN_MAP_LIST,
  RESPAWN_PRESETS,
  RoomSettings,
  RoomSummary,
  SPEED_PRESETS,
  createPresetSettings,
  getMapById,
  recommendRaceDurationSec,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { GameEngine, GraphicsQuality } from '../engine/GameEngine.js';
import { AppLocale, getLocale, setLocale, t } from '../i18n/i18n.js';
import { DEFAULT_BINDINGS, InputManager, KeyBindings } from '../input/InputManager.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { MapSelectorModal } from './MapSelectorModal.js';
import { renderMapThumbnailDataUrl } from './MapThumbnailRenderer.js';
import {
  deleteRoomPreset,
  duplicateRoomPreset,
  getAllPresetsWithBuiltins,
  renameRoomPreset,
  saveNewRoomPreset,
} from './RoomPresetsManager.js';
import { showToast } from './Toast.js';

export function openModal(html: string, onMount: (card: HTMLElement, close: () => void) => void): () => void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'cartoon-panel modal-card';
  card.innerHTML = html;
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);

  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  onMount(card, close);
  return close;
}

export function openCreateRoomModal(params: {
  playerName: string;
  audio: AudioManager;
  onCreate: (opts: {
    roomName: string;
    password: string;
    isPublic: boolean;
    settings: Partial<RoomSettings>;
  }) => void;
}): void {
  let draftSettings: RoomSettings = createPresetSettings('casual', 'sky_islands');
  const mapSelector = new MapSelectorModal(params.audio);

  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">Create Party Room</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div id="cr-body" style="display:grid;gap:10px;max-height:76vh;overflow-y:auto;padding-right:4px;"></div>
  `,
    (card, close) => {
      card.style.width = 'min(660px, 95vw)';
      card.querySelector('#m-close')!.addEventListener('click', close);
      card.querySelector('#set-lang')?.addEventListener('change', (e) => {
        setLocale((e.target as HTMLSelectElement).value as AppLocale);
        close();
      });

      const renderForm = () => {
        const curMap = getMapById(draftSettings.mapId);
        const thumb = renderMapThumbnailDataUrl(curMap, 200, 106);
        const presets = getAllPresetsWithBuiltins();
        const body = card.querySelector('#cr-body')!;

        body.innerHTML = `
          <details class="settings-section" open>
            <summary>📁 Saved Room Presets</summary>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;">
              <select class="field-select" id="cr-preset-select" style="flex:1;min-width:180px;">
                <option value="">-- Select a Built-In or Saved Preset --</option>
                ${presets.map((p) => `<option value="${p.id}">${p.isBuiltin ? '★ ' : '💾 '}${p.name}</option>`).join('')}
              </select>
              <button class="btn btn-cyan btn-sm" id="cr-preset-save">Save Current</button>
              <button class="btn btn-dark btn-sm" id="cr-preset-dup">Duplicate</button>
              <button class="btn btn-dark btn-sm" id="cr-preset-ren">Rename</button>
              <button class="btn btn-red btn-sm" id="cr-preset-del">Delete</button>
            </div>
          </details>

          <details class="settings-section" open>
            <summary>🗺 General & Arena Selection</summary>
            <div style="display:grid;gap:8px;margin-top:8px;">
              <label>Room Name<input class="field-input" id="cr-name" value="${params.playerName}'s Sky Party" maxlength="30"/></label>
              <div style="display:flex;align-items:center;gap:12px;background:rgba(15,23,42,0.5);padding:8px;border-radius:12px;">
                <img src="${thumb}" alt="${curMap.name}" style="width:120px;height:64px;border-radius:8px;object-fit:cover;"/>
                <div style="flex:1;">
                  <b>${curMap.name}</b> <span class="badge-chip">${(curMap.sizeCategory ?? 'small').toUpperCase()}</span>
                  <div style="font-size:11.5px;color:var(--text-muted);">${curMap.routeLengthMeters ?? 550}m • ~${curMap.estimatedDurationSec ?? 40}s • ${curMap.difficulty}</div>
                </div>
                <button class="btn btn-primary btn-sm" id="cr-choose-map">🗺 Choose Map (${BUILTIN_MAP_LIST.length})</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
                <label>Max Players<input class="field-input" id="cr-max" type="number" min="2" max="16" value="${draftSettings.maxPlayers}"/></label>
                <label>Rounds<input class="field-input" id="cr-rounds" type="number" min="1" max="12" value="${draftSettings.rounds}"/></label>
                <label>AI Bots<input class="field-input" id="cr-bots" type="number" min="0" max="6" value="${draftSettings.aiOpponents}"/></label>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <label>Password (Optional)<input class="field-input" id="cr-pass" type="password" placeholder="Open if blank"/></label>
                <label>Visibility
                  <select class="field-select" id="cr-vis">
                    <option value="public" ${draftSettings.isPublic ? 'selected' : ''}>Public Room</option>
                    <option value="private" ${!draftSettings.isPublic ? 'selected' : ''}>Private (Code Only)</option>
                  </select>
                </label>
              </div>
            </div>
          </details>

          <details class="settings-section" open>
            <summary>🎮 Mode & Party Draft</summary>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:8px;">
              <label>Game Mode
                <select class="field-select" id="cr-mode">
                  <option value="party_draft" ${draftSettings.gameMode === 'party_draft' ? 'selected' : ''}>Party Draft (3×3 Pool)</option>
                  <option value="free_build" ${draftSettings.gameMode === 'free_build' ? 'selected' : ''}>Free Build</option>
                  <option value="trap_race" ${draftSettings.gameMode === 'trap_race' ? 'selected' : ''}>Classic Trap Race</option>
                  <option value="classic_race" ${draftSettings.gameMode === 'classic_race' ? 'selected' : ''}>Pure Race</option>
                  <option value="extreme_deathrun" ${draftSettings.gameMode === 'extreme_deathrun' ? 'selected' : ''}>Extreme Deathrun</option>
                  <option value="time_trial" ${draftSettings.gameMode === 'time_trial' ? 'selected' : ''}>Time Trial</option>
                </select>
              </label>
              <label>Draft Method
                <select class="field-select" id="cr-draft-method">
                  <option value="competitive" ${draftSettings.draftMethod === 'competitive' ? 'selected' : ''}>Competitive Fast Pick</option>
                  <option value="turn_based" ${draftSettings.draftMethod === 'turn_based' ? 'selected' : ''}>Turn-Based Pick</option>
                </select>
              </label>
              <label>Draft Timer (s)<input class="field-input" id="cr-draft-sec" type="number" min="6" max="45" value="${draftSettings.draftDurationSec}"/></label>
            </div>
          </details>

          <details class="settings-section" open>
            <summary>⚡ Speed & Physics (Max ${draftSettings.maxSpeedKmh} km/h)</summary>
            <div style="display:grid;gap:8px;margin-top:8px;">
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <input type="range" id="cr-spd-rng" min="30" max="180" step="5" value="${draftSettings.maxSpeedKmh}" style="flex:1;"/>
                <input type="number" class="field-input" id="cr-spd-num" min="30" max="180" step="5" value="${draftSettings.maxSpeedKmh}" style="width:76px;padding:5px;"/>
                <button class="btn btn-dark btn-xs spd-pre" data-spd="${SPEED_PRESETS.slow}">Slow 50</button>
                <button class="btn btn-dark btn-xs spd-pre" data-spd="${SPEED_PRESETS.normal}">Normal 80</button>
                <button class="btn btn-dark btn-xs spd-pre" data-spd="${SPEED_PRESETS.fast}">Fast 120</button>
                <button class="btn btn-dark btn-xs spd-pre" data-spd="${SPEED_PRESETS.extreme}">Extreme 160</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;">
                <label>Turbo Bonus (+<span id="cr-tbonus-val">${draftSettings.turboSpeedBonusKmh ?? 20}</span> km/h)
                  <input class="field-input" id="cr-tbonus" type="range" min="0" max="100" step="5" value="${draftSettings.turboSpeedBonusKmh ?? 20}"/>
                </label>
                <label>Turbo Duration (<span id="cr-tdur-val">${draftSettings.turboDurationSec ?? 3}</span>s)
                  <input class="field-input" id="cr-tdur" type="range" min="0" max="30" step="0.5" value="${draftSettings.turboDurationSec ?? 3}"/>
                </label>
                <button class="btn btn-cyan btn-sm" id="cr-rec-timer">Recommended Timer</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center;">
                <label>Race Timer (s)<input class="field-input" id="cr-rsec" type="number" min="45" max="360" value="${draftSettings.raceDurationSec}"/></label>
                <div style="display:grid;gap:4px;font-size:13px;">
                  <label style="display:flex;align-items:center;gap:8px;">
                    <input type="checkbox" id="cr-nitro" ${draftSettings.nitroEnabled ? 'checked' : ''}/> Turbo Boost Enabled
                  </label>
                  <label style="display:flex;align-items:center;gap:8px;">
                    <input type="checkbox" id="cr-trecharge" ${draftSettings.turboRechargeEnabled ? 'checked' : ''}/> Recharge Pickups Refill Turbo
                  </label>
                </div>
              </div>
            </div>
          </details>

          <details class="settings-section" open>
            <summary>❤️ Respawns & Survival (<span id="cr-resp-sum">${draftSettings.respawnsPerRound}</span> / round)</summary>
            <div style="display:grid;gap:8px;margin-top:8px;">
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                <input type="range" id="cr-resp-rng" min="0" max="10" step="1" value="${draftSettings.respawnsPerRound}" style="flex:1;"/>
                <b id="cr-resp-val" style="min-width:28px;text-align:center;">${draftSettings.respawnsPerRound}</b>
                <button class="btn btn-dark btn-xs resp-pre" data-resp="${RESPAWN_PRESETS.hardcore}">Hardcore 0</button>
                <button class="btn btn-dark btn-xs resp-pre" data-resp="${RESPAWN_PRESETS.hard}">Hard 1</button>
                <button class="btn btn-dark btn-xs resp-pre" data-resp="${RESPAWN_PRESETS.normal}">Normal 3</button>
                <button class="btn btn-dark btn-xs resp-pre" data-resp="${RESPAWN_PRESETS.casual}">Casual 10</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <label>Spawn Shield (sec)<input class="field-input" id="cr-shield" type="number" min="0" max="4" step="0.2" value="${draftSettings.spawnProtectionSec}"/></label>
                <label>Build Timer (sec)<input class="field-input" id="cr-bsec" type="number" min="10" max="90" value="${draftSettings.buildDurationSec}"/></label>
              </div>
            </div>
          </details>

          <details class="settings-section">
            <summary>💣 Traps, Gadgets & Chaos Rules</summary>
            <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:13px;margin-top:8px;">
              <label><input type="checkbox" id="cr-pu" ${draftSettings.powerUpsEnabled ? 'checked' : ''}/> Power-up Pickups (Default OFF)</label>
              <label><input type="checkbox" id="cr-tp" ${draftSettings.trapPersistence ? 'checked' : ''}/> Keep Traps Between Rounds</label>
              <label><input type="checkbox" id="cr-gp" ${draftSettings.gadgetPersistence ? 'checked' : ''}/> Keep Gadgets Between Rounds</label>
              <label><input type="checkbox" id="cr-col" ${draftSettings.vehicleCollisions ? 'checked' : ''}/> Car Bumping</label>
              <label><input type="checkbox" id="cr-cine" ${draftSettings.cinematicFallsEnabled ? 'checked' : ''}/> Cinematic Falls</label>
            </div>
          </details>

          <button class="btn btn-green" id="cr-submit" style="font-size:18px;padding:12px;">🚀 Launch Party Room</button>
        `;

        const readCurrentInputs = () => {
          draftSettings.maxPlayers = Number((card.querySelector('#cr-max') as HTMLInputElement).value) || 12;
          draftSettings.rounds = Number((card.querySelector('#cr-rounds') as HTMLInputElement).value) || 5;
          draftSettings.aiOpponents = Number((card.querySelector('#cr-bots') as HTMLInputElement).value) || 0;
          draftSettings.isPublic = (card.querySelector('#cr-vis') as HTMLSelectElement).value === 'public';
          draftSettings.gameMode = (card.querySelector('#cr-mode') as HTMLSelectElement).value as RoomSettings['gameMode'];
          draftSettings.draftMethod = (card.querySelector('#cr-draft-method') as HTMLSelectElement).value as RoomSettings['draftMethod'];
          draftSettings.draftDurationSec = Number((card.querySelector('#cr-draft-sec') as HTMLInputElement).value) || 15;
          draftSettings.maxSpeedKmh = Number((card.querySelector('#cr-spd-num') as HTMLInputElement).value) || 80;
          draftSettings.turboSpeedBonusKmh = Number((card.querySelector('#cr-tbonus') as HTMLInputElement).value);
          draftSettings.turboDurationSec = Number((card.querySelector('#cr-tdur') as HTMLInputElement).value);
          draftSettings.turboRechargeEnabled = (card.querySelector('#cr-trecharge') as HTMLInputElement).checked;
          draftSettings.maxBoostedSpeedKmh = draftSettings.maxSpeedKmh + draftSettings.turboSpeedBonusKmh;
          draftSettings.raceDurationSec = Number((card.querySelector('#cr-rsec') as HTMLInputElement).value) || 120;
          draftSettings.nitroEnabled = (card.querySelector('#cr-nitro') as HTMLInputElement).checked;
          draftSettings.respawnsPerRound = Number((card.querySelector('#cr-resp-rng') as HTMLInputElement).value);
          draftSettings.spawnProtectionSec = Number((card.querySelector('#cr-shield') as HTMLInputElement).value) || 1.2;
          draftSettings.buildDurationSec = Number((card.querySelector('#cr-bsec') as HTMLInputElement).value) || 25;
          draftSettings.powerUpsEnabled = (card.querySelector('#cr-pu') as HTMLInputElement).checked;
          draftSettings.trapPersistence = (card.querySelector('#cr-tp') as HTMLInputElement).checked;
          draftSettings.gadgetPersistence = (card.querySelector('#cr-gp') as HTMLInputElement).checked;
          draftSettings.vehicleCollisions = (card.querySelector('#cr-col') as HTMLInputElement).checked;
          draftSettings.cinematicFallsEnabled = (card.querySelector('#cr-cine') as HTMLInputElement).checked;
        };

        card.querySelector('#cr-choose-map')!.addEventListener('click', () => {
          readCurrentInputs();
          mapSelector.open(draftSettings.mapId, (mapId) => {
            draftSettings.mapId = mapId;
            renderForm();
          });
        });

        // Speed slider sync
        const spdRng = card.querySelector('#cr-spd-rng') as HTMLInputElement;
        const spdNum = card.querySelector('#cr-spd-num') as HTMLInputElement;
        const setSpeed = (val: number) => {
          const clamped = Math.max(30, Math.min(180, Math.round(val / 5) * 5));
          spdRng.value = String(clamped);
          spdNum.value = String(clamped);
          draftSettings.maxSpeedKmh = clamped;
          draftSettings.maxBoostedSpeedKmh = clamped + (draftSettings.turboSpeedBonusKmh ?? 20);
        };
        card.querySelector('#cr-tbonus')?.addEventListener('input', (e) => {
          const v = Number((e.target as HTMLInputElement).value);
          draftSettings.turboSpeedBonusKmh = v;
          draftSettings.maxBoostedSpeedKmh = draftSettings.maxSpeedKmh + v;
          const lbl = card.querySelector('#cr-tbonus-val');
          if (lbl) lbl.textContent = String(v);
        });
        card.querySelector('#cr-tdur')?.addEventListener('input', (e) => {
          const v = Number((e.target as HTMLInputElement).value);
          draftSettings.turboDurationSec = v;
          const lbl = card.querySelector('#cr-tdur-val');
          if (lbl) lbl.textContent = String(v);
        });
        spdRng.addEventListener('input', () => setSpeed(Number(spdRng.value)));
        spdNum.addEventListener('change', () => setSpeed(Number(spdNum.value)));
        card.querySelectorAll('.spd-pre').forEach((btn) =>
          btn.addEventListener('click', () => setSpeed(Number((btn as HTMLElement).dataset.spd)))
        );

        card.querySelector('#cr-rec-timer')!.addEventListener('click', () => {
          readCurrentInputs();
          const m = getMapById(draftSettings.mapId);
          const rec = recommendRaceDurationSec(m.routeLengthMeters ?? 600, draftSettings.maxSpeedKmh);
          (card.querySelector('#cr-rsec') as HTMLInputElement).value = String(rec);
          showToast(`Recommended Race Timer set to ${rec}s`, 'success');
        });

        const respRng = card.querySelector('#cr-resp-rng') as HTMLInputElement;
        const respVal = card.querySelector('#cr-resp-val')!;
        const respSum = card.querySelector('#cr-resp-sum');
        const setResp = (v: number) => {
          respRng.value = String(v);
          respVal.textContent = String(v);
          if (respSum) respSum.textContent = String(v);
          draftSettings.respawnsPerRound = v;
        };
        respRng.addEventListener('input', () => setResp(Number(respRng.value)));
        card.querySelectorAll('.resp-pre').forEach((btn) =>
          btn.addEventListener('click', () => setResp(Number((btn as HTMLElement).dataset.resp)))
        );

        // Preset controls
        const presetSel = card.querySelector('#cr-preset-select') as HTMLSelectElement;
        presetSel.addEventListener('change', () => {
          const id = presetSel.value;
          const found = presets.find((p) => p.id === id);
          if (found) {
            draftSettings = { ...draftSettings, ...found.settings };
            renderForm();
            showToast(`Loaded "${found.name}"`, 'success');
          }
        });
        card.querySelector('#cr-preset-save')!.addEventListener('click', () => {
          readCurrentInputs();
          const nm = window.prompt('Preset name:');
          if (nm) {
            saveNewRoomPreset(nm, draftSettings);
            renderForm();
            showToast(`Saved preset "${nm}"`, 'success');
          }
        });
        card.querySelector('#cr-preset-dup')!.addEventListener('click', () => {
          if (!presetSel.value) return showToast('Select a preset first.', 'error');
          duplicateRoomPreset(presetSel.value);
          renderForm();
        });
        card.querySelector('#cr-preset-ren')!.addEventListener('click', () => {
          if (!presetSel.value || presetSel.value.startsWith('builtin_')) {
            return showToast('Select a custom saved preset to rename.', 'error');
          }
          const nm = window.prompt('New preset name:');
          if (nm) {
            renameRoomPreset(presetSel.value, nm);
            renderForm();
          }
        });
        card.querySelector('#cr-preset-del')!.addEventListener('click', () => {
          if (!presetSel.value || presetSel.value.startsWith('builtin_')) {
            return showToast('Built-in presets cannot be deleted.', 'error');
          }
          deleteRoomPreset(presetSel.value);
          renderForm();
        });

        card.querySelector('#cr-submit')!.addEventListener('click', () => {
          readCurrentInputs();
          const roomName = (card.querySelector('#cr-name') as HTMLInputElement).value.trim() || 'MiniRun Party';
          const password = (card.querySelector('#cr-pass') as HTMLInputElement).value;
          params.onCreate({
            roomName,
            password,
            isPublic: draftSettings.isPublic,
            settings: draftSettings,
          });
          close();
        });
      };

      renderForm();
    }
  );
}

export function openRoomBrowserModal(
  net: NetworkClient,
  onJoinCode: (code: string, password?: string) => void
): void {
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-cyan);">Live Room Browser</h2>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-cyan btn-sm" id="rb-refresh">Refresh</button>
        <button class="btn btn-dark btn-sm" id="m-close">✕</button>
      </div>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:12px;">
      <input class="field-input" id="rb-code" placeholder="Enter 6-letter Invite Code (e.g. X7K9PA)"/>
      <button class="btn btn-primary" id="rb-join-code">Join</button>
    </div>
    <div id="rb-list" style="display:grid;gap:8px;">Loading rooms...</div>
  `,
    (card, close) => {
      const listEl = card.querySelector('#rb-list')!;
      const refresh = async () => {
        const rooms: RoomSummary[] = await net.listRooms();
        if (rooms.length === 0) {
          listEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--text-muted);">No public rooms open yet — create one or hit Quick Match!</div>`;
          return;
        }
        listEl.innerHTML = rooms
          .map(
            (r) => `
          <div class="player-row">
            <div>
              <strong>${r.name}</strong> ${r.hasPassword ? '🔒' : ''}
              <div style="font-size:12px;color:var(--text-muted);">${r.mapId} • ${r.gameMode} • Code: <b>${r.code}</b></div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <span>${r.playerCount}/${r.maxPlayers}</span>
              <button class="btn btn-green btn-sm rb-enter" data-code="${r.code}" data-lock="${r.hasPassword ? '1' : '0'}">Join</button>
            </div>
          </div>
        `
          )
          .join('');

        listEl.querySelectorAll('.rb-enter').forEach((btn) => {
          btn.addEventListener('click', () => {
            const code = (btn as HTMLElement).dataset.code!;
            const locked = (btn as HTMLElement).dataset.lock === '1';
            const pw = locked ? window.prompt('Enter room password:') ?? '' : undefined;
            close();
            onJoinCode(code, pw);
          });
        });
      };

      card.querySelector('#m-close')!.addEventListener('click', close);
      card.querySelector('#set-lang')?.addEventListener('change', (e) => {
        setLocale((e.target as HTMLSelectElement).value as AppLocale);
        close();
      });
      card.querySelector('#rb-refresh')!.addEventListener('click', refresh);
      card.querySelector('#rb-join-code')!.addEventListener('click', () => {
        const code = (card.querySelector('#rb-code') as HTMLInputElement).value.trim();
        if (!code) return showToast('Enter an invite code first.', 'error');
        close();
        onJoinCode(code);
      });
      refresh();
    }
  );
}

export function openSettingsModal(
  engine: GameEngine,
  audio: AudioManager,
  input: InputManager
): void {
  const s = audio.settings;
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">${t('settings.title')}</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div style="display:grid;gap:16px;">
      <div>
        <h3 style="margin:0 0 8px;">${t('settings.language')}</h3>
        <select class="field-select" id="set-lang">
          <option value="en" ${getLocale() === 'en' ? 'selected' : ''}>English (LTR)</option>
          <option value="fa" ${getLocale() === 'fa' ? 'selected' : ''}>فارسی — Persian (RTL)</option>
        </select>
      </div>
      <div>
        <h3 style="margin:0 0 8px;">Graphics & Camera</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <label>Quality Preset
            <select class="field-select" id="set-qual">
              <option value="low" ${engine.quality === 'low' ? 'selected' : ''}>Low (Max FPS)</option>
              <option value="medium" ${engine.quality === 'medium' ? 'selected' : ''}>Medium</option>
              <option value="high" ${engine.quality === 'high' ? 'selected' : ''}>High</option>
              <option value="ultra" ${engine.quality === 'ultra' ? 'selected' : ''}>Ultra</option>
            </select>
          </label>
          <label>Base Camera FOV (<span id="set-fov-val">${engine.camCtrl.baseFov}</span>°)
            <input type="range" id="set-fov" min="55" max="90" step="1" value="${engine.camCtrl.baseFov}" style="width:100%"/>
          </label>
          <label>Chase Zoom (<span id="set-zoom-val">${engine.camCtrl.getZoomScale().toFixed(2)}</span>x • Wheel adjusts)
            <input type="range" id="set-camdist" min="0.65" max="1.85" step="0.05" value="${engine.camCtrl.getZoomScale()}" style="width:100%"/>
          </label>
          <label>Camera Shake (<span id="set-shake-val">${Math.round(engine.camCtrl.shakeIntensity * 100)}</span>%)
            <input type="range" id="set-shake" min="0" max="1.5" step="0.05" value="${engine.camCtrl.shakeIntensity}" style="width:100%"/>
          </label>
        </div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:8px;font-size:13px;">
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-redmotion" ${engine.camCtrl.reducedMotion ? 'checked' : ''}/> Reduced Motion
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-cinefall" ${engine.camCtrl.cinematicFallsEnabled ? 'checked' : ''}/> Cinematic Void Falls
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-cineslow" ${engine.camCtrl.cinematicSlowMoEnabled ? 'checked' : ''}/> Fall Slow-Mo
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-wx-pt" ${engine.weatherSystem.particlesEnabled ? 'checked' : ''}/> Weather Particles
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-dyn-lt" ${engine.dynamicLightingEnabled ? 'checked' : ''}/> Vehicle Headlights
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-shd" ${engine.shadowsEnabled ? 'checked' : ''}/> Shadows
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-exp-fx" ${engine.explosionEffectsEnabled ? 'checked' : ''}/> Destruction Explosions
          </label>
        </div>
      </div>

      <div>
        <h3 style="margin:0 0 8px;">Floating Nametags, Flags & Rear Camera</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px;font-size:13px;">
          <label>Nametag Size
            <select class="field-select" id="set-nt-size">
              <option value="small" ${engine.nameplates.settings.size === 'small' ? 'selected' : ''}>Small</option>
              <option value="medium" ${engine.nameplates.settings.size === 'medium' ? 'selected' : ''}>Medium</option>
              <option value="large" ${engine.nameplates.settings.size === 'large' ? 'selected' : ''}>Large</option>
            </select>
          </label>
          <label>Nametag Distance (<span id="set-nt-dist-val">${engine.nameplates.settings.maxDistance}</span>m)
            <input type="range" id="set-nt-dist" min="25" max="140" step="5" value="${engine.nameplates.settings.maxDistance}" style="width:100%"/>
          </label>
        </div>
        <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:4px;font-size:13px;align-items:center;">
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-nt-visible" ${engine.nameplates.settings.visible ? 'checked' : ''}/> Show Player Names
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-nt-own" ${engine.nameplates.settings.showOwn ? 'checked' : ''}/> Show My Own Name
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-opp-flags" ${localStorage.getItem('minirun_show_opponent_flags') !== 'false' ? 'checked' : ''}/> Show Opponent Flags
          </label>
          <label style="display:flex;align-items:center;gap:6px;">
            <input type="checkbox" id="set-rear-toggle" ${input.rearViewToggleMode ? 'checked' : ''}/> Rear-View Toggle Mode (off = Hold)
          </label>
        </div>
      </div>

      <div>
        <h3 style="margin:0 0 8px;">Audio Channels</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;">
          <label>Master (<span id="aud-master-val">${Math.round(s.master * 100)}</span>%)<input type="range" id="aud-master" min="0" max="1" step="0.05" value="${s.master}" style="width:100%"/></label>
          <label>Engine (<span id="aud-engine-val">${Math.round(s.engine * 100)}</span>%)<input type="range" id="aud-engine" min="0" max="1" step="0.05" value="${s.engine}" style="width:100%"/></label>
          <label>Traps (<span id="aud-traps-val">${Math.round((s.traps ?? 0.82) * 100)}</span>%)<input type="range" id="aud-traps" min="0" max="1" step="0.05" value="${s.traps ?? 0.82}" style="width:100%"/></label>
          <label>Gadgets (<span id="aud-gadgets-val">${Math.round((s.gadgets ?? 0.78) * 100)}</span>%)<input type="range" id="aud-gadgets" min="0" max="1" step="0.05" value="${s.gadgets ?? 0.78}" style="width:100%"/></label>
          <label>Weather (<span id="aud-weather-val">${Math.round((s.weather ?? 0.65) * 100)}</span>%)<input type="range" id="aud-weather" min="0" max="1" step="0.05" value="${s.weather ?? 0.65}" style="width:100%"/></label>
          <label>Music (<span id="aud-music-val">${Math.round(s.music * 100)}</span>%)<input type="range" id="aud-music" min="0" max="1" step="0.05" value="${s.music}" style="width:100%"/></label>
          <label>Ambience (<span id="aud-env-val">${Math.round((s.environment ?? 0.68) * 100)}</span>%)<input type="range" id="aud-env" min="0" max="1" step="0.05" value="${s.environment ?? 0.68}" style="width:100%"/></label>
          <label>UI & SFX (<span id="aud-sfx-val">${Math.round(s.sfx * 100)}</span>%)<input type="range" id="aud-sfx" min="0" max="1" step="0.05" value="${s.sfx}" style="width:100%"/></label>
        </div>
      </div>

      <div>
        <h3 style="margin:0 0 8px;">Key Bindings (Click to Rebind)</h3>
        <div id="bind-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;"></div>
        <button class="btn btn-dark btn-sm" id="bind-reset" style="margin-top:8px;">Reset Default Keys</button>
      </div>
    </div>
  `,
    (card, close) => {
      card.querySelector('#m-close')!.addEventListener('click', close);
      card.querySelector('#set-lang')?.addEventListener('change', (e) => {
        setLocale((e.target as HTMLSelectElement).value as AppLocale);
        close();
      });
      card.querySelector('#set-qual')!.addEventListener('change', (e) => {
        engine.applyQuality((e.target as HTMLSelectElement).value as GraphicsQuality);
      });
      card.querySelector('#set-fov')!.addEventListener('input', (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        engine.camCtrl.setBaseFov(v);
        const lbl = card.querySelector('#set-fov-val');
        if (lbl) lbl.textContent = String(v);
      });
      card.querySelector('#set-camdist')!.addEventListener('input', (e) => {
        const target = Number((e.target as HTMLInputElement).value);
        const diff = target - engine.camCtrl.getZoomScale();
        engine.camCtrl.adjustRaceZoom(diff / 0.0009);
        const lbl = card.querySelector('#set-zoom-val');
        if (lbl) lbl.textContent = target.toFixed(2);
      });
      card.querySelector('#set-redmotion')!.addEventListener('change', (e) => {
        const checked = (e.target as HTMLInputElement).checked;
        engine.camCtrl.reducedMotion = checked;
        engine.applyGraphicsPrefs({ reducedMotion: checked });
      });
      const syncGraphics = () => {
        engine.applyGraphicsPrefs({
          weatherParticles: (card.querySelector('#set-wx-pt') as HTMLInputElement).checked,
          dynamicLighting: (card.querySelector('#set-dyn-lt') as HTMLInputElement).checked,
          shadows: (card.querySelector('#set-shd') as HTMLInputElement).checked,
          explosionEffects: (card.querySelector('#set-exp-fx') as HTMLInputElement).checked,
        });
      };
      ['#set-wx-pt', '#set-dyn-lt', '#set-shd', '#set-exp-fx'].forEach((id) =>
        card.querySelector(id)?.addEventListener('change', syncGraphics)
      );
      card.querySelector('#set-rear-toggle')?.addEventListener('change', (e) => {
        input.rearViewToggleMode = (e.target as HTMLInputElement).checked;
        input.rearViewToggled = false;
      });
      const updateFallPrefs = () => {
        const cf = (card.querySelector('#set-cinefall') as HTMLInputElement).checked;
        const cs = (card.querySelector('#set-cineslow') as HTMLInputElement).checked;
        engine.camCtrl.setCinematicFallPrefs(cf, cs);
      };
      card.querySelector('#set-cinefall')!.addEventListener('change', updateFallPrefs);
      card.querySelector('#set-cineslow')!.addEventListener('change', updateFallPrefs);
      card.querySelector('#set-shake')!.addEventListener('input', (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        engine.camCtrl.shakeIntensity = v;
        const lbl = card.querySelector('#set-shake-val');
        if (lbl) lbl.textContent = String(Math.round(v * 100));
      });
      card.querySelector('#set-opp-flags')?.addEventListener('change', (e) => {
        localStorage.setItem(
          'minirun_show_opponent_flags',
          (e.target as HTMLInputElement).checked ? 'true' : 'false'
        );
      });
      card.querySelector('#set-nt-visible')?.addEventListener('change', (e) => {
        engine.nameplates.updateSettings({ visible: (e.target as HTMLInputElement).checked });
      });
      card.querySelector('#set-nt-own')?.addEventListener('change', (e) => {
        engine.nameplates.updateSettings({ showOwn: (e.target as HTMLInputElement).checked });
      });
      card.querySelector('#set-nt-size')?.addEventListener('change', (e) => {
        engine.nameplates.updateSettings({ size: (e.target as HTMLSelectElement).value as 'small' | 'medium' | 'large' });
      });
      card.querySelector('#set-nt-dist')?.addEventListener('input', (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        engine.nameplates.updateSettings({ maxDistance: v });
        const lbl = card.querySelector('#set-nt-dist-val');
        if (lbl) lbl.textContent = String(v);
      });

      const syncAudio = () => {
        const master = Number((card.querySelector('#aud-master') as HTMLInputElement).value);
        const music = Number((card.querySelector('#aud-music') as HTMLInputElement).value);
        const sfx = Number((card.querySelector('#aud-sfx') as HTMLInputElement).value);
        const traps = Number((card.querySelector('#aud-traps') as HTMLInputElement).value);
        const gadgets = Number((card.querySelector('#aud-gadgets') as HTMLInputElement).value);
        const weather = Number((card.querySelector('#aud-weather') as HTMLInputElement).value);
        const engineVol = Number((card.querySelector('#aud-engine') as HTMLInputElement).value);
        const environment = Number((card.querySelector('#aud-env') as HTMLInputElement).value);
        (card.querySelector('#aud-master-val') as HTMLElement).textContent = String(Math.round(master * 100));
        (card.querySelector('#aud-engine-val') as HTMLElement).textContent = String(Math.round(engineVol * 100));
        (card.querySelector('#aud-traps-val') as HTMLElement).textContent = String(Math.round(traps * 100));
        (card.querySelector('#aud-gadgets-val') as HTMLElement).textContent = String(Math.round(gadgets * 100));
        (card.querySelector('#aud-weather-val') as HTMLElement).textContent = String(Math.round(weather * 100));
        (card.querySelector('#aud-env-val') as HTMLElement).textContent = String(Math.round(environment * 100));
        (card.querySelector('#aud-sfx-val') as HTMLElement).textContent = String(Math.round(sfx * 100));
        (card.querySelector('#aud-music-val') as HTMLElement).textContent = String(Math.round(music * 100));
        audio.saveSettings({
          master,
          music,
          sfx,
          traps,
          gadgets,
          weather,
          engine: engineVol,
          environment,
          ui: sfx,
        });
      };
      ['#aud-master', '#aud-music', '#aud-sfx', '#aud-traps', '#aud-gadgets', '#aud-weather', '#aud-engine', '#aud-env'].forEach((id) =>
        card.querySelector(id)!.addEventListener('input', syncAudio)
      );

      const bindGrid = card.querySelector('#bind-grid')!;
      const renderBinds = () => {
        bindGrid.innerHTML = (Object.keys(input.bindings) as Array<keyof KeyBindings>)
          .map(
            (k) => `
          <div class="player-row" style="padding:6px 10px;">
            <span style="text-transform:capitalize;">${k}</span>
            <button class="btn btn-cyan btn-sm bind-btn" data-key="${k}">${input.bindings[k]}</button>
          </div>
        `
          )
          .join('');
        bindGrid.querySelectorAll('.bind-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const action = (btn as HTMLElement).dataset.key as keyof KeyBindings;
            btn.textContent = 'Press key...';
            const onKey = (ev: KeyboardEvent) => {
              ev.preventDefault();
              window.removeEventListener('keydown', onKey);
              input.saveBindings({ ...input.bindings, [action]: ev.code });
              renderBinds();
            };
            window.addEventListener('keydown', onKey);
          });
        });
      };
      renderBinds();

      card.querySelector('#bind-reset')!.addEventListener('click', () => {
        input.saveBindings({ ...DEFAULT_BINDINGS });
        renderBinds();
      });
    }
  );
}

export function openProfileAndLeaderboardModal(net: NetworkClient, playerId: string, playerName: string): void {
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">Profile, Challenges & Leaderboard</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div id="pl-body">Loading stats from server...</div>
  `,
    async (card, close) => {
      card.querySelector('#m-close')!.addEventListener('click', close);
      card.querySelector('#set-lang')?.addEventListener('change', (e) => {
        setLocale((e.target as HTMLSelectElement).value as AppLocale);
        close();
      });
      const body = card.querySelector('#pl-body')!;
      try {
        const [profRes, lbRes] = await Promise.all([
          fetch(`${net.apiBase}/api/profile/${encodeURIComponent(playerId)}?name=${encodeURIComponent(playerName)}`, { credentials: 'include' }),
          fetch(`${net.apiBase}/api/leaderboard`, { credentials: 'include' }),
        ]);
        const profile = await profRes.json();
        const lb = await lbRes.json();
        body.innerHTML = `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
            <div>
              <div class="player-row" style="margin-bottom:10px;">
                <div>
                  <strong style="font-size:18px;">${profile.name}</strong>
                  <div style="font-size:12px;color:var(--accent-cyan);">${profile.activeTitle} • Level ${profile.level}</div>
                </div>
                <div style="text-align:right;">
                  <div>🪙 <b>${profile.coins}</b></div>
                  <div style="font-size:12px;color:var(--text-muted);">${profile.xp} XP</div>
                </div>
              </div>
              <h4 style="margin:8px 0;">Daily Challenges</h4>
              ${(profile.dailyChallenges || [])
                .map(
                  (c: { title: string; description: string; progress: number; target: number; completed: boolean; rewardCoins: number }) => `
                <div class="player-row" style="margin-bottom:6px;">
                  <div>
                    <strong>${c.title}</strong> ${c.completed ? '✅' : ''}
                    <div style="font-size:12px;color:var(--text-muted);">${c.description}</div>
                  </div>
                  <span>${c.progress}/${c.target} (+${c.rewardCoins}🪙)</span>
                </div>
              `
                )
                .join('')}
            </div>
            <div>
              <h4 style="margin:0 0 8px;">Global Top Racers</h4>
              ${(lb || [])
                .slice(0, 10)
                .map(
                  (r: { name: string; level: number; racesWon: number; xp: number }, idx: number) => `
                <div class="player-row" style="margin-bottom:5px;">
                  <span>#${idx + 1} <b>${r.name}</b> (Lv.${r.level})</span>
                  <span>${r.racesWon}W • ${r.xp} XP</span>
                </div>
              `
                )
                .join('') || '<div style="color:var(--text-muted);">No matches recorded yet.</div>'}
            </div>
          </div>
        `;
      } catch {
        body.innerHTML = `<div style="color:var(--text-muted);">Connect to the MiniRun server to view online profile & leaderboard.</div>`;
      }
    }
  );
}

export function openHowToPlayModal(): void {
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-cyan);">How to Play MiniRun</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div style="display:grid;gap:10px;font-size:14px;line-height:1.5;">
      <p><b>1. PARTY DRAFT:</b> Race or take turns claiming cards from a shared 3×3 pool: 4 Traps (Red), 4 Helpful Gadgets (Blue-Green), and 1 Universal Eraser (Purple) in the center!</p>
      <p><b>2. BUILD:</b> Place traps, helpful ramps/boosters, or use the Eraser to remove ANY obstacle! Right-drag to orbit, <b>Q/E</b> to rotate, Wheel to zoom. Green = valid!</p>
      <p><b>3. DRIVE & SURVIVE:</b> <b>WASD / Arrows</b> to drive, <b>Space</b> to Jump, <b>Left Ctrl</b> to Drift, <b>Left Shift</b> for Nitro, <b>R</b> to Reset, <b>C</b> for Camera, <b>Wheel</b> to adjust follow distance! Watch your Respawns — run out and you spectate until next round!</p>
      <p><b>4. SANDBOX PRACTICE:</b> Jump into Solo Sandbox anytime for unlimited traps, gadgets, and instant Build ↔ Drive switching across all 9 floating arenas.</p>
    </div>
  `,
    (card, close) => card.querySelector('#m-close')!.addEventListener('click', close)
  );
}
