import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import accountStatusMiddleware from '../middleware/accountStatusMiddleware.js';
import {
  handleGetWithdrawById,
  handleGetWithdrawList,
  handleRequestWithdraw,
  handleUpdateWithdrawStatus,
} from '../controllers/withdrawController.js';
import {
  validateWithdrawListQuery,
  validateWithdrawRequestBody,
  validateWithdrawStatusBody,
} from '../middleware/withdrawValidation.js';

const router = express.Router();

router.use(authMiddleware, accountStatusMiddleware);

router.post('/request', validateWithdrawRequestBody, handleRequestWithdraw);
router.get('/list', validateWithdrawListQuery, handleGetWithdrawList);
router.get('/history', validateWithdrawListQuery, handleGetWithdrawList);
router.get('/:id', handleGetWithdrawById);
router.patch('/:id/status', validateWithdrawStatusBody, handleUpdateWithdrawStatus);

export default router;
