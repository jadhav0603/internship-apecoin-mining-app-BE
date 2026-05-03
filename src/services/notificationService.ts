import type { BatchResponse } from 'firebase-admin/messaging';
import admin from '../config/firebase.js';
import User from '../models/User.js';
import { removeInvalidPushTokens } from './pushTokenService.js';

type NotificationRecipient = {
  uid?: string;
  email?: string;
};

export type AppNotificationInput = {
  title: string;
  body: string;
  data?: Record<string, string>;
};

export type NotificationSendResult = {
  recipientEmail: string | null;
  successCount: number;
  failureCount: number;
  status: 'sent' | 'skipped_no_tokens' | 'failed';
  invalidTokens: string[];
};

const normalizeString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const normalizeEmail = (value: unknown) => normalizeString(value).toLowerCase();

const INVALID_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

const getUserByRecipient = async (recipient: NotificationRecipient) => {
  const uid = normalizeString(recipient.uid);
  const email = normalizeEmail(recipient.email);

  if (uid && email) {
    return User.findOne({
      $or: [{ uid }, { email }],
    }).exec();
  }

  if (uid) {
    return User.findOne({ uid }).exec();
  }

  if (email) {
    return User.findOne({ email }).exec();
  }

  return null;
};

const extractUniqueTokens = (user: {
  fcmToken?: string;
  fcmTokens?: string[];
}) => {
  const tokens = [
    ...(Array.isArray(user.fcmTokens) ? user.fcmTokens : []),
    ...(user.fcmToken ? [user.fcmToken] : []),
  ]
    .map(token => normalizeString(token))
    .filter(Boolean);

  return [...new Set(tokens)];
};

const buildBatchMessage = (tokens: string[], input: AppNotificationInput) => ({
  tokens,
  notification: {
    title: input.title,
    body: input.body,
  },
  ...(input.data ? { data: input.data } : {}),
  android: {
    priority: 'high' as const,
    notification: {
      channelId: 'apecoin-default-channel',
      sound: 'default',
    },
  },
  apns: {
    headers: {
      'apns-priority': '10',
    },
    payload: {
      aps: {
        sound: 'default',
      },
    },
  },
});

const collectInvalidTokens = (tokens: string[], response: BatchResponse) =>
  response.responses.reduce<string[]>((acc, item, index) => {
    const errorCode = item.error?.code;
    if (errorCode && INVALID_TOKEN_CODES.has(errorCode)) {
      acc.push(tokens[index] ?? '');
    }
    return acc;
  }, []);

export const sendNotificationToUser = async (
  recipient: NotificationRecipient,
  input: AppNotificationInput,
): Promise<NotificationSendResult> => {
  const user = await getUserByRecipient(recipient);
  const recipientEmail =
    (user?.email ?? normalizeEmail(recipient.email)) || null;

  if (!user) {
    return {
      recipientEmail,
      successCount: 0,
      failureCount: 0,
      status: 'skipped_no_tokens',
      invalidTokens: [],
    };
  }

  const tokens = extractUniqueTokens(user);
  if (tokens.length === 0) {
    return {
      recipientEmail,
      successCount: 0,
      failureCount: 0,
      status: 'skipped_no_tokens',
      invalidTokens: [],
    };
  }

  try {
    const response = await admin
      .messaging()
      .sendEachForMulticast(buildBatchMessage(tokens, input));

    const invalidTokens = collectInvalidTokens(tokens, response);
    if (invalidTokens.length > 0) {
      await removeInvalidPushTokens(String(user._id), invalidTokens);
    }

    return {
      recipientEmail,
      successCount: response.successCount,
      failureCount: response.failureCount,
      status: response.successCount > 0 ? 'sent' : 'failed',
      invalidTokens,
    };
  } catch (error) {
    console.error('[notifications] sendNotificationToUser failed:', error);
    return {
      recipientEmail,
      successCount: 0,
      failureCount: tokens.length,
      status: 'failed',
      invalidTokens: [],
    };
  }
};
