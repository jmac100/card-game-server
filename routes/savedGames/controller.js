import { SavedGame } from './model.js';
import { Game } from '../games/model.js';

const parseId = value => {
   const id = Number(value);
   return Number.isInteger(id) && id > 0 ? id : null;
};

const notFound = (res, id) => res.status(404).json({ success: false, msg: `Game not found with id of ${id}` });

export const savedGameController = {
   save: (req, res) => {
      const { game, playerCards, computerCards, bank, bet } = req.body ?? {};
      const gameId = parseId(game);
      if (!gameId || !Game.findById(gameId)) {
         return res.status(400).json({ success: false, msg: 'Game is required' });
      }

      // The owner is always the logged-in user, never a value from the request body.
      const savedGame = SavedGame.create(req.user.id, { gameId, playerCards, computerCards, bank, bet });
      res.status(201).json({ success: true, savedGame });
   },

   update: (req, res) => {
      const id = parseId(req.params.id);
      const savedGame = id && SavedGame.updateForUser(id, req.user.id, req.body ?? {});
      if (!savedGame) return notFound(res, req.params.id);

      res.status(200).json({ success: true, savedGame });
   },

   list: (req, res) => {
      res.status(200).json({ success: true, savedGames: SavedGame.listForUser(req.user.id) });
   },

   load: (req, res) => {
      const id = parseId(req.params.id);
      const savedGame = id && SavedGame.findForUser(id, req.user.id);
      if (!savedGame) return notFound(res, req.params.id);

      res.status(200).json({ success: true, savedGame });
   },

   delete: (req, res) => {
      const id = parseId(req.params.id);
      if (!id || !SavedGame.deleteForUser(id, req.user.id)) return notFound(res, req.params.id);

      res.status(200).json({ success: true });
   }
};
