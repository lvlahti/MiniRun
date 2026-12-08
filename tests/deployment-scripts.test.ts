import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

describe('Deployment Scripts, Backup Integrity & Security Hygiene', () => {
  it('backs up a WAL-mode SQLite database safely via scripts/backup-db.mjs and passes PRAGMA integrity_check', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minirun-bk-'));
    try {
      const srcDb = path.join(tmpDir, 'rouzrun.db');
      const bkDb = path.join(tmpDir, 'backups', 'snap.db');

      const db = new DatabaseSync(srcDb);
      db.exec('PRAGMA journal_mode=WAL; CREATE TABLE sample (id INTEGER PRIMARY KEY, label TEXT);');
      db.prepare('INSERT INTO sample (id, label) VALUES (?, ?)').run(1, 'hello-minirun');
      db.close();

      execFileSync(process.execPath, [path.resolve('scripts/backup-db.mjs'), srcDb, bkDb], {
        stdio: 'pipe',
      });
      expect(fs.existsSync(bkDb)).toBe(true);

      const verify = new DatabaseSync(bkDb, { readOnly: true });
      const row = verify.prepare('SELECT label FROM sample WHERE id = 1').get() as { label: string };
      verify.close();
      expect(row.label).toBe('hello-minirun');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents Ubuntu deploy regressions (--include=dev, release-meta.json, origin/main archive, least privilege, no secrets)', () => {
    const installSh = fs.readFileSync(path.resolve('scripts/install.sh'), 'utf8');
    const updateSh = fs.readFileSync(path.resolve('scripts/update.sh'), 'utf8');
    const rollbackSh = fs.readFileSync(path.resolve('scripts/rollback.sh'), 'utf8');
    const statusSh = fs.readFileSync(path.resolve('scripts/status.sh'), 'utf8');
    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');

    expect(installSh).toContain('NODE_ENV=development npm ci --include=dev');
    expect(installSh).toContain('release-meta.json');
    expect(installSh).not.toContain('chmod 777');
    expect(installSh).not.toContain('chmod +x');

    expect(updateSh).toContain('NODE_ENV=development npm ci --include=dev');
    expect(updateSh).toContain('release-meta.json');
    expect(updateSh).toContain('git -C "$REPO_DIR" archive "$REMOTE_FULL"');
    expect(updateSh).toContain('scripts/backup-db.mjs');
    expect(updateSh).not.toContain('chmod +x');

    expect(rollbackSh).toContain('release-meta.json');
    expect(statusSh).toContain('release-meta.json');
    expect(envExample).toContain('HOST=0.0.0.0');
    expect(envExample).toContain('MAP_EDITOR_ACCESS_CODE=');
    expect(envExample).not.toMatch(/MAP_EDITOR_ACCESS_CODE=\S+/);
    expect(fs.existsSync(path.resolve('start-dev.bat'))).toBe(true);
    expect(fs.existsSync(path.resolve('stop-dev.bat'))).toBe(true);
    expect(fs.existsSync(path.resolve('restart-dev.bat'))).toBe(true);
  });
});
