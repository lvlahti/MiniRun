#!/usr/bin/env node
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

function usage() {
  console.error('Usage: node scripts/backup-db.mjs <srcDbPath> <destBackupPath>');
  process.exit(1);
}

const [, , srcArg, destArg] = process.argv;
if (!srcArg || !destArg) {
  usage();
}

const srcPath = path.resolve(srcArg);
const destPath = path.resolve(destArg);

if (!fs.existsSync(srcPath)) {
  console.error(`Source database not found: ${srcPath}`);
  process.exit(2);
}

fs.mkdirSync(path.dirname(destPath), { recursive: true });
if (fs.existsSync(destPath)) {
  fs.unlinkSync(destPath);
}

const db = new DatabaseSync(srcPath, { timeout: 10000 });
try {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Ignore if source is opened without WAL or temporarily busy; VACUUM INTO handles snapshot cleanly
  }
  const stmt = db.prepare('VACUUM INTO ?');
  stmt.run(destPath);
} finally {
  db.close();
}

const verifyDb = new DatabaseSync(destPath, { open: true, readOnly: true });
try {
  const row = verifyDb.prepare('PRAGMA integrity_check;').get();
  const status = row ? Object.values(row)[0] : null;
  if (status !== 'ok') {
    throw new Error(`Backup integrity check failed: ${String(status)}`);
  }
} finally {
  verifyDb.close();
}

console.log(`SQLite backup verified OK: ${destPath}`);
