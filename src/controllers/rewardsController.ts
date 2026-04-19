import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import GlobalSetting from '../models/GlobalSetting.js';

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
  DailyReward.findOne({ email })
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
    const email = Array.isArray(req.params.email)
      ? req.params.email[0]
      : req.params.email;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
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

    res.status(200).json({
      currentDay,
      lastClaimedAt: lastClaim?.claimedAt || null,
      isAvailable,
      nextAvailableIn,
      rewards,
      currency: 'APE',
    });
  } catch (error) {
    console.error('Error fetching rewards history:', error);
    res.status(500).json({ message: 'Server error', error });
  }
};

export const claimDailyReward = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const freeRewardUsdValues = await getFreeRewardUsdValues();

    const lastClaim = await getLatestClaim(email);
    const now = new Date();
    let day = 1;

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

    res.status(200).json({
      success: true,
      day,
      amount: formatRewardAmount(amount),
      awardedAmount: amount,
      currency: 'APE',
      message: 'Reward claimed successfully',
    });
  } catch (error) {
    console.error('Error claiming reward from history:', error);
    res.status(500).json({ message: 'Server error', error });
  }
};
