import {
  ALL_WEATHER_KINDS,
  BUILTIN_MAP_LIST,
  RESPAWN_PRESETS,
  RoomFullState,
  RoomSettings,
  SPEED_PRESETS,
  WEATHER_CONFIGS,
  getMapById,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { renderMapThumbnailDataUrl } from './MapThumbnailRenderer.js';
import { getAllPresetsWithBuiltins } from './RoomPresetsManager.js';
import { showToast } from './Toast.js';

export function renderLobbyUI(
  container: HTMLElement,
  room: RoomFullState,
  net: NetworkClient,
  audio: AudioManager,
  onLeave: () => void,
  onOpenMapSelector?: (currentMapId: string, onSelect: (mapId: string) => void) => void,
  onInspectPlayer?: (playerId: string | null) => void,
  inspectedPlayerId?: string | null,
  onOpenRecords?: (mapId: string) => void
): void {
  const me = room.players.find((p) => p.id === net.playerId);
  const isHost = room.hostId === net.playerId;
  const curTrack = getMapById(room.track.id);
  const thumbUrl = renderMapThumbnailDataUrl(curTrack, 240, 120);
  const presets = getAllPresetsWithBuiltins();

  container.innerHTML = `
    <div class="lobby-overlay">
      <div class="cartoon-panel lobby-col">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">${room.name}</h3>
          <button class="btn btn-red btn-sm" id="lob-leave">Leave</button>
        </div>

        <div style="font-size:13px;color:var(--accent-cyan);font-weight:800;">
          Players (${room.players.length}/${room.settings.maxPlayers})
        </div>

        <div style="display:flex;flex-direction:column;gap:6px;overflow-y:auto;max-height:42vh;">
          ${room.players
            .map(
              (p) => `
            <div class="player-row lob-inspect" data-pid="${p.id}" style="cursor:pointer;${inspectedPlayerId === p.id ? 'border-color:var(--accent-cyan);box-shadow:0 0 12px rgba(56,189,248,0.45);' : ''}">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:12px;height:12px;border-radius:50%;background:${p.avatarColor};display:inline-block;"></span>
                <div>
                  <b>${p.name}</b> ${p.isHost ? '👑' : ''} ${p.isSpectator ? '👁️' : ''}
                  <div style="font-size:11px;color:var(--text-muted);">${p.pingMs}ms • ${p.ready ? '✅ Ready' : 'Waiting'} • 🔍 Click to inspect</div>
                </div>
              </div>
              ${
                isHost && p.id !== net.playerId && !p.isBot
                  ? `<div style="display:flex;gap:4px;">
                      <button class="btn btn-dark btn-sm lob-mute" data-id="${p.id}">🔇</button>
                      <button class="btn btn-red btn-sm lob-kick" data-id="${p.id}">✕</button>
                    </div>`
                  : ''
              }
            </div>
          `
            )
            .join('')}
        </div>

        <div style="display:flex;gap:6px;align-items:center;">
          <input class="field-input" id="lob-my-name" value="${me?.name ?? ''}" maxlength="18" placeholder="Plate / Name" style="padding:5px 8px;font-size:12px;"/>
          <button class="btn btn-cyan btn-xs" id="lob-save-name">Update Name</button>
        </div>

        <div style="margin-top:auto;display:grid;gap:8px;">
          <button class="btn ${me?.ready ? 'btn-dark' : 'btn-green'}" id="lob-ready">
            ${me?.ready ? 'Cancel Ready' : '✓ Ready Up!'}
          </button>
          ${
            isHost
              ? `<button class="btn btn-primary" id="lob-start" style="font-size:19px;">🏁 Start Match!</button>`
              : `<div style="text-align:center;font-size:13px;color:var(--text-muted);">Waiting for host to start...</div>`
          }
        </div>
      </div>

      <div class="lobby-center-top">
        <div class="invite-badge">
          <span>INVITE CODE: <b style="color:var(--accent-yellow);font-size:20px;">${room.code}</b></span>
          <button class="btn btn-cyan btn-sm" id="lob-copy-code">Copy Code</button>
          <button class="btn btn-primary btn-sm" id="lob-copy-link">Copy Link</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;">
          <span class="hud-pill" style="font-size:13px;">🗺 <b>${room.track.name}</b> (${(curTrack.sizeCategory ?? 'small').toUpperCase()} • ${curTrack.routeLengthMeters ?? 550}m)</span>
          <span class="hud-pill" style="font-size:13px;">🎮 <b>${room.settings.gameMode.replace(/_/g, ' ').toUpperCase()}</b></span>
          <span class="hud-pill" style="font-size:13px;">⚡ Max <b>${room.settings.maxSpeedKmh} km/h</b> • Turbo <b>+${room.settings.turboSpeedBonusKmh}</b> (${room.settings.turboDurationSec}s)</span>
          <span class="hud-pill" style="font-size:13px;">🌤 <b>${WEATHER_CONFIGS[room.activeWeather ?? room.settings.weather ?? 'sunny']?.label ?? 'Sunny'}</b></span>
          <span class="hud-pill" style="font-size:13px;">❤️ Respawns: <b>${room.settings.respawnsPerRound}</b>/rnd</span>
          ${inspectedPlayerId ? `<button class="btn btn-cyan btn-xs" id="lob-cam-reset">🎥 Reset 3D View</button>` : ''}
        </div>
        <div style="font-size:11px;color:#e2e8f0;background:rgba(15,23,42,0.55);padding:3px 10px;border-radius:999px;">
          🖱 Drag showroom to orbit • Scroll to zoom • Click any car to inspect
        </div>
      </div>

      <div class="cartoon-panel lobby-col">
        <div style="display:flex;align-items:center;gap:10px;background:rgba(15,23,42,0.55);padding:8px;border-radius:12px;">
          <img src="${thumbUrl}" alt="${room.track.name}" style="width:96px;height:54px;border-radius:8px;object-fit:cover;"/>
          <div style="flex:1;">
            <div style="font-weight:900;color:var(--accent-yellow);font-size:14px;">${room.track.name}</div>
            <div style="font-size:11px;color:var(--text-muted);">${curTrack.routeLengthMeters ?? 550}m • ${curTrack.difficulty}</div>
            ${
              isHost && onOpenMapSelector
                ? `<button class="btn btn-cyan btn-xs" id="lob-pick-map" style="margin-top:4px;">🗺 Change Map (9)</button>`
                : ''
            }
            ${
              onOpenRecords
                ? `<button class="btn btn-dark btn-xs" id="lob-rec-btn" style="margin-top:4px;">🏆 Records</button>`
                : ''
            }
          </div>
        </div>

        <h4 style="margin:6px 0 2px;color:var(--accent-cyan);">Map Vote</h4>
        <div style="display:flex;gap:4px;flex-wrap:wrap;max-height:74px;overflow-y:auto;">
          ${BUILTIN_MAP_LIST.map(
            (m) => `
            <button class="btn btn-xs ${me?.mapVote === m.id ? 'btn-primary' : 'btn-dark'} lob-vote" data-map="${m.id}">
              ${m.name}
            </button>
          `
          ).join('')}
        </div>

        ${
          isHost
            ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px;margin-top:4px;">
            <label>Preset Loader
              <select class="field-select" id="lob-preset-load" style="padding:5px;">
                <option value="">Load Saved Preset...</option>
                ${presets.map((pr) => `<option value="${pr.id}">${pr.name}</option>`).join('')}
              </select>
            </label>
            <label>Mode
              <select class="field-select" id="lob-mode" style="padding:5px;">
                <option value="party_draft" ${room.settings.gameMode === 'party_draft' ? 'selected' : ''}>Party Draft (3×3)</option>
                <option value="free_build" ${room.settings.gameMode === 'free_build' ? 'selected' : ''}>Free Build</option>
                <option value="trap_race" ${room.settings.gameMode === 'trap_race' ? 'selected' : ''}>Trap Race</option>
                <option value="classic_race" ${room.settings.gameMode === 'classic_race' ? 'selected' : ''}>Classic Race</option>
                <option value="extreme_deathrun" ${room.settings.gameMode === 'extreme_deathrun' ? 'selected' : ''}>Extreme Deathrun</option>
                <option value="time_trial" ${room.settings.gameMode === 'time_trial' ? 'selected' : ''}>Time Trial</option>
              </select>
            </label>
            <label>Max Speed (30-180 km/h)
              <select class="field-select" id="lob-maxspd" style="padding:5px;">
                ${[30, SPEED_PRESETS.slow, SPEED_PRESETS.normal, 100, SPEED_PRESETS.fast, SPEED_PRESETS.extreme, 180]
                  .concat(
                    [30, 50, 80, 100, 120, 160, 180].includes(room.settings.maxSpeedKmh)
                      ? []
                      : [room.settings.maxSpeedKmh]
                  )
                  .sort((a, b) => a - b)
                  .map(
                    (spd) => `<option value="${spd}" ${room.settings.maxSpeedKmh === spd ? 'selected' : ''}>${spd} km/h</option>`
                  )
                  .join('')}
              </select>
            </label>
            <label>Turbo Bonus (+${room.settings.turboSpeedBonusKmh} km/h)
              <input class="field-input" id="lob-turbobonus" type="range" min="0" max="100" step="5" value="${room.settings.turboSpeedBonusKmh}" style="padding:4px;"/>
            </label>
            <label>Turbo Duration (${room.settings.turboDurationSec}s)
              <input class="field-input" id="lob-turbodur" type="range" min="0" max="30" step="0.5" value="${room.settings.turboDurationSec}" style="padding:4px;"/>
            </label>
            <label>Respawns/Rnd
              <select class="field-select" id="lob-respawns" style="padding:5px;">
                ${[
                  { l: 'Hardcore (0)', v: RESPAWN_PRESETS.hardcore },
                  { l: 'Hard (1)', v: RESPAWN_PRESETS.hard },
                  { l: 'Normal (3)', v: RESPAWN_PRESETS.normal },
                  { l: 'Generous (5)', v: 5 },
                  { l: 'Casual (10)', v: RESPAWN_PRESETS.casual },
                ]
                  .concat(
                    [0, 1, 3, 5, 10].includes(room.settings.respawnsPerRound)
                      ? []
                      : [{ l: `Custom (${room.settings.respawnsPerRound})`, v: room.settings.respawnsPerRound }]
                  )
                  .map((o) => `<option value="${o.v}" ${room.settings.respawnsPerRound === o.v ? 'selected' : ''}>${o.l}</option>`)
                  .join('')}
              </select>
            </label>
            <label>Rounds
              <input class="field-input" id="lob-rounds" type="number" min="1" max="12" value="${room.settings.rounds}" style="padding:5px;"/>
            </label>
            <label>AI Bots
              <input class="field-input" id="lob-bots" type="number" min="0" max="6" value="${room.settings.aiOpponents}" style="padding:5px;"/>
            </label>
            <label>Weather
              <select class="field-select" id="lob-weather" style="padding:5px;">
                ${ALL_WEATHER_KINDS.map((wk) => `<option value="${wk}" ${(room.settings.weather ?? 'sunny') === wk ? 'selected' : ''}>${WEATHER_CONFIGS[wk].label}</option>`).join('')}
              </select>
            </label>
            <label>Weather Mode
              <select class="field-select" id="lob-wx-mode" style="padding:5px;">
                <option value="fixed" ${(room.settings.weatherMode ?? 'fixed') === 'fixed' ? 'selected' : ''}>Fixed</option>
                <option value="random" ${room.settings.weatherMode === 'random' ? 'selected' : ''}>Random Match</option>
                <option value="random_per_round" ${room.settings.weatherMode === 'random_per_round' ? 'selected' : ''}>Random / Round</option>
              </select>
            </label>
          </div>
          <div style="display:flex;gap:8px;font-size:11.5px;flex-wrap:wrap;">
            <label><input type="checkbox" id="lob-pu" ${room.settings.powerUpsEnabled ? 'checked' : ''}/> Power-up Pickups (${room.settings.powerUpsEnabled ? 'ON' : 'OFF'})</label>
            <label><input type="checkbox" id="lob-persist" ${room.settings.trapPersistence ? 'checked' : ''}/> Keep Traps</label>
            <label><input type="checkbox" id="lob-nitro" ${room.settings.nitroEnabled ? 'checked' : ''}/> Turbo</label>
            <label><input type="checkbox" id="lob-turborecharge" ${room.settings.turboRechargeEnabled ? 'checked' : ''}/> Recharge</label>
            <label><input type="checkbox" id="lob-wx-phys" ${(room.settings.weatherPhysicsEnabled ?? true) ? 'checked' : ''}/> Weather Grip</label>
            <label><input type="checkbox" id="lob-vcol" ${(room.settings.vehicleCollisions ?? true) ? 'checked' : ''}/> Car Bumps</label>
            <label><input type="checkbox" id="lob-tr-deadly" ${(room.settings.enableDeadlyTraps ?? true) ? 'checked' : ''}/> Deadly Traps</label>
            <label><input type="checkbox" id="lob-tr-disrupt" ${(room.settings.enableDisruptionTraps ?? true) ? 'checked' : ''}/> Disruption Traps</label>
          </div>
        `
            : ''
        }

        <h4 style="margin:4px 0 0;color:var(--accent-yellow);">Party Chat</h4>
        <div class="chat-box" id="lob-chat" style="min-height:85px;max-height:110px;">
          ${room.chat
            .map(
              (m) => `<div><b style="color:${m.avatarColor};">${m.playerName}:</b> ${m.text}</div>`
            )
            .join('')}
        </div>
        <div style="display:flex;gap:6px;">
          <input class="field-input" id="lob-chat-in" placeholder="Say hi..." maxlength="140" style="padding:6px 10px;"/>
          <button class="btn btn-cyan btn-sm" id="lob-chat-send">Send</button>
        </div>
        <div style="display:flex;gap:5px;justify-content:center;flex-wrap:wrap;">
          ${['👋', '🔥', '😂', '😈', '🏎️', '🏆']
            .map((em) => `<button class="btn btn-dark btn-xs lob-emoji" data-em="${em}">${em}</button>`)
            .join('')}
        </div>
      </div>
    </div>
  `;

  const chatBox = container.querySelector('#lob-chat');
  if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;

  container.querySelector('#lob-leave')!.addEventListener('click', () => {
    audio.playClick();
    onLeave();
  });

  container.querySelector('#lob-ready')!.addEventListener('click', () => {
    audio.playClick();
    net.socket.emit('room:ready', !me?.ready);
  });

  container.querySelector('#lob-start')?.addEventListener('click', () => {
    audio.playClick();
    net.socket.emit('room:startMatch', (res) => {
      if (res && !res.ok) showToast(res.error ?? 'Could not start match.', 'error');
    });
  });

  container.querySelector('#lob-copy-code')!.addEventListener('click', () => {
    navigator.clipboard?.writeText(room.code);
    showToast(`Copied invite code ${room.code}!`, 'success');
  });

  container.querySelector('#lob-copy-link')!.addEventListener('click', () => {
    const url = `${window.location.origin}${window.location.pathname}?join=${room.code}`;
    navigator.clipboard?.writeText(url);
    showToast('Copied invite link!', 'success');
  });

  container.querySelector('#lob-pick-map')?.addEventListener('click', () => {
    audio.playClick();
    onOpenMapSelector?.(room.track.id, (mapId) => {
      net.socket.emit('room:updateSettings', { mapId });
    });
  });

  container.querySelector('#lob-rec-btn')?.addEventListener('click', () => {
    audio.playClick();
    onOpenRecords?.(room.track.id);
  });

  container.querySelectorAll('.lob-vote').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.playClick();
      net.socket.emit('room:voteMap', (btn as HTMLElement).dataset.map!);
    });
  });

  container.querySelectorAll('.lob-mute').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      net.socket.emit('room:mutePlayer', (btn as HTMLElement).dataset.id!);
    });
  });

  container.querySelectorAll('.lob-kick').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      net.socket.emit('room:kickPlayer', (btn as HTMLElement).dataset.id!);
    });
  });

  container.querySelectorAll('.lob-inspect').forEach((row) => {
    row.addEventListener('click', () => {
      audio.playClick();
      const pid = (row as HTMLElement).dataset.pid!;
      onInspectPlayer?.(inspectedPlayerId === pid ? null : pid);
    });
  });

  container.querySelector('#lob-cam-reset')?.addEventListener('click', () => {
    audio.playClick();
    onInspectPlayer?.(null);
  });

  container.querySelector('#lob-save-name')?.addEventListener('click', () => {
    const val = (container.querySelector('#lob-my-name') as HTMLInputElement)?.value.trim();
    if (val) {
      audio.playClick();
      net.socket.emit('room:updateName', val);
      showToast(`Display name updated to "${val}"`, 'success');
    }
  });

  if (isHost) {
    const pushSetting = (patch: Partial<RoomSettings>) =>
      net.socket.emit('room:updateSettings', patch);

    container.querySelector('#lob-preset-load')?.addEventListener('change', (e) => {
      const id = (e.target as HTMLSelectElement).value;
      const found = presets.find((p) => p.id === id);
      if (found) {
        pushSetting(found.settings);
        showToast(`Applied preset "${found.name}"`, 'success');
      }
    });
    container.querySelector('#lob-mode')?.addEventListener('change', (e) => {
      pushSetting({ gameMode: (e.target as HTMLSelectElement).value as RoomSettings['gameMode'] });
    });
    container.querySelector('#lob-maxspd')?.addEventListener('change', (e) => {
      const spd = Number((e.target as HTMLSelectElement).value);
      pushSetting({
        maxSpeedKmh: spd,
        maxBoostedSpeedKmh: spd + (room.settings.turboSpeedBonusKmh ?? 20),
      });
    });
    container.querySelector('#lob-turbobonus')?.addEventListener('change', (e) => {
      const bonus = Number((e.target as HTMLInputElement).value);
      pushSetting({
        turboSpeedBonusKmh: bonus,
        maxBoostedSpeedKmh: room.settings.maxSpeedKmh + bonus,
      });
    });
    container.querySelector('#lob-turbodur')?.addEventListener('change', (e) => {
      pushSetting({ turboDurationSec: Number((e.target as HTMLInputElement).value) });
    });
    container.querySelector('#lob-turborecharge')?.addEventListener('change', (e) => {
      pushSetting({ turboRechargeEnabled: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-respawns')?.addEventListener('change', (e) => {
      pushSetting({ respawnsPerRound: Number((e.target as HTMLSelectElement).value) });
    });
    container.querySelector('#lob-rounds')?.addEventListener('change', (e) => {
      pushSetting({ rounds: Number((e.target as HTMLInputElement).value) || 5 });
    });
    container.querySelector('#lob-bots')?.addEventListener('change', (e) => {
      pushSetting({ aiOpponents: Number((e.target as HTMLInputElement).value) || 0 });
    });
    container.querySelector('#lob-pu')?.addEventListener('change', (e) => {
      pushSetting({ powerUpsEnabled: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-persist')?.addEventListener('change', (e) => {
      pushSetting({ trapPersistence: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-nitro')?.addEventListener('change', (e) => {
      pushSetting({ nitroEnabled: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-weather')?.addEventListener('change', (e) => {
      pushSetting({ weather: (e.target as HTMLSelectElement).value as RoomSettings['weather'] });
    });
    container.querySelector('#lob-wx-mode')?.addEventListener('change', (e) => {
      pushSetting({ weatherMode: (e.target as HTMLSelectElement).value as RoomSettings['weatherMode'] });
    });
    container.querySelector('#lob-wx-phys')?.addEventListener('change', (e) => {
      pushSetting({ weatherPhysicsEnabled: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-vcol')?.addEventListener('change', (e) => {
      pushSetting({ vehicleCollisions: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-tr-deadly')?.addEventListener('change', (e) => {
      pushSetting({ enableDeadlyTraps: (e.target as HTMLInputElement).checked });
    });
    container.querySelector('#lob-tr-disrupt')?.addEventListener('change', (e) => {
      pushSetting({ enableDisruptionTraps: (e.target as HTMLInputElement).checked });
    });
  }

  const sendChat = () => {
    const inputEl = container.querySelector('#lob-chat-in') as HTMLInputElement;
    if (!inputEl.value.trim()) return;
    net.socket.emit('chat:send', inputEl.value.trim());
    inputEl.value = '';
  };
  container.querySelector('#lob-chat-send')!.addEventListener('click', sendChat);
  container.querySelector('#lob-chat-in')!.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') sendChat();
  });

  container.querySelectorAll('.lob-emoji').forEach((btn) => {
    btn.addEventListener('click', () => {
      net.socket.emit('chat:emoji', (btn as HTMLElement).dataset.em!);
    });
  });
}
