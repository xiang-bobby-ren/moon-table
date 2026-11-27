import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const RETENTION_MS = 24 * 60 * 60 * 1000;
export const digest = value => createHash('sha256').update(value).digest('hex');

export function openStore(filename, now) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY, state TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rooms_expiry ON rooms(expires_at);
    CREATE TABLE IF NOT EXISTS seats (
      token_hash TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
      player_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipts (
      room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
      player_id TEXT NOT NULL, request_id TEXT NOT NULL, PRIMARY KEY(room, player_id, request_id)
    );
  `);
  const load = db.prepare('SELECT state FROM rooms WHERE code = ? AND expires_at > ?');
  const insert = db.prepare('INSERT INTO rooms VALUES (?, ?, ?)');
  const update = db.prepare('UPDATE rooms SET state = ?, expires_at = ? WHERE code = ?');
  const advance = db.prepare('UPDATE rooms SET state = ? WHERE code = ?');
  const seat = db.prepare('SELECT room, player_id AS id FROM seats WHERE token_hash = ?');
  const addSeat = db.prepare('INSERT INTO seats VALUES (?, ?, ?)');
  const removeSeat = db.prepare('DELETE FROM seats WHERE room = ? AND player_id = ?');
  const seen = db.prepare('SELECT 1 FROM receipts WHERE room = ? AND player_id = ? AND request_id = ?');
  const record = db.prepare('INSERT INTO receipts VALUES (?, ?, ?)');
  const remove = db.prepare('DELETE FROM rooms WHERE expires_at <= ?');
  return {
    load(code) { const row = load.get(code, now()); return row && JSON.parse(row.state); },
    insert(room) { insert.run(room.code, JSON.stringify(room), now() + RETENTION_MS); },
    save(room) { update.run(JSON.stringify(room), now() + RETENTION_MS, room.code); },
    saveClock(room) { advance.run(JSON.stringify(room), room.code); },
    seat(token) { return seat.get(digest(token)); },
    addSeat(token, code, id) { addSeat.run(digest(token), code, id); },
    removeSeat(code, id) { removeSeat.run(code, id); },
    seen(code, id, key) { return Boolean(seen.get(code, id, key)); },
    record(code, id, key) { record.run(code, id, key); },
    clean() { remove.run(now()); },
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const value = fn();
        db.exec('COMMIT');
        return value;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close() { db.close(); }
  };
}
