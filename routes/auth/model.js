import bcrypt from 'bcryptjs';
import { getDb, now } from '../../db/index.js';

const SALT_ROUNDS = 10;
export const MIN_PASSWORD_LENGTH = 6;

/** Shape returned to clients: never includes the password hash. */
export const toPublicUser = row =>
   row && {
      id: row.id,
      displayname: row.displayname,
      username: row.username,
      isAdmin: Boolean(row.is_admin),
      createdAt: row.created_at,
      updatedAt: row.updated_at
   };

export const User = {
   findById(id) {
      return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;
   },

   hasAny() {
      return Boolean(getDb().prepare('SELECT 1 FROM users LIMIT 1').get());
   },

   /** Case-insensitive exact match (the column is COLLATE NOCASE). */
   findByUsername(username) {
      return getDb().prepare('SELECT * FROM users WHERE username = ?').get(String(username)) ?? null;
   },

   async create({ displayname, username, password, isAdmin = false }) {
      const hash = await bcrypt.hash(password, SALT_ROUNDS);
      const { lastInsertRowid } = getDb()
         .prepare('INSERT INTO users (displayname, username, password, is_admin) VALUES (?, ?, ?, ?)')
         .run(displayname, username, hash, isAdmin ? 1 : 0);
      return User.findById(lastInsertRowid);
   },

   update(id, { displayname, username }) {
      getDb()
         .prepare('UPDATE users SET displayname = ?, username = ?, updated_at = ? WHERE id = ?')
         .run(displayname, username, now(), id);
      return User.findById(id);
   },

   async setPassword(id, password) {
      const hash = await bcrypt.hash(password, SALT_ROUNDS);
      getDb().prepare('UPDATE users SET password = ?, updated_at = ? WHERE id = ?').run(hash, now(), id);
   },

   comparePassword(user, candidate) {
      if (!user || typeof candidate !== 'string') return Promise.resolve(false);
      return bcrypt.compare(candidate, user.password);
   }
};

export const isUniqueViolation = error =>
   /UNIQUE constraint failed/i.test(error?.message ?? '');
