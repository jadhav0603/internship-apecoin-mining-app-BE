import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import User from '../models/User.js';
import {
  notifyDailyRewardAvailable,
  notifyMiningCompleted,
  notifyMiningReminder,
  notifyInactiveUserReminder,
} from './appNotificationService.js';

const DAILY_REWARD_WINDOW_MS = 24 * 60 * 60 * 1000;
const MINING_CHECK_INTERVAL_MS = 60 * 1000;
const DAILY_REWARD_CHECK_INTERVAL_MS = 15 * 60 * 1000;
const MINING_REMINDER_DELAY_MS = 12 * 60 * 60 * 1000;
const MINING_REMINDER_REPEAT_MS = 24 * 60 * 60 * 1000;
const MINING_REMINDER_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const INACTIVE_USER_DAYS = 3;
const INACTIVE_USER_WINDOW_MS = INACTIVE_USER_DAYS * 24 * 60 * 60 * 1000;
const INACTIVE_USER_REPEAT_MS = 3 * 24 * 60 * 60 * 1000;
const INACTIVE_USER_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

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

const processMiningReminderNotifications = async () => {
  const [users, miningSessions] = await Promise.all([
    User.find({
      status: 'active',
      fcmTokens: { $exists: true, $ne: [] },
    })
      .select({
        email: 1,
        lastLogin: 1,
        notificationState: 1,
      })
      .lean(),
    Mining.find({})
      .select({
        email: 1,
        status: 1,
        isActive: 1,
        miningStartTime: 1,
        lastUpdated: 1,
        claimDate: 1,
        withdrawalDate: 1,
        withdrawnAt: 1,
      })
      .lean(),
  ]);

  const miningByEmail = new Map(miningSessions.map(session => [session.email, session]));
  const now = new Date();

  for (const user of users) {
    const mining = miningByEmail.get(user.email);

    if (mining?.status === 'mining' && mining.isActive) {
      continue;
    }

    const lastReminderAt = user.notificationState?.lastMiningReminderAt
      ? new Date(user.notificationState.lastMiningReminderAt)
      : null;

    if (
      lastReminderAt &&
      now.getTime() - lastReminderAt.getTime() < MINING_REMINDER_REPEAT_MS
    ) {
      continue;
    }

    const lastMiningActivityAt =
      mining?.withdrawnAt ??
      mining?.withdrawalDate ??
      mining?.claimDate ??
      mining?.lastUpdated ??
      mining?.miningStartTime ??
      user.lastLogin;

    if (!lastMiningActivityAt) {
      continue;
    }

    if (
      now.getTime() - new Date(lastMiningActivityAt).getTime() <
      MINING_REMINDER_DELAY_MS
    ) {
      continue;
    }

    const result = await notifyMiningReminder(user.email);
    if (result.status === 'failed') {
      continue;
    }

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          'notificationState.lastMiningReminderAt': now,
        },
      },
    ).exec();
  }
};

const processInactiveUserNotifications = async () => {
  const users = await User.find({
    status: 'active',
    fcmTokens: { $exists: true, $ne: [] },
    lastLogin: {
      $lte: new Date(Date.now() - INACTIVE_USER_WINDOW_MS),
    },
  })
    .select({
      email: 1,
      lastLogin: 1,
      notificationState: 1,
    })
    .lean();

  const now = new Date();

  for (const user of users) {
    if (!user.lastLogin) {
      continue;
    }

    const lastReminderAt = user.notificationState?.lastInactiveReminderAt
      ? new Date(user.notificationState.lastInactiveReminderAt)
      : null;

    if (
      lastReminderAt &&
      now.getTime() - lastReminderAt.getTime() < INACTIVE_USER_REPEAT_MS
    ) {
      continue;
    }

    const inactiveDays = Math.max(
      INACTIVE_USER_DAYS,
      Math.floor(
        (now.getTime() - new Date(user.lastLogin).getTime()) /
          (24 * 60 * 60 * 1000),
      ),
    );

    const result = await notifyInactiveUserReminder(user.email, inactiveDays);
    if (result.status === 'failed') {
      continue;
    }

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          'notificationState.lastInactiveReminderAt': now,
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
  void runSafely(
    processMiningReminderNotifications,
    'initial mining reminder scan',
  );
  void runSafely(
    processInactiveUserNotifications,
    'initial inactive user scan',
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

  setInterval(() => {
    void runSafely(
      processMiningReminderNotifications,
      'mining reminder scan',
    );
  }, MINING_REMINDER_CHECK_INTERVAL_MS);

  setInterval(() => {
    void runSafely(
      processInactiveUserNotifications,
      'inactive user scan',
    );
  }, INACTIVE_USER_CHECK_INTERVAL_MS);
};
