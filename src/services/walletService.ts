import type { ClientSession } from 'mongoose';
import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import ReferralReward from '../models/ReferralReward.js';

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

const sumMiningClaimHistory = (
  mining:
    | {
        status?: 'mining' | 'claimed' | 'withdrawn';
        withdrawnAt?: Date | null;
        withdrawalDate?: Date | null;
        claimHistory?: Array<{
          amount?: number;
          claimedAt?: Date;
        }>;
      }
    | null,
  mode: 'claimed' | 'withdrawn'
) => {
  if (!mining) {
    return 0;
  }

  const lastWithdrawnAt = mining.withdrawnAt ?? mining.withdrawalDate ?? null;
  const lastWithdrawnTime =
    lastWithdrawnAt instanceof Date ? lastWithdrawnAt.getTime() : null;

  return roundWalletAmount(
    (mining.claimHistory ?? []).reduce((sum, claim) => {
      const amount = typeof claim?.amount === 'number' ? claim.amount : 0;
      const claimedAt =
        claim?.claimedAt instanceof Date ? claim.claimedAt : claim?.claimedAt ? new Date(claim.claimedAt) : null;

      if (!claimedAt || Number.isNaN(claimedAt.getTime())) {
        return sum;
      }

      const isWithdrawnClaim =
        lastWithdrawnTime !== null && claimedAt.getTime() <= lastWithdrawnTime;

      if (mode === 'claimed' && isWithdrawnClaim) {
        return sum;
      }

      if (mode === 'withdrawn' && !isWithdrawnClaim) {
        return sum;
      }

      return sum + amount;
    }, 0)
  );
};

const sumClaimedMiningBalance = (
  mining:
    | {
        status?: 'mining' | 'claimed' | 'withdrawn';
        withdrawnAt?: Date | null;
        withdrawalDate?: Date | null;
        claimHistory?: Array<{
          amount?: number;
          claimedAt?: Date;
        }>;
      }
    | null
) => {
  if (!mining || mining.status !== 'claimed') {
    return 0;
  }

  return sumMiningClaimHistory(mining, 'claimed');
};

const sumWithdrawnMiningBalance = (
  mining:
    | {
        withdrawnAt?: Date | null;
        withdrawalDate?: Date | null;
        claimHistory?: Array<{
          amount?: number;
          claimedAt?: Date;
        }>;
      }
    | null
) => {
  if (!mining) {
    return 0;
  }

  return sumMiningClaimHistory(mining, 'withdrawn');
};

export const getWalletBalanceSummary = async (
  email: string,
): Promise<WalletBalanceSummary> => {
  const normalizedEmail = normalizeEmail(email);

  const [mining, claimedRewardsSummary, withdrawnRewardsSummary, claimedReferralSummary, withdrawnReferralSummary] =
    await Promise.all([
      Mining.findOne({ email: normalizedEmail })
        .select({ status: 1, withdrawnAt: 1, withdrawalDate: 1, claimHistory: 1, _id: 0 })
        .lean<{
          status?: 'mining' | 'claimed' | 'withdrawn';
          withdrawnAt?: Date | null;
          withdrawalDate?: Date | null;
          claimHistory?: Array<{
            amount?: number;
            claimedAt?: Date;
          }>;
        } | null>(),
      DailyReward.aggregate<{ totalRewards: number }>([
        {
          $match: {
            email: normalizedEmail,
            status: 'claimed',
          },
        },
        {
          $group: {
            _id: null,
            totalRewards: { $sum: '$amount' },
          },
        },
      ]),
      DailyReward.aggregate<{ totalRewards: number }>([
        {
          $match: {
            email: normalizedEmail,
            status: 'withdrawn',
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
          },
        },
        {
          $group: {
            _id: null,
            totalReferral: { $sum: '$reward' },
          },
        },
      ]),
      ReferralReward.aggregate<{ totalReferral: number }>([
        {
          $match: {
            referrer: normalizedEmail,
            status: 'withdrawn',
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

  const miningBalance = sumClaimedMiningBalance(mining);
  const withdrawnMiningBalance = sumWithdrawnMiningBalance(mining);
  const rewardsBalance = roundWalletAmount(claimedRewardsSummary[0]?.totalRewards ?? 0);
  const withdrawnRewardsBalance = roundWalletAmount(
    withdrawnRewardsSummary[0]?.totalRewards ?? 0
  );
  const referralBalance = roundWalletAmount(
    claimedReferralSummary[0]?.totalReferral ?? 0,
  );
  const withdrawnReferralBalance = roundWalletAmount(
    withdrawnReferralSummary[0]?.totalReferral ?? 0,
  );
  const totalEarnedBalance = roundWalletAmount(
    miningBalance +
      withdrawnMiningBalance +
      rewardsBalance +
      withdrawnRewardsBalance +
      referralBalance +
      withdrawnReferralBalance,
  );
  const withdrawnBalance = roundWalletAmount(
    withdrawnMiningBalance + withdrawnRewardsBalance + withdrawnReferralBalance,
  );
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
    currency: 'APE',
  };
};

export const getClaimedBalanceBreakdown = async (
  email: string,
  options: ClaimedBalanceOptions = {},
): Promise<ClaimedWalletSummary> => {
  const normalizedEmail = normalizeEmail(email);
  const { session } = options;

  const [mining, rewardSummary, referralSummary] = await Promise.all([
    Mining.findOne({ email: normalizedEmail })
      .select({
        status: 1,
        withdrawnAt: 1,
        withdrawalDate: 1,
        claimHistory: 1,
      })
      .session(session ?? null)
      .lean<{
        status?: 'mining' | 'claimed' | 'withdrawn';
        withdrawnAt?: Date | null;
        withdrawalDate?: Date | null;
        claimHistory?: Array<{
          amount?: number;
          claimedAt?: Date;
        }>;
      } | null>(),
    DailyReward.aggregate<{ totalReward: number }>([
      {
        $match: {
          email: normalizedEmail,
          status: 'claimed',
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

  const miningBalance = sumClaimedMiningBalance(mining);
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
