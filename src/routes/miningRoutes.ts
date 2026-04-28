import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import {
  claimMining,
  getMiningStatus,
  getMiningWalletSummary,
  startMining,
  stopMiningSession,
  updateMultiplier,
} from '../controllers/miningController.js';

const router = express.Router();

router.post('/start', authMiddleware, startMining);
router.post('/stop', authMiddleware, stopMiningSession);
router.post('/multiplier', authMiddleware, updateMultiplier);
router.post('/claim', authMiddleware, claimMining);
// router.post('/complete', authMiddleware, claimMining);
router.get('/wallet-summary', authMiddleware, getMiningWalletSummary);
router.get('/status', authMiddleware, getMiningStatus);

export default router;
