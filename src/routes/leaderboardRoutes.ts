import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import { getLeaderboard } from '../controllers/leaderboardController.js';

const router = express.Router();

// GET /api/leaderboard  — requires auth
router.get('/', authMiddleware, getLeaderboard);

export default router;
