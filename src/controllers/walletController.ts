import type { Request, Response } from 'express';
import { getClaimedWalletSummary } from '../services/walletService.js';

const getEmail = (req: Request) =>
  req.user?.email?.trim().toLowerCase() || null;

export const getWalletSummary = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const summary = await getClaimedWalletSummary(email);
    return res.json(summary);
  } catch (error) {
    console.error('[getWalletSummary] error:', error);
    return res.status(500).json({ message: 'wallet summary error' });
  }
};
