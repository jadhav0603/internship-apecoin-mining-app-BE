import type{ Request, Response } from 'express';
import Mining from '../models/Mining.js';

/**
 * POST /api/mining/start
 * Called when the user taps "Start Mining" on the frontend.
 * Creates or updates the Mining document for this user.
 */
export const startMining = async (req: Request, res: Response) => {
  try {
    const { email } = req.user as { email: string; uid: string };

    const {
      selectedHour = 1,
      selectedMiningPower = '0 - 0',
      speed = '1 KH/s',
      baseDollarValue = 0.002,
      dollarToBonkRate = 0.00000604,
    } = req.body;

    const now = new Date();

    // Calculate expectedPoints for the first multiplier history entry
    const RATE_VALUE = baseDollarValue / dollarToBonkRate;
    const bonkPerHour = RATE_VALUE * 1; // multiplier starts at 1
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

    // Upsert: create if not exists, replace if already there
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
 * Called when user changes the multiplier during an active mining session.
 *
 * Logic:
 * 1. Find the last open history entry (endTime: null) — the current multiplier period
 * 2. Close it: set endTime=now, calculate earnedPoints and duration
 * 3. Push a new history entry for the new multiplier starting now
 * 4. Update multiplier and currentMultiplierStartTime on the document
 */
export const updateMultiplier = async (req: Request, res: Response) => {
  try {
    const { email } = req.user as { email: string; uid: string };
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

    // ── Close the current open history entry ──────────────────────────────────
    const openIndex = mining.multiplierHistory.findIndex(h => h.endTime === null);

    if (openIndex !== -1) {
      const openEntry = mining.multiplierHistory[openIndex];
      const durationSeconds = Math.floor(
        (now.getTime() - new Date(openEntry.startTime).getTime()) / 1000
      );

      // earnedPoints = duration × rate for that multiplier
      const RATE_VALUE = mining.baseDollarValue / mining.dollarToBonkRate;
      const ratePerSecond = (RATE_VALUE * openEntry.multiplier) / 3600;
      const earnedPoints = durationSeconds * ratePerSecond;

      mining.multiplierHistory[openIndex].endTime     = now;
      mining.multiplierHistory[openIndex].duration    = durationSeconds;
      mining.multiplierHistory[openIndex].earnedPoints = earnedPoints;
    }

    // ── Calculate expectedPoints for the new multiplier period ───────────────
    // remaining seconds in the session
    const totalSeconds = mining.selectedHour * 3600;
    const elapsedTotal = Math.floor(
      (now.getTime() - new Date(mining.miningStartTime).getTime()) / 1000
    );
    const remainingSeconds = Math.max(0, totalSeconds - elapsedTotal);
    const RATE_VALUE = mining.baseDollarValue / mining.dollarToBonkRate;
    const newRatePerSecond = (RATE_VALUE * newMultiplier) / 3600;
    const expectedPoints = remainingSeconds * newRatePerSecond;

    // ── Push new history entry ────────────────────────────────────────────────
    mining.multiplierHistory.push({
      multiplier: newMultiplier,
      startTime: now,
      endTime: null,
      earnedPoints: 0,
      expectedPoints,
      duration: 0,
      adWatched: false,
    } as any);

    // ── Update top-level fields ───────────────────────────────────────────────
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
    const { email } = req.user as { email: string; uid: string };

    const mining = await Mining.findOne({ email });

    if (!mining) {
      return res.status(404).json({ message: 'No mining session found' });
    }

    return res.status(200).json({ success: true, mining });
  } catch (error) {
    console.error('[miningController] getMiningStatus error:', error);
    return res.status(500).json({ message: 'Server error while fetching mining status' });
  }
};