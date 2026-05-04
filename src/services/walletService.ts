import type { ClientSession } from 'mongoose';
import DailyReward from '../models/DailyReward.js';
import ReferralReward from '../models/ReferralReward.js';
import { getMiningAmountSummary } from './miningSessionService.js';

const WALLET_DECIMAL_PLACES = 6;

const roundWalletAmount = (amount: number) =>
  Number((Number.isFinite(amount) ? amount : 0).toFixed(WALLET_DECIMAL_PLACES));

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export type WalletBalanceSummary = {
  miningBalance: number;
  rewardsBalance: number;
  referralBalance: number;
  totalEarnedBalance: number;
  withdrawnBalance: number;
  walletBalance: number;
  totalBalance: number;
  miningAmount: number;
  rewardAmount: number;
  referralAmount: number;
  currency: 'APE';
};

export type ClaimedWalletSummary = {
  totalBalance: number;
  mining: number;
  reward: number;
  referral: number;
};

type ClaimedBalanceOptions = {
  session?: ClientSession;
};

export const getWalletBalanceSummary = async (
  email: string,
): Promise<WalletBalanceSummary> => {
  const normalizedEmail = normalizeEmail(email);

  const [miningSummary, claimedRewardsSummary, claimedReferralSummary] = await Promise.all([
    getMiningAmountSummary(normalizedEmail),
    DailyReward.aggregate<{ totalRewards: number }>([
      {
        $match: {
          email: normalizedEmail,
          status: 'claimed',
          isActive: true,
        },
      },
      {
        $group: {
          _id: null,
          totalRewards: { $sum: '$amount' },
        },
      },
    ]),
    ReferralReward.aggregate<{ totalReferral: number }>([
      {
        $match: {
          referrer: normalizedEmail,
          status: 'claimed',
          isActive: true,
        },
      },
      {
        $group: {
          _id: null,
          totalReferral: { $sum: '$reward' },
        },
      },
    ]),
  ]);

  const miningBalance = miningSummary.claimedBalance;
  const rewardsBalance = roundWalletAmount(claimedRewardsSummary[0]?.totalRewards ?? 0);
  const referralBalance = roundWalletAmount(
    claimedReferralSummary[0]?.totalReferral ?? 0,
  );
  const totalEarnedBalance = roundWalletAmount(
    miningBalance + rewardsBalance + referralBalance,
  );
  const withdrawnBalance = 0;
  const walletBalance = roundWalletAmount(
    miningBalance + rewardsBalance + referralBalance,
  );

  return {
    miningBalance,
    rewardsBalance,
    referralBalance,
    totalEarnedBalance,
    withdrawnBalance,
    walletBalance,
    totalBalance: walletBalance,
    miningAmount: miningBalance,
    rewardAmount: rewardsBalance,
    referralAmount: referralBalance,
    currency: 'APE',
  };
};

export const getClaimedBalanceBreakdown = async (
  email: string,
  options: ClaimedBalanceOptions = {},
): Promise<ClaimedWalletSummary> => {
  const normalizedEmail = normalizeEmail(email);
  const { session } = options;

  const [miningSummary, rewardSummary, referralSummary] = await Promise.all([
    getMiningAmountSummary(normalizedEmail, session ? { session } : {}),
    DailyReward.aggregate<{ totalReward: number }>([
      {
        $match: {
          email: normalizedEmail,
          status: 'claimed',
          isActive: true,
        },
      },
      {
        $group: {
          _id: null,
          totalReward: { $sum: '$amount' },
        },
      },
    ]).session(session ?? null),
    ReferralReward.aggregate<{ totalReferral: number }>([
      {
        $match: {
          referrer: normalizedEmail,
          status: 'claimed',
          isActive: true,
        },
      },
      {
        $group: {
          _id: null,
          totalReferral: { $sum: '$reward' },
        },
      },
    ]).session(session ?? null),
  ]);

  const miningBalance = miningSummary.claimedBalance;
  const reward = roundWalletAmount(rewardSummary[0]?.totalReward ?? 0);
  const referral = roundWalletAmount(referralSummary[0]?.totalReferral ?? 0);
  const totalBalance = roundWalletAmount(miningBalance + reward + referral);

  return {
    totalBalance,
    mining: miningBalance,
    reward,
    referral,
  };
};

export const getClaimedWalletSummary = async (
  email: string,
): Promise<ClaimedWalletSummary> => {
  return getClaimedBalanceBreakdown(email);
};
