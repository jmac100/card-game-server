import crypto from 'node:crypto';

const safeEqual = (a, b) => {
   const bufA = Buffer.from(String(a));
   const bufB = Buffer.from(String(b));
   return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Registration is gated by an API key when one is configured (web deployment).
 * The desktop app runs without one, so anyone at the keyboard can create a local profile.
 */
export const register = (req, res, next) => {
   const { apiKey } = req.app.locals.config;
   if (!apiKey) return next();

   const token = req.header('auth-token');
   if (!token || !safeEqual(token, apiKey)) {
      return res.status(401).json({ auth: false, msg: 'Invalid API Key' });
   }
   next();
};
