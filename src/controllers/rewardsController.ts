import type { Request, Response } from 'express';
import DailyReward from '../models/DailyReward.js';
import GlobalSetting from '../models/GlobalSetting.js';

const DEFAULT_FREE_REWARDS = [0.014, 0.017, 0.021, 0.023, 0.029, 0.035, 0.036];
const DAILY_REWARD_CONFIG_TITLE = 'DailyRewardsConstantValues';
const FREE_PLAN_KEY = 'Free';
const REWARD_DAYS = 7;
const STREAK_WINDOW_HOURS = 48;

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

const getFreeRewards = async (): Promise<number[]> => {
  const config = await GlobalSetting.findOne({
    title: DAILY_REWARD_CONFIG_TITLE,
    isActive: true,
  });

  const freeRewards = normalizeRewardValues(config?.dailyRewardValues);
  if (
    Array.isArray(freeRewards) &&
    freeRewards.length === REWARD_DAYS &&
    freeRewards.every(amount => typeof amount === 'number' && amount >= 0)
  ) {
    return freeRewards;
  }

  console.warn('[rewards] Falling back to default reward values because the global setting is missing or invalid.');
  return DEFAULT_FREE_REWARDS;
};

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
    const { email } = req.params;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    const freeRewards = await getFreeRewards();

    const lastClaim = await DailyReward.findOne({ email }).sort({ claimedAt: -1 });
    const now = new Date();
    const { currentDay, isAvailable, nextAvailableIn } = getCurrentRewardState(lastClaim, now);

    const rewards = freeRewards.map((amount, index) => ({
      day: index + 1,
      amount: amount.toString(),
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

    const freeRewards = await getFreeRewards();

    const lastClaim = await DailyReward.findOne({ email }).sort({ claimedAt: -1 });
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

    const amount = freeRewards[day - 1];

    if (amount === undefined) {
      return res.status(500).json({ message: 'Reward amount not found for the current day' });
    }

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
      amount,
      awardedAmount: amount,
      currency: 'APE',
      message: 'Reward claimed successfully',
    });
  } catch (error) {
    console.error('Error claiming reward from history:', error);
    res.status(500).json({ message: 'Server error', error });
  }
};
