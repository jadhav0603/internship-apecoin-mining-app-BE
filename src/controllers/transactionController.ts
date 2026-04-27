import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import ReferralReward from '../models/ReferralReward.js';
import {
  mapMiningTransactions,
  mapReferralTransactions,
  mapRewardTransactions,
} from '../utils/transactionHelpers.js';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const getRequestEmail = (req: Request) =>
  req.user?.email ? normalizeEmail(req.user.email) : null;

export const getTransactionHistory = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const [rewards, mining, referrals] = await Promise.all([
      DailyReward.find({ email })
        .select({ day: 1, amount: 1, status: 1, claimedAt: 1, createdAt: 1 })
        .lean(),
      Mining.findOne({ email })
        .select({
          claimHistory: 1,
          currentMiningPoints: 1,
          claimDate: 1,
          lastUpdated: 1,
          createdDate: 1,
        }),
      ReferralReward.find({
        // Referral rewards belong only to the referrer and should not appear
        // as credited transactions for the invited user.
        referrer: email,
      })
        .select({
          invitee: 1,
          reward: 1,
          status: 1,
          rewardHistory: 1,
          createdAt: 1,
          updatedAt: 1,
        }),
    ]);

    const transactions = [
      ...mapRewardTransactions(rewards),
      ...mapMiningTransactions(mining),
      ...mapReferralTransactions(referrals),
    ].sort((left, right) => right.date.getTime() - left.date.getTime());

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
