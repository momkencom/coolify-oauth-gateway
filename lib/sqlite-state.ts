import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

const databasePath = process.env.SQLITE_PATH?.trim() || '/data/oauth.sqlite';
const keyPath = `${databasePath}.key`;
let database: Database.Database | undefined;
let encryptionKey: Buffer | undefined;

function getDatabase() {
  if (database) return database;
  fs.mkdirSync(path.dirname(databasePath), { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(path.dirname(databasePath), 0o700);
  } catch {}
  database = new Database(databasePath);
  database.pragma('journal_mode = WAL');
  database.pragma('synchronous = FULL');
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE IF NOT EXISTS app_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      iv BLOB NOT NULL,
      auth_tag BLOB NOT NULL,
      payload BLOB NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  try {
    fs.chmodSync(databasePath, 0o600);
  } catch {}
  return database;
}

function getEncryptionKey() {
  if (encryptionKey) return encryptionKey;
  fs.mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(keyPath)) {
    const temp = `${keyPath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
    try {
      fs.renameSync(temp, keyPath);
    } catch (error) {
      try { fs.unlinkSync(temp); } catch {}
      if (!fs.existsSync(keyPath)) throw error;
    }
  }
  const key = fs.readFileSync(keyPath);
  if (key.length !== 32) throw new Error('Invalid SQLite encryption key file.');
  try { fs.chmodSync(keyPath, 0o600); } catch {}
  encryptionKey = key;
  return key;
}

export function readPersistentState<T>(): T | null {
  // Next.js evaluates route modules while collecting build-time page data. Never
  // create the runtime database or its key during that build-only phase.
  if (process.env.NEXT_PHASE === 'phase-production-build') return null;
  const row = getDatabase().prepare('SELECT iv, auth_tag, payload FROM app_state WHERE id = 1').get() as
    | { iv: Buffer; auth_tag: Buffer; payload: Buffer }
    | undefined;
  if (!row) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), row.iv);
    decipher.setAuthTag(row.auth_tag);
    const plaintext = Buffer.concat([decipher.update(row.payload), decipher.final()]);
    return JSON.parse(plaintext.toString('utf8')) as T;
  } catch (err) {
    console.warn(
      '[sqlite-state] Failed to decrypt persistent state; falling back to clean initialization:',
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export function writePersistentState(value: unknown): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const payload = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  getDatabase().prepare(`
    INSERT INTO app_state (id, iv, auth_tag, payload, updated_at)
    VALUES (1, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      iv = excluded.iv,
      auth_tag = excluded.auth_tag,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `).run(iv, authTag, payload, new Date().toISOString());
}

export function closePersistentStateForTests(): void {
  database?.close();
  database = undefined;
  encryptionKey = undefined;
}
