import express from 'express';
import { getDailyRewards, claimDailyReward, getRewardsHistory } from '../controllers/rewardsController.js';

const router = express.Router();

router.get('/daily/:email', getDailyRewards);
router.get('/history/:email', getRewardsHistory);
router.post('/daily/claim', claimDailyReward);

export default router;
