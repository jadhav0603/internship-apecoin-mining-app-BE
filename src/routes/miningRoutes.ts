import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import { startMining, getMiningStatus, updateMultiplier } from '../controllers/miningController.js';

const router = express.Router();

// POST /api/mining/start      – save a new mining session to MongoDB
router.post('/start', authMiddleware, startMining);

// POST /api/mining/multiplier – change multiplier, records history entry
router.post('/multiplier', authMiddleware, updateMultiplier);

// GET  /api/mining/status     – fetch current mining data for this user
router.get('/status', authMiddleware, getMiningStatus);

export default router;