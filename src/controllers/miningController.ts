import type { Request, Response } from 'express';
import Mining from '../models/Mining.js';
import User from '../models/User.js';

interface AuthenticatedRequest extends Request {
  user?: { email: string; uid: string };
}

const getSessionEndTime = (mining: any) => {
  const totalSeconds = (mining.selectedHour ?? 1) * 3600;
  return new Date(new Date(mining.miningStartTime).getTime() + totalSeconds * 1000);
};

const getClaimablePoints = (mining: any) =>
  mining.multiplierHistory.reduce(
    (sum: number, entry: any) => sum + (entry.earnedPoints ?? 0),
    0
  );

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
export const startMining = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { email } = req.user!;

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
      totalEarned: 0,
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
      claimDate: now,
      createdDate: now,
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
export const updateMultiplier = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { email } = req.user!;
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
export const getMiningStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { email } = req.user!;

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
 * POST /api/mining/complete
 * Closes the last open multiplier entry when the countdown ends on the client.
 */
export const completeMining = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { email } = req.user!;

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
export const claimMining = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { email } = req.user!;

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

    user.usdBalance = (user.usdBalance ?? 0) + earnedUsd;

    mining.totalEarned = (mining.totalEarned ?? 0) + earnedCoins;
    mining.currentMiningPoints = 0;
    mining.status = 'claimed';
    mining.isActive = false;
    mining.lastUpdated = new Date();

    await user.save();
    await mining.save();

    return res.status(200).json({ success: true, mining, balance: user.usdBalance });
  } catch (error) {
    console.error('[miningController] claimMining error:', error);
    return res.status(500).json({ message: 'Server error while claiming mining reward' });
  }
};
