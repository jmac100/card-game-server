import { getDb, now } from '../../db/index.js';

const toStat = row =>
   row && {
      id: row.id,
      game: { id: row.game_id, name: row.game_name },
      user: row.user_id,
      totalPlayed: row.total_played,
      totalWon: row.total_won,
      descriptor: row.descriptor,
      createdAt: row.created_at,
      updatedAt: row.updated_at
   };

const SELECT_WITH_GAME = `
   SELECT st.*, g.name AS game_name
     FROM stats st
     JOIN games g ON g.id = st.game_id
`;

export const Stat = {
   listForUser(userId) {
      return getDb().prepare(`${SELECT_WITH_GAME} WHERE st.user_id = ? ORDER BY g.id`).all(userId).map(toStat);
   },

   resetForUser(userId, gameId = null) {
      const db = getDb();
      return gameId === null
         ? db.prepare('DELETE FROM stats WHERE user_id = ?').run(userId).changes
         : db.prepare('DELETE FROM stats WHERE user_id = ? AND game_id = ?').run(userId, gameId).changes;
   },

   /** Adds one played game (and optionally one win) to the user's running totals. */
   record(userId, gameId, { win, descriptor = 'Games' }) {
      const won = win ? 1 : 0;
      getDb()
         .prepare(
            `INSERT INTO stats (user_id, game_id, total_played, total_won, descriptor)
             VALUES (?, ?, 1, ?, ?)
             ON CONFLICT (user_id, game_id) DO UPDATE
                SET total_played = total_played + 1,
                    total_won    = total_won + excluded.total_won,
                    updated_at   = ?`
         )
         .run(userId, gameId, won, descriptor, now());

      return toStat(getDb().prepare(`${SELECT_WITH_GAME} WHERE st.user_id = ? AND st.game_id = ?`).get(userId, gameId));
   }
};
