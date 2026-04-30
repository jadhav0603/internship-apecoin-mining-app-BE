import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import { applyReferral, getReferralStats } from '../controllers/referralController.js';

const router = express.Router();

router.use(authMiddleware, userStatusMiddleware);

router.post('/apply', applyReferral);
router.get('/stats', getReferralStats);
router.get('/stats/:email', getReferralStats);

export default router;
