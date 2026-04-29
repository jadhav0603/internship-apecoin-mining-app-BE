import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import accountStatusMiddleware from '../middleware/accountStatusMiddleware.js';
import { getDailyRewards, claimDailyReward, getRewardsHistory } from '../controllers/rewardsController.js';

const router = express.Router();

router.use(authMiddleware, accountStatusMiddleware);

router.get('/daily/:email', getDailyRewards);
router.get('/history/:email', getRewardsHistory);
router.post('/daily/claim', claimDailyReward);

export default router;
