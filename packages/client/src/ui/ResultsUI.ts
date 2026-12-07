import { MatchResultData, RoundResultData } from '@rouzrun/shared';

export function renderRoundResultsUI(container: HTMLElement, data: RoundResultData): void {
  container.innerHTML = `
    <div class="modal-backdrop" style="background:rgba(15,23,42,0.78);">
      <div class="cartoon-panel modal-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">
            Round ${data.round} / ${data.totalRounds} Results
          </h2>
          <span class="hud-pill" style="font-size:13px;">Next round starting shortly...</span>
        </div>

        ${
          data.nobodyFinished
            ? `<div class="trap-warning-pill" style="margin-bottom:10px;text-align:center;">
                 No one finished! 0 trap points awarded — ${data.removedTrapsCount} tough trap(s) auto-cleared for fairness!
               </div>`
            : ''
        }

        <table class="results-table">
          <thead>
            <tr>
              <th>Pos</th><th>Racer</th><th>Time</th><th>Finish</th><th>Traps</th><th>No-Fall</th><th>Stunts</th><th>Round</th><th>Total</th>
            </tr>
          </thead>
          <tbody>
            ${data.results
              .map(
                (r, idx) => `
              <tr>
                <td><b>${r.finished ? `#${r.finishOrder}` : 'DNF'}</b></td>
                <td><b style="color:${r.avatarColor};">${r.playerName}</b></td>
                <td>${r.finished ? `${(r.finishTimeMs / 1000).toFixed(2)}s` : '—'}</td>
                <td>+${r.finishPoints}</td>
                <td>+${r.trapPoints} (${r.trapHitsDealt} hits)</td>
                <td>+${r.noFallBonus}</td>
                <td>+${r.stuntPoints + r.nearMissPoints}</td>
                <td><b style="color:var(--accent-cyan);">+${r.totalRoundPoints}</b></td>
                <td><b style="color:var(--accent-yellow);">${r.cumulativeScore}</b></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>

        ${
          data.highlights.length > 0
            ? `<div style="margin-top:12px;">
                <h4 style="margin:0 0 6px;color:var(--accent-pink);">Funny Crash Highlights</h4>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${data.highlights
                    .map(
                      (h) =>
                        `<span class="hud-pill" style="font-size:12px;padding:4px 10px;">💥 ${h.victimName} got ${h.trapName}'d by ${h.attackerName}!</span>`
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

export function renderMatchResultsUI(
  container: HTMLElement,
  data: MatchResultData,
  onLeave: () => void
): void {
  container.innerHTML = `
    <div class="hud-layer" style="padding:20px;display:flex;flex-direction:column;justify-content:space-between;pointer-events:none;">
      <div style="text-align:center;pointer-events:auto;">
        <h1 style="margin:0;font-family:var(--font-display);font-size:48px;color:var(--accent-yellow);text-shadow:4px 4px 0 #0f172a;">
          🏆 ${data.winnerName} WINS THE MATCH! 🏆
        </h1>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;max-width:960px;width:100%;margin:auto auto 10px;pointer-events:auto;">
        <div class="cartoon-panel">
          <h3 style="margin:0 0 8px;color:var(--accent-cyan);">Final Standings</h3>
          <table class="results-table">
            <thead><tr><th>#</th><th>Racer</th><th>Points</th><th>Falls</th><th>Traps Landed</th></tr></thead>
            <tbody>
              ${data.standings
                .map(
                  (s) => `
                <tr>
                  <td><b>#${s.finishOrder}</b></td>
                  <td><b style="color:${s.avatarColor};">${s.playerName}</b></td>
                  <td><b style="color:var(--accent-yellow);">${s.cumulativeScore}</b></td>
                  <td>${s.falls}</td>
                  <td>${s.trapHitsDealt}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="cartoon-panel" style="display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <h3 style="margin:0 0 8px;color:var(--accent-pink);">Party Awards</h3>
            <div style="display:grid;gap:6px;">
              ${data.awards
                .map(
                  (a) => `
                <div class="player-row">
                  <span>${a.icon} <b>${a.title}</b> — ${a.playerName}</span>
                  <span style="color:var(--accent-yellow);font-weight:900;">${a.valueLabel}</span>
                </div>
              `
                )
                .join('')}
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;">
            <span style="font-size:12px;color:var(--text-muted);">Returning to lobby automatically...</span>
            <button class="btn btn-red btn-sm" id="res-leave">Leave Room</button>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#res-leave')?.addEventListener('click', onLeave);
}
