import type { Request, Response } from 'express';
import Mining from '../models/Mining.js';
import type { IMining } from '../models/Mining.js';
import User from '../models/User.js';
import GlobalSetting from '../models/GlobalSetting.js';
import { applyReferralReward } from './referralController.js';
import { getWalletBalanceSummary } from '../services/walletService.js';
import {
  notifyMiningClaimSuccess,
  notifyMiningStarted,
  notifyMiningStopped,
} from '../services/appNotificationService.js';

const MINING_DECIMAL_PLACES = 6;
const DEFAULT_BASE_DOLLAR_VALUE = 0.002;
const DEFAULT_DOLLAR_TO_BONK_RATE = 0.1;

const round = (n: number) => Number(n.toFixed(MINING_DECIMAL_PLACES));

const getEmail = (req: Request) =>
  req.user?.email?.trim().toLowerCase() || null;

const getSessionEndTime = (mining: IMining) => {
  const totalSec = (mining.selectedHour || 1) * 3600;
  return new Date(new Date(mining.miningStartTime).getTime() + totalSec * 1000);
};

const getRemainingSeconds = (mining: IMining) => {
  if (!mining.miningStartTime) {
    return 0;
  }

  const endTime = getSessionEndTime(mining);
  return Math.max(0, Math.floor((endTime.getTime() - Date.now()) / 1000));
};

const normalizeString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const isFreeMiningPlan = (selectedMiningPower: unknown) => {
  if (
    selectedMiningPower &&
    typeof selectedMiningPower === 'object' &&
    !Array.isArray(selectedMiningPower)
  ) {
    const plan = selectedMiningPower as Record<string, unknown>;
    const monthValue = normalizeString(plan.month).toLowerCase();
    const priceValue =
      typeof plan.price === 'string' || typeof plan.price === 'number'
        ? String(plan.price).trim()
        : '';

    return monthValue === 'free' || priceValue === '0' || priceValue === '0000';
  }

  const normalizedValue = normalizeString(selectedMiningPower)
    .replace(/\s+/g, '')
    .toLowerCase();

  return (
    normalizedValue === '0-0' ||
    normalizedValue === '1kh/s-free' ||
    normalizedValue.includes('free')
  );
};

const normalizeSelectedMiningPower = (selectedMiningPower: unknown) => {
  if (typeof selectedMiningPower === 'string' && selectedMiningPower.trim()) {
    return selectedMiningPower.trim();
  }

  if (
    selectedMiningPower &&
    typeof selectedMiningPower === 'object' &&
    !Array.isArray(selectedMiningPower)
  ) {
    const plan = selectedMiningPower as Record<string, unknown>;
    const label = normalizeString(plan.label);
    const speed = normalizeString(plan.speed);
    const month = normalizeString(plan.month);

    if (label) {
      return label;
    }

    if (speed && month) {
      return `${speed} - ${month}`;
    }
  }

  return isFreeMiningPlan(selectedMiningPower) ? '1 KH/s - Free' : '0 - 0';
};

const getDollarToBonkRate = (mining: Pick<IMining, 'dollarToBonkRate'>, apeDollarValue: number) => {
  if (apeDollarValue > 0) {
    return apeDollarValue;
  }

  if (mining.dollarToBonkRate > 0) {
    return mining.dollarToBonkRate;
  }

  return DEFAULT_DOLLAR_TO_BONK_RATE;
};

const getBaseDollarValue = (mining: Pick<IMining, 'baseDollarValue'>) =>
  mining.baseDollarValue > 0 ? mining.baseDollarValue : DEFAULT_BASE_DOLLAR_VALUE;

const getPlanRatePerSecond = (
  mining: Pick<IMining, 'isPaidPlan' | 'dollarPlanPerSec' | 'selectedMiningPower'>,
) => {
  if (!mining.isPaidPlan || isFreeMiningPlan(mining.selectedMiningPower)) {
    return 0;
  }

  return Math.max(0, mining.dollarPlanPerSec || 0);
};

const getTotalRatePerSecond = (
  mining: Pick<
    IMining,
    'baseDollarValue' | 'dollarPlanPerSec' | 'isPaidPlan' | 'selectedMiningPower'
  >,
  multiplier: number,
  dollarToBonkRate: number,
) => {
  if (dollarToBonkRate <= 0) {
    return 0;
  }

  const rateValue = getBaseDollarValue(mining) / dollarToBonkRate;
  const bonkPerHour = rateValue * multiplier;
  const baseRatePerSecond = bonkPerHour / 3600;

  return baseRatePerSecond + getPlanRatePerSecond(mining);
};

const syncAuthoritativeRates = (mining: IMining, apeDollarValue: number) => {
  const isFreePlan = isFreeMiningPlan(mining.selectedMiningPower);

  mining.dollarToBonkRate = getDollarToBonkRate(mining, apeDollarValue);
  mining.baseDollarValue = getBaseDollarValue(mining);

  if (isFreePlan) {
    mining.isPaidPlan = false;
    mining.dollarPlanPerSec = 0;
  }
};

const calculateExpectedCoins = (
  mining: IMining,
  apeDollarValue: number,
  untilTime?: Date,
) => {
  if (!mining.miningStartTime) {
    return 0;
  }

  const sessionStart = new Date(mining.miningStartTime);
  const sessionEnd = getSessionEndTime(mining);
  const calcUntil = untilTime
    ? new Date(Math.min(untilTime.getTime(), sessionEnd.getTime()))
    : new Date(Math.min(Date.now(), sessionEnd.getTime()));

  if (calcUntil <= sessionStart) {
    return 0;
  }

  const dollarToBonkRate = getDollarToBonkRate(mining, apeDollarValue);
  const totalSessionSeconds = (calcUntil.getTime() - sessionStart.getTime()) / 1000;
  const history = [...(mining.multiplierHistory || [])].sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
  );

  let coveredSeconds = 0;
  let expectedCoins = 0;

  for (const historyItem of history) {
    const segmentStart = new Date(
      Math.max(sessionStart.getTime(), new Date(historyItem.startTime).getTime()),
    );
    const rawSegmentEnd = historyItem.endTime ? new Date(historyItem.endTime) : calcUntil;
    const segmentEnd = new Date(Math.min(calcUntil.getTime(), rawSegmentEnd.getTime()));
    const durationSeconds = (segmentEnd.getTime() - segmentStart.getTime()) / 1000;

    if (durationSeconds <= 0) {
      continue;
    }

    expectedCoins +=
      durationSeconds *
      getTotalRatePerSecond(
        mining,
        historyItem.multiplier || 1,
        dollarToBonkRate,
      );
    coveredSeconds += durationSeconds;
  }

  if (coveredSeconds < totalSessionSeconds) {
    expectedCoins +=
      (totalSessionSeconds - coveredSeconds) *
      getTotalRatePerSecond(
        mining,
        mining.multiplier || 1,
        dollarToBonkRate,
      );
  }

  return round(expectedCoins);
};

const finalizeCompletedSession = (mining: IMining, apeDollarValue: number) => {
  if (!mining.miningStartTime) {
    return;
  }

  const endTime = getSessionEndTime(mining);
  if (Date.now() < endTime.getTime()) {
    return;
  }

  mining.currentMiningPoints = calculateExpectedCoins(mining, apeDollarValue, endTime);
  mining.lastUpdated = endTime;

  if (mining.status !== 'claimed') {
    mining.status = 'withdrawn';
  }
  mining.isActive = false;

  const currentHistory =
    mining.multiplierHistory?.[mining.multiplierHistory.length - 1] || null;
  if (currentHistory && !currentHistory.endTime) {
    currentHistory.endTime = endTime;
    currentHistory.duration = Math.max(
      0,
      Math.floor(
        (new Date(currentHistory.endTime).getTime() -
          new Date(currentHistory.startTime).getTime()) /
          1000,
      ),
    );
  }
};

const buildMiningStatusPayload = (
  mining: IMining,
  apeDollarValue: number,
  miningMultipliers: number[],
) => {
  const remainingSeconds = getRemainingSeconds(mining);
  const sessionEndTime = mining.miningStartTime ? getSessionEndTime(mining) : null;
  const currentApeCoins = round(mining.currentMiningPoints || 0);
  const totalApeCoins = round(mining.totalEarned || 0);
  const isSessionCompleted = mining.status !== 'mining' || remainingSeconds <= 0;
  const canClaim = currentApeCoins > 0 && mining.status !== 'claimed';

  return {
    mining,
    stats: {
      status: mining.status,
      isActive: mining.isActive,
      selectedHour: mining.selectedHour || 1,
      multiplier: mining.multiplier || 1,
      miningMultipliers,
      miningStartTime: mining.miningStartTime,
      miningEndTime: sessionEndTime,
      sessionEndTime,
      remainingSeconds,
      currentApeCoins,
      totalApeCoins,
      apeDollarValue,
      dollarToBonkRate: mining.dollarToBonkRate,
      serverTime: new Date().toISOString(),
      currentUsdValue: round(currentApeCoins * apeDollarValue),
      isSessionCompleted,
      canClaim,
      shouldShowClaimPopup: isSessionCompleted && canClaim,
    },
  };
};

const getGlobalSettings = async () => {
  const config = await GlobalSetting.findOne({
    title: 'GlobalCoreSettings',
    isActive: true,
  }).lean();

  return {
    apeDollarValue: config?.apeDollarValue ?? DEFAULT_DOLLAR_TO_BONK_RATE,
    miningMultipliers: config?.miningMultipliers ?? [1, 2, 4, 8, 10, 12],
  };
};

// Backend remains the source of truth for reward math and rate inputs.
const updateMining = (mining: IMining, apeDollarValue: number) => {
  if (mining.status !== 'mining' || !mining.isActive) {
    return;
  }

  syncAuthoritativeRates(mining, apeDollarValue);

  const now = new Date();
  const endTime = getSessionEndTime(mining);
  const calcEnd = now > endTime ? endTime : now;
  const last = new Date(mining.lastUpdated || mining.miningStartTime);
  const seconds = (calcEnd.getTime() - last.getTime()) / 1000;

  if (seconds <= 0) {
    return;
  }

  const earned =
    getTotalRatePerSecond(
      mining,
      mining.multiplier || 1,
      mining.dollarToBonkRate,
    ) * seconds;

  mining.currentMiningPoints = round((mining.currentMiningPoints || 0) + earned);
  mining.lastUpdated = calcEnd;

  if (now >= endTime) {
    mining.status = 'withdrawn';
    mining.isActive = false;
    finalizeCompletedSession(mining, apeDollarValue);
  }
};

export const startMining = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const rawSelectedHour = Number(req.body?.selectedHour);
    const selectedHour =
      Number.isFinite(rawSelectedHour) && rawSelectedHour > 0
        ? rawSelectedHour
        : 1;
    const selectedMiningPower = normalizeSelectedMiningPower(req.body?.selectedMiningPower);
    const isFreePlan = isFreeMiningPlan(req.body?.selectedMiningPower ?? selectedMiningPower);
    const speed = normalizeString(req.body?.speed) || '1 KH/s';
    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();
    const now = new Date();

    // Until trusted paid-plan settings exist in DB, free-plan inputs are enforced
    // here and all client-provided bonus rates are ignored.
    const baseDollarValue = DEFAULT_BASE_DOLLAR_VALUE;
    const dollarToBonkRate = apeDollarValue > 0 ? apeDollarValue : DEFAULT_DOLLAR_TO_BONK_RATE;
    const isPaidPlan = isFreePlan ? false : false;
    const dollarPlanPerSec = 0;
    const expected =
      getTotalRatePerSecond(
        {
          baseDollarValue,
          dollarPlanPerSec,
          isPaidPlan,
          selectedMiningPower,
        } as Pick<
          IMining,
          'baseDollarValue' | 'dollarPlanPerSec' | 'isPaidPlan' | 'selectedMiningPower'
        >,
        1,
        dollarToBonkRate,
      ) *
      selectedHour *
      3600;

    const mining = await Mining.findOneAndUpdate(
      { email },
      {
        email,
        multiplier: 1,
        status: 'mining',
        miningStartTime: now,
        currentMultiplierStartTime: now,
        selectedHour,
        isActive: true,
        baseDollarValue,
        dollarToBonkRate,
        selectedMiningPower,
        speed,
        isPaidPlan,
        dollarPlanPerSec,
        currentMiningPoints: 0,
        lastUpdated: now,
        completionNotificationSentAt: null,
        multiplierHistory: [
          {
            multiplier: 1,
            startTime: now,
            endTime: null,
            earnedPoints: 0,
            expectedPoints: round(expected),
            duration: 0,
            adWatched: false,
          },
        ],
      },
      { upsert: true, new: true },
    );

    syncAuthoritativeRates(mining, apeDollarValue);
    notifyMiningStarted(email, selectedHour);

    return res.json({
      success: true,
      apeDollarValue,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: 'startMining error' });
  }
};

export const getMiningStatus = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });
    if (!mining) {
      return res.json({ success: true, mining: null });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);
    finalizeCompletedSession(mining, apeDollarValue);
    await mining.save();

    return res.json({
      success: true,
      apeDollarValue,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });
  } catch (e) {
    return res.status(500).json({ message: 'status error' });
  }
};

export const claimMining = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });
    if (!mining) {
      return res.status(404).json({ message: 'Not found' });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);
    finalizeCompletedSession(mining, apeDollarValue);

    if (!mining.currentMiningPoints) {
      return res.status(400).json({ message: 'Nothing to claim' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const earnedAPE = mining.currentMiningPoints;
    const earnedUSD = earnedAPE * apeDollarValue;
    user.usdBalance = (user.usdBalance || 0) + earnedUSD;

    const claimedAt = new Date();

    mining.totalEarned = round((mining.totalEarned || 0) + earnedAPE);
    mining.claimHistory.push({
      amount: round(earnedAPE),
      claimedAt,
      status: 'claimed',
      withdrawalId: null,
    });
    mining.claimDate = claimedAt;
    mining.currentMiningPoints = 0;
    mining.status = 'claimed';
    mining.isActive = false;

    await user.save();
    await mining.save();

    await applyReferralReward(email, 'mining_claim');
    notifyMiningClaimSuccess(email, earnedAPE);

    const walletSummary = await getWalletBalanceSummary(email);

    return res.json({
      success: true,
      earnedAPE,
      earnedUSD,
      balance: walletSummary.walletBalance,
      apeDollarValue,
      ...walletSummary,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: 'claim error' });
  }
};

export const stopMiningSession = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });
    if (!mining) {
      return res.json({ success: true, mining: null });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    mining.currentMiningPoints = 0;
    mining.status = 'withdrawn';
    mining.isActive = false;
    mining.lastUpdated = new Date();

    const currentHistory =
      mining.multiplierHistory?.[mining.multiplierHistory.length - 1] || null;
    if (currentHistory && !currentHistory.endTime) {
      currentHistory.endTime = mining.lastUpdated;
      currentHistory.duration = Math.max(
        0,
        Math.floor(
          (new Date(currentHistory.endTime).getTime() -
            new Date(currentHistory.startTime).getTime()) /
            1000,
        ),
      );
      currentHistory.expectedPoints = 0;
      currentHistory.earnedPoints = 0;
    }

    await mining.save();
    notifyMiningStopped(email);

    return res.json({
      success: true,
      message: 'Mining session stopped',
      apeDollarValue,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: 'stopMiningSession error' });
  }
};

export const updateMultiplier = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const nextMultiplier = Number(req.body?.multiplier);
    if (!Number.isFinite(nextMultiplier) || nextMultiplier <= 0) {
      return res.status(400).json({ message: 'Invalid multiplier' });
    }

    const mining = await Mining.findOne({ email });
    if (!mining) {
      return res.status(404).json({ message: 'Not found' });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);

    if (!mining.isActive || mining.status !== 'mining') {
      await mining.save();
      return res.status(400).json({
        message: 'Mining is not active',
        apeDollarValue,
        ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
      });
    }

    const now = new Date();
    const previousMultiplier = mining.multiplier || 1;
    const currentIndex = miningMultipliers.indexOf(previousMultiplier);
    const nextIndex = miningMultipliers.indexOf(nextMultiplier);

    if (nextIndex === -1) {
      return res.status(400).json({ message: 'Invalid multiplier level' });
    }

    if (nextIndex > currentIndex + 1) {
      return res.status(400).json({
        message: 'You must upgrade step-by-step. Cannot skip levels.',
      });
    }

    if (previousMultiplier !== nextMultiplier) {
      const currentHistory =
        mining.multiplierHistory?.[mining.multiplierHistory.length - 1] || null;

      if (currentHistory && !currentHistory.endTime) {
        currentHistory.endTime = now;
        currentHistory.duration = Math.max(
          0,
          Math.floor(
            (now.getTime() - new Date(currentHistory.startTime).getTime()) / 1000,
          ),
        );
      }

      const remainingSeconds = getRemainingSeconds(mining);
      const expectedPointsForRemaining =
        getTotalRatePerSecond(mining, nextMultiplier, mining.dollarToBonkRate) *
        remainingSeconds;

      mining.multiplierHistory.push({
        multiplier: nextMultiplier,
        startTime: now,
        endTime: null,
        earnedPoints: 0,
        expectedPoints: round(expectedPointsForRemaining),
        duration: 0,
        adWatched: false,
      });
      mining.currentMultiplierStartTime = now;
      mining.multiplier = nextMultiplier;
    }

    await mining.save();

    return res.json({
      success: true,
      message:
        previousMultiplier === nextMultiplier
          ? 'Multiplier unchanged'
          : 'Multiplier updated',
      apeDollarValue,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: 'updateMultiplier error' });
  }
};

export const getMiningWalletSummary = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const mining = await Mining.findOne({ email });
    if (!mining) {
      return res.json({
        miningTotal: 0,
        miningHistory: [],
        currency: 'APE',
      });
    }

    const toUtcDateKey = (date: Date) => date.toISOString().split('T')[0] ?? '';
    const { apeDollarValue } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);

    const livePoints = mining.currentMiningPoints || 0;
    const claimedPoints = mining.totalEarned || 0;
    const miningTotal = round(claimedPoints + livePoints);
    const historyMap = new Map<string, number>();
    const now = new Date();
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    for (let i = 6; i >= 0; i--) {
      const date = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i),
      );
      historyMap.set(toUtcDateKey(date), 0);
    }

    if (Array.isArray(mining.claimHistory)) {
      mining.claimHistory.forEach(claim => {
        const claimDate = new Date(claim.claimedAt);
        const dateKey = toUtcDateKey(
          new Date(
            Date.UTC(
              claimDate.getUTCFullYear(),
              claimDate.getUTCMonth(),
              claimDate.getUTCDate(),
            ),
          ),
        );

        if (historyMap.has(dateKey)) {
          historyMap.set(dateKey, historyMap.get(dateKey)! + claim.amount);
        }
      });
    }

    if (livePoints > 0) {
      const todayKey = toUtcDateKey(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
      );
      if (historyMap.has(todayKey)) {
        historyMap.set(todayKey, historyMap.get(todayKey)! + livePoints);
      }
    }

    const miningHistory = Array.from(historyMap.entries()).map(([date, totalAmount]) => {
      const day = new Date(date);
      return {
        date,
        dayLabel: dayLabels[day.getUTCDay()],
        totalAmount: round(totalAmount),
      };
    });

    return res.json({
      miningTotal,
      miningHistory,
      currency: 'APE',
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ message: 'getMiningWalletSummary error' });
  }
};
