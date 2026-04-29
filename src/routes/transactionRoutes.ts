import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import accountStatusMiddleware from '../middleware/accountStatusMiddleware.js';
import { getTransactionHistory } from '../controllers/transactionController.js';

const router = express.Router();

router.use(authMiddleware, accountStatusMiddleware);

router.get('/history', getTransactionHistory);

export default router;
