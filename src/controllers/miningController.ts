import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import type { IMining } from '../models/Mining.js';
import User from '../models/User.js';
import GlobalSetting from '../models/GlobalSetting.js';
import { applyReferralReward } from './referralController.js';
import { getWalletBalanceSummary } from '../services/walletService.js';
import {
  createMiningRecord,
  getActiveMiningSession,
  getLatestClaimableMiningRecord,
  getMiningAmountSummary,
  getMiningClaimHistoryByDate,
  getMiningStatusRecord,
  replaceWithClaimedMiningDocument,
  replaceWithCompletedMiningDocument,
} from '../services/miningSessionService.js';
import {
  notifyMiningClaimSuccess,
  notifyMiningStarted,
  notifyMiningStopped,
} from '../services/appNotificationService.js';

const MINING_DECIMAL_PLACES = 6;
const DEFAULT_BASE_DOLLAR_VALUE = 0.002;
const DEFAULT_DOLLAR_TO_BONK_RATE = 0.1;
const MAX_SESSION_HOURS = 24 * 30;
const MAX_MINING_POINTS = 1_000_000_000_000;

const round = (n: number) => Number(n.toFixed(MINING_DECIMAL_PLACES));

const getEmail = (req: Request) => req.user?.email?.trim().toLowerCase() || null;

const clampNumber = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const asValidDate = (value: unknown): Date | null => {
  const date = value instanceof Date ? value : value ? new Date(value as string) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
};

const getSafeSelectedHour = (mining: Pick<IMining, 'selectedHour'>) => {
  const rawSelectedHour = Number(mining.selectedHour);

  if (!Number.isFinite(rawSelectedHour) || rawSelectedHour <= 0) {
    return 1;
  }

  return clampNumber(Math.floor(rawSelectedHour), 1, MAX_SESSION_HOURS);
};

const getSessionEndTime = (mining: IMining) => {
  const sessionStart = asValidDate(mining.miningStartTime) ?? new Date();
  const totalSec = getSafeSelectedHour(mining) * 3600;
  return new Date(sessionStart.getTime() + totalSec * 1000);
};

const getRemainingSeconds = (mining: IMining) => {
  const sessionStart = asValidDate(mining.miningStartTime);
  if (!sessionStart) {
    return 0;
  }

  const endTime = new Date(sessionStart.getTime() + getSafeSelectedHour(mining) * 3600 * 1000);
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

const getDollarToBonkRate = (
  mining: Pick<IMining, 'dollarToBonkRate'>,
  apeDollarValue: number,
) => {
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
  if (!mining.isActive) {
    return 0;
  }

  const sessionStart = asValidDate(mining.miningStartTime);
  if (!sessionStart) {
    return 0;
  }

  const sessionEnd = getSessionEndTime(mining);
  const requestedUntil = asValidDate(untilTime) ?? new Date();
  const calcUntil = new Date(
    clampNumber(requestedUntil.getTime(), sessionStart.getTime(), sessionEnd.getTime()),
  );

  if (calcUntil <= sessionStart) {
    return 0;
  }

  const dollarToBonkRate = getDollarToBonkRate(mining, apeDollarValue);
  const totalSessionSeconds = clampNumber(
    (calcUntil.getTime() - sessionStart.getTime()) / 1000,
    0,
    getSafeSelectedHour(mining) * 3600,
  );
  const history = [...(mining.multiplierHistory || [])].sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime(),
  );

  let coveredSeconds = 0;
  let expectedCoins = 0;

  for (const historyItem of history) {
    const historyStart = asValidDate(historyItem.startTime);
    if (!historyStart) {
      continue;
    }

    const segmentStart = new Date(
      Math.max(sessionStart.getTime(), historyStart.getTime()),
    );
    const rawSegmentEnd = asValidDate(historyItem.endTime) ?? calcUntil;
    const segmentEnd = new Date(Math.min(calcUntil.getTime(), rawSegmentEnd.getTime()));
    const durationSeconds = clampNumber(
      (segmentEnd.getTime() - segmentStart.getTime()) / 1000,
      0,
      totalSessionSeconds - coveredSeconds,
    );

    if (durationSeconds <= 0) {
      continue;
    }

    expectedCoins = clampNumber(
      expectedCoins +
        durationSeconds *
          getTotalRatePerSecond(
            mining,
            historyItem.multiplier || 1,
            dollarToBonkRate,
          ),
      0,
      MAX_MINING_POINTS,
    );
    coveredSeconds += durationSeconds;

    if (coveredSeconds >= totalSessionSeconds || expectedCoins >= MAX_MINING_POINTS) {
      break;
    }
  }

  if (coveredSeconds < totalSessionSeconds) {
    expectedCoins = clampNumber(
      expectedCoins +
        (totalSessionSeconds - coveredSeconds) *
          getTotalRatePerSecond(
            mining,
            mining.multiplier || 1,
            dollarToBonkRate,
          ),
      0,
      MAX_MINING_POINTS,
    );
  }

  return round(clampNumber(expectedCoins, 0, MAX_MINING_POINTS));
};

const recomputeCurrentMiningPoints = (
  mining: IMining,
  apeDollarValue: number,
  serverNow = new Date(),
) => {
  if (mining.status !== 'mining' || !mining.isActive) {
    return;
  }

  const sessionStart = asValidDate(mining.miningStartTime);
  if (!sessionStart) {
    mining.currentMiningPoints = 0;
    mining.lastUpdated = serverNow;
    return;
  }

  const sessionEnd = getSessionEndTime(mining);
  const calcUntil = new Date(
    clampNumber(serverNow.getTime(), sessionStart.getTime(), sessionEnd.getTime()),
  );

  mining.currentMiningPoints = calculateExpectedCoins(mining, apeDollarValue, calcUntil);
  mining.lastUpdated = calcUntil;
};

const finalizeCompletedSession = (mining: IMining, apeDollarValue: number) => {
  if (!mining.isActive || !asValidDate(mining.miningStartTime)) {
    return;
  }

  const endTime = getSessionEndTime(mining);
  if (Date.now() < endTime.getTime()) {
    return;
  }

  recomputeCurrentMiningPoints(mining, apeDollarValue, endTime);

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
  totalClaimedAmount: number,
) => {
  const remainingSeconds = getRemainingSeconds(mining);
  const sessionEndTime = mining.miningStartTime ? getSessionEndTime(mining) : null;
  const currentApeCoins = mining.isActive ? round(mining.currentMiningPoints || 0) : 0;
  const totalApeCoins = round(totalClaimedAmount || 0);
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

const updateMining = (mining: IMining, apeDollarValue: number) => {
  if (mining.status !== 'mining' || !mining.isActive) {
    return;
  }

  syncAuthoritativeRates(mining, apeDollarValue);
  recomputeCurrentMiningPoints(mining, apeDollarValue, new Date());
};

const completeMiningSessionIfNeeded = async (
  mining: IMining,
  apeDollarValue: number,
) => {
  if (mining.status !== 'mining' || !mining.isActive || !mining.miningStartTime) {
    return mining;
  }

  const endTime = getSessionEndTime(mining);
  if (Date.now() < endTime.getTime()) {
    return mining;
  }

  const alreadyCompleted =
    new Date(mining.lastUpdated || 0).getTime() >= endTime.getTime() &&
    (mining.currentMiningPoints || 0) > 0;

  if (alreadyCompleted) {
    return mining;
  }

  finalizeCompletedSession(mining, apeDollarValue);

  const session = await mongoose.startSession();
  try {
    let completedDoc: IMining | null = null;

    await session.withTransaction(async () => {
      completedDoc = await replaceWithCompletedMiningDocument(
        String(mining._id),
        mining.email,
        {
          currentMiningPoints: mining.currentMiningPoints,
          lastUpdated: mining.lastUpdated,
          completionNotificationSentAt: mining.completionNotificationSentAt,
        },
        { session },
      );
    });

    if (completedDoc) {
      return completedDoc;
    }
  } finally {
    await session.endSession();
  }

  return (await getLatestClaimableMiningRecord(mining.email)) ?? mining;
};

export const startMining = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const rawSelectedHour = Number(req.body?.selectedHour);
    const selectedHour =
      Number.isFinite(rawSelectedHour) && rawSelectedHour > 0 ? rawSelectedHour : 1;
    const selectedMiningPower = normalizeSelectedMiningPower(req.body?.selectedMiningPower);
    const isFreePlan = isFreeMiningPlan(req.body?.selectedMiningPower ?? selectedMiningPower);
    const speed = normalizeString(req.body?.speed) || '1 KH/s';
    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    const existingActiveSession = await getActiveMiningSession(email);
    if (existingActiveSession) {
      syncAuthoritativeRates(existingActiveSession, apeDollarValue);
      updateMining(existingActiveSession, apeDollarValue);
      const resolvedMining = await completeMiningSessionIfNeeded(
        existingActiveSession,
        apeDollarValue,
      );

      if (resolvedMining === existingActiveSession) {
        await existingActiveSession.save();
      }

      const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);
      return res.json({
        success: true,
        apeDollarValue,
        ...buildMiningStatusPayload(
          resolvedMining,
          apeDollarValue,
          miningMultipliers,
          lifetimeClaimedTotal,
        ),
      });
    }

    const existingClaimableRecord = await getLatestClaimableMiningRecord(email);
    if (existingClaimableRecord) {
      const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);
      return res.json({
        success: true,
        apeDollarValue,
        ...buildMiningStatusPayload(
          existingClaimableRecord,
          apeDollarValue,
          miningMultipliers,
          lifetimeClaimedTotal,
        ),
      });
    }

    const now = new Date();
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

    const mining = await createMiningRecord({
      email,
      multiplier: 1,
      status: 'mining',
      miningStartTime: now,
      currentMultiplierStartTime: now,
      totalEarned: 0,
      previousTotalEarned: 0,
      currentMiningPoints: 0,
      selectedHour,
      selectedMiningPower,
      isActive: true,
      speed,
      withdrawnAt: null,
      withdrawalDate: null,
      WithdrawId: null,
      baseDollarValue,
      dollarToBonkRate,
      isPaidPlan,
      dollarPlanPerSec,
      lastUpdated: now,
      claimDate: null,
      completionNotificationSentAt: null,
      createdDate: now,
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
    });

    if (!mining) {
      return res.status(500).json({ message: 'startMining error' });
    }

    syncAuthoritativeRates(mining, apeDollarValue);
    notifyMiningStarted(email, selectedHour);
    const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);

    return res.json({
      success: true,
      apeDollarValue,
      ...buildMiningStatusPayload(
        mining,
        apeDollarValue,
        miningMultipliers,
        lifetimeClaimedTotal,
      ),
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

    const mining = await getMiningStatusRecord(email);
    if (!mining) {
      return res.json({ success: true, mining: null });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);
    const resolvedMining = await completeMiningSessionIfNeeded(mining, apeDollarValue);

    if (resolvedMining === mining && mining.status === 'mining' && mining.isActive) {
      await mining.save();
    }

    const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);

    return res.json({
      success: true,
      apeDollarValue,
      ...buildMiningStatusPayload(
        resolvedMining,
        apeDollarValue,
        miningMultipliers,
        lifetimeClaimedTotal,
      ),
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

    const mining = await getLatestClaimableMiningRecord(email);
    if (!mining) {
      return res.status(404).json({ message: 'Not found' });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);
    const claimableMining = await completeMiningSessionIfNeeded(mining, apeDollarValue);

    if (!claimableMining.currentMiningPoints) {
      return res.status(400).json({ message: 'Nothing to claim' });
    }

    const earnedAPE = claimableMining.currentMiningPoints;
    const earnedUSD = earnedAPE * apeDollarValue;
    const claimedAt = new Date();

    const session = await mongoose.startSession();
    let claimedMining: IMining | null = null;

    try {
      await session.withTransaction(async () => {
        const user = await User.findOne({ email }).session(session);
        if (!user) {
          throw new Error('USER_NOT_FOUND');
        }

        user.usdBalance = (user.usdBalance || 0) + earnedUSD;
        await user.save({ session });

        claimedMining = await replaceWithClaimedMiningDocument(
          String(claimableMining._id),
          email,
          {
            totalEarned: round(earnedAPE),
            claimDate: claimedAt,
            lastUpdated: claimedAt,
          },
          { session },
        );

        if (!claimedMining) {
          throw new Error('CLAIM_ALREADY_CONSUMED');
        }
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'USER_NOT_FOUND') {
        return res.status(404).json({ message: 'User not found' });
      }

      if (error instanceof Error && error.message === 'CLAIM_ALREADY_CONSUMED') {
        return res.status(409).json({ message: 'Claim already processed' });
      }

      throw error;
    } finally {
      await session.endSession();
    }

    if (!claimedMining) {
      return res.status(409).json({ message: 'Claim already processed' });
    }

    await applyReferralReward(email, 'mining_claim');
    notifyMiningClaimSuccess(email, earnedAPE);

    const walletSummary = await getWalletBalanceSummary(email);
    const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);

    return res.json({
      success: true,
      earnedAPE,
      earnedUSD,
      balance: walletSummary.walletBalance,
      apeDollarValue,
      ...walletSummary,
      ...buildMiningStatusPayload(
        claimedMining,
        apeDollarValue,
        miningMultipliers,
        lifetimeClaimedTotal,
      ),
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

    const mining = await getActiveMiningSession(email);
    if (!mining) {
      return res.json({ success: true, mining: null });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);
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
    const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);

    return res.json({
      success: true,
      message: 'Mining session stopped',
      apeDollarValue,
      ...buildMiningStatusPayload(
        mining,
        apeDollarValue,
        miningMultipliers,
        lifetimeClaimedTotal,
      ),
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

    const mining = await getActiveMiningSession(email);
    if (!mining) {
      return res.status(404).json({ message: 'Not found' });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    syncAuthoritativeRates(mining, apeDollarValue);
    updateMining(mining, apeDollarValue);

    if (!mining.isActive || mining.status !== 'mining') {
      await mining.save();
      const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);
      return res.status(400).json({
        message: 'Mining is not active',
        apeDollarValue,
        ...buildMiningStatusPayload(
          mining,
          apeDollarValue,
          miningMultipliers,
          lifetimeClaimedTotal,
        ),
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
    const { lifetimeClaimedTotal } = await getMiningAmountSummary(email);

    return res.json({
      success: true,
      message:
        previousMultiplier === nextMultiplier
          ? 'Multiplier unchanged'
          : 'Multiplier updated',
      apeDollarValue,
      ...buildMiningStatusPayload(
        mining,
        apeDollarValue,
        miningMultipliers,
        lifetimeClaimedTotal,
      ),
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

    const mining = await getMiningStatusRecord(email);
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
    const resolvedMining = await completeMiningSessionIfNeeded(mining, apeDollarValue);

    if (resolvedMining === mining && mining.status === 'mining' && mining.isActive) {
      await mining.save();
    }

    const now = new Date();
    const livePoints = resolvedMining.currentMiningPoints || 0;
    const safeLivePoints = resolvedMining.isActive ? livePoints : 0;
    const sevenDaysAgo = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() - 6,
      ),
    );
    const [amountSummary, claimedHistory] = await Promise.all([
      getMiningAmountSummary(email),
      getMiningClaimHistoryByDate(email, sevenDaysAgo),
    ]);
    const claimedPoints = amountSummary.lifetimeClaimedTotal;
    const miningTotal = round(claimedPoints + safeLivePoints);
    const historyMap = new Map<string, number>();
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    for (let i = 6; i >= 0; i--) {
      const date = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i),
      );
      historyMap.set(toUtcDateKey(date), 0);
    }

    claimedHistory.forEach(entry => {
      if (historyMap.has(entry.date)) {
        historyMap.set(entry.date, historyMap.get(entry.date)! + entry.totalAmount);
      }
    });

    if (safeLivePoints > 0) {
      const todayKey = toUtcDateKey(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
      );
      if (historyMap.has(todayKey)) {
        historyMap.set(todayKey, historyMap.get(todayKey)! + safeLivePoints);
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
