import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import accountStatusMiddleware from '../middleware/accountStatusMiddleware.js';
import {
  claimMining,
  getMiningStatus,
  getMiningWalletSummary,
  startMining,
  stopMiningSession,
  updateMultiplier,
} from '../controllers/miningController.js';

const router = express.Router();

router.use(authMiddleware, accountStatusMiddleware);

router.post('/start', startMining);
router.post('/stop', stopMiningSession);
router.post('/multiplier', updateMultiplier);
router.post('/claim', claimMining);
// router.post('/complete', claimMining);
router.get('/wallet-summary', getMiningWalletSummary);
router.get('/status', getMiningStatus);

export default router;
