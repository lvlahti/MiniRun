import {
  DraftCard,
  DraftState,
  GADGET_REGISTRY,
  GadgetId,
  PlayerInfo,
  TRAP_REGISTRY,
  TrapId,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { renderItemThumbnail } from '../graphics/ItemThumbnailRenderer.js';
import { t } from '../i18n/i18n.js';

interface TooltipPayload {
  title: string;
  badge: string;
  badgeColor: string;
  description: string;
  mechanics: string;
  trigger: string;
  placement: string;
}

function getCardTooltipData(card: DraftCard): TooltipPayload {
  if (card.kind === 'eraser') {
    return {
      title: t('draft.eraserName'),
      badge: t('draft.badgeEraser'),
      badgeColor: '#c084fc',
      description: t('draft.eraserDesc'),
      mechanics: 'Click any placed object during Build Phase to delete it and open the line.',
      trigger: 'Manual Click (1 Use)',
      placement: 'Any placed Trap or Gadget',
    };
  }
  if (card.kind === 'gadget') {
    const g = GADGET_REGISTRY[card.itemId as GadgetId];
    return {
      title: g?.name ?? card.name,
      badge: `${t('draft.badgeGadget')} • ${(g?.category ?? card.categoryLabel).toUpperCase()}`,
      badgeColor: '#14b8a6',
      description: g?.description ?? card.description,
      mechanics: g?.isDriveableSurface
        ? 'Solid driveable helper structure — extends road or bridges gaps.'
        : `Effect radius ${g?.effectRadius ?? 4}m • Helps maintain speed, grip, or air recovery.`,
      trigger: 'Passive / Contact Zone',
      placement: g?.allowOffTrackGap ? 'Gaps, off-track or road deck' : 'Road surface',
    };
  }
  const trapDef = TRAP_REGISTRY[card.itemId as TrapId];
  return {
    title: trapDef?.name ?? card.name,
    badge: `${t('draft.badgeTrap')} • ${(trapDef?.tier ?? card.categoryLabel).toUpperCase()}`,
    badgeColor: '#f43f5e',
    description: trapDef?.description ?? card.description,
    mechanics: `Danger ${'🔥'.repeat(trapDef?.dangerLevel ?? 2)} • Hazard radius ${trapDef?.dangerRadius ?? 3}m.`,
    trigger: trapDef?.supportsManualTrigger
      ? `Manual / Auto (${trapDef.manualCooldownSec ?? 4}s CD)`
      : `Automatic (${trapDef?.cycleSec ?? 3}s cycle)`,
    placement: trapDef?.isMovingObstacle ? 'Road corridor (moving clearance)' : 'Road surface',
  };
}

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
    ? t('draft.claimed')
    : !isEligible
    ? t('draft.waitingPool', { pool: draft.poolNumber })
    : draft.method === 'turn_based'
    ? isMyTurn
      ? t('draft.yourTurn')
      : t('draft.waiting', { name: turnPlayer?.name ?? '...' })
    : t('draft.fastPick');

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
              ${t('draft.title')}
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
              const thumbUrl = renderItemThumbnail(card.kind, card.itemId);

              return `
                <div class="draft-card visual-only ${kindClass} ${claimed ? 'claimed' : ''} ${canClick ? 'clickable' : ''} ${isMine ? 'mine' : ''}" data-card-idx="${card.index}" tabindex="0" aria-label="${card.name}">
                  <div class="draft-card-top-badge">
                    <span class="draft-kind-icon">${icon}</span>
                    ${
                      card.kind !== 'eraser'
                        ? `<button class="btn btn-dark btn-xs draft-preview-btn" data-kind="${card.kind}" data-item="${card.itemId}" title="3D Preview">👁</button>`
                        : `<span class="draft-eraser-tag">1×</span>`
                    }
                  </div>
                  <div class="draft-thumb-wrap">
                    <img class="draft-thumb" src="${thumbUrl}" alt="${card.name}" draggable="false"/>
                  </div>
                  <div class="draft-card-footer">
                    ${
                      claimed
                        ? `<div class="claim-pill" style="border-color:${card.claimedByColor ?? '#fff'};">
                             <span style="width:9px;height:9px;border-radius:50%;background:${card.claimedByColor ?? '#fff'};display:inline-block;"></span>
                             <b>${card.claimedByName}</b>
                           </div>`
                        : canClick
                        ? `<span class="draft-claim-dot">LOCK PICK</span>`
                        : `<span class="draft-wait-dot">•</span>`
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
                ? '<span style="color:var(--text-muted);">Hover to inspect & pick a card!</span>'
                : myHand.map((h) => `<span class="badge-chip" style="margin-left:4px;">${h.itemId.replace(/_/g, ' ')}</span>`).join('')
            }
          </div>
          <div style="color:var(--text-muted);font-size:12px;">
            🔴 4 Traps • 🟢 4 Helpful Gadgets • 🟣 1 Eraser
          </div>
        </div>
      </div>
      <div class="item-hover-tooltip" id="draft-tooltip" style="display:none;"></div>
    </div>
  `;

  const tooltipEl = container.querySelector('#draft-tooltip') as HTMLElement | null;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  const showTooltipForCard = (card: DraftCard, anchor: HTMLElement) => {
    if (!tooltipEl) return;
    const info = getCardTooltipData(card);
    tooltipEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
        <b style="font-family:var(--font-display);font-size:16px;color:#f8fafc;">${info.title}</b>
        <span style="font-size:10px;font-weight:900;padding:2px 7px;border-radius:999px;background:${info.badgeColor};color:#0f172a;">${info.badge}</span>
      </div>
      <div style="font-size:12px;color:#e2e8f0;margin-bottom:6px;">${info.description}</div>
      <div style="font-size:11px;color:#94a3b8;display:grid;gap:2px;border-top:1px solid rgba(148,163,184,0.22);padding-top:5px;">
        <div><b>Effect:</b> ${info.mechanics}</div>
        <div><b>Trigger:</b> ${info.trigger}</div>
        <div><b>Placement:</b> ${info.placement}</div>
      </div>
    `;
    tooltipEl.style.display = 'block';
    const rect = anchor.getBoundingClientRect();
    const tipW = 290;
    const left = Math.min(
      window.innerWidth - tipW - 12,
      Math.max(12, rect.left + rect.width * 0.5 - tipW * 0.5)
    );
    const showBelow = rect.top < 190;
    tooltipEl.style.left = `${Math.round(left)}px`;
    tooltipEl.style.top = showBelow ? `${Math.round(rect.bottom + 8)}px` : `${Math.round(rect.top - 8)}px`;
    tooltipEl.style.transform = showBelow ? 'translateY(0)' : 'translateY(-100%)';
  };

  const hideTooltip = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    if (tooltipEl) tooltipEl.style.display = 'none';
  };

  container.querySelectorAll('.draft-card').forEach((cardEl) => {
    const idx = Number((cardEl as HTMLElement).dataset.cardIdx);
    const cardData = draft.cards.find((c) => c.index === idx);
    if (!cardData) return;

    cardEl.addEventListener('pointerenter', () => showTooltipForCard(cardData, cardEl as HTMLElement));
    cardEl.addEventListener('focus', () => showTooltipForCard(cardData, cardEl as HTMLElement));
    cardEl.addEventListener('pointerleave', hideTooltip);
    cardEl.addEventListener('blur', hideTooltip);
    cardEl.addEventListener('touchstart', () => {
      longPressTimer = setTimeout(() => showTooltipForCard(cardData, cardEl as HTMLElement), 320);
    }, { passive: true });
    cardEl.addEventListener('touchend', hideTooltip, { passive: true });
  });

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
      hideTooltip();
      audio.playDraftClaim();
      const idx = Number((cardEl as HTMLElement).dataset.cardIdx);
      cb.onClaimCard(idx);
    });
  });
}
