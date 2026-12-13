import { getDb, now } from '../../db/index.js';

const toStat = row =>
   row && {
      id: row.id,
      game: { id: row.game_id, name: row.game_name },
      user: row.user_id,
      totalPlayed: row.total_played,
      totalWon: row.total_won,
      descriptor: row.descriptor,
      bestScore: row.best_score,
      bestTime: row.best_time,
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

   /**
    * Adds one played game (and optionally one win) to the user's running totals. A win can carry a
    * score and a time in seconds, which replace the personal bests when they beat them.
    * Returns the updated stat and which bests the game set.
    */
   record(userId, gameId, { win, descriptor = 'Games', score = null, seconds = null }) {
      const db = getDb();
      const won = win ? 1 : 0;
      if (!won) score = seconds = null;
      const before = db.prepare('SELECT best_score, best_time FROM stats WHERE user_id = ? AND game_id = ?').get(userId, gameId);

      db.prepare(
         `INSERT INTO stats (user_id, game_id, total_played, total_won, descriptor, best_score, best_time)
          VALUES (?, ?, 1, ?, ?, ?, ?)
          ON CONFLICT (user_id, game_id) DO UPDATE
             SET total_played = total_played + 1,
                 total_won    = total_won + excluded.total_won,
                 best_score   = MAX(COALESCE(best_score, excluded.best_score), COALESCE(excluded.best_score, best_score)),
                 best_time    = MIN(COALESCE(best_time, excluded.best_time), COALESCE(excluded.best_time, best_time)),
                 updated_at   = ?`
      ).run(userId, gameId, won, descriptor, score, seconds, now());

      const stat = toStat(db.prepare(`${SELECT_WITH_GAME} WHERE st.user_id = ? AND st.game_id = ?`).get(userId, gameId));
      const records = {
         score: score !== null && (before?.best_score == null || score > before.best_score),
         time: seconds !== null && (before?.best_time == null || seconds < before.best_time)
      };
      return { stat, records };
   }
};
