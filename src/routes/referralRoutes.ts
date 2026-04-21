import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import { applyReferral, getReferralStats } from '../controllers/referralController.js';

const router = express.Router();

router.post('/apply', authMiddleware, applyReferral);
router.get('/stats/:email', authMiddleware, getReferralStats);

export default router;
