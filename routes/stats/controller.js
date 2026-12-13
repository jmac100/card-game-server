import { Stat } from './model.js';
import { Game } from '../games/model.js';

const DESCRIPTORS = new Set(['Games', 'Hands']);

/** A whole number of at least `min`, or null. */
const wholeNumber = (value, min) => (Number.isInteger(value) && value >= min ? value : null);

export const statController = {
   save: (req, res) => {
      const { gameId, win, descriptor, score, seconds } = req.body ?? {};
      const game = Game.findById(Number(gameId));
      if (!game) return res.status(400).json({ success: false, msg: 'Game is required' });

      // Stats are always recorded against the logged-in user.
      const { stat, records } = Stat.record(req.user.id, game.id, {
         win: win === true,
         descriptor: DESCRIPTORS.has(descriptor) ? descriptor : 'Games',
         score: wholeNumber(score, 0),
         seconds: wholeNumber(seconds, 1)
      });
      res.status(201).json({ success: true, stat, records });
   },

   list: (req, res) => {
      res.status(200).json({ success: true, stats: Stat.listForUser(req.user.id) });
   },

   /** Clears all statistics, or just one game's when :gameId is given. */
   reset: (req, res) => {
      const gameId = req.params.gameId === undefined ? null : Number(req.params.gameId);
      if (gameId !== null && !Game.findById(gameId)) {
         return res.status(404).json({ success: false, msg: 'Game not found' });
      }
      const removed = Stat.resetForUser(req.user.id, gameId);
      res.status(200).json({ success: true, removed });
   }
};
