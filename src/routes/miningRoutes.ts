import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import {
  claimMining,
  completeMining,
  getMiningStatus,
  startMining,
  updateMultiplier,
} from '../controllers/miningController.js';

const router = express.Router();

router.post('/start', authMiddleware, startMining);
router.post('/multiplier', authMiddleware, updateMultiplier);
router.post('/complete', authMiddleware, completeMining);
router.post('/claim', authMiddleware, claimMining);
router.get('/status', authMiddleware, getMiningStatus);

export default router;
