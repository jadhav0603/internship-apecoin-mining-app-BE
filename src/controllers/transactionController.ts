import type { Request, Response } from 'express';
import {
  getTransactionHistory as getTransactionHistoryItems,
  getTransactionHistorySummary as getTransactionHistoryMonthSummary,
} from '../services/transactionLedgerService.js';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const getRequestIdentity = (req: Request) => {
  const email = req.user?.email ? normalizeEmail(req.user.email) : null;
  const userId = typeof req.user?.uid === 'string' ? req.user.uid.trim() : null;

  if (!email || !userId) {
    return null;
  }

  return { email, userId };
};

export const getTransactionHistory = async (req: Request, res: Response) => {
  try {
    const identity = getRequestIdentity(req);

    if (!identity) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const type = typeof req.query?.type === 'string' ? req.query.type : undefined;
    const status =
      typeof req.query?.status === 'string' ? req.query.status : undefined;
    const month =
      typeof req.query?.month === 'string' ? req.query.month : undefined;
    const limit =
      typeof req.query?.limit === 'string' || typeof req.query?.limit === 'number'
        ? Number(req.query.limit)
        : undefined;

    const transactions = await getTransactionHistoryItems({
      userId: identity.userId,
      email: identity.email,
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(month ? { month } : {}),
      ...(typeof limit === 'number' && Number.isFinite(limit) ? { limit } : {}),
    });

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

export const getTransactionHistorySummary = async (
  req: Request,
  res: Response,
) => {
  try {
    const identity = getRequestIdentity(req);

    if (!identity) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const month =
      typeof req.query?.month === 'string' ? req.query.month : undefined;

    const summary = await getTransactionHistoryMonthSummary({
      userId: identity.userId,
      email: identity.email,
      ...(month ? { month } : {}),
    });

    return res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    console.error('[transactions] getTransactionHistorySummary error:', error);
    return res.status(500).json({
      message: 'Server error while fetching transaction history summary',
    });
  }
};
