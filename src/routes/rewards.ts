import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import { getDailyRewards, claimDailyReward, getRewardsHistory } from '../controllers/rewardsController.js';

const router = express.Router();

router.use(authMiddleware, userStatusMiddleware);

router.get('/daily', getDailyRewards);
router.get('/daily/:email', getDailyRewards);
router.get('/history', getRewardsHistory);
router.get('/history/:email', getRewardsHistory);
router.post('/daily/claim', claimDailyReward);

export default router;
