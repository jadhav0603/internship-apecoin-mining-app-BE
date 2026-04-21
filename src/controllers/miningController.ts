import type { Request, Response } from 'express';
import Mining from '../models/Mining.js';
import User from '../models/User.js';
import { applyReferralReward } from './referralController.js';

const MINING_DECIMAL_PLACES = 6;
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const getSessionEndTime = (mining: any) => {
  const totalSeconds = (mining.selectedHour ?? 1) * 3600;
  return new Date(new Date(mining.miningStartTime).getTime() + totalSeconds * 1000);
};

const roundMiningAmount = (amount: number) =>
  Number(amount.toFixed(MINING_DECIMAL_PLACES));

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

const getClaimablePoints = (mining: any) =>
  mining.multiplierHistory.reduce(
    (sum: number, entry: any) => sum + (entry.earnedPoints ?? 0),
    0
  );

const getRatePerSecond = (mining: any, multiplier: number) => {
  const dollarToBonkRate = mining.dollarToBonkRate ?? 0.00000604;
  if (!dollarToBonkRate) {
    return 0;
  }

  const rateValue = (mining.baseDollarValue ?? 0.002) / dollarToBonkRate;
  return (rateValue * multiplier) / 3600;
};

const addAmountToDateMap = (historyByDate: Map<string, number>, dateKey: string, amount: number) => {
  if (amount <= 0) {
    return;
  }

  historyByDate.set(
    dateKey,
    roundMiningAmount((historyByDate.get(dateKey) ?? 0) + amount)
  );
};

const addEarnedPointsByDate = (
  historyByDate: Map<string, number>,
  startTime: Date,
  endTime: Date,
  ratePerSecond: number
) => {
  let cursorMs = startTime.getTime();
  const endMs = endTime.getTime();

  while (cursorMs < endMs) {
    const cursor = new Date(cursorMs);
    const nextUtcMidnight = Date.UTC(
      cursor.getUTCFullYear(),
      cursor.getUTCMonth(),
      cursor.getUTCDate() + 1
    );
    const segmentEndMs = Math.min(endMs, nextUtcMidnight);
    const durationSeconds = Math.max(0, (segmentEndMs - cursorMs) / 1000);

    addAmountToDateMap(
      historyByDate,
      toUtcDateString(cursor),
      durationSeconds * ratePerSecond
    );

    cursorMs = segmentEndMs;
  }
};

const buildClaimHistoryByDate = (mining: any) => {
  const historyByDate = new Map<string, number>();
  let claimedTotal = 0;

  for (const claim of mining.claimHistory ?? []) {
    const amount = typeof claim?.amount === 'number' ? claim.amount : 0;
    if (!claim?.claimedAt || amount <= 0) {
      continue;
    }

    addAmountToDateMap(historyByDate, toUtcDateString(new Date(claim.claimedAt)), amount);
    claimedTotal += amount;
  }

  const persistedTotalEarned = typeof mining.totalEarned === 'number' ? mining.totalEarned : 0;
  const legacyClaimDelta = Math.max(0, persistedTotalEarned - claimedTotal);

  if (legacyClaimDelta > 0) {
    const fallbackClaimDate = mining.claimDate ? new Date(mining.claimDate) : new Date();
    addAmountToDateMap(
      historyByDate,
      toUtcDateString(fallbackClaimDate),
      legacyClaimDelta
    );
    claimedTotal += legacyClaimDelta;
  }

  return {
    historyByDate,
    claimedTotal: roundMiningAmount(claimedTotal),
  };
};

const buildCurrentSessionHistoryByDate = (mining: any, now: Date) => {
  const historyByDate = new Map<string, number>();

  for (const entry of mining.multiplierHistory ?? []) {
    if (!entry?.startTime) {
      continue;
    }

    const startTime = new Date(entry.startTime);
    const rawEndTime = entry.endTime
      ? new Date(entry.endTime)
      : mining.miningStartTime
        ? new Date(Math.min(now.getTime(), getSessionEndTime(mining).getTime()))
        : now;
    const endTime = new Date(Math.max(rawEndTime.getTime(), startTime.getTime()));

    if (endTime.getTime() <= startTime.getTime()) {
      continue;
    }

    addEarnedPointsByDate(
      historyByDate,
      startTime,
      endTime,
      getRatePerSecond(mining, entry.multiplier ?? 1)
    );
  }

  return historyByDate;
};

const getHistoryMapTotal = (historyByDate: Map<string, number>) =>
  roundMiningAmount(
    Array.from(historyByDate.values()).reduce((sum, amount) => sum + amount, 0)
  );

const mergeHistoryMaps = (
  targetHistory: Map<string, number>,
  sourceHistory: Map<string, number>
) => {
  sourceHistory.forEach((amount, dateKey) => {
    addAmountToDateMap(targetHistory, dateKey, amount);
  });
};

const getRequestEmail = (req: Request) => req.user?.email ?? null;

const closeOpenMultiplierEntry = (mining: any, closeTime: Date) => {
  const openIndex = mining.multiplierHistory.findIndex((h: any) => h.endTime === null);

  if (openIndex === -1 || !mining.multiplierHistory[openIndex]) {
    return false;
  }

  const openEntry = mining.multiplierHistory[openIndex];
  const startTime = new Date(openEntry.startTime);
  const safeCloseTime = new Date(Math.max(closeTime.getTime(), startTime.getTime()));
  const durationSeconds = Math.max(
    0,
    Math.floor((safeCloseTime.getTime() - startTime.getTime()) / 1000)
  );

  const RATE_VALUE = mining.baseDollarValue / mining.dollarToBonkRate;
  const ratePerSecond = (RATE_VALUE * openEntry.multiplier) / 3600;
  const earnedPoints = durationSeconds * ratePerSecond;

  mining.multiplierHistory[openIndex].endTime = safeCloseTime;
  mining.multiplierHistory[openIndex].duration = durationSeconds;
  mining.multiplierHistory[openIndex].earnedPoints = earnedPoints;
  mining.lastUpdated = safeCloseTime;

  return true;
};

const finalizeExpiredMiningSession = async (mining: any) => {
  if (!mining?.miningStartTime || mining.status !== 'mining') {
    return false;
  }

  const sessionEndTime = getSessionEndTime(mining);
  if (Date.now() < sessionEndTime.getTime()) {
    return false;
  }

  const didCloseEntry = closeOpenMultiplierEntry(mining, sessionEndTime);
  if (!didCloseEntry) {
    return false;
  }

  mining.status = 'idle';
  mining.isActive = false;
  mining.currentMiningPoints = getClaimablePoints(mining);
  await mining.save();
  return true;
};

/**
 * POST /api/mining/start
 * Called when the user taps "Start Mining" on the frontend.
 * Creates or updates the Mining document for this user.
 */
export const startMining = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const {
      selectedHour = 1,
      selectedMiningPower = '0 - 0',
      speed = '1 KH/s',
      baseDollarValue = 0.002,
      dollarToBonkRate = 0.00000604,
    } = req.body;

    const now = new Date();

    const RATE_VALUE = baseDollarValue / dollarToBonkRate;
    const bonkPerHour = RATE_VALUE;
    const bonkPerSecond = bonkPerHour / 3600;
    const totalSeconds = selectedHour * 3600;
    const expectedPoints = bonkPerSecond * totalSeconds;

    const miningData = {
      email,
      multiplier: 1,
      status: 'mining',
      miningStartTime: now,
      currentMultiplierStartTime: now,
      currentMiningPoints: 0,
      selectedHour,
      selectedMiningPower,
      isActive: true,
      speed,
      baseDollarValue,
      dollarToBonkRate,
      adsWatchedCount: 0,
      isPaidPlan: false,
      dollarPlanPerSec: 0,
      lastUpdated: now,
      multiplierHistory: [
        {
          multiplier: 1,
          startTime: now,
          endTime: null,
          earnedPoints: 0,
          expectedPoints,
          duration: 0,
          adWatched: false,
        },
      ],
    };

    const mining = await Mining.findOneAndUpdate(
      { email },
      { $set: miningData },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    try {
      await applyReferralReward(email, 'mining_start');
    } catch (referralError) {
      console.error('[miningController] failed to apply referral reward on start:', referralError);
    }

    return res.status(200).json({ success: true, mining });
  } catch (error) {
    console.error('[miningController] startMining error:', error);
    return res.status(500).json({ message: 'Server error while starting mining' });
  }
};

/**
 * POST /api/mining/multiplier
 * Called when the user changes the multiplier during an active mining session.
 */
export const updateMultiplier = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const { multiplier: newMultiplier } = req.body;

    if (!newMultiplier || typeof newMultiplier !== 'number') {
      return res.status(400).json({ message: 'multiplier is required and must be a number' });
    }

    const mining = await Mining.findOne({ email });

    if (!mining) {
      return res.status(404).json({ message: 'No mining session found' });
    }

    if (mining.status !== 'mining') {
      return res.status(400).json({ message: 'No active mining session' });
    }

    const now = new Date();
    const sessionEndTime = getSessionEndTime(mining);

    if (now.getTime() >= sessionEndTime.getTime()) {
      await finalizeExpiredMiningSession(mining);
      return res.status(400).json({
        message: 'Mining session has already completed',
        mining,
      });
    }

    closeOpenMultiplierEntry(mining, now);

    const totalSeconds = mining.selectedHour * 3600;
    const elapsedTotal = Math.floor(
      (now.getTime() - new Date(mining.miningStartTime).getTime()) / 1000
    );
    const remainingSeconds = Math.max(0, totalSeconds - elapsedTotal);
    const RATE_VALUE = mining.baseDollarValue / mining.dollarToBonkRate;
    const newRatePerSecond = (RATE_VALUE * newMultiplier) / 3600;
    const expectedPoints = remainingSeconds * newRatePerSecond;

    mining.multiplierHistory.push({
      multiplier: newMultiplier,
      startTime: now,
      endTime: null,
      earnedPoints: 0,
      expectedPoints,
      duration: 0,
      adWatched: false,
    } as any);

    mining.multiplier = newMultiplier;
    mining.currentMultiplierStartTime = now;
    mining.lastUpdated = now;

    await mining.save();

    return res.status(200).json({ success: true, mining });
  } catch (error) {
    console.error('[miningController] updateMultiplier error:', error);
    return res.status(500).json({ message: 'Server error while updating multiplier' });
  }
};

/**
 * GET /api/mining/status
 * Returns the current mining document for the authenticated user.
 */
export const getMiningStatus = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });

    if (!mining) {
      return res.status(404).json({ message: 'No mining session found' });
    }

    await finalizeExpiredMiningSession(mining);

    return res.status(200).json({ success: true, mining });
  } catch (error) {
    console.error('[miningController] getMiningStatus error:', error);
    return res.status(500).json({ message: 'Server error while fetching mining status' });
  }
};

/**
 * GET /api/mining/wallet-summary
 * Returns the mining total plus the last 7 UTC days of mining history for the wallet.
 */
export const getMiningWalletSummary = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const now = new Date();
    const last7Dates = getLastNUtcDates(7, now);

    const mining = await Mining.findOne({ email });

    if (!mining) {
      return res.status(200).json({
        success: true,
        miningTotal: 0,
        miningHistory: last7Dates.map(date => {
          const dateObj = new Date(`${date}T00:00:00Z`);
          return {
            date,
            dayLabel: DAY_LABELS[dateObj.getUTCDay()],
            totalAmount: 0,
          };
        }),
        currency: 'APE',
      });
    }

    await finalizeExpiredMiningSession(mining);

    const { historyByDate, claimedTotal } = buildClaimHistoryByDate(mining);
    const includeUnclaimedSession = mining.status !== 'claimed';

    let currentSessionTotal = 0;
    if (includeUnclaimedSession) {
      const currentSessionHistory = buildCurrentSessionHistoryByDate(mining, now);

      if (
        getHistoryMapTotal(currentSessionHistory) <= 0 &&
        (mining.currentMiningPoints ?? 0) > 0
      ) {
        const fallbackDate = mining.lastUpdated
          ? new Date(mining.lastUpdated)
          : now;
        addAmountToDateMap(
          currentSessionHistory,
          toUtcDateString(fallbackDate),
          mining.currentMiningPoints
        );
      }

      currentSessionTotal = getHistoryMapTotal(currentSessionHistory);
      mergeHistoryMaps(historyByDate, currentSessionHistory);
    }

    const miningHistory = last7Dates.map(date => {
      const dateObj = new Date(`${date}T00:00:00Z`);
      return {
        date,
        dayLabel: DAY_LABELS[dateObj.getUTCDay()],
        totalAmount: roundMiningAmount(historyByDate.get(date) ?? 0),
      };
    });

    return res.status(200).json({
      success: true,
      miningTotal: roundMiningAmount(claimedTotal + currentSessionTotal),
      miningHistory,
      currency: 'APE',
    });
  } catch (error) {
    console.error('[miningController] getMiningWalletSummary error:', error);
    return res
      .status(500)
      .json({ message: 'Server error while fetching mining wallet summary' });
  }
};

/**
 * POST /api/mining/complete
 * Closes the last open multiplier entry when the countdown ends on the client.
 */
export const completeMining = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });

    if (!mining) {
      return res.status(404).json({ message: 'No mining session found' });
    }

    const sessionEndTime = getSessionEndTime(mining);
    const closeTime = Date.now() >= sessionEndTime.getTime() ? sessionEndTime : new Date();
    const didCloseEntry = closeOpenMultiplierEntry(mining, closeTime);

    if (didCloseEntry) {
      mining.status = 'idle';
      mining.isActive = false;
      mining.currentMiningPoints = getClaimablePoints(mining);
      await mining.save();
    }

    return res.status(200).json({ success: true, mining });
  } catch (error) {
    console.error('[miningController] completeMining error:', error);
    return res.status(500).json({ message: 'Server error while completing mining' });
  }
};

/**
 * POST /api/mining/claim
 * Marks the finished mining session as claimed after the user collects it.
 */
export const claimMining = async (req: Request, res: Response) => {
  try {
    const email = getRequestEmail(req);

    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });

    if (!mining) {
      return res.status(404).json({ message: 'No mining session found' });
    }

    await finalizeExpiredMiningSession(mining);

    if (mining.status !== 'idle' || (mining.currentMiningPoints ?? 0) <= 0) {
      return res.status(400).json({ message: 'No claimable mining reward found' });
    }

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const earnedCoins = mining.currentMiningPoints ?? 0;
    const earnedUsd = earnedCoins * mining.dollarToBonkRate;
    const claimTime = new Date();

    user.usdBalance = (user.usdBalance ?? 0) + earnedUsd;

    mining.totalEarned = (mining.totalEarned ?? 0) + earnedCoins;
    mining.currentMiningPoints = 0;
    mining.status = 'claimed';
    mining.isActive = false;
    mining.lastUpdated = claimTime;
    mining.claimDate = claimTime;
    mining.claimHistory.push({
      amount: earnedCoins,
      claimedAt: claimTime,
    } as any);

    await user.save();
    await mining.save();

    try {
      await applyReferralReward(email, 'mining_claim');
    } catch (referralError) {
      console.error('[miningController] failed to apply referral reward on claim:', referralError);
    }

    return res.status(200).json({ success: true, mining, balance: user.usdBalance });
  } catch (error) {
    console.error('[miningController] claimMining error:', error);
    return res.status(500).json({ message: 'Server error while claiming mining reward' });
  }
};
