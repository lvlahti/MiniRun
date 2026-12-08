import { BUILTIN_MAP_LIST, DEV_MAPS, VEHICLE_CATALOG, VehicleCustomization } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { getLocale, t } from '../i18n/i18n.js';
import { getCachedAuthState } from './AccountModal.js';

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
  onAccount: () => void;
  onToggleLang: () => void;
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
  const auth = getCachedAuthState();
  const lang = getLocale();

  container.innerHTML = `
    <div class="menu-layout">
      <div class="menu-left">
        <div>
          <h1 class="logo-title">${t('app.title')}</h1>
          <span class="logo-sub">${t('app.subtitle')}</span>
        </div>

        <div class="cartoon-panel menu-stack">
          <label style="font-size:13px;font-weight:800;color:var(--accent-cyan);">
            ${t('menu.racerName')}
            <input class="field-input" id="mm-name" value="${state.playerName}" maxlength="18" style="margin-top:4px;" />
          </label>

          <button class="btn btn-primary" id="mm-quick" style="font-size:20px;padding:13px;">${t('menu.quickMatch')}</button>

          <div class="menu-grid-2">
            <button class="btn btn-green" id="mm-create">${t('menu.createRoom')}</button>
            <button class="btn btn-cyan" id="mm-browse">${t('menu.roomBrowser')}</button>
          </div>

          <div style="display:flex;gap:8px;">
            <input class="field-input" id="mm-code" placeholder="${t('menu.invitePlaceholder')}" style="text-transform:uppercase;" maxlength="8"/>
            <button class="btn btn-pink" id="mm-join">${t('menu.join')}</button>
          </div>

          <div style="border-top:2px solid #334155;padding-top:10px;display:grid;gap:8px;">
            <div style="display:flex;gap:8px;">
              <select class="field-select" id="mm-practice-map">
                ${practiceMaps.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')}
              </select>
              <button class="btn btn-dark" id="mm-practice" style="white-space:nowrap;">${t('menu.soloPractice')}</button>
            </div>
            <div class="menu-grid-2">
              <button class="btn btn-cyan" id="mm-garage">${t('menu.garage')}</button>
              <button class="btn btn-dark" id="mm-editor">${t('menu.mapEditor')}</button>
            </div>
          </div>
        </div>
      </div>

      <div class="menu-right">
        <div class="profile-pill">
          <div>
            <div style="font-weight:900;font-size:16px;">${model?.name ?? 'Turbo Rocket'} #${state.customization.racingNumber}</div>
            <div style="font-size:12px;color:${auth.authenticated ? '#38bdf8' : '#94a3b8'};">
              ${auth.authenticated && auth.account ? t('menu.signedInAs', { name: auth.account.displayName }) : t('menu.guestMode')}
            </div>
            <div style="font-size:12px;color:${state.connected ? '#4ade80' : '#fca5a5'};">
              ${state.connected ? t('menu.onlineConnected') : t('menu.offline')}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
            <button class="btn btn-cyan btn-sm" id="mm-account">${t('menu.account')}</button>
            <button class="btn btn-primary btn-sm" id="mm-profile">${t('menu.stats')}</button>
          </div>
        </div>

        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn btn-dark" id="mm-lang">${lang === 'en' ? '🇮🇷 فارسی' : '🇬🇧 English'}</button>
          <button class="btn btn-dark" id="mm-howto">${t('menu.howToPlay')}</button>
          <button class="btn btn-dark" id="mm-settings">${t('menu.settings')}</button>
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
  click('#mm-account', cb.onAccount);
  click('#mm-lang', cb.onToggleLang);
  click('#mm-settings', cb.onSettings);
  click('#mm-howto', cb.onHowToPlay);
}
