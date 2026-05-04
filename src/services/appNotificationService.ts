import type { IWithdraw } from '../models/Withdraw.js';
import { sendNotificationToUser } from './notificationService.js';

const formatHoursLabel = (hours: number) =>
  `${hours} hour${hours === 1 ? '' : 's'}`;

const formatAmount = (value: number) => Number(value.toFixed(6)).toString();
const formatEmailName = (email: string) => email.split('@')[0] || 'A user';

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

export const notifyMiningStopped = (email: string) =>
  fireAndForget(
    sendNotificationToUser(
      { email },
      {
        title: 'Mining stopped',
        body: 'Your mining session was stopped before completion.',
        data: {
          type: 'mining_stopped',
          screen: 'Mining',
        },
      },
    ),
    'notifyMiningStopped failed',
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

export const notifyMiningClaimSuccess = (email: string, amount: number) =>
  fireAndForget(
    sendNotificationToUser(
      { email },
      {
        title: 'Mining reward claimed',
        body: `${formatAmount(amount)} APE was added to your wallet.`,
        data: {
          type: 'mining_claim_success',
          screen: 'MainTabs',
          tab: 'Wallet',
          amount: formatAmount(amount),
        },
      },
    ),
    'notifyMiningClaimSuccess failed',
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

export const notifyDailyRewardClaimSuccess = (
  email: string,
  amount: number,
  day: number,
) =>
  fireAndForget(
    sendNotificationToUser(
      { email },
      {
        title: 'Reward claimed successfully',
        body: `${formatAmount(amount)} APE from day ${day} was added to your wallet.`,
        data: {
          type: 'daily_reward_claim_success',
          screen: 'MainTabs',
          tab: 'Reward',
          amount: formatAmount(amount),
          day: String(day),
        },
      },
    ),
    'notifyDailyRewardClaimSuccess failed',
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

export const notifyWithdrawStatusUpdated = (
  email: string,
  withdraw: IWithdraw,
) =>
  fireAndForget(
    sendNotificationToUser(
      { email },
      {
        title:
          withdraw.status === 'paid'
            ? 'Withdrawal approved'
            : 'Withdrawal updated',
        body:
          withdraw.status === 'paid'
            ? `${formatAmount(withdraw.amount)} APE withdrawal has been approved.`
            : `Your ${formatAmount(withdraw.amount)} APE withdrawal is now ${withdraw.status}.`,
        data: {
          type:
            withdraw.status === 'paid'
              ? 'withdraw_approved'
              : 'withdraw_status_updated',
          screen: 'MainTabs',
          tab: 'Wallet',
          withdrawId: String(withdraw._id),
          status: withdraw.status,
        },
      },
    ),
    'notifyWithdrawStatusUpdated failed',
  );

export const notifyReferralJoined = (
  referrerEmail: string,
  inviteeEmail: string,
) =>
  fireAndForget(
    sendNotificationToUser(
      { email: referrerEmail },
      {
        title: 'New referral joined',
        body: `${formatEmailName(inviteeEmail)} joined with your referral.`,
        data: {
          type: 'referral_joined',
          screen: 'MainTabs',
          tab: 'Referral',
          inviteeEmail,
        },
      },
    ),
    'notifyReferralJoined failed',
  );

export const notifyReferralRewardCredited = (
  referrerEmail: string,
  inviteeEmail: string,
  rewardAmount: number,
) =>
  fireAndForget(
    sendNotificationToUser(
      { email: referrerEmail },
      {
        title: 'Referral reward credited',
        body: `${formatAmount(rewardAmount)} APE was credited from ${formatEmailName(inviteeEmail)}.`,
        data: {
          type: 'referral_reward_credited',
          screen: 'MainTabs',
          tab: 'Referral',
          inviteeEmail,
          amount: formatAmount(rewardAmount),
        },
      },
    ),
    'notifyReferralRewardCredited failed',
  );

export const notifyMiningReminder = async (email: string) =>
  sendNotificationToUser(
    { email },
    {
      title: 'Start mining and earn now',
      body: 'Your mining session is inactive. Start mining to keep earning APE.',
      data: {
        type: 'mining_reminder',
        screen: 'Mining',
      },
    },
  );

export const notifyInactiveUserReminder = async (email: string, inactiveDays: number) =>
  sendNotificationToUser(
    { email },
    {
      title: 'We miss you',
      body: `You have been inactive for ${inactiveDays} day${inactiveDays === 1 ? '' : 's'}. Come back and earn more APE.`,
      data: {
        type: 'inactive_user_reengagement',
        screen: 'MainTabs',
        tab: 'Home',
        inactiveDays: String(inactiveDays),
      },
    },
  );
