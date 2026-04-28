import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import GlobalSetting from '../models/GlobalSetting.js';
import Mining from '../models/Mining.js';
import ReferralReward, {
  type ReferralRewardTrigger,
} from '../models/ReferralReward.js';
import User from '../models/User.js';
import { recordClaimedReferralTransaction } from '../services/transactionLedgerService.js';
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

const getTotalInviteeEarnings = async (email: string) => {
  const mining = await Mining.findOne({ email })
    .select({ totalEarned: 1, miningStartTime: 1, _id: 0 })
    .lean();

  const minedAmount = typeof mining?.totalEarned === 'number' ? mining.totalEarned : 0;
  const miningStartTime = mining?.miningStartTime ?? null;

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

const resolveApplyTrigger = (source: unknown): ReferralRewardTrigger =>
  source === 'signup' ? 'signup_apply' : 'profile_apply';

export const applyReferralReward = async (
  email: string,
  trigger: ReferralRewardTrigger = 'profile_apply',
  attempt = 0
): Promise<ApplyReferralRewardResult> => {
  const inviteeEmail = normalizeEmail(email);
  
  // Step 1: Check Referral
  const invitee = await User.findOne({ email: inviteeEmail })
    .select({ referredBy: 1, email: 1, _id: 0 })
    .lean();

  if (!invitee?.referredBy) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: 0,
      referralPercentage: 0,
    };
  }

  const referrerEmail = normalizeEmail(invitee.referredBy);

  // Step 2: Calculate Mining Delta (Done in caller, passed here or fetched here)
  const mining = await Mining.findOne({ email: inviteeEmail })
    .select({ totalEarned: 1, previousTotalEarned: 1, miningStartTime: 1, _id: 0 })
    .lean();

  if (!mining) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: 0,
      referralPercentage: 0,
    };
  }

  const delta = roundReferralAmount((mining.totalEarned ?? 0) - (mining.previousTotalEarned ?? 0));

  if (delta <= 0) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: mining.totalEarned,
      referralPercentage: 0,
    };
  }

  // Step 3: Get Referral Percentage (Dynamic)
  const referralPercentage = await getReferralPercentage();

  if (referralPercentage <= 0) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: mining.totalEarned,
      referralPercentage,
    };
  }

  // Step 4: Calculate Referral Reward
  const referralReward = roundReferralAmount((delta * referralPercentage) / 100);

  if (referralReward <= 0) {
    return {
      applied: false,
      rewardAmount: 0,
      totalUserEarnings: mining.totalEarned,
      referralPercentage,
    };
  }

  // Step 5: Upsert referralReward Collection
  const rewardCreatedAt = new Date();
  const referralRecord = await ReferralReward.findOneAndUpdate(
    { referrer: referrerEmail, invitee: inviteeEmail },
    {
      $set: {
        status: 'claimed',
        isActive: true,
        miningStartTime: mining.miningStartTime ?? undefined,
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

  const referrerUser = await User.findOne({ email: referrerEmail })
    .select({ uid: 1, _id: 0 })
    .lean();
  if (referrerUser?.uid) {
    await recordClaimedReferralTransaction({
      email: referrerEmail,
      userId: referrerUser.uid,
      referralId: String(referralRecord._id),
      entryId: rewardCreatedAt.toISOString(),
      invitee: inviteeEmail,
      amount: referralReward,
      createdAt: rewardCreatedAt,
      trigger,
    });
  }

  // Step 7: Save Delta Reference (Update mining doc - handled by caller or here)
  await Mining.updateOne(
    { email: inviteeEmail },
    {
      $set: {
        previousTotalEarned: mining.totalEarned,
      },
    }
  );

  await syncReferrerReferralSummary(referrerEmail);

  return {
    applied: true,
    rewardAmount: referralReward,
    totalUserEarnings: mining.totalEarned,
    referralPercentage,
  };
};

export const applyReferral = async (req: Request, res: Response) => {
  try {
    const authenticatedEmail = getRequestEmail(req);
    const bodyEmail =
      typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : null;
    const referralEmail =
      typeof req.body?.referralEmail === 'string'
        ? normalizeEmail(req.body.referralEmail)
        : null;

    const email = authenticatedEmail ?? bodyEmail;

    if (!email || !referralEmail) {
      return res.status(400).json({
        message: 'Both email and referralEmail are required',
      });
    }

    if (authenticatedEmail && bodyEmail && authenticatedEmail !== bodyEmail) {
      return res.status(403).json({
        message: 'You can only apply a referral code for your own account',
      });
    }

    if (email === referralEmail) {
      return res.status(400).json({
        message: 'You cannot use your own email as a referral',
      });
    }

    const existingInvitee = await User.findOne({ email })
      .select({ email: 1, referredBy: 1, _id: 0 })
      .lean();
    let invitee: { email: string; referredBy?: string | null } | null = existingInvitee
      ? {
          email: existingInvitee.email,
          referredBy: existingInvitee.referredBy ?? null,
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
      await User.updateOne(
        { email },
        {
          $set: {
            referredBy: referralEmail,
          },
        }
      );
    }

    const referralResult = await applyReferralReward(
      email,
      resolveApplyTrigger(req.body?.source)
    );

    const walletSummary = await getWalletBalanceSummary(email);

    return res.status(200).json({
      success: true,
      referredBy: referralEmail,
      referralRewardApplied: referralResult.applied,
      reward: referralResult.rewardAmount,
      totalUserEarnings: referralResult.totalUserEarnings,
      referralPercentage: referralResult.referralPercentage,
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
    const paramEmail =
      typeof req.params?.email === 'string' ? normalizeEmail(req.params.email) : null;

    if (!authenticatedEmail || !paramEmail) {
      return res.status(400).json({ message: 'Email is required' });
    }

    if (authenticatedEmail !== paramEmail) {
      return res.status(403).json({
        message: 'You can only view referral stats for your own account',
      });
    }

    const stats = await buildReferralStats(paramEmail);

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
