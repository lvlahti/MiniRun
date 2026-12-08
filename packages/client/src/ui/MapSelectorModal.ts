import { BUILTIN_MAP_LIST, TrackDefinition } from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';
import { renderMapThumbnailDataUrl } from './MapThumbnailRenderer.js';

export class MapSelectorModal {
  private overlay: HTMLDivElement | null = null;

  constructor(private audio: AudioManager) {}

  open(
    selectedMapId: string,
    onSelect: (mapId: string) => void,
    onOpenRecords?: (mapId: string) => void
  ): void {
    this.close();

    const groups: Array<{
      key: 'small' | 'medium' | 'large';
      title: string;
      subtitle: string;
      maps: TrackDefinition[];
    }> = [
      {
        key: 'small',
        title: 'Small Maps (Fast Sprints)',
        subtitle: '~480–625m • Suspended Sky Courses',
        maps: BUILTIN_MAP_LIST.filter((m) => (m.sizeCategory ?? 'small') === 'small'),
      },
      {
        key: 'medium',
        title: 'Medium Maps (Extended Mayhem)',
        subtitle: '1.5–2× Length • Dynamic Bridges & Zones',
        maps: BUILTIN_MAP_LIST.filter((m) => m.sizeCategory === 'medium'),
      },
      {
        key: 'large',
        title: 'Large Maps (Grand Chaos)',
        subtitle: '2.5–3× Length • Epic Multi-Stage Skyways',
        maps: BUILTIN_MAP_LIST.filter((m) => m.sizeCategory === 'large'),
      },
    ];

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="cartoon-panel modal-card" style="width:min(980px,96vw);max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <div>
            <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">
              SELECT ARENA (${BUILTIN_MAP_LIST.length} FLOATING MAPS)
            </h2>
            <div style="font-size:12px;color:var(--text-muted);">Every arena floats above an open void — stay on course or tumble!</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="ms-rand-any">🎲 Random Any</button>
            <button class="btn btn-dark btn-sm" id="ms-rand-small">🎲 Small</button>
            <button class="btn btn-dark btn-sm" id="ms-rand-medium">🎲 Medium</button>
            <button class="btn btn-dark btn-sm" id="ms-rand-large">🎲 Large</button>
            <button class="btn btn-red btn-sm" id="ms-close">✕</button>
          </div>
        </div>

        <div style="display:grid;gap:16px;" id="ms-lists-wrap">
          ${groups
            .map(
              (g) => `
            <div>
              <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;">
                <h3 style="margin:0;color:var(--accent-cyan);font-size:16px;">${g.title}</h3>
                <span style="font-size:12px;color:var(--text-muted);">${g.subtitle}</span>
              </div>
              <div class="map-selector-grid">
                ${g.maps
                  .map((m) => {
                    const thumb = renderMapThumbnailDataUrl(m);
                    const isSel = m.id === selectedMapId;
                    return `
                    <div class="map-card ${isSel ? 'selected' : ''}" data-map-id="${m.id}">
                      <img src="${thumb}" alt="${m.name}" class="map-card-thumb" />
                      <div class="map-card-body">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                          <b style="font-size:15px;color:#fff;">${m.name}</b>
                          <span class="badge-chip diff-${m.difficulty.toLowerCase()}">${m.difficulty}</span>
                        </div>
                        <div style="font-size:11.5px;color:var(--text-muted);min-height:32px;">${m.description}</div>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11px;margin-top:4px;align-items:center;">
                          <span class="badge-chip">${(m.sizeCategory ?? 'small').toUpperCase()}</span>
                          <span class="badge-chip">📏 ${m.routeLengthMeters ?? 550}m</span>
                          <span class="badge-chip">⏱ ~${m.estimatedDurationSec ?? 40}s</span>
                          ${onOpenRecords ? `<button class="btn btn-dark btn-xs ms-rec-btn" data-rec-map="${m.id}" style="margin-left:auto;">🏆 Records</button>` : ''}
                        </div>
                        <div class="ms-wr-line" data-wr-map="${m.id}" style="font-size:11px;color:var(--accent-yellow);margin-top:4px;"></div>
                      </div>
                    </div>
                  `;
                  })
                  .join('')}
              </div>
            </div>
          `
            )
            .join('')}
        </div>
        <div id="ms-custom-wrap" style="margin-top:16px;"></div>
      </div>
    `;

    document.body.appendChild(overlay);
    this.overlay = overlay;

    overlay.querySelector('#ms-close')!.addEventListener('click', () => {
      this.audio.playClick();
      this.close();
    });

    const pickRandom = (size?: 'small' | 'medium' | 'large') => {
      this.audio.playClick();
      const pool = size
        ? BUILTIN_MAP_LIST.filter((m) => m.sizeCategory === size)
        : BUILTIN_MAP_LIST;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick) {
        onSelect(pick.id);
        this.close();
      }
    };

    overlay.querySelector('#ms-rand-any')!.addEventListener('click', () => pickRandom());
    overlay.querySelector('#ms-rand-small')!.addEventListener('click', () => pickRandom('small'));
    overlay.querySelector('#ms-rand-medium')!.addEventListener('click', () => pickRandom('medium'));
    overlay.querySelector('#ms-rand-large')!.addEventListener('click', () => pickRandom('large'));

    overlay.querySelectorAll('.ms-rec-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.playClick();
        const mid = (btn as HTMLElement).dataset.recMap!;
        onOpenRecords?.(mid);
      });
    });

    fetch('/api/records/summary', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((summary: Record<string, { wrTimeMs: number | null; wrHolder: string | null; personalBestMs: number | null }>) => {
        overlay.querySelectorAll('.ms-wr-line').forEach((el) => {
          const mid = (el as HTMLElement).dataset.wrMap!;
          const s = summary[mid];
          if (!s || (s.wrTimeMs === null && s.personalBestMs === null)) return;
          const parts: string[] = [];
          if (s.wrTimeMs !== null) parts.push(`🥇 WR ${(s.wrTimeMs / 1000).toFixed(2)}s (${s.wrHolder ?? 'Pro'})`);
          if (s.personalBestMs !== null) parts.push(`⭐ PB ${(s.personalBestMs / 1000).toFixed(2)}s`);
          el.textContent = parts.join(' • ');
        });
      })
      .catch(() => {});

    overlay.querySelectorAll('.map-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.audio.playClick();
        const id = (card as HTMLElement).dataset.mapId!;
        onSelect(id);
        this.close();
      });
    });

    // Fetch server custom maps & render Custom Maps section
    const customWrap = overlay.querySelector('#ms-custom-wrap');
    if (customWrap) {
      fetch('/api/maps')
        .then((r) => (r.ok ? r.json() : []))
        .then((rows: Array<{ id: string; name: string; author: string; definition: TrackDefinition }>) => {
          if (!Array.isArray(rows) || rows.length === 0) return;
          customWrap.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;">
              <h3 style="margin:0;color:var(--accent-yellow);font-size:16px;">🛠️ Community & Custom Maps (${rows.length})</h3>
              <span style="font-size:12px;color:var(--text-muted);">Created in 3D Map Editor</span>
            </div>
            <div class="map-selector-grid">
              ${rows
                .map((row) => {
                  const thumb = renderMapThumbnailDataUrl(row.definition);
                  const isSel = row.id === selectedMapId;
                  return `
                  <div class="map-card custom-map-card ${isSel ? 'selected' : ''}" data-map-id="${row.id}">
                    <img src="${thumb}" alt="${row.name}" class="map-card-thumb" />
                    <div class="map-card-body">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                        <b style="font-size:15px;color:#fff;">${row.name}</b>
                        <span class="badge-chip">${row.definition.difficulty}</span>
                      </div>
                      <div style="font-size:11.5px;color:var(--text-muted);">By ${row.author} • 📏 ${row.definition.routeLengthMeters ?? 400}m</div>
                    </div>
                  </div>
                `;
                })
                .join('')}
            </div>
          `;
          customWrap.querySelectorAll('.custom-map-card').forEach((card) => {
            card.addEventListener('click', () => {
              this.audio.playClick();
              onSelect((card as HTMLElement).dataset.mapId!);
              this.close();
            });
          });
        })
        .catch(() => {});
    }
  }

  close(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
  }
}
