import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import GlobalSetting from '../models/GlobalSetting.js';
import ReferralReward, {
  type ReferralRewardTrigger,
} from '../models/ReferralReward.js';
import User from '../models/User.js';
import { getMiningClaimAggregate } from '../services/miningSessionService.js';
import {
  notifyReferralJoined,
  notifyReferralRewardCredited,
} from '../services/appNotificationService.js';
import { syncFirebaseUser } from '../services/userSyncService.js';
import { getWalletBalanceSummary } from '../services/walletService.js';

const REFERRAL_SETTINGS_TITLE = 'ReferralRewardSettings';
const REFERRAL_DECIMAL_PLACES = 6;
const MAX_RETRY_ATTEMPTS = 3;
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

type ReferralStatsResponse = {
  referredBy: string | null;
  referralEarnings: number;
  referralCount: number;
  referralHistory: Array<{
    invitee: string;
    reward: number;
    sourceAmount: number;
    percentage: number;
    trigger: ReferralRewardTrigger;
    createdAt: Date;
    status: string;
    isActive: boolean;
  }>;
  weekData: Array<{
    date: string;
    dayLabel: string;
    totalAmount: number;
  }>;
  referralPercentage: number;
};

type ApplyReferralRewardResult = {
  applied: boolean;
  rewardAmount: number;
  totalUserEarnings: number;
  referralPercentage: number;
};

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const roundReferralAmount = (amount: number) =>
  Number(amount.toFixed(REFERRAL_DECIMAL_PLACES));

const getRequestEmail = (req: Request) =>
  req.user?.email ? normalizeEmail(req.user.email) : null;

const isReciprocalReferral = (
  inviteeEmail: string,
  referrerReferredBy?: string | null
) => {
  if (!referrerReferredBy) {
    return false;
  }

  return normalizeEmail(referrerReferredBy) === inviteeEmail;
};

const toUtcDateString = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(
    date.getUTCDate()
  ).padStart(2, '0')}`;

const getLastNUtcDates = (n: number, today: Date): string[] => {
  const dates: string[] = [];

  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)
    );
    dates.push(toUtcDateString(d));
  }

  return dates;
};

const addAmountToDateMap = (
  historyByDate: Map<string, number>,
  dateKey: string,
  amount: number
) => {
  historyByDate.set(
    dateKey,
    roundReferralAmount((historyByDate.get(dateKey) ?? 0) + amount)
  );
};

const isMongoDuplicateError = (error: unknown): error is { code: number } =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  typeof (error as { code?: unknown }).code === 'number' &&
  (error as { code: number }).code === 11000;

const getReferralPercentage = async () => {
  // Try new structure first
  const configByKey = await GlobalSetting.findOne({
    key: 'REFERRAL_PERCENTAGE',
    isActive: true,
  })
    .select({ value: 1, _id: 0 })
    .lean();

  if (typeof configByKey?.value === 'number') {
    return configByKey.value;
  }

  // Fallback to old structure
  const config = await GlobalSetting.findOne({
    title: REFERRAL_SETTINGS_TITLE,
    isActive: true,
  })
    .select({ referralPercentage: 1, _id: 0 })
    .lean();

  if (
    typeof config?.referralPercentage === 'number' &&
    Number.isFinite(config.referralPercentage) &&
    config.referralPercentage >= 0
  ) {
    return config.referralPercentage;
  }

  console.warn(
    '[referral] Referral percentage setting is missing or invalid. Defaulting to 0%.'
  );
  return 0;
};

const syncReferralMiningBaseline = async (email: string) => {
  const mining = await getMiningClaimAggregate(email);
  const baselineTotalEarned = roundReferralAmount(mining.totalClaimedAmount);
  const invitee = await User.findOne({ email })
    .select({ referredBy: 1, _id: 0 })
    .lean();
  const referrerEmail = invitee?.referredBy ? normalizeEmail(invitee.referredBy) : null;

  if (referrerEmail) {
    await ReferralReward.findOneAndUpdate(
      { referrer: referrerEmail, invitee: normalizeEmail(email), isActive: true },
      {
        $setOnInsert: {
          reward: 0,
          status: 'claimed',
          isActive: true,
        },
        $set: {
          isActive: true,
          ...(mining.latestMiningStartTime
            ? { miningStartTime: mining.latestMiningStartTime }
            : {}),
        },
        $max: {
          processedEarnings: baselineTotalEarned,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  return baselineTotalEarned;
};

const getTotalInviteeEarnings = async (email: string) => {
  const mining = await getMiningClaimAggregate(email);
  const minedAmount = mining.totalClaimedAmount;
  const miningStartTime = mining.latestMiningStartTime;

  return {
    totalMinedAmount: roundReferralAmount(minedAmount),
    miningStartTime,
  };
};

const syncReferrerReferralSummary = async (referrerEmail: string) => {
  const summary = await ReferralReward.aggregate<{
    referralEarnings: number;
    referralCount: number;
  }>([
    {
      $match: {
        referrer: referrerEmail,
        isActive: true,
      },
    },
    {
      $group: {
        _id: null,
        referralEarnings: { $sum: '$reward' },
        referralCount: { $addToSet: '$invitee' },
      },
    },
    {
      $project: {
        _id: 0,
        referralEarnings: 1,
        referralCount: { $size: '$referralCount' },
      },
    },
  ]);

  const referralEarnings = roundReferralAmount(summary[0]?.referralEarnings ?? 0);
  const referralCount = summary[0]?.referralCount ?? 0;

  await User.updateOne(
    { email: referrerEmail },
    {
      $set: {
        referralEarnings,
        referralCount,
      },
    }
  );

  return {
    referralEarnings,
    referralCount,
  };
};

const buildReferralStats = async (email: string): Promise<ReferralStatsResponse> => {
  const normalizedEmail = normalizeEmail(email);

  const [user, referralPercentage, referralData, actualReferralCount] = await Promise.all([
    User.findOne({ email: normalizedEmail })
      .select({ referredBy: 1, _id: 0 })
      .lean(),
    getReferralPercentage(),
    ReferralReward.aggregate<{
      summary: Array<{ referralEarnings: number; referralCount: number }>;
      history: Array<{
        invitee: string;
        reward: number;
        sourceAmount: number;
        percentage: number;
        trigger: ReferralRewardTrigger;
        createdAt: Date;
        status: string;
        isActive: boolean;
      }>;
    }>([
      {
        $match: {
          referrer: normalizedEmail,
          isActive: true,
        },
      },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                referralEarnings: { $sum: '$reward' },
                invitees: { $addToSet: '$invitee' },
              },
            },
            {
              $project: {
                _id: 0,
                referralEarnings: 1,
                referralCount: { $size: '$invitees' },
              },
            },
          ],
          history: [
            { $unwind: '$rewardHistory' },
            { $sort: { 'rewardHistory.createdAt': -1 } },
            {
              $project: {
                _id: 0,
                invitee: '$invitee',
                reward: '$rewardHistory.reward',
                sourceAmount: '$rewardHistory.sourceAmount',
                percentage: '$rewardHistory.percentage',
                trigger: '$rewardHistory.trigger',
                createdAt: '$rewardHistory.createdAt',
                status: '$status',
                isActive: '$isActive',
              },
            },
          ],
        },
      },
    ]),
    User.countDocuments({ referredBy: normalizedEmail }),
  ]);

  const summary = referralData[0]?.summary?.[0];
  const referralHistory = (referralData[0]?.history ?? []).map(entry => ({
    ...entry,
    reward: roundReferralAmount(entry.reward),
    sourceAmount: roundReferralAmount(entry.sourceAmount),
  }));

  const historyByDate = new Map<string, number>();
  for (const entry of referralHistory) {
    addAmountToDateMap(historyByDate, toUtcDateString(new Date(entry.createdAt)), entry.reward);
  }

  const last7Dates = getLastNUtcDates(7, new Date());
  const weekData = last7Dates.map(date => {
    const dateObj = new Date(`${date}T00:00:00Z`);

    return {
      date,
      dayLabel: DAY_LABELS[dateObj.getUTCDay()] ?? 'Sun',
      totalAmount: roundReferralAmount(historyByDate.get(date) ?? 0),
    };
  });

  return {
    referredBy: user?.referredBy ?? null,
    referralEarnings: roundReferralAmount(summary?.referralEarnings ?? 0),
    referralCount: actualReferralCount,
    referralHistory,
    weekData,
    referralPercentage,
  };
};

export const applyReferralReward = async (
  email: string,
  trigger: ReferralRewardTrigger = 'profile_apply',
  attempt = 0
): Promise<ApplyReferralRewardResult> => {
  const inviteeEmail = normalizeEmail(email);
  
  // Step 1: Check Referral
  const invitee = await User.findOne({ email: inviteeEmail })
    .select({ referredBy: 1, referredAt: 1, email: 1, _id: 0 })
    .lean();

  if (!invitee?.referredBy) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: 0,
      referralPercentage: 0,
    };
  }

  if (trigger === 'profile_apply' || trigger === 'signup_apply') {
    const { totalMinedAmount } = await getTotalInviteeEarnings(inviteeEmail);

    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: totalMinedAmount,
      referralPercentage: 0,
    };
  }

  const referredAt = invitee.referredAt ? new Date(invitee.referredAt) : null;

  if (!referredAt) {
    await User.updateOne(
      { email: inviteeEmail },
      {
        $set: {
          referredAt: new Date(),
        },
      }
    );
    const baselineTotalEarned = await syncReferralMiningBaseline(inviteeEmail);

    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: baselineTotalEarned,
      referralPercentage: 0,
    };
  }

  const referrerEmail = normalizeEmail(invitee.referredBy);
  const referralProgress = await ReferralReward.findOne({
    referrer: referrerEmail,
    invitee: inviteeEmail,
    isActive: true,
  })
    .select({ processedEarnings: 1, _id: 0 })
    .lean();

  // Step 2: Calculate Mining Delta (Done in caller, passed here or fetched here)
  const mining = await getMiningClaimAggregate(inviteeEmail);
  const totalEarned = roundReferralAmount(mining.totalClaimedAmount);
  const claimCreatedAt = mining.latestClaimDate ? new Date(mining.latestClaimDate) : null;

  if (!claimCreatedAt || claimCreatedAt < referredAt) {
    await syncReferralMiningBaseline(inviteeEmail);

    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: totalEarned,
      referralPercentage: 0,
    };
  }

  const delta = roundReferralAmount(totalEarned - (referralProgress?.processedEarnings ?? 0));

  if (delta <= 0) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: totalEarned,
      referralPercentage: 0,
    };
  }

  // Step 3: Get Referral Percentage (Dynamic)
  const referralPercentage = await getReferralPercentage();

  if (referralPercentage <= 0) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: totalEarned,
      referralPercentage,
    };
  }

  // Step 4: Calculate Referral Reward
  const referralReward = roundReferralAmount((delta * referralPercentage) / 100);

  if (referralReward <= 0) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: totalEarned,
      referralPercentage,
    };
  }

  // Step 5: Upsert referralReward Collection
  const rewardCreatedAt = new Date();
  await ReferralReward.findOneAndUpdate(
    { referrer: referrerEmail, invitee: inviteeEmail, isActive: true },
    {
      $set: {
        status: 'claimed',
        isActive: true,
        miningStartTime: mining.latestMiningStartTime ?? undefined,
      },
      $inc: {
        reward: referralReward,
        processedEarnings: delta,
      },
      $push: {
        rewardHistory: {
          reward: referralReward,
          sourceAmount: delta,
          percentage: referralPercentage,
          trigger,
          sourceCreatedAt: claimCreatedAt,
          createdAt: rewardCreatedAt,
        },
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  // Step 6: Update Referrer User
  await User.updateOne(
    { email: referrerEmail },
    {
      $inc: {
        referralEarnings: referralReward,
      },
    }
  );

  await syncReferrerReferralSummary(referrerEmail);
  notifyReferralRewardCredited(referrerEmail, inviteeEmail, referralReward);

  return {
    applied: true,
    rewardAmount: referralReward,
    totalUserEarnings: totalEarned,
    referralPercentage,
  };
};

export const applyReferral = async (req: Request, res: Response) => {
  try {
    const authenticatedEmail = getRequestEmail(req);
    const referralEmail =
      typeof req.body?.referralEmail === 'string'
        ? normalizeEmail(req.body.referralEmail)
        : null;

    if (!authenticatedEmail || !referralEmail) {
      return res.status(400).json({
        message: 'Authenticated email and referralEmail are required',
      });
    }
    const email = authenticatedEmail;

    if (email === referralEmail) {
      return res.status(400).json({
        message: 'You cannot use your own email as a referral',
      });
    }

    const existingInvitee = await User.findOne({ email })
      .select({ email: 1, referredBy: 1, referredAt: 1, _id: 0 })
      .lean();
    let invitee:
      | { email: string; referredBy?: string | null; referredAt?: Date | null }
      | null = existingInvitee
      ? {
          email: existingInvitee.email,
          referredBy: existingInvitee.referredBy ?? null,
          referredAt: existingInvitee.referredAt ?? null,
        }
      : null;

    if (!invitee) {
      if (!req.user?.uid || !req.user?.email) {
        return res.status(404).json({ message: 'Invitee user not found' });
      }

      const syncedUser = await syncFirebaseUser({
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.name,
        photoURL: req.user.picture,
      });

      invitee = {
        email: syncedUser.email,
        referredBy: syncedUser.referredBy ?? null,
        referredAt: syncedUser.referredAt ?? null,
      };
    }

    const referrer = await User.findOne({ email: referralEmail })
      .select({ email: 1, referredBy: 1, _id: 0 })
      .lean();

    if (!referrer) {
      return res.status(404).json({ message: 'Referrer not found' });
    }

    if (isReciprocalReferral(email, referrer.referredBy)) {
      return res.status(409).json({
        message:
          'Circular referrals are not allowed. This user is already linked to your account.',
      });
    }

    if (invitee.referredBy && normalizeEmail(invitee.referredBy) !== referralEmail) {
      return res.status(409).json({
        message: 'A referral has already been applied to this account',
      });
    }

    if (!invitee.referredBy) {
      const referredAt = new Date();

      await User.updateOne(
        { email },
        {
          $set: {
            referredBy: referralEmail,
            referredAt,
          },
        }
      );

      await syncReferralMiningBaseline(email);
      invitee.referredBy = referralEmail;
      invitee.referredAt = referredAt;
      notifyReferralJoined(referralEmail, email);
    } else if (!invitee.referredAt) {
      const referredAt = new Date();

      await User.updateOne(
        { email },
        {
          $set: {
            referredAt,
          },
        }
      );

      await syncReferralMiningBaseline(email);
      invitee.referredAt = referredAt;
    }

    const [walletSummary, referralPercentage, totalInviteeEarnings] = await Promise.all([
      getWalletBalanceSummary(email),
      getReferralPercentage(),
      getTotalInviteeEarnings(email),
    ]);

    return res.status(200).json({
      success: true,
      referredBy: referralEmail,
      referralRewardApplied: false,
      reward: 0,
      totalUserEarnings: totalInviteeEarnings.totalMinedAmount,
      referralPercentage,
      ...walletSummary,
    });
  } catch (error) {
    console.error('[referral] applyReferral error:', error);
    return res.status(500).json({
      message: 'Server error while applying referral',
    });
  }
};

export const getReferralStats = async (req: Request, res: Response) => {
  try {
    const authenticatedEmail = getRequestEmail(req);

    if (!authenticatedEmail) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const stats = await buildReferralStats(authenticatedEmail);

    return res.status(200).json({
      ...stats,
      currency: 'APE',
    });
  } catch (error) {
    console.error('[referral] getReferralStats error:', error);
    return res.status(500).json({
      message: 'Server error while fetching referral stats',
    });
  }
};
