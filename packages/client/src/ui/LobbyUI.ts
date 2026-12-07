import { BUILTIN_MAP_LIST, RoomFullState, RoomSettings } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { showToast } from './Toast.js';

export function renderLobbyUI(
  container: HTMLElement,
  room: RoomFullState,
  net: NetworkClient,
  audio: AudioManager,
  onLeave: () => void
): void {
  const me = room.players.find((p) => p.id === net.playerId);
  const isHost = room.hostId === net.playerId;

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

        <div style="display:flex;flex-direction:column;gap:6px;">
          ${room.players
            .map(
              (p) => `
            <div class="player-row">
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="width:12px;height:12px;border-radius:50%;background:${p.avatarColor};display:inline-block;"></span>
                <div>
                  <b>${p.name}</b> ${p.isHost ? '👑' : ''} ${p.isSpectator ? '👁️' : ''}
                  <div style="font-size:11px;color:var(--text-muted);">${p.pingMs}ms • ${p.ready ? '✅ Ready' : 'Waiting'}</div>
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
        <div class="hud-pill" style="font-size:14px;">
          Map: <b>${room.track.name}</b> • Mode: <b>${room.settings.gameMode}</b> • ${room.settings.rounds} Rounds
        </div>
      </div>

      <div class="cartoon-panel lobby-col">
        <h4 style="margin:0;color:var(--accent-cyan);">Room Settings & Map Vote</h4>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${BUILTIN_MAP_LIST.map(
            (m) => `
            <button class="btn btn-sm ${me?.mapVote === m.id ? 'btn-primary' : 'btn-dark'} lob-vote" data-map="${m.id}">
              ${m.name}
            </button>
          `
          ).join('')}
        </div>

        ${
          isHost
            ? `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12px;">
            <label>Mode
              <select class="field-select" id="lob-mode" style="padding:6px;">
                <option value="trap_race" ${room.settings.gameMode === 'trap_race' ? 'selected' : ''}>Trap Race</option>
                <option value="classic_race" ${room.settings.gameMode === 'classic_race' ? 'selected' : ''}>Classic Race</option>
                <option value="extreme_deathrun" ${room.settings.gameMode === 'extreme_deathrun' ? 'selected' : ''}>Extreme Deathrun</option>
                <option value="time_trial" ${room.settings.gameMode === 'time_trial' ? 'selected' : ''}>Time Trial</option>
              </select>
            </label>
            <label>Rounds
              <input class="field-input" id="lob-rounds" type="number" min="1" max="12" value="${room.settings.rounds}" style="padding:6px;"/>
            </label>
            <label>Credits/Rnd
              <input class="field-input" id="lob-budget" type="number" min="20" max="500" value="${room.settings.trapBudget}" style="padding:6px;"/>
            </label>
            <label>AI Bots
              <input class="field-input" id="lob-bots" type="number" min="0" max="6" value="${room.settings.aiOpponents}" style="padding:6px;"/>
            </label>
          </div>
          <div style="display:flex;gap:12px;font-size:12px;">
            <label><input type="checkbox" id="lob-pu" ${room.settings.powerUpsEnabled ? 'checked' : ''}/> Power-Ups</label>
            <label><input type="checkbox" id="lob-persist" ${room.settings.trapPersistence ? 'checked' : ''}/> Keep Traps</label>
          </div>
        `
            : ''
        }

        <h4 style="margin:4px 0 0;color:var(--accent-yellow);">Party Chat</h4>
        <div class="chat-box" id="lob-chat">
          ${room.chat
            .map(
              (m) => `<div><b style="color:${m.avatarColor};">${m.playerName}:</b> ${m.text}</div>`
            )
            .join('')}
        </div>
        <div style="display:flex;gap:6px;">
          <input class="field-input" id="lob-chat-in" placeholder="Say hi..." maxlength="140" style="padding:7px 10px;"/>
          <button class="btn btn-cyan btn-sm" id="lob-chat-send">Send</button>
        </div>
        <div style="display:flex;gap:6px;justify-content:center;">
          ${['👋', '🔥', '😂', '😈', '🏎️', '🏆']
            .map((em) => `<button class="btn btn-dark btn-sm lob-emoji" data-em="${em}">${em}</button>`)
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

  container.querySelectorAll('.lob-vote').forEach((btn) => {
    btn.addEventListener('click', () => {
      audio.playClick();
      net.socket.emit('room:voteMap', (btn as HTMLElement).dataset.map!);
    });
  });

  container.querySelectorAll('.lob-kick').forEach((btn) => {
    btn.addEventListener('click', () => {
      net.socket.emit('room:kickPlayer', (btn as HTMLElement).dataset.id!);
    });
  });

  container.querySelectorAll('.lob-mute').forEach((btn) => {
    btn.addEventListener('click', () => {
      net.socket.emit('room:mutePlayer', (btn as HTMLElement).dataset.id!);
    });
  });

  if (isHost) {
    const pushSetting = (patch: Partial<RoomSettings>) =>
      net.socket.emit('room:updateSettings', patch);
    container.querySelector('#lob-mode')?.addEventListener('change', (e) => {
      pushSetting({ gameMode: (e.target as HTMLSelectElement).value as RoomSettings['gameMode'] });
    });
    container.querySelector('#lob-rounds')?.addEventListener('change', (e) => {
      pushSetting({ rounds: Number((e.target as HTMLInputElement).value) || 5 });
    });
    container.querySelector('#lob-budget')?.addEventListener('change', (e) => {
      pushSetting({ trapBudget: Number((e.target as HTMLInputElement).value) || 100 });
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
