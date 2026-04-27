import type { IClaimHistory, IMining } from '../models/Mining.js';
import type {
  IReferralReward,
  IReferralRewardHistoryEntry,
} from '../models/ReferralReward.js';

export type TransactionType = 'reward' | 'mining' | 'referral';
export type TransactionStatus = 'claimed' | 'pending';

export type TransactionItem = {
  id: string;
  type: TransactionType;
  title: string;
  amount: number;
  status: TransactionStatus;
  date: Date;
  isCredit: boolean;
};

type RewardRecord = {
  _id: unknown;
  day?: number;
  amount?: number;
  status?: string;
  claimedAt?: Date;
  createdAt?: Date;
};

const TRANSACTION_DECIMAL_PLACES = 6;

const roundAmount = (amount: number) =>
  Number((Number.isFinite(amount) ? amount : 0).toFixed(TRANSACTION_DECIMAL_PLACES));

const buildTransactionId = (...parts: Array<string | number>) => parts.join(':');

const getSafeDate = (value: unknown, fallback: Date = new Date(0)) => {
  const date = value instanceof Date ? value : value ? new Date(value as string) : fallback;
  return Number.isNaN(date.getTime()) ? fallback : date;
};

export const mapRewardTransactions = (rewards: RewardRecord[]): TransactionItem[] =>
  rewards.map(reward => ({
    id: buildTransactionId('reward', String(reward._id)),
    type: 'reward',
    title: `Daily Reward (Day ${reward.day ?? 0})`,
    amount: roundAmount(reward.amount ?? 0),
    status: reward.status === 'claimed' ? 'claimed' : 'pending',
    date: getSafeDate(reward.claimedAt ?? reward.createdAt),
    isCredit: true,
  }));

export const mapMiningTransactions = (mining: IMining | null): TransactionItem[] => {
  if (!mining) {
    return [];
  }

  const claimedTransactions = (mining.claimHistory ?? []).map(
    (claim: IClaimHistory, index: number): TransactionItem => ({
      id: buildTransactionId('mining', String(mining._id), 'claim', index),
      type: 'mining',
      title: 'Mining Reward',
      amount: roundAmount(claim.amount ?? 0),
      status: 'claimed',
      date: getSafeDate(claim.claimedAt, getSafeDate(mining.claimDate ?? mining.lastUpdated)),
      isCredit: true,
    })
  );

  if ((mining.currentMiningPoints ?? 0) <= 0) {
    return claimedTransactions;
  }

  return [
    ...claimedTransactions,
    {
      id: buildTransactionId('mining', String(mining._id), 'pending'),
      type: 'mining',
      title: 'Mining Reward',
      amount: roundAmount(mining.currentMiningPoints ?? 0),
      status: 'pending',
      date: getSafeDate(mining.lastUpdated ?? mining.createdDate ?? mining.claimDate),
      isCredit: true,
    },
  ];
};

export const mapReferralTransactions = (
  referrals: IReferralReward[]
): TransactionItem[] =>
  referrals.flatMap(referral => {
    const invitee = referral.invitee || 'Unknown user';
    const history = referral.rewardHistory ?? [];

    if (history.length > 0) {
      return history.map(
        (entry: IReferralRewardHistoryEntry, index: number): TransactionItem => ({
          id: buildTransactionId('referral', String(referral._id), index),
          type: 'referral',
          title: `Referral Reward from ${invitee}`,
          amount: roundAmount(entry.reward ?? 0),
          status: 'claimed',
          date: getSafeDate(entry.createdAt, getSafeDate(referral.updatedAt)),
          isCredit: true,
        })
      );
    }

    return [
      {
        id: buildTransactionId('referral', String(referral._id)),
        type: 'referral',
        title: `Referral Reward from ${invitee}`,
        amount: roundAmount(referral.reward ?? 0),
        status: referral.status === 'claimed' ? 'claimed' : 'pending',
        date: getSafeDate(referral.updatedAt, getSafeDate(referral.createdAt)),
        isCredit: true,
      },
    ];
  });
