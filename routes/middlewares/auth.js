import jwt from 'jsonwebtoken';
import { User, toPublicUser } from '../auth/model.js';

/** Resolves the logged-in user from the session cookie, or null. */
const resolveUser = req => {
   const { secret, tokenName } = req.app.locals.config;
   const token = req.cookies?.[tokenName];
   if (!token) return null;

   try {
      const { id } = jwt.verify(token, secret);
      return toPublicUser(User.findById(id)) ?? null;
   } catch {
      return null;
   }
};

export const auth = (req, res, next) => {
   const user = resolveUser(req);
   if (!user) {
      return res.status(401).json({
         auth: false,
         msg: 'You must be logged in to perform this action'
      });
   }
   req.user = user;
   next();
};

/** Like `auth`, but lets anonymous requests through with req.user = null. */
export const optionalAuth = (req, res, next) => {
   req.user = resolveUser(req);
   next();
};
