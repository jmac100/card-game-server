import express from 'express';
import { authController } from './controller.js';
import { register } from '../middlewares/register.js';
import { auth, optionalAuth } from '../middlewares/auth.js';

const router = express.Router();

router.post('/register', register, authController.register);
router.post('/login', authController.login);
router.post('/user/update', auth, authController.updateUser);
router.post('/user/password', auth, authController.changePassword);
router.get('/logout', authController.logout);
router.get('/validate', optionalAuth, authController.validateUser);

export default router;
