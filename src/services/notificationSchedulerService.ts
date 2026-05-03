import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import User from '../models/User.js';
import {
  notifyDailyRewardAvailable,
  notifyMiningCompleted,
} from './appNotificationService.js';

const DAILY_REWARD_WINDOW_MS = 24 * 60 * 60 * 1000;
const MINING_CHECK_INTERVAL_MS = 60 * 1000;
const DAILY_REWARD_CHECK_INTERVAL_MS = 15 * 60 * 1000;

let schedulerStarted = false;

const getMiningEndTime = (miningStartTime: Date, selectedHour: number) =>
  new Date(
    new Date(miningStartTime).getTime() + Math.max(1, selectedHour || 1) * 3600 * 1000,
  );

const processCompletedMiningNotifications = async () => {
  const sessions = await Mining.find({
    status: 'mining',
    isActive: true,
    miningStartTime: { $ne: null },
    completionNotificationSentAt: null,
  })
    .select({
      email: 1,
      miningStartTime: 1,
      selectedHour: 1,
      completionNotificationSentAt: 1,
    })
    .lean();

  const now = new Date();

  for (const session of sessions) {
    if (!session.miningStartTime) {
      continue;
    }

    const endTime = getMiningEndTime(
      new Date(session.miningStartTime),
      session.selectedHour ?? 1,
    );

    if (endTime.getTime() > now.getTime()) {
      continue;
    }

    const result = await notifyMiningCompleted(
      session.email,
      session.selectedHour ?? 1,
    );

    if (result.status === 'failed') {
      continue;
    }

    await Mining.updateOne(
      {
        _id: session._id,
        completionNotificationSentAt: null,
      },
      {
        $set: {
          completionNotificationSentAt: now,
        },
      },
    ).exec();
  }
};

const processDailyRewardAvailabilityNotifications = async () => {
  const users = await User.find({
    status: 'active',
    fcmTokens: { $exists: true, $ne: [] },
  })
    .select({
      email: 1,
      notificationState: 1,
    })
    .lean();

  if (users.length === 0) {
    return;
  }

  const latestClaims = await DailyReward.aggregate<{
    _id: string;
    claimedAt: Date;
  }>([
    { $sort: { claimedAt: -1 } },
    {
      $group: {
        _id: '$email',
        claimedAt: { $first: '$claimedAt' },
      },
    },
  ]);

  const latestClaimMap = new Map(
    latestClaims.map(entry => [entry._id, new Date(entry.claimedAt)]),
  );

  const now = new Date();

  for (const user of users) {
    const lastClaimAt = latestClaimMap.get(user.email);
    if (!lastClaimAt) {
      continue;
    }

    const rewardAvailableAt = new Date(
      lastClaimAt.getTime() + DAILY_REWARD_WINDOW_MS,
    );

    if (rewardAvailableAt.getTime() > now.getTime()) {
      continue;
    }

    const lastReminderAt = user.notificationState?.lastDailyRewardReminderAt
      ? new Date(user.notificationState.lastDailyRewardReminderAt)
      : null;

    if (
      lastReminderAt &&
      lastReminderAt.getTime() >= rewardAvailableAt.getTime()
    ) {
      continue;
    }

    const result = await notifyDailyRewardAvailable(user.email);
    if (result.status === 'failed') {
      continue;
    }

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          'notificationState.lastDailyRewardReminderAt': now,
        },
      },
    ).exec();
  }
};

const runSafely = async (task: () => Promise<void>, label: string) => {
  try {
    await task();
  } catch (error) {
    console.error(`[notifications] ${label} failed:`, error);
  }
};

export const startNotificationSchedulers = () => {
  if (schedulerStarted) {
    return;
  }

  schedulerStarted = true;

  void runSafely(
    processCompletedMiningNotifications,
    'initial mining completion scan',
  );
  void runSafely(
    processDailyRewardAvailabilityNotifications,
    'initial daily reward scan',
  );

  setInterval(() => {
    void runSafely(
      processCompletedMiningNotifications,
      'mining completion scan',
    );
  }, MINING_CHECK_INTERVAL_MS);

  setInterval(() => {
    void runSafely(
      processDailyRewardAvailabilityNotifications,
      'daily reward reminder scan',
    );
  }, DAILY_REWARD_CHECK_INTERVAL_MS);
};
