import jwt from 'jsonwebtoken';
import { User, toPublicUser, isUniqueViolation, MIN_PASSWORD_LENGTH } from './model.js';

const SESSION_MS = 24 * 60 * 60 * 1000;

const setSessionCookie = (req, res, userId) => {
   const { secret, tokenName, secureCookies } = req.app.locals.config;
   const token = jwt.sign({ id: userId }, secret, { expiresIn: SESSION_MS / 1000 });
   res.cookie(tokenName, token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: SESSION_MS,
      secure: secureCookies
   });
};

const isNonEmptyString = value => typeof value === 'string' && value.trim().length > 0;

const loginFailed = res => res.status(401).json({ auth: false, msg: 'Login Failed' });

export const authController = {
   register: async (req, res) => {
      const { displayname, username, password } = req.body ?? {};
      const errors = [];
      if (!isNonEmptyString(displayname)) errors.push('Display name is required');
      if (!isNonEmptyString(username)) errors.push('Username is required');
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH)
         errors.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      if (errors.length) return res.status(400).json({ auth: false, msg: errors.join('. '), errors });

      try {
         // isAdmin is never accepted from the request body.
         const user = await User.create({ displayname: displayname.trim(), username: username.trim(), password });
         setSessionCookie(req, res, user.id);
         return res.status(201).json({ auth: true, user: toPublicUser(user) });
      } catch (error) {
         if (isUniqueViolation(error)) {
            return res.status(409).json({ auth: false, msg: 'That username is already taken' });
         }
         throw error;
      }
   },

   login: async (req, res) => {
      const { username, password } = req.body ?? {};
      if (!isNonEmptyString(username) || typeof password !== 'string') return loginFailed(res);

      const user = User.findByUsername(username.trim());
      if (!(await User.comparePassword(user, password))) return loginFailed(res);

      setSessionCookie(req, res, user.id);
      return res.status(200).json({ auth: true, user: toPublicUser(user) });
   },

   updateUser: async (req, res) => {
      const { displayname, username } = req.body?.user ?? {};
      if (!isNonEmptyString(displayname) || !isNonEmptyString(username)) {
         return res.status(400).json({ auth: true, msg: 'Display name and username are required' });
      }

      try {
         const updated = User.update(req.user.id, { displayname: displayname.trim(), username: username.trim() });
         return res.json({ auth: true, user: toPublicUser(updated) });
      } catch (error) {
         if (isUniqueViolation(error)) {
            return res.status(409).json({ auth: true, msg: 'That username is already taken' });
         }
         throw error;
      }
   },

   changePassword: async (req, res) => {
      const { currentPassword, newPassword } = req.body?.auth ?? {};
      const user = User.findById(req.user.id);

      if (!(await User.comparePassword(user, currentPassword))) {
         return res.status(400).json({ success: false, msg: 'Invalid credentials' });
      }
      if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
         return res
            .status(400)
            .json({ success: false, msg: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });
      }

      await User.setPassword(user.id, newPassword);
      return res.json({ success: true });
   },

   validateUser: (req, res) => {
      // hasUsers lets a fresh install open on the registration form.
      res.json({ user: req.user ?? null, hasUsers: User.hasAny() });
   },

   logout: (req, res) => {
      const { tokenName, secureCookies } = req.app.locals.config;
      res.clearCookie(tokenName, { httpOnly: true, sameSite: 'lax', secure: secureCookies });
      res.json({ auth: false });
   }
};
