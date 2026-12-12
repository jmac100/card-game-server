import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_GAMES = ['War', 'Blackjack', 'Poker', 'Cribbage'];

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

// Each entry upgrades the schema by one version (tracked in PRAGMA user_version).
const MIGRATIONS = [
   `
   CREATE TABLE users (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      displayname TEXT    NOT NULL,
      username    TEXT    NOT NULL UNIQUE COLLATE NOCASE,
      password    TEXT    NOT NULL,
      is_admin    INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT    NOT NULL DEFAULT (${NOW}),
      updated_at  TEXT    NOT NULL DEFAULT (${NOW})
   );

   CREATE TABLE games (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL UNIQUE,
      created_at TEXT    NOT NULL DEFAULT (${NOW}),
      updated_at TEXT    NOT NULL DEFAULT (${NOW})
   );

   CREATE TABLE saved_games (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id        INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      player_cards   TEXT    NOT NULL DEFAULT '[]',
      computer_cards TEXT    NOT NULL DEFAULT '[]',
      bank           REAL    NOT NULL DEFAULT 0,
      bet            REAL    NOT NULL DEFAULT 0,
      created_at     TEXT    NOT NULL DEFAULT (${NOW}),
      updated_at     TEXT    NOT NULL DEFAULT (${NOW})
   );
   CREATE INDEX idx_saved_games_user ON saved_games(user_id);

   CREATE TABLE stats (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      game_id      INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      total_played INTEGER NOT NULL DEFAULT 0,
      total_won    INTEGER NOT NULL DEFAULT 0,
      descriptor   TEXT    NOT NULL DEFAULT 'Games',
      created_at   TEXT    NOT NULL DEFAULT (${NOW}),
      updated_at   TEXT    NOT NULL DEFAULT (${NOW}),
      UNIQUE (user_id, game_id)
   );

   CREATE TABLE settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
   );
   `
];

let db = null;

function applyMigrations(database) {
   const { user_version: current } = database.prepare('PRAGMA user_version').get();
   for (let version = current; version < MIGRATIONS.length; version++) {
      database.exec('BEGIN');
      try {
         database.exec(MIGRATIONS[version]);
         database.exec(`PRAGMA user_version = ${version + 1}`);
         database.exec('COMMIT');
      } catch (error) {
         database.exec('ROLLBACK');
         throw error;
      }
   }
}

function seed(database) {
   const insert = database.prepare('INSERT OR IGNORE INTO games (name) VALUES (?)');
   for (const name of DEFAULT_GAMES) insert.run(name);
}

export function openDatabase(file) {
   if (db) return db;
   if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });

   db = new DatabaseSync(file);
   db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
   applyMigrations(db);
   seed(db);
   return db;
}

export function getDb() {
   if (!db) throw new Error('Database has not been opened. Call openDatabase() first.');
   return db;
}

export function closeDatabase() {
   if (db) {
      db.close();
      db = null;
   }
}

export function transaction(fn) {
   const database = getDb();
   database.exec('BEGIN');
   try {
      const result = fn(database);
      database.exec('COMMIT');
      return result;
   } catch (error) {
      database.exec('ROLLBACK');
      throw error;
   }
}

export function getSetting(key) {
   return getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
}

export function setSetting(key, value) {
   getDb()
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, String(value));
}

/** Returns a per-database random secret, creating it on first use. */
export function getOrCreateSecret(key) {
   let value = getSetting(key);
   if (!value) {
      value = crypto.randomBytes(48).toString('hex');
      setSetting(key, value);
   }
   return value;
}

export const now = () => new Date().toISOString();
