import { getDb, now } from '../../db/index.js';

// Only these card fields are persisted (mirrors the old Mongoose card schema).
const sanitizeCard = card => {
   if (!card || typeof card !== 'object') return null;
   const clean = {};
   for (const key of ['code', 'image', 'value', 'suit']) {
      if (typeof card[key] === 'string') clean[key] = card[key];
   }
   if (card.images && typeof card.images === 'object') {
      clean.images = {};
      if (typeof card.images.svg === 'string') clean.images.svg = card.images.svg;
      if (typeof card.images.png === 'string') clean.images.png = card.images.png;
   }
   return clean;
};

export const sanitizeCards = cards => (Array.isArray(cards) ? cards.map(sanitizeCard).filter(Boolean) : []);

const toNumber = (value, fallback = 0) => {
   const n = Number(value);
   return Number.isFinite(n) ? n : fallback;
};

const SELECT_WITH_RELATIONS = `
   SELECT s.*,
          g.name        AS game_name,
          u.displayname AS user_displayname,
          u.username    AS user_username
     FROM saved_games s
     JOIN games g ON g.id = s.game_id
     JOIN users u ON u.id = s.user_id
`;

const toSavedGame = row =>
   row && {
      id: row.id,
      game: { id: row.game_id, name: row.game_name },
      user: { id: row.user_id, displayname: row.user_displayname, username: row.user_username },
      playerCards: JSON.parse(row.player_cards),
      computerCards: JSON.parse(row.computer_cards),
      bank: row.bank,
      bet: row.bet,
      createdAt: row.created_at,
      updatedAt: row.updated_at
   };

export const SavedGame = {
   listForUser(userId) {
      return getDb()
         .prepare(`${SELECT_WITH_RELATIONS} WHERE s.user_id = ? ORDER BY s.updated_at DESC`)
         .all(userId)
         .map(toSavedGame);
   },

   findForUser(id, userId) {
      return toSavedGame(getDb().prepare(`${SELECT_WITH_RELATIONS} WHERE s.id = ? AND s.user_id = ?`).get(id, userId)) ?? null;
   },

   create(userId, { gameId, playerCards, computerCards, bank, bet }) {
      const { lastInsertRowid } = getDb()
         .prepare(
            `INSERT INTO saved_games (game_id, user_id, player_cards, computer_cards, bank, bet)
             VALUES (?, ?, ?, ?, ?, ?)`
         )
         .run(
            gameId,
            userId,
            JSON.stringify(sanitizeCards(playerCards)),
            JSON.stringify(sanitizeCards(computerCards)),
            toNumber(bank),
            toNumber(bet)
         );
      return SavedGame.findForUser(lastInsertRowid, userId);
   },

   updateForUser(id, userId, { playerCards, computerCards, bank, bet }) {
      const existing = SavedGame.findForUser(id, userId);
      if (!existing) return null;

      getDb()
         .prepare(
            `UPDATE saved_games
                SET player_cards = ?, computer_cards = ?, bank = ?, bet = ?, updated_at = ?
              WHERE id = ? AND user_id = ?`
         )
         .run(
            JSON.stringify(playerCards === undefined ? existing.playerCards : sanitizeCards(playerCards)),
            JSON.stringify(computerCards === undefined ? existing.computerCards : sanitizeCards(computerCards)),
            toNumber(bank, existing.bank),
            toNumber(bet, existing.bet),
            now(),
            id,
            userId
         );
      return SavedGame.findForUser(id, userId);
   },

   deleteForUser(id, userId) {
      return getDb().prepare('DELETE FROM saved_games WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
   }
};
