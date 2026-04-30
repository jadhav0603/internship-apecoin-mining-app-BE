import type { Request, Response } from 'express';
import Mining from '../models/Mining.js';
import type { IMining } from '../models/Mining.js';
import User from '../models/User.js';
import GlobalSetting from '../models/GlobalSetting.js';
import { applyReferralReward } from './referralController.js';
import { recordClaimedMiningTransaction } from '../services/transactionLedgerService.js';
import { getWalletBalanceSummary } from '../services/walletService.js';

const MINING_DECIMAL_PLACES = 6;

const round = (n: number) => Number(n.toFixed(MINING_DECIMAL_PLACES));

const getEmail = (req: Request) =>
  req.user?.email?.trim().toLowerCase() || null;

const getSessionEndTime = (mining: IMining) => {
  const totalSec = (mining.selectedHour || 1) * 3600;
  return new Date(new Date(mining.miningStartTime).getTime() + totalSec * 1000);
};

const getRemainingSeconds = (mining: IMining) => {
  if (!mining.miningStartTime) return 0;
  const endTime = getSessionEndTime(mining);
  return Math.max(0, Math.floor((endTime.getTime() - Date.now()) / 1000));
};

const calculateExpectedCoins = (
  mining: IMining,
  apeDollarValue: number,
  untilTime?: Date
) => {
  if (!mining.miningStartTime || !apeDollarValue) return 0;

  const sessionStart = new Date(mining.miningStartTime);
  const sessionEnd = getSessionEndTime(mining);
  const calcUntil = untilTime
    ? new Date(Math.min(untilTime.getTime(), sessionEnd.getTime()))
    : new Date(Math.min(Date.now(), sessionEnd.getTime()));

  if (calcUntil <= sessionStart) return 0;

  const totalSessionSeconds = (calcUntil.getTime() - sessionStart.getTime()) / 1000;
  const history = [...(mining.multiplierHistory || [])].sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
  );

  let coveredSeconds = 0;
  let expectedCoins = 0;

  for (const h of history) {
    const segStart = new Date(
      Math.max(sessionStart.getTime(), new Date(h.startTime).getTime())
    );
    const rawSegEnd = h.endTime ? new Date(h.endTime) : calcUntil;
    const segEnd = new Date(Math.min(calcUntil.getTime(), rawSegEnd.getTime()));
    const sec = (segEnd.getTime() - segStart.getTime()) / 1000;

    if (sec <= 0) continue;

    const segApePerHour = ((mining.baseDollarValue || 0) / apeDollarValue) * (h.multiplier || 1);
    expectedCoins += (segApePerHour / 3600) * sec;
    coveredSeconds += sec;
  }

  // Fallback for sessions without (or with partial) multiplier history coverage.
  if (coveredSeconds < totalSessionSeconds) {
    const missingSeconds = totalSessionSeconds - coveredSeconds;
    const fallbackApePerHour =
      ((mining.baseDollarValue || 0) / apeDollarValue) * (mining.multiplier || 1);
    expectedCoins += (fallbackApePerHour / 3600) * missingSeconds;
  }

  return round(expectedCoins);
};

const finalizeCompletedSession = (mining: IMining, apeDollarValue: number) => {
  if (!mining.miningStartTime) return;

  const endTime = getSessionEndTime(mining);
  const now = Date.now();
  if (now < endTime.getTime()) return;

  const expectedCompletedCoins = calculateExpectedCoins(mining, apeDollarValue, endTime);
  mining.currentMiningPoints = expectedCompletedCoins;
  mining.lastUpdated = endTime;

  if (mining.status !== 'claimed') {
    mining.status = 'withdrawn';
  }
  mining.isActive = false;

  // Close running multiplier history at exact session end.
  const currentHistory =
    mining.multiplierHistory?.[mining.multiplierHistory.length - 1] || null;
  if (currentHistory && !currentHistory.endTime) {
    currentHistory.endTime = endTime;
    currentHistory.duration = Math.max(
      0,
      Math.floor(
        (new Date(currentHistory.endTime).getTime() -
          new Date(currentHistory.startTime).getTime()) /
          1000
      )
    );
  }
};

const buildMiningStatusPayload = (mining: IMining, apeDollarValue: number, miningMultipliers: number[]) => {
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
      sessionEndTime,
      remainingSeconds,
      currentApeCoins,
      totalApeCoins,
      apeDollarValue,
      currentUsdValue: round(currentApeCoins * apeDollarValue),
      isSessionCompleted,
      canClaim,
      shouldShowClaimPopup: isSessionCompleted && canClaim,
    },
  };
};



// =========================
// 🌍 GLOBAL SETTINGS
// =========================
const getGlobalSettings = async () => {
  const config = await GlobalSetting.findOne({
    title: 'GlobalCoreSettings',
    isActive: true,
  }).lean();

  return {
    apeDollarValue: config?.apeDollarValue ?? 0.1,
    miningMultipliers: config?.miningMultipliers ?? [1, 2, 4, 8, 10, 12],
  };
};



// =========================
// 🧠 CORE MINING LOGIC (FIXED)
// =========================
const updateMining = (mining: IMining, apeDollarValue: number) => {
  if (mining.status !== 'mining' || !mining.isActive) return;

  const now = new Date();
  const endTime = getSessionEndTime(mining);

  const calcEnd = now > endTime ? endTime : now;

  const last = new Date(mining.lastUpdated || mining.miningStartTime);

  const seconds = (calcEnd.getTime() - last.getTime()) / 1000;
  if (seconds <= 0) return;

  const baseDollarValue = mining.baseDollarValue || 0;
  const multiplier = mining.multiplier || 1;

  // ✅ STEP 1: APE/hour
  const apePerHour = (baseDollarValue / apeDollarValue) * multiplier;

  // ✅ STEP 2: APE/sec
  const apePerSecond = apePerHour / 3600;

  // ✅ STEP 3: Earned
  const earned = apePerSecond * seconds;

  mining.currentMiningPoints = round(
    (mining.currentMiningPoints || 0) + earned
  );

  mining.lastUpdated = calcEnd;

  if (now >= endTime) {
    mining.status = 'withdrawn';
    mining.isActive = false;
    finalizeCompletedSession(mining, apeDollarValue);
  }
};



// =========================
// 🚀 START MINING
// =========================
export const startMining = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) return res.status(401).json({ message: 'Unauthorized' });

    const { 
      selectedHour = 1, 
      baseDollarValue = 0.002,
      selectedMiningPower = '0 - 0',
      speed = '1 KH/s'
    } = req.body;

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    const now = new Date();

    const apePerHour = baseDollarValue / apeDollarValue;
    const expected = apePerHour * selectedHour;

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
        selectedMiningPower,
        speed,
        currentMiningPoints: 0,
        lastUpdated: now,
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
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      apeDollarValue,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });

  } catch (e) {
    console.error(e);
    res.status(500).json({ message: 'startMining error' });
  }
};



// =========================
// 📊 STATUS
// =========================
export const getMiningStatus = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) return res.status(401).json({ message: 'Unauthorized' });

    const mining = await Mining.findOne({ email });
    if (!mining) return res.json({ success: true, mining: null });

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    updateMining(mining, apeDollarValue);
    finalizeCompletedSession(mining, apeDollarValue);
    await mining.save();

    res.json({
      success: true,
      apeDollarValue,
      ...buildMiningStatusPayload(mining, apeDollarValue, miningMultipliers),
    });

  } catch (e) {
    res.status(500).json({ message: 'status error' });
  }
};



// =========================
// 💰 CLAIM
// =========================
export const claimMining = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) return res.status(401).json({ message: 'Unauthorized' });

    const mining = await Mining.findOne({ email });
    if (!mining) return res.status(404).json({ message: 'Not found' });

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

    updateMining(mining, apeDollarValue);
    finalizeCompletedSession(mining, apeDollarValue);

    if (!mining.currentMiningPoints) {
      return res.status(400).json({ message: 'Nothing to claim' });
    }

    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'User not found' });

    const earnedAPE = mining.currentMiningPoints;

    const earnedUSD = earnedAPE * apeDollarValue;

    user.usdBalance = (user.usdBalance || 0) + earnedUSD;

    const claimedAt = new Date();

    mining.totalEarned = round((mining.totalEarned || 0) + earnedAPE);
    mining.claimHistory.push({
      amount: round(earnedAPE),
      claimedAt,
    });
    mining.claimDate = claimedAt;
    mining.currentMiningPoints = 0;
    mining.status = 'claimed';
    mining.isActive = false;

    await user.save();
    await mining.save();
    await recordClaimedMiningTransaction({
      email,
      userId: user.uid,
      miningId: String(mining._id),
      entryId: claimedAt.toISOString(),
      amount: earnedAPE,
      claimedAt,
    });

    await applyReferralReward(email, 'mining_claim');

    const walletSummary = await getWalletBalanceSummary(email);

    res.json({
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
    res.status(500).json({ message: 'claim error' });
  }
};



// =========================
// ❌ TEMP STUBS
// =========================
export const stopMiningSession = async (req: Request, res: Response) => {
  try {
    const email = getEmail(req);
    if (!email) return res.status(401).json({ message: 'Unauthorized' });

    const mining = await Mining.findOne({ email });
    if (!mining) {
      return res.json({ success: true, mining: null });
    }

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();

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
            1000
        )
      );
      currentHistory.expectedPoints = 0;
      currentHistory.earnedPoints = 0;
    }

    await mining.save();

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
    if (!email) return res.status(401).json({ message: 'Unauthorized' });

    const nextMultiplier = Number(req.body?.multiplier);
    if (!Number.isFinite(nextMultiplier) || nextMultiplier <= 0) {
      return res.status(400).json({ message: 'Invalid multiplier' });
    }

    const mining = await Mining.findOne({ email });
    if (!mining) return res.status(404).json({ message: 'Not found' });

    const { apeDollarValue, miningMultipliers } = await getGlobalSettings();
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

    // ✅ STEP: ENFORCE STEP-BY-STEP UPGRADE
    // Find current index in global multipliers
    const currentIndex = miningMultipliers.indexOf(previousMultiplier);
    const nextIndex = miningMultipliers.indexOf(nextMultiplier);

    if (nextIndex === -1) {
      return res.status(400).json({ message: 'Invalid multiplier level' });
    }

    if (nextIndex > currentIndex + 1) {
      return res.status(400).json({ 
        message: 'You must upgrade step-by-step. Cannot skip levels.' 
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
            (now.getTime() - new Date(currentHistory.startTime).getTime()) / 1000
          )
        );
      }

      const remainingSeconds = getRemainingSeconds(mining);
      const expectedPointsForRemaining =
        ((mining.baseDollarValue || 0) / apeDollarValue) *
        nextMultiplier *
        (remainingSeconds / 3600);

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
    if (!email) return res.status(401).json({ message: 'Unauthorized' });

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
    updateMining(mining, apeDollarValue);

    const livePoints = mining.currentMiningPoints || 0;
    const claimedPoints = mining.totalEarned || 0;
    const miningTotal = round(claimedPoints + livePoints);

    // Group history by UTC date (last 7 days)
    const historyMap = new Map<string, number>();
    const now = new Date();

    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    // Initialize last 7 days
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
      const dateStr = toUtcDateKey(d);
      historyMap.set(dateStr, 0);
    }

    // Process claim history
    if (mining.claimHistory && Array.isArray(mining.claimHistory)) {
      mining.claimHistory.forEach((claim) => {
        const d = new Date(claim.claimedAt);
        const dateStr = toUtcDateKey(
          new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
        );
        if (historyMap.has(dateStr)) {
          historyMap.set(dateStr, historyMap.get(dateStr)! + claim.amount);
        }
      });
    }

    // Add live points to today's bucket
    if (livePoints > 0) {
      const todayStr = toUtcDateKey(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
      );
      if (historyMap.has(todayStr)) {
        historyMap.set(todayStr, historyMap.get(todayStr)! + livePoints);
      }
    }

    const miningHistory = Array.from(historyMap.entries()).map(([date, totalAmount]) => {
      const d = new Date(date);
      return {
        date,
        dayLabel: dayLabels[d.getUTCDay()],
        totalAmount: round(totalAmount),
      };
    });

    // Save the mining to persist the updated currentMiningPoints so consecutive calls don't recalculate everything from scratch unnecessarily, although they would give the same result. But it's read-only endpoint effectively so we don't necessarily have to save. Let's save to be safe if polling is high frequency so lastUpdated is bumped. Actually, save() could be heavy every 2 seconds. Let's just NOT save, since updateMining recalculates dynamically anyway.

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
