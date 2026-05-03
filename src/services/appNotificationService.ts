import type { IWithdraw } from '../models/Withdraw.js';
import { sendNotificationToUser } from './notificationService.js';

const formatHoursLabel = (hours: number) =>
  `${hours} hour${hours === 1 ? '' : 's'}`;

const formatAmount = (value: number) => Number(value.toFixed(6)).toString();

const fireAndForget = (
  promise: Promise<unknown>,
  context: string,
) => {
  void promise.catch(error => {
    console.error(`[notifications] ${context}:`, error);
  });
};

export const notifyMiningStarted = (email: string, selectedHour: number) =>
  fireAndForget(
    sendNotificationToUser(
      { email },
      {
        title: 'Mining started',
        body: `Your ${formatHoursLabel(selectedHour)} mining session is now running.`,
        data: {
          type: 'mining_started',
          screen: 'Mining',
          time: String(selectedHour),
        },
      },
    ),
    'notifyMiningStarted failed',
  );

export const notifyMiningCompleted = async (email: string, selectedHour: number) =>
  sendNotificationToUser(
    { email },
    {
      title: 'Mining completed',
      body: `Your ${formatHoursLabel(selectedHour)} mining session has finished. Claim your APE.`,
      data: {
        type: 'mining_completed',
        screen: 'Mining',
        time: String(selectedHour),
      },
    },
  );

export const notifyDailyRewardAvailable = async (email: string) =>
  sendNotificationToUser(
    { email },
    {
      title: 'Daily reward available',
      body: 'Your next daily reward is ready to claim.',
      data: {
        type: 'daily_reward_available',
        screen: 'MainTabs',
        tab: 'Reward',
      },
    },
  );

export const notifyWithdrawRequestSubmitted = (email: string, withdraw: IWithdraw) =>
  fireAndForget(
    sendNotificationToUser(
      { email },
      {
        title: 'Withdraw request submitted',
        body: `${formatAmount(withdraw.amount)} APE has been submitted for withdrawal review.`,
        data: {
          type: 'withdraw_request_submitted',
          screen: 'MainTabs',
          tab: 'Wallet',
          withdrawId: String(withdraw._id),
        },
      },
    ),
    'notifyWithdrawRequestSubmitted failed',
  );
