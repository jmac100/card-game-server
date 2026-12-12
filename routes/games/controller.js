import { Game } from './model.js';

export const gameController = {
   list: (req, res) => {
      res.status(200).json({ success: true, games: Game.list() });
   }
};
