import express from 'express';
import { gameController } from './controller.js';

const router = express.Router();

router.get('/', gameController.list);

export default router;
