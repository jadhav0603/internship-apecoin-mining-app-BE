import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import userStatusMiddleware from '../middleware/userStatusMiddleware.js';
import { getWalletSummary } from '../controllers/walletController.js';
import { handleRequestWithdraw } from '../controllers/withdrawController.js';
import { validateWithdrawRequestBody } from '../middleware/withdrawValidation.js';

const router = express.Router();

router.use(authMiddleware, userStatusMiddleware);

router.get('/summary', getWalletSummary);
router.post('/withdraw', validateWithdrawRequestBody, handleRequestWithdraw);

export default router;
