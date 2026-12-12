import { getDb, now } from '../../db/index.js';

export const MAX_DISPLAYNAME_LENGTH = 40;

const toProfile = row =>
   row && {
      id: row.id,
      displayname: row.displayname,
      createdAt: row.created_at,
      updatedAt: row.updated_at
   };

/**
 * The app is single-player: there is exactly one local profile and no login.
 * It is the existing user row (the migrated one, when there is one), created on first use otherwise.
 * The username/password columns are left over from the old multi-user web app and are no longer used.
 */
export const Profile = {
   current() {
      const db = getDb();
      let row = db.prepare('SELECT * FROM users ORDER BY is_admin DESC, id LIMIT 1').get();
      if (!row) {
         db.prepare("INSERT INTO users (displayname, username, password, is_admin) VALUES ('Player', 'player', '', 1)").run();
         row = db.prepare('SELECT * FROM users ORDER BY id LIMIT 1').get();
      }
      return toProfile(row);
   },

   update(id, { displayname }) {
      getDb().prepare('UPDATE users SET displayname = ?, updated_at = ? WHERE id = ?').run(displayname, now(), id);
      return toProfile(getDb().prepare('SELECT * FROM users WHERE id = ?').get(id));
   }
};
