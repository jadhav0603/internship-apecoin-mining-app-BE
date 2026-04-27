import express from 'express';
import authMiddleware from '../middleware/authMiddleware.js';
import {
  createTicketController,
  getTicketByIdController,
  getUserTicketsController,
} from '../controllers/ticketController.js';

const router = express.Router();

router.post('/create', authMiddleware, createTicketController);
router.get('/', authMiddleware, getUserTicketsController);
router.get('/:ticketId', authMiddleware, getTicketByIdController);

export default router;
