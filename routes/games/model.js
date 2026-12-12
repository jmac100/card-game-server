import { getDb } from '../../db/index.js';

export const toGame = row =>
   row && {
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
      updatedAt: row.updated_at
   };

export const Game = {
   list() {
      return getDb().prepare('SELECT * FROM games ORDER BY id').all().map(toGame);
   },

   findById(id) {
      return toGame(getDb().prepare('SELECT * FROM games WHERE id = ?').get(id)) ?? null;
   },

   create(name) {
      const { lastInsertRowid } = getDb().prepare('INSERT INTO games (name) VALUES (?)').run(name);
      return Game.findById(lastInsertRowid);
   }
};
