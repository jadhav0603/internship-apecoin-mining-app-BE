import type { Request, Response } from 'express';
import { getTransactionHistory as getLedgerTransactionHistory } from '../services/transactionLedgerService.js';

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const normalizeUserId = (userId: string) => userId.trim();

const getRequestEmail = (req: Request) =>
  req.user?.email ? normalizeEmail(req.user.email) : null;
const getRequestUserId = (req: Request) =>
  req.user?.uid ? normalizeUserId(req.user.uid) : null;

export const getTransactionHistory = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);
    const userId = getRequestUserId(req);

    if (!email || !userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const filters: {
      userId: string;
      email: string;
      type?: string;
      status?: string;
    } = {
      userId,
      email,
    };

    if (typeof req.query?.type === 'string') {
      filters.type = req.query.type;
    }

    if (typeof req.query?.status === 'string') {
      filters.status = req.query.status;
    }

    const transactions = await getLedgerTransactionHistory(filters);

    return res.status(200).json({
      success: true,
      data: transactions,
    });
  } catch (error) {
    console.error('[transactions] getTransactionHistory error:', error);
    return res.status(500).json({
      message: 'Server error while fetching transaction history',
    });
  }
};
