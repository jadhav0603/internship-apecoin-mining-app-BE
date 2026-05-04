import type { Request, Response } from 'express';
import Mining from '../models/Mining.js';
import User from '../models/User.js';

const LEADERBOARD_LIMIT = 50;

/**
 * GET /api/leaderboard
 * Returns top users sorted by combined score (totalEarned + referralEarnings).
 * Auth required.
 */
export const getLeaderboard = async (req: Request, res: Response) => {
  try {
    const limit = Math.min(
      parseInt(String(req.query.limit ?? LEADERBOARD_LIMIT), 10) || LEADERBOARD_LIMIT,
      100 // hard cap
    );

    // Aggregate: join Mining → User, compute combined score
    const results = await Mining.aggregate([
      {
        $match: {
          isActive: true,
        },
      },
      {
        $group: {
          _id: '$email',
          totalEarned: {
            $sum: {
              $cond: [
                { $ne: ['$claimDate', null] },
                { $ifNull: ['$totalEarned', 0] },
                0,
              ],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          email: '$_id',
          totalEarned: 1,
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'email',
          foreignField: 'email',
          as: 'userData',
        },
      },
      { $match: { 'userData.0': { $exists: true } } },
      {
        $addFields: {
          user: { $arrayElemAt: ['$userData', 0] },
        },
      },
      {
        $addFields: {
          score: {
            $add: [
              '$totalEarned',
              { $ifNull: ['$user.referralEarnings', 0] },
            ],
          },
        },
      },
      { $sort: { score: -1 } },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          userId: '$user._id',
          email: '$email',
          name: {
            $ifNull: ['$user.name', '$user.displayName', '$email'],
          },
          imageUrl: {
            $ifNull: ['$user.imageUrl', '$user.photoURL', null],
          },
          score: { $round: ['$score', 6] },
          totalEarned: { $round: ['$totalEarned', 6] },
          referralEarnings: { $ifNull: ['$user.referralEarnings', 0] },
          referralCount: { $ifNull: ['$user.referralCount', 0] },
        },
      },
    ]);

    // Add rank field
    const rankedResults = results.map((entry, index) => ({
      rank: index + 1,
      ...entry,
    }));

    return res.status(200).json({
      success: true,
      leaderboard: rankedResults,
      total: rankedResults.length,
    });
  } catch (error) {
    console.error('[leaderboardController] getLeaderboard error:', error);
    return res.status(500).json({ message: 'Server error while fetching leaderboard.' });
  }
};

/**
 * Builds a compact leaderboard payload for Socket.IO broadcast.
 * Limit to top 20 for socket efficiency.
 */
export const buildLeaderboardSnapshot = async (limit = 20) => {
  const results = await Mining.aggregate([
    {
      $match: {
        isActive: true,
      },
    },
    {
      $group: {
        _id: '$email',
        totalEarned: {
          $sum: {
            $cond: [
              { $ne: ['$claimDate', null] },
              { $ifNull: ['$totalEarned', 0] },
              0,
            ],
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        email: '$_id',
        totalEarned: 1,
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: 'email',
        foreignField: 'email',
        as: 'userData',
      },
    },
    { $match: { 'userData.0': { $exists: true } } },
    { $addFields: { user: { $arrayElemAt: ['$userData', 0] } } },
    {
      $addFields: {
        score: {
          $add: ['$totalEarned', { $ifNull: ['$user.referralEarnings', 0] }],
        },
      },
    },
    { $sort: { score: -1 } },
    { $limit: limit },
    {
      $project: {
        _id: 0,
        email: 1,
        name: { $ifNull: ['$user.name', '$user.displayName', '$email'] },
        imageUrl: { $ifNull: ['$user.imageUrl', '$user.photoURL', null] },
        score: { $round: ['$score', 6] },
        referralCount: { $ifNull: ['$user.referralCount', 0] },
      },
    },
  ]);

  return results.map((entry, index) => ({ rank: index + 1, ...entry }));
};
