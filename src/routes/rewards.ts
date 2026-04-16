import express from 'express';
import { getDailyRewards, claimDailyReward } from '../controllers/rewardsController.js';

const router = express.Router();

router.get('/daily/:email', getDailyRewards);
router.post('/daily/claim', claimDailyReward);

export default router;
