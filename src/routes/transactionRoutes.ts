import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import { getTransactionHistory } from '../controllers/transactionController.js';

const router = express.Router();

router.use(authMiddleware, userStatusMiddleware);

router.get('/history', getTransactionHistory);

export default router;
