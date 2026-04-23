import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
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

router.post('/request', authMiddleware, validateWithdrawRequestBody, handleRequestWithdraw);
router.get('/list', authMiddleware, validateWithdrawListQuery, handleGetWithdrawList);
router.get('/history', authMiddleware, validateWithdrawListQuery, handleGetWithdrawList);
router.get('/:id', authMiddleware, handleGetWithdrawById);
router.patch('/:id/status', authMiddleware, validateWithdrawStatusBody, handleUpdateWithdrawStatus);

export default router;
