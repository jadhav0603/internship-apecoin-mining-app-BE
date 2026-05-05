import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import GlobalSetting from '../models/GlobalSetting.js';
import User from '../models/User.js';
import Mining from '../models/Mining.js';
import { notifyDailyRewardClaimSuccess } from '../services/appNotificationService.js';
import { getWalletBalanceSummary } from '../services/walletService.js';

const DEFAULT_FREE_REWARD_USD_VALUES = [0.0012, 0.001533, 0.0018667, 0.002, 0.0025333, 0.0030667, 0.0032];
const DAILY_REWARD_CONFIG_TITLE = 'DailyRewardsConstantValues';
const FREE_PLAN_KEY = 'Free';
const REWARD_DAYS = 7;
const STREAK_WINDOW_HOURS = 24;
const APE_COIN_USD_VALUE = 0.1;
const REWARD_DECIMAL_PLACES = 6;
const REWARD_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedFreeRewardUsdValues:
  | {
      expiresAt: number;
      values: number[];
    }
  | null = null;

const isSameUtcDay = (left: Date, right: Date) =>
  left.getUTCFullYear() === right.getUTCFullYear() &&
  left.getUTCMonth() === right.getUTCMonth() &&
  left.getUTCDate() === right.getUTCDate();

const getDiffHours = (now: Date, previous: Date) =>
  (now.getTime() - previous.getTime()) / (1000 * 60 * 60);

const getSecondsUntilNextUtcDay = (date: Date) => {
  const nextUtcMidnight = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1
  );

  return Math.max(0, Math.ceil((nextUtcMidnight - date.getTime()) / 1000));
};

const roundRewardAmount = (amount: number) =>
  Number(amount.toFixed(REWARD_DECIMAL_PLACES));

const convertUsdToApeCoins = (usdAmount: number) =>
  roundRewardAmount(usdAmount / APE_COIN_USD_VALUE);

const formatRewardAmount = (amount: number) =>
  roundRewardAmount(amount).toString();

const getRequestEmail = (req: Request) =>
  req.user?.email?.trim().toLowerCase() || null;

const normalizeRewardValues = (rawValues: unknown): number[] | null => {
  if (rawValues instanceof Map) {
    const freeRewards = rawValues.get(FREE_PLAN_KEY);
    return Array.isArray(freeRewards) ? freeRewards : null;
  }

  if (rawValues && typeof rawValues === 'object') {
    const freeRewards = (rawValues as Record<string, unknown>)[FREE_PLAN_KEY];
    return Array.isArray(freeRewards) ? (freeRewards as number[]) : null;
  }

  return null;
};

const getFreeRewardUsdValues = async (): Promise<number[]> => {
  if (
    cachedFreeRewardUsdValues &&
    cachedFreeRewardUsdValues.expiresAt > Date.now()
  ) {
    return cachedFreeRewardUsdValues.values;
  }

  const config = await GlobalSetting.findOne({
    title: DAILY_REWARD_CONFIG_TITLE,
    isActive: true,
  })
    .select({ dailyRewardValues: 1, _id: 0 })
    .lean();

  const freeRewards = normalizeRewardValues(config?.dailyRewardValues);
  if (
    Array.isArray(freeRewards) &&
    freeRewards.length === REWARD_DAYS &&
    freeRewards.every(amount => typeof amount === 'number' && amount >= 0)
  ) {
    cachedFreeRewardUsdValues = {
      values: freeRewards,
      expiresAt: Date.now() + REWARD_CONFIG_CACHE_TTL_MS,
    };
    return freeRewards;
  }

  console.warn('[rewards] Falling back to default USD reward values because the global setting is missing or invalid.');
  return DEFAULT_FREE_REWARD_USD_VALUES;
};

const getLatestClaim = async (email: string) =>
  DailyReward.findOne({ email, isActive: true })
    .sort({ claimedAt: -1 })
    .select({ day: 1, claimedAt: 1, _id: 0 })
    .lean();

const getCurrentRewardState = (
  lastClaim: { day: number; claimedAt: Date } | null,
  now: Date
) => {
  let currentDay = 1;
  let isAvailable = true;
  let nextAvailableIn = 0;

  if (!lastClaim) {
    return { currentDay, isAvailable, nextAvailableIn };
  }

  const lastClaimDate = new Date(lastClaim.claimedAt);

  if (isSameUtcDay(now, lastClaimDate)) {
    isAvailable = false;
    currentDay = lastClaim.day;
    nextAvailableIn = getSecondsUntilNextUtcDay(now);
    return { currentDay, isAvailable, nextAvailableIn };
  }

  if (getDiffHours(now, lastClaimDate) < STREAK_WINDOW_HOURS) {
    currentDay = lastClaim.day + 1;
    if (currentDay > REWARD_DAYS) {
      currentDay = 1;
    }

    return { currentDay, isAvailable, nextAvailableIn };
  }

  return { currentDay, isAvailable, nextAvailableIn };
};

export const getDailyRewards = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const freeRewardUsdValues = await getFreeRewardUsdValues();

    const lastClaim = await getLatestClaim(email);
    const now = new Date();
    const { currentDay, isAvailable, nextAvailableIn } = getCurrentRewardState(lastClaim, now);

    const rewards = freeRewardUsdValues.map((usdAmount, index) => ({
      day: index + 1,
      amount: formatRewardAmount(convertUsdToApeCoins(usdAmount)),
      locked: index + 1 !== currentDay,
    }));

    const lastMining = await Mining.findOne({ email }).sort({ createdDate: -1 }).lean();
    let isMiningRequired = true;
    if (lastMining && lastMining.miningStartTime) {
      isMiningRequired = !isSameUtcDay(now, new Date(lastMining.miningStartTime));
    }

    res.status(200).json({
      currentDay,
      lastClaimedAt: lastClaim?.claimedAt || null,
      isAvailable,
      nextAvailableIn,
      rewards,
      currency: 'APE',
      isMiningRequired,
    });
  } catch (error) {
    console.error('Error fetching rewards history:', error);
    res.status(500).json({ message: 'Server error', error });
  }
};

// ─── Rewards History (for Wallet chart) ──────────────────────────────────────

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Returns the ISO date string (YYYY-MM-DD, UTC) for a given Date. */
const toUtcDateString = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;

/** Generates the last N UTC date strings ending at (and including) today. */
const getLastNUtcDates = (n: number, today: Date): string[] => {
  const dates: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    dates.push(toUtcDateString(d));
  }
  return dates;
};

export const getRewardsHistory = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // Fetch all claimed rewards for this user
    const allClaims = await DailyReward.find({ email, status: 'claimed', isActive: true })
      .select({ amount: 1, claimedAt: 1, _id: 0 })
      .lean();

    // Sum total collected (all time)
    const totalCollected = allClaims.reduce(
      (sum, c) => sum + (typeof c.amount === 'number' ? c.amount : 0),
      0
    );

    // Build a map of UTC date → summed amount for quick lookup
    const claimsByDate = new Map<string, number>();
    for (const claim of allClaims) {
      const dateKey = toUtcDateString(new Date(claim.claimedAt));
      claimsByDate.set(dateKey, (claimsByDate.get(dateKey) ?? 0) + claim.amount);
    }

    // Build last-7-days chart data (always 7 entries, 0 for unclaimed days)
    const now = new Date();
    const last7Dates = getLastNUtcDates(7, now);

    const weekData = last7Dates.map(dateStr => {
      const dateObj = new Date(`${dateStr}T00:00:00Z`);
      const dayLabel = DAY_LABELS[dateObj.getUTCDay()];
      return {
        date: dateStr,
        dayLabel,
        totalAmount: roundRewardAmount(claimsByDate.get(dateStr) ?? 0),
      };
    });

    res.status(200).json({
      totalCollected: roundRewardAmount(totalCollected),
      weekData,
      currency: 'APE',
    });
  } catch (error) {
    console.error('Error fetching rewards history:', error);
    res.status(500).json({ message: 'Server error', error });
  }
};

// ─── Claim Daily Reward ───────────────────────────────────────────────────────

export const claimDailyReward = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const freeRewardUsdValues = await getFreeRewardUsdValues();

    const lastClaim = await getLatestClaim(email);
    const now = new Date();
    let day = 1;

    const lastMining = await Mining.findOne({ email }).sort({ createdDate: -1 }).lean();
    let hasStartedMiningToday = false;
    if (lastMining && lastMining.miningStartTime) {
      hasStartedMiningToday = isSameUtcDay(now, new Date(lastMining.miningStartTime));
    }

    if (!hasStartedMiningToday) {
      return res.status(400).json({ 
        message: "Start mining first to claim today's daily reward.",
        isMiningRequired: true 
      });
    }

    if (lastClaim) {
      const lastClaimDate = new Date(lastClaim.claimedAt);

      if (isSameUtcDay(now, lastClaimDate)) {
        return res.status(400).json({ message: 'Already claimed today' });
      }

      if (getDiffHours(now, lastClaimDate) < STREAK_WINDOW_HOURS) {
        day = lastClaim.day + 1;
        if (day > REWARD_DAYS) {
          day = 1;
        }
      }
    }

    const usdAmount = freeRewardUsdValues[day - 1];

    if (usdAmount === undefined) {
      return res.status(500).json({ message: 'Reward amount not found for the current day' });
    }

    const amount = convertUsdToApeCoins(usdAmount);

    // 3. Save record in dailyRewards
    await DailyReward.create({
      email,
      day,
      amount,
      status: 'claimed',
      claimedAt: now,
      isActive: true,
    });
    await User.updateOne(
      { email },
      {
        $set: {
          'notificationState.lastDailyRewardReminderAt': null,
        },
      },
    ).exec();

    const walletSummary = await getWalletBalanceSummary(email);
    notifyDailyRewardClaimSuccess(email, amount, day);

    res.status(200).json({
      success: true,
      day,
      amount: formatRewardAmount(amount),
      awardedAmount: amount,
      ...walletSummary,
      message: 'Reward claimed successfully',
    });
  } catch (error) {
    console.error('Error claiming reward from history:', error);
    res.status(500).json({ message: 'Server error', error });
  }
};
