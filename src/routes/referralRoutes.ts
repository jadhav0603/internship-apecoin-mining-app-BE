import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import accountStatusMiddleware from '../middleware/accountStatusMiddleware.js';
import { applyReferral, getReferralStats } from '../controllers/referralController.js';

const router = express.Router();

router.use(authMiddleware, accountStatusMiddleware);

router.post('/apply', applyReferral);
router.get('/stats/:email', getReferralStats);

export default router;
