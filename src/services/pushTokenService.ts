import User from '../models/User.js';

const normalizeString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const normalizeEmail = (value: unknown) => normalizeString(value).toLowerCase();
const normalizeToken = (value: unknown) => normalizeString(value);

const buildUserFilter = (input: { uid?: string | null; email?: string | null }) => {
  const uid = normalizeString(input.uid);
  const email = normalizeEmail(input.email);

  if (uid && email) {
    return {
      $or: [{ uid }, { email }],
    };
  }

  if (uid) {
    return { uid };
  }

  if (email) {
    return { email };
  }

  return null;
};

export const registerUserPushToken = async (input: {
  uid?: string | null;
  email?: string | null;
  token: string;
}) => {
  const token = normalizeToken(input.token);
  const filter = buildUserFilter(input);

  if (!filter || !token) {
    return null;
  }

  return User.findOneAndUpdate(
    filter,
    {
      $set: { fcmToken: token },
      $addToSet: { fcmTokens: token },
    },
    {
      new: true,
      upsert: false,
    },
  ).exec();
};

export const unregisterUserPushToken = async (input: {
  uid?: string | null;
  email?: string | null;
  token: string;
}) => {
  const token = normalizeToken(input.token);
  const filter = buildUserFilter(input);

  if (!filter || !token) {
    return null;
  }

  const user = await User.findOneAndUpdate(
    filter,
    {
      $pull: { fcmTokens: token },
    },
    { new: true },
  ).exec();

  if (!user) {
    return null;
  }

  const remainingTokens = Array.isArray(user.fcmTokens)
    ? user.fcmTokens.filter(Boolean)
    : [];

  user.fcmToken = remainingTokens[0] ?? '';
  await user.save();

  return user;
};

export const removeInvalidPushTokens = async (
  userId: string,
  tokens: string[],
) => {
  if (!userId || tokens.length === 0) {
    return;
  }

  const user = await User.findByIdAndUpdate(
    userId,
    {
      $pull: {
        fcmTokens: { $in: tokens },
      },
    },
    { new: true },
  ).exec();

  if (!user) {
    return;
  }

  const remainingTokens = Array.isArray(user.fcmTokens)
    ? user.fcmTokens.filter(Boolean)
    : [];
  user.fcmToken = remainingTokens[0] ?? '';
  await user.save();
};
