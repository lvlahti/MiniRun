import fs from 'node:fs';
import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  corsOrigin: string | string[];
  basePath: string;
  dataDir: string;
  adminToken: string;
  clientDistDir: string;
}

function loadEnvFileIfPresent(): void {
  const candidates = [
    process.env.ENV_FILE,
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ].filter(Boolean) as string[];

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

function parseCorsOrigin(raw: string): string | string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return '*';
  const parts = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length <= 1 ? parts[0] ?? '*' : parts;
}

function resolveClientDistDir(): string {
  if (process.env.CLIENT_DIST_DIR) {
    return path.resolve(process.env.CLIENT_DIST_DIR);
  }
  const candidates = [
    path.resolve(process.cwd(), '../client/dist'),
    path.resolve(process.cwd(), 'packages/client/dist'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

export function loadConfig(): ServerConfig {
  loadEnvFileIfPresent();
  const isProd = process.env.NODE_ENV === 'production';
  const rawBase = (process.env.BASE_PATH ?? '/').trim();
  const basePath = rawBase.startsWith('/') ? rawBase.replace(/\/+$/, '') || '/' : `/${rawBase}`;
  return {
    port: Number(process.env.PORT ?? 3005),
    host: process.env.HOST ?? (isProd ? '127.0.0.1' : '0.0.0.0'),
    corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN ?? '*'),
    basePath,
    dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
    adminToken: process.env.ADMIN_TOKEN ?? 'minirun-dev-admin',
    clientDistDir: resolveClientDistDir(),
  };
}
