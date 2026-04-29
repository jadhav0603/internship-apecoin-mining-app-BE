import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import {
  claimMining,
  getMiningStatus,
  getMiningWalletSummary,
  startMining,
  stopMiningSession,
  updateMultiplier,
} from '../controllers/miningController.js';

const router = express.Router();

router.use(authMiddleware, userStatusMiddleware);

router.post('/start', startMining);
router.post('/stop', stopMiningSession);
router.post('/multiplier', updateMultiplier);
router.post('/claim', claimMining);
// router.post('/complete', claimMining);
router.get('/wallet-summary', getMiningWalletSummary);
router.get('/status', getMiningStatus);

export default router;
