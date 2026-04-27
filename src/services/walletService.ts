import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import ReferralReward from '../models/ReferralReward.js';
import Withdraw from '../models/Withdraw.js';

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

export const getWalletBalanceSummary = async (
  email: string,
): Promise<WalletBalanceSummary> => {
  const normalizedEmail = normalizeEmail(email);

  const [mining, rewardsSummary, referralSummary, withdrawSummary] =
    await Promise.all([
      Mining.findOne({ email: normalizedEmail })
        .select({ totalEarned: 1, _id: 0 })
        .lean(),
      DailyReward.aggregate<{ totalRewards: number }>([
        {
          $match: {
            email: normalizedEmail,
            isActive: true,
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
      ReferralReward.aggregate<{ totalReferral: number }>([
        {
          $match: {
            referrer: normalizedEmail,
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
      Withdraw.aggregate<{ totalWithdrawn: number }>([
        {
          $match: {
            email: normalizedEmail,
          },
        },
        {
          $group: {
            _id: null,
            totalWithdrawn: { $sum: '$amount' },
          },
        },
      ]),
    ]);

  const miningBalance = roundWalletAmount(mining?.totalEarned ?? 0);
  const rewardsBalance = roundWalletAmount(rewardsSummary[0]?.totalRewards ?? 0);
  const referralBalance = roundWalletAmount(
    referralSummary[0]?.totalReferral ?? 0,
  );
  const totalEarnedBalance = roundWalletAmount(
    miningBalance + rewardsBalance + referralBalance,
  );
  const withdrawnBalance = roundWalletAmount(
    withdrawSummary[0]?.totalWithdrawn ?? 0,
  );
  const walletBalance = roundWalletAmount(
    Math.max(0, totalEarnedBalance - withdrawnBalance),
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

