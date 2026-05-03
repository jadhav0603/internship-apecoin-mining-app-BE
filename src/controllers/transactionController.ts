import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import ReferralReward from '../models/ReferralReward.js';
import { getMiningClaimStatus } from '../utils/miningClaimHistory.js';

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const getRequestEmail = (req: Request) =>
  req.user?.email ? normalizeEmail(req.user.email) : null;

type TransactionHistoryType = 'mining' | 'reward' | 'referral';
type TransactionHistoryStatus = 'mining' | 'claimed' | 'withdrawn';

type TransactionHistoryItem = {
  id: string;
  type: TransactionHistoryType;
  title: string;
  amount: number;
  status: TransactionHistoryStatus;
  date: Date;
  isCredit: true;
};

const TRANSACTION_DECIMAL_PLACES = 6;
const VALID_TYPES = new Set<TransactionHistoryType>([
  'mining',
  'reward',
  'referral',
]);
const VALID_STATUSES = new Set<TransactionHistoryStatus>([
  'mining',
  'claimed',
  'withdrawn',
]);

const roundAmount = (value: number) =>
  Number(
    (Number.isFinite(value) ? value : 0).toFixed(TRANSACTION_DECIMAL_PLACES)
  );

const toSafeDate = (value: unknown, fallback = new Date(0)) => {
  const date =
    value instanceof Date ? value : value ? new Date(value as string) : fallback;

  return Number.isNaN(date.getTime()) ? fallback : date;
};

const normalizeTypeFilter = (value: unknown): TransactionHistoryType | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalizedValue = value.trim().toLowerCase() as TransactionHistoryType;
  return VALID_TYPES.has(normalizedValue) ? normalizedValue : undefined;
};

const normalizeStatusFilter = (
  value: unknown
): TransactionHistoryStatus | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalizedValue = value.trim().toLowerCase() as TransactionHistoryStatus;
  return VALID_STATUSES.has(normalizedValue) ? normalizedValue : undefined;
};

const normalizeHistoryStatus = (
  value: unknown,
  fallback: TransactionHistoryStatus
): TransactionHistoryStatus => {
  if (typeof value !== 'string') {
    return fallback;
  }

  const normalizedValue = value.trim().toLowerCase() as TransactionHistoryStatus;
  return VALID_STATUSES.has(normalizedValue) ? normalizedValue : fallback;
};

export const getTransactionHistory = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const typeFilter = normalizeTypeFilter(req.query?.type);
    const statusFilter = normalizeStatusFilter(req.query?.status);

    const [miningRecords, rewards, referralRewards] = await Promise.all([
      Mining.find({ email })
        .select({
          status: 1,
          withdrawnAt: 1,
          withdrawalDate: 1,
          WithdrawId: 1,
          currentMiningPoints: 1,
          claimHistory: 1,
          claimDate: 1,
          lastUpdated: 1,
          createdDate: 1,
          miningStartTime: 1,
        })
        .lean(),
      DailyReward.find({ email })
        .select({
          day: 1,
          amount: 1,
          status: 1,
          claimedAt: 1,
          createdAt: 1,
        })
        .lean(),
      ReferralReward.find({ referrer: email })
        .select({
          invitee: 1,
          reward: 1,
          status: 1,
          rewardHistory: 1,
          createdAt: 1,
          updatedAt: 1,
        })
        .lean(),
    ]);

    const miningTransactions: TransactionHistoryItem[] = miningRecords.flatMap(
      mining => {
        const fallbackDate = toSafeDate(
          mining.claimDate ?? mining.lastUpdated ?? mining.createdDate
        );
        const claimItems = (mining.claimHistory ?? [])
          .map((claim, index): TransactionHistoryItem | null => {
            const amount = roundAmount(claim.amount ?? 0);
            if (amount <= 0) {
              return null;
            }

            return {
              id: `mining:${String(mining._id)}:claim:${index}`,
              type: 'mining',
              title: 'Mining Reward',
              amount,
              status: getMiningClaimStatus(claim, mining),
              date: toSafeDate(claim.claimedAt, fallbackDate),
              isCredit: true,
            };
          })
          .filter(
            (item): item is TransactionHistoryItem => item !== null
          );

        const activeMiningAmount = roundAmount(mining.currentMiningPoints ?? 0);
        if (normalizeHistoryStatus(mining.status, 'mining') !== 'mining' || activeMiningAmount <= 0) {
          return claimItems;
        }

        return [
          ...claimItems,
          {
            id: `mining:${String(mining._id)}:active`,
            type: 'mining',
            title: 'Mining Reward',
            amount: activeMiningAmount,
            status: 'mining',
            date: toSafeDate(
              mining.lastUpdated ?? mining.miningStartTime ?? mining.createdDate,
              new Date()
            ),
            isCredit: true,
          },
        ];
      }
    );

    const rewardTransactions: TransactionHistoryItem[] = rewards
      .flatMap(reward => {
        const amount = roundAmount(reward.amount ?? 0);
        if (amount <= 0) {
          return [];
        }

        return [
          {
            id: `reward:${String(reward._id)}`,
            type: 'reward' as const,
            title: `Daily Reward (Day ${reward.day ?? 0})`,
            amount,
            status: normalizeHistoryStatus(reward.status, 'claimed'),
            date: toSafeDate(reward.claimedAt),
            isCredit: true as const,
          },
        ];
      });

    const referralTransactions: TransactionHistoryItem[] = referralRewards.flatMap(
      referral => {
        const invitee = referral.invitee || 'Unknown user';
        const history = referral.rewardHistory ?? [];
        const referralStatus = normalizeHistoryStatus(referral.status, 'claimed');

        if (history.length > 0) {
          return history
            .map((entry, index): TransactionHistoryItem | null => {
              const amount = roundAmount(entry.reward ?? 0);
              if (amount <= 0) {
                return null;
              }

              return {
                id: `referral:${String(referral._id)}:${index}`,
                type: 'referral',
                title: `Referral Reward from ${invitee}`,
                amount,
                status: referralStatus,
                date: toSafeDate(
                  entry.createdAt,
                  toSafeDate(referral.updatedAt, toSafeDate(referral.createdAt))
                ),
                isCredit: true,
              };
            })
            .filter(
              (item): item is TransactionHistoryItem => item !== null
            );
        }

        const amount = roundAmount(referral.reward ?? 0);
        if (amount <= 0) {
          return [];
        }

        return [
          {
            id: `referral:${String(referral._id)}`,
            type: 'referral' as const,
            title: `Referral Reward from ${invitee}`,
            amount,
            status: referralStatus,
            date: toSafeDate(referral.updatedAt, toSafeDate(referral.createdAt)),
            isCredit: true as const,
          },
        ];
      }
    );

    const transactions = [
      ...miningTransactions,
      ...rewardTransactions,
      ...referralTransactions,
    ]
      .filter(transaction => !typeFilter || transaction.type === typeFilter)
      .filter(
        transaction => !statusFilter || transaction.status === statusFilter
      )
      .sort((left, right) => right.date.getTime() - left.date.getTime());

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
