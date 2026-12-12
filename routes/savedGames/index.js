import express from 'express';
import { savedGameController } from './controller.js';

const router = express.Router();

router.get('/', savedGameController.list);
router.get('/:id', savedGameController.load);
router.post('/', savedGameController.save);
router.post('/update/:id', savedGameController.update);
router.delete('/:id', savedGameController.delete);

export default router;
