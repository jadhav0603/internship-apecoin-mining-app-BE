import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import {
  getTransactionHistory,
  getTransactionHistorySummary,
} from '../controllers/transactionController.js';

const router = express.Router();

router.use(authMiddleware, userStatusMiddleware);

router.get('/history/summary', getTransactionHistorySummary);
router.get('/history', getTransactionHistory);

export default router;
