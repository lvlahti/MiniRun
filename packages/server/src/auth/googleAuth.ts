import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { parseCookieHeader } from './editorAuth.js';
import type { GameDatabase, VerifiedAccount } from '../db/database.js';

export const SESSION_COOKIE_NAME = 'minirun_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const AUTH_RATE_LIMIT = 15;
const AUTH_WINDOW_MS = 10 * 60 * 1000;

export interface GoogleTokenIdentity {
  sub: string;
  email: string;
  name: string;
  picture?: string;
}

export class AuthController {
  private oauthClient: OAuth2Client | null = null;
  private signingSecret: string;
  private ipAttempts = new Map<string, { count: number; windowStart: number }>();
  private customVerifier?: (idToken: string) => Promise<GoogleTokenIdentity>;

  constructor(options?: {
    sessionSecret?: string;
    verifyIdTokenOverride?: (idToken: string) => Promise<GoogleTokenIdentity>;
  }) {
    this.signingSecret =
      options?.sessionSecret ||
      process.env.SESSION_SECRET ||
      crypto.randomBytes(32).toString('hex');
    this.customVerifier = options?.verifyIdTokenOverride;
  }

  isGoogleEnabled(): boolean {
    return (
      process.env.GOOGLE_AUTH_ENABLED === 'true' &&
      this.getGoogleClientId().length > 0
    );
  }

  getGoogleClientId(): string {
    return (process.env.GOOGLE_CLIENT_ID ?? '').trim();
  }

  async verifyGoogleCredential(idToken: string): Promise<GoogleTokenIdentity> {
    if (this.customVerifier) {
      return this.customVerifier(idToken);
    }
    const clientId = this.getGoogleClientId();
    if (!this.isGoogleEnabled() || !clientId) {
      throw new Error('Google authentication is disabled on this server.');
    }
    if (!this.oauthClient) {
      this.oauthClient = new OAuth2Client(clientId);
    }
    const ticket = await this.oauthClient.verifyIdToken({
      idToken,
      audience: clientId,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      throw new Error('Google token missing required identity claims.');
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: (payload.name || payload.email.split('@')[0] || 'Racer').slice(0, 18),
      picture: payload.picture,
    };
  }

  signSessionCookieValue(sessionId: string): string {
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(sessionId)
      .digest('base64url');
    return `${sessionId}.${sig}`;
  }

  verifySessionCookieValue(raw: string | undefined): string | null {
    if (!raw) return null;
    const parts = raw.split('.');
    if (parts.length !== 2) return null;
    const [sessionId, sig] = parts;
    const expected = crypto
      .createHmac('sha256', this.signingSecret)
      .update(sessionId)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return sessionId;
  }

  issueSessionCookie(req: Request, res: Response, sessionId: string): void {
    const signed = this.signSessionCookieValue(sessionId);
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const attrs = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(signed)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isHttps) attrs.push('Secure');
    res.setHeader('Set-Cookie', attrs.join('; '));
  }

  clearSessionCookie(res: Response): void {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
    );
  }

  getAuthenticatedFromCookieHeader(
    cookieHeader: string | undefined,
    db: GameDatabase
  ): { sessionId: string; account: VerifiedAccount } | null {
    const cookies = parseCookieHeader(cookieHeader);
    const sessionId = this.verifySessionCookieValue(cookies[SESSION_COOKIE_NAME]);
    if (!sessionId) return null;
    const account = db.getSessionAccount(sessionId);
    if (!account) return null;
    return { sessionId, account };
  }

  checkRateLimit(req: Request): boolean {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let rec = this.ipAttempts.get(ip);
    if (!rec || now - rec.windowStart > AUTH_WINDOW_MS) {
      rec = { count: 0, windowStart: now };
      this.ipAttempts.set(ip, rec);
    }
    rec.count += 1;
    return rec.count <= AUTH_RATE_LIMIT;
  }
}
