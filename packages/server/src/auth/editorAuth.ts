import crypto from 'node:crypto';
import type { Request, Response } from 'express';

const EDITOR_COOKIE_NAME = 'minirun_editor_unlock';
const MAX_ATTEMPTS = 6;
const WINDOW_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

interface AttemptRecord {
  failures: number;
  windowStart: number;
  blockedUntil: number;
}

function sha256(val: string): Buffer {
  return crypto.createHash('sha256').update(val, 'utf8').digest();
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

export class EditorAccessController {
  private attempts = new Map<string, AttemptRecord>();
  private signingSecret: string;

  constructor(options?: { accessCode?: string; allowedEmails?: string; sessionSecret?: string }) {
    const fallback = crypto.randomBytes(32).toString('hex');
    this.signingSecret = options?.sessionSecret || process.env.SESSION_SECRET || fallback;
    this.configuredCodeOverride = options?.accessCode;
    this.allowedEmailsOverride = options?.allowedEmails;
  }

  private configuredCodeOverride?: string;
  private allowedEmailsOverride?: string;

  getConfiguredCode(): string {
    const raw = this.configuredCodeOverride ?? process.env.MAP_EDITOR_ACCESS_CODE ?? '';
    return raw.trim();
  }

  getAllowedEmails(): Set<string> {
    const raw = this.allowedEmailsOverride ?? process.env.MAP_EDITOR_ALLOWED_EMAILS ?? '';
    return new Set(
      raw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    );
  }

  isConfigured(): boolean {
    return this.getConfiguredCode().length > 0 || this.getAllowedEmails().size > 0;
  }

  verifyAccessCode(supplied: string): boolean {
    const expected = this.getConfiguredCode();
    if (!expected || typeof supplied !== 'string') return false;
    const a = sha256(supplied.trim());
    const b = sha256(expected);
    return crypto.timingSafeEqual(a, b);
  }

  createUnlockToken(): string {
    const exp = Date.now() + TOKEN_TTL_MS;
    const payload = Buffer.from(JSON.stringify({ exp, scope: 'map_editor' })).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  verifyUnlockToken(token: string | undefined): boolean {
    if (!token || !this.isConfigured()) return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        exp?: number;
        scope?: string;
      };
      return data.scope === 'map_editor' && typeof data.exp === 'number' && data.exp > Date.now();
    } catch {
      return false;
    }
  }

  isRequestAuthorized(req: Request, authenticatedEmail?: string | null): boolean {
    if (!this.isConfigured()) return false;
    if (authenticatedEmail && this.getAllowedEmails().has(authenticatedEmail.toLowerCase())) {
      return true;
    }
    const cookies = parseCookieHeader(req.headers.cookie);
    return this.verifyUnlockToken(cookies[EDITOR_COOKIE_NAME]);
  }

  handleAttemptUnlock(
    req: Request,
    res: Response,
    suppliedCode: string
  ): { ok: boolean; status: number; error?: string; retryAfterSec?: number } {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: 503,
        error: 'Map Editor access code is not configured on the server (set MAP_EDITOR_ACCESS_CODE in shared/.env).',
      };
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let rec = this.attempts.get(ip);
    if (!rec || now - rec.windowStart > WINDOW_MS) {
      rec = { failures: 0, windowStart: now, blockedUntil: 0 };
      this.attempts.set(ip, rec);
    }

    if (rec.blockedUntil > now) {
      const retryAfterSec = Math.ceil((rec.blockedUntil - now) / 1000);
      return {
        ok: false,
        status: 429,
        error: `Too many failed attempts. Please wait ${retryAfterSec}s before trying again.`,
        retryAfterSec,
      };
    }

    if (!this.verifyAccessCode(suppliedCode)) {
      rec.failures += 1;
      if (rec.failures >= MAX_ATTEMPTS) {
        rec.blockedUntil = now + WINDOW_MS;
      }
      return {
        ok: false,
        status: 401,
        error: 'Incorrect access code.',
      };
    }

    // Success: reset brute-force counter and issue signed HttpOnly cookie
    this.attempts.delete(ip);
    const token = this.createUnlockToken();
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const flags = [
      `${EDITOR_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
    ];
    if (isHttps) flags.push('Secure');
    res.setHeader('Set-Cookie', flags.join('; '));
    return { ok: true, status: 200 };
  }

  clearUnlockCookie(res: Response): void {
    res.setHeader(
      'Set-Cookie',
      `${EDITOR_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
    );
  }
}
