import { injectIranSansFont, t } from '../i18n/i18n.js';
import { NetworkClient } from '../network/NetworkClient.js';
import { openModal } from './ModalsUI.js';
import { showToast } from './Toast.js';

export interface ClientServerConfig {
  googleAuthEnabled: boolean;
  googleClientId: string;
  iranSansFontUrl: string | null;
  mapEditorConfigured: boolean;
}

export interface ClientAccountState {
  authenticated: boolean;
  guest: boolean;
  account: {
    accountId: string;
    displayName: string;
    email: string;
    avatarUrl: string;
    coins: number;
    xp: number;
    level: number;
    racesPlayed: number;
    racesWon: number;
  } | null;
}

let cachedConfig: ClientServerConfig = {
  googleAuthEnabled: false,
  googleClientId: '',
  iranSansFontUrl: null,
  mapEditorConfigured: false,
};

let cachedAuth: ClientAccountState = {
  authenticated: false,
  guest: true,
  account: null,
};

export function getCachedAuthState(): ClientAccountState {
  return cachedAuth;
}

export async function bootstrapClientConfigAndAuth(
  net: NetworkClient
): Promise<{ config: ClientServerConfig; auth: ClientAccountState }> {
  try {
    const [cfgRes, authRes] = await Promise.all([
      fetch(`${net.apiBase}/api/config`, { credentials: 'include' }),
      fetch(`${net.apiBase}/api/auth/me`, { credentials: 'include' }),
    ]);
    if (cfgRes.ok) {
      cachedConfig = await cfgRes.json();
      if (cachedConfig.iranSansFontUrl) {
        injectIranSansFont(cachedConfig.iranSansFontUrl);
      }
    }
    if (authRes.ok) {
      cachedAuth = await authRes.json();
    }
  } catch {
    // Offline fallback stays Guest
  }
  return { config: cachedConfig, auth: cachedAuth };
}

function loadGoogleGsiScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as unknown as Record<string, unknown>).google) {
      resolve(true);
      return;
    }
    const existing = document.getElementById('google-gsi-sdk');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const s = document.createElement('script');
    s.id = 'google-gsi-sdk';
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

export function openAccountModal(
  net: NetworkClient,
  onAuthChanged: () => void
): void {
  openModal(
    `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h2 style="margin:0;font-family:var(--font-display);color:var(--accent-yellow);">${t('auth.title')}</h2>
      <button class="btn btn-dark btn-sm" id="m-close">✕</button>
    </div>
    <div id="acc-body"></div>
  `,
    async (card, close) => {
      card.querySelector('#m-close')!.addEventListener('click', close);
      const body = card.querySelector('#acc-body')!;

      const draw = async () => {
        if (cachedAuth.authenticated && cachedAuth.account) {
          const a = cachedAuth.account;
          body.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;background:rgba(15,23,42,0.75);padding:12px;border-radius:14px;border:2px solid #22c55e;">
              ${
                a.avatarUrl
                  ? `<img src="${a.avatarUrl}" alt="" style="width:48px;height:48px;border-radius:50%;"/>`
                  : `<div style="width:48px;height:48px;border-radius:50%;background:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:22px;">👤</div>`
              }
              <div style="flex:1;">
                <b style="font-size:17px;">${a.displayName}</b>
                <div style="font-size:12px;color:var(--text-muted);">${a.email}</div>
                <div style="font-size:12px;color:#4ade80;">Lvl ${a.level} • ${a.xp} XP • ${a.racesWon}/${a.racesPlayed} Wins</div>
              </div>
            </div>
            <div style="display:flex;gap:8px;justify-content:space-between;margin-top:14px;flex-wrap:wrap;">
              <button class="btn btn-dark btn-sm" id="acc-signout">${t('auth.signOut')}</button>
              <button class="btn btn-red btn-sm" id="acc-delete">${t('auth.deleteAccount')}</button>
            </div>
          `;
          body.querySelector('#acc-signout')?.addEventListener('click', async () => {
            await fetch(`${net.apiBase}/api/auth/logout`, { method: 'POST', credentials: 'include' });
            cachedAuth = { authenticated: false, guest: true, account: null };
            showToast('Signed out to Guest mode.', 'info');
            onAuthChanged();
            close();
          });
          body.querySelector('#acc-delete')?.addEventListener('click', async () => {
            if (!window.confirm(t('auth.deleteConfirm'))) return;
            const res = await fetch(`${net.apiBase}/api/account`, {
              method: 'DELETE',
              credentials: 'include',
            });
            if (res.ok) {
              cachedAuth = { authenticated: false, guest: true, account: null };
              showToast('Account permanently deleted.', 'info');
              onAuthChanged();
              close();
            }
          });
          return;
        }

        body.innerHTML = `
          <div style="display:grid;gap:12px;">
            <div style="background:rgba(15,23,42,0.68);border:2px solid #475569;border-radius:14px;padding:12px;">
              <b style="color:var(--accent-cyan);">${t('menu.guestMode')}</b>
              <p style="font-size:12.5px;color:var(--text-muted);margin:6px 0 0;">${t('auth.guestExplain')}</p>
            </div>
            ${
              cachedConfig.googleAuthEnabled && cachedConfig.googleClientId
                ? `<div id="acc-gsi-wrap" style="display:flex;justify-content:center;padding:8px;">Loading Google Sign-In...</div>`
                : `<div style="font-size:12.5px;color:#fbbf24;background:rgba(120,53,15,0.28);padding:10px;border-radius:12px;">
                     ${t('auth.googleDisabled')}
                   </div>`
            }
          </div>
        `;

        if (cachedConfig.googleAuthEnabled && cachedConfig.googleClientId) {
          const ok = await loadGoogleGsiScript();
          const gsiContainer = body.querySelector('#acc-gsi-wrap') as HTMLElement | null;
          const googleObj = (window as unknown as {
            google?: {
              accounts?: {
                id?: {
                  initialize: (cfg: unknown) => void;
                  renderButton: (el: HTMLElement, opts: unknown) => void;
                };
              };
            };
          }).google;

          if (ok && googleObj?.accounts?.id && gsiContainer) {
            gsiContainer.innerHTML = '';
            googleObj.accounts.id.initialize({
              client_id: cachedConfig.googleClientId,
              callback: async (resp: { credential?: string }) => {
                if (!resp.credential) return;
                const r = await fetch(`${net.apiBase}/api/auth/google`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  credentials: 'include',
                  body: JSON.stringify({ credential: resp.credential }),
                });
                const d = await r.json();
                if (r.ok && d.ok) {
                  cachedAuth = { authenticated: true, guest: false, account: d.account };
                  showToast(`Signed in as ${d.account.displayName}!`, 'success');
                  onAuthChanged();
                  close();
                } else {
                  showToast(d.error ?? 'Google sign-in failed.', 'error');
                }
              },
            });
            googleObj.accounts.id.renderButton(gsiContainer, {
              theme: 'filled_blue',
              size: 'large',
              shape: 'pill',
              width: 260,
            });
          } else if (gsiContainer) {
            gsiContainer.textContent = 'Google Sign-In SDK unreachable.';
          }
        }
      };

      await draw();
    }
  );
}
