import express from 'express';
import { statController } from './controller.js';

const router = express.Router();

router.get('/', statController.list);
router.post('/', statController.save);
router.delete('/', statController.reset);
router.delete('/:gameId', statController.reset);

export default router;
