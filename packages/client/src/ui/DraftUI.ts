import { DraftState, GadgetId, PlayerInfo, TrapId } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';

export function renderDraftUI(
  container: HTMLElement,
  draft: DraftState,
  players: PlayerInfo[],
  localPlayerId: string | null,
  audio: AudioManager,
  cb: {
    onClaimCard: (index: number) => void;
    onPreviewTrap: (id: TrapId) => void;
    onPreviewGadget: (id: GadgetId) => void;
  }
): void {
  const isEligible = Boolean(localPlayerId && draft.eligiblePlayerIds.includes(localPlayerId));
  const alreadyClaimed = Boolean(localPlayerId && draft.claimedThisWave.includes(localPlayerId));
  const isMyTurn =
    draft.method === 'competitive'
      ? isEligible && !alreadyClaimed
      : draft.currentTurnPlayerId === localPlayerId;

  const turnPlayer = players.find((p) => p.id === draft.currentTurnPlayerId);
  const statusBanner = alreadyClaimed
    ? '✓ Pick locked in! Waiting for other racers...'
    : !isEligible
    ? `⏳ Pool #${draft.poolNumber} full — waiting for next wave/pool!`
    : draft.method === 'turn_based'
    ? isMyTurn
      ? '🎯 YOUR TURN! Pick any unclaimed card below!'
      : `⏳ ${turnPlayer?.name ?? 'Another racer'} is picking...`
    : '⚡ COMPETITIVE PICK! Race to claim a Trap, Gadget, or Eraser!';

  const myHand = localPlayerId ? draft.playerInventories[localPlayerId] ?? [] : [];

  container.innerHTML = `
    <div class="draft-overlay">
      <div class="cartoon-panel draft-panel interactive">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
          <div>
            <div style="font-size:12px;font-weight:900;color:var(--accent-cyan);">
              ROUND ${draft.round} • POOL #${draft.poolNumber} • WAVE #${draft.waveNumber} (${draft.method === 'turn_based' ? 'TURN-BASED' : 'FAST PICK'})
            </div>
            <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">
              SHARED PARTY DRAFT (9 CARDS)
            </h2>
          </div>
          <div class="hud-pill" id="draft-timer" style="font-size:20px;border-color:var(--accent-yellow);">
            ⏱ ${Math.ceil(draft.waveTimeLeftSec)}s
          </div>
        </div>

        <div class="draft-status-banner ${isMyTurn ? 'ready' : ''}">
          ${statusBanner}
        </div>

        <div class="draft-grid-3x3">
          ${draft.cards
            .map((card) => {
              const claimed = card.claimedById !== null;
              const isMine = card.claimedById === localPlayerId;
              const canClick = !claimed && isMyTurn;
              const kindClass =
                card.kind === 'eraser'
                  ? 'card-eraser'
                  : card.kind === 'gadget'
                  ? 'card-gadget'
                  : 'card-trap';
              const icon =
                card.kind === 'eraser' ? '🧹' : card.kind === 'gadget' ? '🛠️' : '💣';

              return `
                <div class="draft-card ${kindClass} ${claimed ? 'claimed' : ''} ${canClick ? 'clickable' : ''} ${isMine ? 'mine' : ''}" data-card-idx="${card.index}">
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:900;">
                    <span>${icon} ${card.categoryLabel}</span>
                    ${
                      card.kind !== 'eraser'
                        ? `<button class="btn btn-dark btn-xs draft-preview-btn" data-kind="${card.kind}" data-item="${card.itemId}" title="3D Preview">👁</button>`
                        : '<span>UNIVERSAL</span>'
                    }
                  </div>
                  <div style="font-family:var(--font-display);font-size:17px;line-height:1.15;margin:4px 0;">
                    ${card.name}
                  </div>
                  <div style="font-size:11.5px;color:#cbd5e1;flex:1;">
                    ${card.description}
                  </div>
                  <div style="margin-top:6px;">
                    ${
                      claimed
                        ? `<div class="claim-pill" style="border-color:${card.claimedByColor ?? '#fff'};">
                             <span style="width:10px;height:10px;border-radius:50%;background:${card.claimedByColor ?? '#fff'};display:inline-block;"></span>
                             <b>${card.claimedByName}</b>
                           </div>`
                        : `<div style="font-size:11px;font-weight:900;color:${canClick ? '#fef08a' : '#94a3b8'};">
                             ${canClick ? 'CLICK TO CLAIM!' : 'UNCLAIMED'}
                           </div>`
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:12px;font-size:13px;">
          <div>
            <b>Your Drafted Hand (${myHand.length}):</b>
            ${
              myHand.length === 0
                ? '<span style="color:var(--text-muted);">Pick a card above!</span>'
                : myHand.map((h) => `<span class="badge-chip" style="margin-left:4px;">${h.itemId.replace(/_/g, ' ')}</span>`).join('')
            }
          </div>
          <div style="color:var(--text-muted);font-size:12px;">
            4 Traps (Red) • 4 Helpful Gadgets (Blue-Green) • 1 Center Eraser (Purple)
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('.draft-preview-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.playClick();
      const el = btn as HTMLElement;
      if (el.dataset.kind === 'trap') {
        cb.onPreviewTrap(el.dataset.item as TrapId);
      } else if (el.dataset.kind === 'gadget') {
        cb.onPreviewGadget(el.dataset.item as GadgetId);
      }
    });
  });

  container.querySelectorAll('.draft-card.clickable').forEach((cardEl) => {
    cardEl.addEventListener('click', () => {
      audio.playDraftClaim();
      const idx = Number((cardEl as HTMLElement).dataset.cardIdx);
      cb.onClaimCard(idx);
    });
  });
}
