import { BUILTIN_MAP_LIST, DEV_MAPS, VEHICLE_CATALOG, VehicleCustomization } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';

export interface MainMenuCallbacks {
  onNameChange: (name: string) => void;
  onQuickMatch: () => void;
  onCreateRoom: () => void;
  onRoomBrowser: () => void;
  onJoinCode: (code: string) => void;
  onPractice: (mapId: string) => void;
  onGarage: () => void;
  onMapEditor: () => void;
  onProfile: () => void;
  onSettings: () => void;
  onHowToPlay: () => void;
}

export function renderMainMenu(
  container: HTMLElement,
  state: {
    playerName: string;
    customization: VehicleCustomization;
    connected: boolean;
  },
  audio: AudioManager,
  cb: MainMenuCallbacks
): void {
  const model = VEHICLE_CATALOG[state.customization.modelId];
  const practiceMaps = window.location.search.includes('debug=1')
    ? [...BUILTIN_MAP_LIST, ...Object.values(DEV_MAPS)]
    : BUILTIN_MAP_LIST;

  container.innerHTML = `
    <div class="menu-layout">
      <div class="menu-left">
        <div>
          <h1 class="logo-title">ROUZRUN</h1>
          <span class="logo-sub">BUILD • DRIVE • SABOTAGE • WIN</span>
        </div>

        <div class="cartoon-panel menu-stack">
          <label style="font-size:13px;font-weight:800;color:var(--accent-cyan);">
            RACER NAME
            <input class="field-input" id="mm-name" value="${state.playerName}" maxlength="18" style="margin-top:4px;" />
          </label>

          <button class="btn btn-primary" id="mm-quick" style="font-size:20px;padding:13px;">⚡ Quick Match</button>

          <div class="menu-grid-2">
            <button class="btn btn-green" id="mm-create">🏠 Create Room</button>
            <button class="btn btn-cyan" id="mm-browse">🌐 Room Browser</button>
          </div>

          <div style="display:flex;gap:8px;">
            <input class="field-input" id="mm-code" placeholder="Invite Code..." style="text-transform:uppercase;" maxlength="8"/>
            <button class="btn btn-pink" id="mm-join">Join</button>
          </div>

          <div style="border-top:2px solid #334155;padding-top:10px;display:grid;gap:8px;">
            <div style="display:flex;gap:8px;">
              <select class="field-select" id="mm-practice-map">
                ${practiceMaps.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}
              </select>
              <button class="btn btn-dark" id="mm-practice" style="white-space:nowrap;">🏎️ Solo Practice</button>
            </div>
            <div class="menu-grid-2">
              <button class="btn btn-cyan" id="mm-garage">🎨 Garage</button>
              <button class="btn btn-dark" id="mm-editor">🗺️ Map Editor</button>
            </div>
          </div>
        </div>
      </div>

      <div class="menu-right">
        <div class="profile-pill">
          <div>
            <div style="font-weight:900;font-size:16px;">${model?.name ?? 'Turbo Rocket'} #${state.customization.racingNumber}</div>
            <div style="font-size:12px;color:${state.connected ? '#4ade80' : '#fca5a5'};">
              ${state.connected ? '● Online Server Connected' : '○ Offline / Connecting...'}
            </div>
          </div>
          <button class="btn btn-primary btn-sm" id="mm-profile">🏆 Stats & Challenges</button>
        </div>

        <div style="display:flex;gap:10px;">
          <button class="btn btn-dark" id="mm-howto">❓ How to Play</button>
          <button class="btn btn-dark" id="mm-settings">⚙️ Settings</button>
        </div>
      </div>
    </div>
  `;

  const click = (id: string, fn: () => void) => {
    container.querySelector(id)?.addEventListener('click', () => {
      audio.playClick();
      fn();
    });
  };

  container.querySelector('#mm-name')?.addEventListener('input', (e) => {
    cb.onNameChange((e.target as HTMLInputElement).value);
  });

  click('#mm-quick', cb.onQuickMatch);
  click('#mm-create', cb.onCreateRoom);
  click('#mm-browse', cb.onRoomBrowser);
  click('#mm-join', () => {
    const code = (container.querySelector('#mm-code') as HTMLInputElement).value.trim();
    cb.onJoinCode(code);
  });
  click('#mm-practice', () => {
    const mapId = (container.querySelector('#mm-practice-map') as HTMLSelectElement).value;
    cb.onPractice(mapId);
  });
  click('#mm-garage', cb.onGarage);
  click('#mm-editor', cb.onMapEditor);
  click('#mm-profile', cb.onProfile);
  click('#mm-settings', cb.onSettings);
  click('#mm-howto', cb.onHowToPlay);
}
