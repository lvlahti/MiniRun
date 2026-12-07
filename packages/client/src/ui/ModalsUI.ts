import { BUILTIN_MAP_LIST, RoomSummary, createPresetSettings } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { GameEngine, GraphicsQuality } from '../engine/GameEngine.js';
import { DEFAULT_BINDINGS, InputManager, KeyBindings } from '../input/InputManager.js';
import { NetworkClient } from '../network/NetworkClient.js';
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
  onCreate: (opts: {
    roomName: string;
    password: string;
    isPublic: boolean;
    mapId: string;
    rounds: number;
    maxPlayers: number;
    preset: 'casual' | 'competitive' | 'chaos' | 'beginner' | 'hardcore';
    aiOpponents: number;
  }) => void;
}): void {
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">Create Party Room</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div style="display:grid;gap:12px;">
      <label>Room Name<input class="field-input" id="cr-name" value="${params.playerName}'s Sky Party" maxlength="30"/></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <label>Map
          <select class="field-select" id="cr-map">
            ${BUILTIN_MAP_LIST.map((m) => `<option value="${m.id}">${m.name} (${m.difficulty})</option>`).join('')}
          </select>
        </label>
        <label>Preset
          <select class="field-select" id="cr-preset">
            <option value="casual">Casual (Balanced)</option>
            <option value="competitive">Competitive (No PowerUps)</option>
            <option value="chaos">Maximum Chaos (175 Credits)</option>
            <option value="beginner">Beginner Friendly</option>
            <option value="hardcore">Hardcore (6 Rounds)</option>
          </select>
        </label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;">
        <label>Rounds<input class="field-input" id="cr-rounds" type="number" min="1" max="12" value="5"/></label>
        <label>Max Players<input class="field-input" id="cr-max" type="number" min="2" max="16" value="12"/></label>
        <label>AI Bots<input class="field-input" id="cr-bots" type="number" min="0" max="6" value="0"/></label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <label>Password (Optional)<input class="field-input" id="cr-pass" type="password" placeholder="Leave blank for open"/></label>
        <label>Visibility
          <select class="field-select" id="cr-vis">
            <option value="public">Public Room</option>
            <option value="private">Private (Code Only)</option>
          </select>
        </label>
      </div>
      <button class="btn btn-green" id="cr-submit">🚀 Launch Room</button>
    </div>
  `,
    (card, close) => {
      card.querySelector('#m-close')!.addEventListener('click', close);
      card.querySelector('#cr-submit')!.addEventListener('click', () => {
        const preset = (card.querySelector('#cr-preset') as HTMLSelectElement).value as
          | 'casual'
          | 'competitive'
          | 'chaos'
          | 'beginner'
          | 'hardcore';
        const presetDefaults = createPresetSettings(preset);
        params.onCreate({
          roomName: (card.querySelector('#cr-name') as HTMLInputElement).value.trim() || 'RouzRun Party',
          password: (card.querySelector('#cr-pass') as HTMLInputElement).value,
          isPublic: (card.querySelector('#cr-vis') as HTMLSelectElement).value === 'public',
          mapId: (card.querySelector('#cr-map') as HTMLSelectElement).value,
          rounds: Number((card.querySelector('#cr-rounds') as HTMLInputElement).value) || presetDefaults.rounds,
          maxPlayers: Number((card.querySelector('#cr-max') as HTMLInputElement).value) || 12,
          preset,
          aiOpponents: Number((card.querySelector('#cr-bots') as HTMLInputElement).value) || 0,
        });
        close();
      });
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
              <div style="font-size:12px;color:var(--text-muted);">${r.mapId} • ${r.phase} • Code: <b>${r.code}</b></div>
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
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">Game Settings</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div style="display:grid;gap:16px;">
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
          <label>Camera Distance (${engine.camCtrl.distanceMultiplier.toFixed(1)}x)
            <input type="range" id="set-camdist" min="0.7" max="1.5" step="0.1" value="${engine.camCtrl.distanceMultiplier}" style="width:100%"/>
          </label>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;">
          <input type="checkbox" id="set-redmotion" ${engine.camCtrl.reducedMotion ? 'checked' : ''}/> Reduced Camera Motion & Shake
        </label>
      </div>

      <div>
        <h3 style="margin:0 0 8px;">Audio Channels</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <label>Master (${Math.round(s.master * 100)}%)<input type="range" id="aud-master" min="0" max="1" step="0.05" value="${s.master}" style="width:100%"/></label>
          <label>Music (${Math.round(s.music * 100)}%)<input type="range" id="aud-music" min="0" max="1" step="0.05" value="${s.music}" style="width:100%"/></label>
          <label>SFX (${Math.round(s.sfx * 100)}%)<input type="range" id="aud-sfx" min="0" max="1" step="0.05" value="${s.sfx}" style="width:100%"/></label>
          <label>Engine (${Math.round(s.engine * 100)}%)<input type="range" id="aud-engine" min="0" max="1" step="0.05" value="${s.engine}" style="width:100%"/></label>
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
      card.querySelector('#set-qual')!.addEventListener('change', (e) => {
        engine.applyQuality((e.target as HTMLSelectElement).value as GraphicsQuality);
      });
      card.querySelector('#set-camdist')!.addEventListener('input', (e) => {
        engine.camCtrl.distanceMultiplier = Number((e.target as HTMLInputElement).value);
      });
      card.querySelector('#set-redmotion')!.addEventListener('change', (e) => {
        engine.camCtrl.reducedMotion = (e.target as HTMLInputElement).checked;
      });

      const syncAudio = () => {
        audio.saveSettings({
          master: Number((card.querySelector('#aud-master') as HTMLInputElement).value),
          music: Number((card.querySelector('#aud-music') as HTMLInputElement).value),
          sfx: Number((card.querySelector('#aud-sfx') as HTMLInputElement).value),
          engine: Number((card.querySelector('#aud-engine') as HTMLInputElement).value),
          ui: audio.settings.ui,
        });
      };
      ['#aud-master', '#aud-music', '#aud-sfx', '#aud-engine'].forEach((id) =>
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
      const body = card.querySelector('#pl-body')!;
      try {
        const [profRes, lbRes] = await Promise.all([
          fetch(`${net.apiBase}/api/profile/${encodeURIComponent(playerId)}?name=${encodeURIComponent(playerName)}`),
          fetch(`${net.apiBase}/api/leaderboard`),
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
        body.innerHTML = `<div style="color:var(--text-muted);">Connect to the RouzRun server to view online profile & leaderboard.</div>`;
      }
    }
  );
}

export function openHowToPlayModal(): void {
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-cyan);">How to Play RouzRun</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div style="display:grid;gap:10px;font-size:14px;line-height:1.5;">
      <p><b>1. BUILD:</b> Every round starts with 30 seconds to place hilarious traps using your 100 credits. Left-click to place, <b>Q/E</b> to rotate, Right-drag to orbit, Wheel to zoom. Green = fair & valid!</p>
      <p><b>2. DRIVE:</b> <b>WASD / Arrows</b> to drive, <b>Space</b> to Jump over floor traps, <b>Left Ctrl</b> to Drift (charges Nitro!), <b>Left Shift</b> for Nitro, <b>E</b> to fire Mystery Power-Ups, <b>R</b> to reset, <b>C</b> to switch camera, <b>H</b> for horn!</p>
      <p><b>3. SABOTAGE & FINISH:</b> Everyone drives through all traps — including their own! Catching opponents earns +10 pts, <b>ONLY if you also reach the finish line!</b></p>
      <p><b>4. FAIRNESS GUARANTEE:</b> Start, Finish, Checkpoints, and Ramps are protected, and the validator always keeps a navigable lane or timing window open.</p>
    </div>
  `,
    (card, close) => card.querySelector('#m-close')!.addEventListener('click', close)
  );
}
