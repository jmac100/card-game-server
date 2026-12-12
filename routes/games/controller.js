import { Game } from './model.js';
import { isUniqueViolation } from '../auth/model.js';

export const gameController = {
   list: (req, res) => {
      res.status(200).json({ success: true, games: Game.list() });
   },

   save: (req, res) => {
      if (!req.user.isAdmin) {
         return res.status(403).json({ success: false, msg: 'Only administrators can add games' });
      }

      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name) return res.status(400).json({ success: false, msg: 'Name is required' });

      try {
         res.status(201).json({ success: true, game: Game.create(name) });
      } catch (error) {
         if (isUniqueViolation(error)) {
            return res.status(409).json({ success: false, msg: `A game named ${name} already exists` });
         }
         throw error;
      }
   }
};
