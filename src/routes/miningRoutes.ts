import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import {
  claimMining,
  completeMining,
  getMiningStatus,
  getMiningWalletSummary,
  startMining,
  updateMultiplier,
} from '../controllers/miningController.js';

const router = express.Router();

router.post('/start', authMiddleware, startMining);
router.post('/multiplier', authMiddleware, updateMultiplier);
router.post('/complete', authMiddleware, completeMining);
router.post('/claim', authMiddleware, claimMining);
router.get('/wallet-summary', authMiddleware, getMiningWalletSummary);
router.get('/status', authMiddleware, getMiningStatus);

export default router;
