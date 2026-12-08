import {
  BUILTIN_MAP_LIST,
  MapRecordCategory,
  MapRecordEntry,
  MapRecordFilter,
  VEHICLE_CATALOG,
  WEATHER_CONFIGS,
  getMapById,
  getMapVersion,
} from '@rouzrun/shared';
import { AudioManager } from '../audio/AudioManager.js';

function formatRecordMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = Math.floor((safe % 1000) / 10);
  return `${mins > 0 ? `${mins}:` : ''}${String(secs).padStart(mins > 0 ? 2 : 1, '0')}.${String(millis).padStart(2, '0')}s`;
}

export class MapRecordsModal {
  private overlay: HTMLDivElement | null = null;
  private category: MapRecordCategory = 'official_time_trial';
  private period: MapRecordFilter = 'all_time';
  private mapId = 'sky_islands';

  constructor(
    private audio: AudioManager,
    private apiBase = ''
  ) {}

  open(initialMapId = 'sky_islands'): void {
    this.close();
    this.mapId = initialMapId;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="cartoon-panel modal-card" style="width:min(860px,95vw);max-height:88vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
          <div>
            <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">🏆 MAP RECORDS & LEADERBOARDS</h2>
            <div style="font-size:12px;color:var(--text-muted);" id="rec-subtitle"></div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <select class="field-select" id="rec-map-sel" style="width:auto;padding:5px 10px;">
              ${BUILTIN_MAP_LIST.map((m) => `<option value="${m.id}" ${m.id === this.mapId ? 'selected' : ''}>${m.name}</option>`).join('')}
            </select>
            <button class="btn btn-red btn-sm" id="rec-close">✕</button>
          </div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm rec-cat ${this.category === 'official_time_trial' ? 'btn-cyan' : 'btn-dark'}" data-cat="official_time_trial">⏱ Official Time Trial</button>
            <button class="btn btn-sm rec-cat ${this.category === 'casual' ? 'btn-cyan' : 'btn-dark'}" data-cat="casual">🎮 Casual & Custom</button>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-xs rec-per ${this.period === 'all_time' ? 'btn-primary' : 'btn-dark'}" data-per="all_time">All-Time</button>
            <button class="btn btn-xs rec-per ${this.period === 'weekly' ? 'btn-primary' : 'btn-dark'}" data-per="weekly">Weekly</button>
            <button class="btn btn-xs rec-per ${this.period === 'monthly' ? 'btn-primary' : 'btn-dark'}" data-per="monthly">Monthly</button>
            <button class="btn btn-xs rec-per ${this.period === 'personal' ? 'btn-primary' : 'btn-dark'}" data-per="personal">My PB</button>
          </div>
        </div>

        <div id="rec-body" style="min-height:220px;"></div>
      </div>
    `;

    document.body.appendChild(overlay);
    this.overlay = overlay;

    overlay.querySelector('#rec-close')!.addEventListener('click', () => {
      this.audio.playClick();
      this.close();
    });

    overlay.querySelector('#rec-map-sel')?.addEventListener('change', (e) => {
      this.mapId = (e.target as HTMLSelectElement).value;
      void this.loadRecords();
    });

    overlay.querySelectorAll('.rec-cat').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.category = (btn as HTMLElement).dataset.cat as MapRecordCategory;
        overlay.querySelectorAll('.rec-cat').forEach((b) => {
          b.className = `btn btn-sm rec-cat ${(b as HTMLElement).dataset.cat === this.category ? 'btn-cyan' : 'btn-dark'}`;
        });
        void this.loadRecords();
      });
    });

    overlay.querySelectorAll('.rec-per').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.period = (btn as HTMLElement).dataset.per as MapRecordFilter;
        overlay.querySelectorAll('.rec-per').forEach((b) => {
          b.className = `btn btn-xs rec-per ${(b as HTMLElement).dataset.per === this.period ? 'btn-primary' : 'btn-dark'}`;
        });
        void this.loadRecords();
      });
    });

    void this.loadRecords();
  }

  private async loadRecords(): Promise<void> {
    if (!this.overlay) return;
    const body = this.overlay.querySelector('#rec-body') as HTMLElement;
    const sub = this.overlay.querySelector('#rec-subtitle') as HTMLElement;
    const track = getMapById(this.mapId);
    const ver = getMapVersion(this.mapId);
    if (sub) {
      sub.textContent = `${track.name} • Version v${ver} • ${
        this.category === 'official_time_trial'
          ? 'Standard Sunny 80 km/h +20/+3s Turbo, 0 Traps/Gadgets'
          : 'Rooms with Traps, Gadgets, Weather or Custom Speeds'
      }`;
    }
    body.innerHTML = `<div style="padding:28px;text-align:center;color:var(--text-muted);">Loading records...</div>`;

    try {
      const res = await fetch(
        `${this.apiBase}/api/maps/${encodeURIComponent(this.mapId)}/records?category=${this.category}&period=${this.period}&limit=25`,
        { credentials: 'include' }
      );
      if (!res.ok) throw new Error('HTTP error');
      const data = (await res.json()) as {
        authenticated: boolean;
        records: MapRecordEntry[];
      };

      const guestNote = !data.authenticated
        ? `<div style="margin-bottom:10px;padding:8px 12px;border-radius:10px;background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.45);font-size:12px;color:#fde68a;">
            ℹ️ Playing as Guest — Sign in with Google to persist Personal Bests on global map leaderboards.
          </div>`
        : '';

      if (!data.records || data.records.length === 0) {
        body.innerHTML = `${guestNote}<div style="padding:36px;text-align:center;color:var(--text-muted);font-weight:700;">
          No verified records in this category yet. Set the first benchmark in Time Trial or Online Race!
        </div>`;
        return;
      }

      body.innerHTML = `
        ${guestNote}
        <div style="display:grid;gap:6px;">
          ${data.records
            .map((r, idx) => {
              const rank = idx + 1;
              const rankBadge = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
              const vehName = VEHICLE_CATALOG[r.vehicleModel]?.name ?? r.vehicleModel;
              const wxLabel = WEATHER_CONFIGS[r.weather]?.label ?? r.weather;
              const dateStr = new Date(r.achievedAt).toLocaleDateString();
              return `
              <div class="player-row" style="display:grid;grid-template-columns:54px 1.3fr 1fr 90px 100px 90px;align-items:center;gap:8px;padding:8px 12px;font-size:13px;" title="${r.configFingerprint}">
                <b style="color:${rank === 1 ? '#facc15' : '#94a3b8'};font-size:15px;">${rankBadge}</b>
                <b>${r.username}</b>
                <span style="color:var(--text-muted);font-size:12px;">${vehName}</span>
                <b style="color:var(--accent-cyan);font-family:var(--font-display);">${formatRecordMs(r.bestTimeMs)}</b>
                <span style="font-size:11.5px;color:#cbd5e1;">${wxLabel}</span>
                <span style="font-size:11px;color:var(--text-muted);text-align:right;">${dateStr}</span>
              </div>
            `;
            })
            .join('')}
        </div>
      `;
    } catch {
      body.innerHTML = `<div style="padding:28px;text-align:center;color:#fca5a5;">Could not load map records right now.</div>`;
    }
  }

  close(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
  }
}
