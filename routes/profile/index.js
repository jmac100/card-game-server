import express from 'express';
import { Profile, MAX_DISPLAYNAME_LENGTH } from './model.js';

/** Attaches the local profile to every API request as req.user. */
export const withProfile = (req, res, next) => {
   req.user = Profile.current();
   next();
};

const router = express.Router();

router.get('/', (req, res) => {
   res.json({ success: true, profile: req.user });
});

router.put('/', (req, res) => {
   const displayname = typeof req.body?.displayname === 'string' ? req.body.displayname.trim() : '';
   if (!displayname) {
      return res.status(400).json({ success: false, msg: 'Screen name is required' });
   }
   if (displayname.length > MAX_DISPLAYNAME_LENGTH) {
      return res
         .status(400)
         .json({ success: false, msg: `Screen name must be ${MAX_DISPLAYNAME_LENGTH} characters or fewer` });
   }
   res.json({ success: true, profile: Profile.update(req.user.id, { displayname }) });
});

export default router;
