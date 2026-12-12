#!/usr/bin/env node
/**
 * One-time migration of the old MongoDB data (dev-cardgames) into SQLite.
 *
 *   node scripts/migrate-from-mongo.js [--mongo <uri>] [--json <dir>] [--db <file>] [--force]
 *
 *   --mongo <uri>  Read straight from MongoDB (default: MONGO_URI from .env, else mongodb://127.0.0.1:27017/dev-cardgames)
 *   --json <dir>   Read from an Extended-JSON export instead (one <collection>.json file per collection)
 *   --db <file>    SQLite file to create (default: DB_PATH from .env, else data/cardgames.db)
 *   --force        Replace the SQLite file if it already exists
 *
 * Password hashes are copied as-is (bcrypt), so existing logins keep working.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { openDatabase, closeDatabase, transaction } from '../db/index.js';
import { sanitizeCards } from '../routes/savedGames/model.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');
const envFile = path.join(serverRoot, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { values: args } = parseArgs({
   options: {
      mongo: { type: 'string' },
      json: { type: 'string' },
      db: { type: 'string' },
      force: { type: 'boolean', default: false }
   }
});

const COLLECTIONS = ['users', 'games', 'stats', 'savedgames'];

// ---- sources -------------------------------------------------------------

/** Minimal Extended JSON reviver for the types this data uses. */
const reviveEjson = (key, value) => {
   if (value && typeof value === 'object' && !Array.isArray(value)) {
      if ('$oid' in value) return value.$oid;
      if ('$date' in value) {
         const d = value.$date;
         return new Date(typeof d === 'object' ? Number(d.$numberLong) : d);
      }
      for (const numeric of ['$numberInt', '$numberLong', '$numberDouble', '$numberDecimal']) {
         if (numeric in value) return Number(value[numeric]);
      }
   }
   return value;
};

function readFromJson(dir) {
   const data = {};
   for (const name of COLLECTIONS) {
      const file = path.join(dir, `${name}.json`);
      data[name] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'), reviveEjson) : [];
   }
   return data;
}

async function readFromMongo(uri) {
   const { MongoClient } = await import('mongodb');
   const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
   await client.connect();
   try {
      const db = client.db();
      const data = {};
      for (const name of COLLECTIONS) {
         const docs = await db.collection(name).find().toArray();
         // Normalize ObjectIds to hex strings, like the JSON path does.
         data[name] = JSON.parse(JSON.stringify(docs), reviveEjson);
      }
      return data;
   } finally {
      await client.close();
   }
}

// ---- helpers ---------------------------------------------------------------

const iso = value => {
   const date = value instanceof Date ? value : value ? new Date(value) : null;
   return date && !Number.isNaN(date.getTime()) ? date.toISOString() : new Date().toISOString();
};
const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const str = value => (value == null ? null : String(value));

// ---- migration -------------------------------------------------------------

async function main() {
   const dbPath = path.resolve(serverRoot, args.db ?? process.env.DB_PATH ?? 'data/cardgames.db');

   if (fs.existsSync(dbPath)) {
      if (!args.force) {
         console.error(`${dbPath} already exists. Re-run with --force to replace it.`);
         process.exit(1);
      }
      for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
   }

   let source;
   let data;
   if (args.json) {
      source = path.resolve(args.json);
      data = readFromJson(source);
   } else {
      source = args.mongo ?? process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/dev-cardgames';
      data = await readFromMongo(source);
   }

   console.info(`Source: ${source}`);
   console.info(`Target: ${dbPath}`);

   openDatabase(dbPath);

   const report = transaction(db => {
      const counts = { users: 0, games: 0, stats: 0, savedGames: 0, skipped: [] };
      const userIds = new Map();
      const gameIds = new Map();

      // Games: the schema seeds the default games, so match by name and keep the original timestamps.
      const findGame = db.prepare('SELECT id FROM games WHERE name = ?');
      const insertGame = db.prepare('INSERT INTO games (name, created_at, updated_at) VALUES (?, ?, ?)');
      const touchGame = db.prepare('UPDATE games SET created_at = ?, updated_at = ? WHERE id = ?');
      for (const g of data.games) {
         let row = findGame.get(g.name);
         if (row) touchGame.run(iso(g.createdAt), iso(g.updatedAt), row.id);
         else row = { id: insertGame.run(g.name, iso(g.createdAt), iso(g.updatedAt)).lastInsertRowid };
         gameIds.set(str(g._id), Number(row.id));
         counts.games++;
      }

      const insertUser = db.prepare(
         `INSERT INTO users (displayname, username, password, is_admin, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const u of data.users) {
         if (!u.username || !u.password) {
            counts.skipped.push(`user ${u._id}: missing username or password`);
            continue;
         }
         const { lastInsertRowid } = insertUser.run(
            u.displayname ?? u.username,
            u.username,
            u.password,
            u.isAdmin ? 1 : 0,
            iso(u.createdAt),
            iso(u.updatedAt)
         );
         userIds.set(str(u._id), Number(lastInsertRowid));
         counts.users++;
      }

      // Mongo had no unique index on (user, game); merge any duplicates by summing.
      const upsertStat = db.prepare(
         `INSERT INTO stats (user_id, game_id, total_played, total_won, descriptor, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (user_id, game_id) DO UPDATE
             SET total_played = total_played + excluded.total_played,
                 total_won    = total_won + excluded.total_won,
                 updated_at   = max(updated_at, excluded.updated_at)`
      );
      for (const s of data.stats) {
         const userId = userIds.get(str(s.user));
         const gameId = gameIds.get(str(s.game));
         if (!userId || !gameId) {
            counts.skipped.push(`stat ${s._id}: unknown user or game`);
            continue;
         }
         upsertStat.run(
            userId,
            gameId,
            num(s.totalPlayed),
            num(s.totalWon),
            s.descriptor || 'Games',
            iso(s.createdAt),
            iso(s.updatedAt)
         );
         counts.stats++;
      }

      const insertSaved = db.prepare(
         `INSERT INTO saved_games (game_id, user_id, player_cards, computer_cards, bank, bet, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const sg of data.savedgames) {
         const userId = userIds.get(str(sg.user));
         const gameId = gameIds.get(str(sg.game));
         if (!userId || !gameId) {
            counts.skipped.push(`saved game ${sg._id}: unknown user or game`);
            continue;
         }
         insertSaved.run(
            gameId,
            userId,
            JSON.stringify(sanitizeCards(sg.playerCards)), // drops Mongo's per-card _id
            JSON.stringify(sanitizeCards(sg.computerCards)),
            num(sg.bank),
            num(sg.bet),
            iso(sg.createdAt),
            iso(sg.updatedAt)
         );
         counts.savedGames++;
      }

      return counts;
   });

   closeDatabase();

   console.info(
      `Migrated ${report.users} users, ${report.games} games, ${report.stats} stats, ${report.savedGames} saved games.`
   );
   for (const line of report.skipped) console.warn(`Skipped ${line}`);
}

main().catch(error => {
   console.error(error);
   closeDatabase();
   process.exit(1);
});
