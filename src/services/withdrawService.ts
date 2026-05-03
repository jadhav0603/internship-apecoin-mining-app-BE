import mongoose, { type ClientSession } from 'mongoose';
import DailyReward from '../models/DailyReward.js';
import Mining from '../models/Mining.js';
import ReferralReward from '../models/ReferralReward.js';
import Withdraw, {
  type IWithdraw,
  type IWithdrawBreakdown,
  type WithdrawStatus,
} from '../models/Withdraw.js';
import { getClaimedBalanceBreakdown } from './walletService.js';
import { getMiningClaimStatus } from '../utils/miningClaimHistory.js';
import {
  notifyWithdrawRequestSubmitted,
  notifyWithdrawStatusUpdated,
} from './appNotificationService.js';

export class WithdrawServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'WithdrawServiceError';
    this.statusCode = statusCode;
  }
}

type RequestWithdrawInput = {
  userId: string;
  email: string;
  upiId: string;
};

type GetWithdrawListInput = {
  userId: string;
  status?: WithdrawStatus;
};

type UpdateWithdrawStatusInput = {
  userId: string;
  id: string;
  status: WithdrawStatus;
};

const normalizeString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const normalizeEmail = (value: unknown) => normalizeString(value).toLowerCase();
const normalizeUpiId = (value: unknown) => normalizeString(value).toLowerCase();

const roundAmount = (value: number) => Number(value.toFixed(6));
const UPI_ID_REGEX = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$/i;

const assertValidUserId = (userId: unknown) => {
  const normalizedUserId = normalizeString(userId);

  if (!normalizedUserId) {
    throw new WithdrawServiceError('Authenticated userId is required.', 401);
  }

  return normalizedUserId;
};

const assertValidEmail = (email: unknown) => {
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail) {
    throw new WithdrawServiceError('Authenticated email is required.', 401);
  }

  return normalizedEmail;
};

const assertValidUpiId = (upiId: unknown) => {
  const normalizedUpiId = normalizeUpiId(upiId);

  if (!normalizedUpiId) {
    throw new WithdrawServiceError('UPI ID is required.', 400);
  }

  if (!UPI_ID_REGEX.test(normalizedUpiId)) {
    throw new WithdrawServiceError(
      'UPI ID must be in a valid format like yourname@bank.',
      400,
    );
  }

  return normalizedUpiId;
};

const assertValidWithdrawId = (id: unknown) => {
  const normalizedId = normalizeString(id);

  if (!normalizedId) {
    throw new WithdrawServiceError('Withdraw id is required.', 400);
  }

  if (!mongoose.Types.ObjectId.isValid(normalizedId)) {
    throw new WithdrawServiceError('Invalid withdraw id.', 400);
  }

  return normalizedId;
};

const assertValidStatus = (status: unknown): WithdrawStatus => {
  const normalizedStatus = normalizeString(status).toLowerCase();

  if (normalizedStatus !== 'pending' && normalizedStatus !== 'paid') {
    throw new WithdrawServiceError('Status must be either pending or paid.', 400);
  }

  return normalizedStatus;
};

const buildValidationError = (error: unknown) => {
  if (!error || typeof error !== 'object' || !('name' in error)) {
    return null;
  }

  const mongooseError = error as {
    name?: string;
    errors?: Record<string, { message?: string }>;
  };

  if (mongooseError.name !== 'ValidationError') {
    return null;
  }

  const message =
    Object.values(mongooseError.errors ?? {})
      .map(issue => issue.message)
      .filter(Boolean)
      .join(' ') || 'Invalid withdraw data.';

  return new WithdrawServiceError(message, 400);
};

const isDuplicateKeyError = (error: unknown) =>
  Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: number }).code === 11000
  );

const getWithdrawBreakdown = async (
  email: string,
  session?: ClientSession
): Promise<IWithdrawBreakdown> => {
  const walletSummary = await getClaimedBalanceBreakdown(
    email,
    session ? { session } : {}
  );

  return {
    mining: walletSummary.mining,
    referral: walletSummary.referral,
    rewards: walletSummary.reward,
  };
};

export const requestWithdraw = async (
  input: RequestWithdrawInput
): Promise<IWithdraw> => {
  const userId = assertValidUserId(input.userId);
  const email = assertValidEmail(input.email);
  const upiId = assertValidUpiId(input.upiId);

  const now = new Date();
  const session = await mongoose.startSession();
  let savedWithdraw: IWithdraw | null = null;

  try {
    await session.withTransaction(async () => {
      const existingPendingWithdraw = await Withdraw.findOne({
        userId,
        status: 'pending',
      })
        .session(session)
        .select({ _id: 1 })
        .lean();

      if (existingPendingWithdraw) {
        throw new WithdrawServiceError('A withdraw request is already pending.', 409);
      }

      const breakdown = await getWithdrawBreakdown(email, session);
      const amount = roundAmount(
        breakdown.mining + breakdown.referral + breakdown.rewards
      );

      if (amount <= 0) {
        throw new WithdrawServiceError(
          'No claimed wallet balance is available to withdraw.',
          400,
        );
      }

      const createdWithdraws = await Withdraw.create(
        [
          {
            userId,
            email,
            upiId,
            amount,
            isActive: true,
            status: 'pending',
            withdrawalDate: now,
            _lastDashboardEdit: now,
            breakdown,
          },
        ],
        { session }
      );
      const withdraw = createdWithdraws[0];

      if (!withdraw) {
        throw new WithdrawServiceError('Withdraw request could not be created.', 500);
      }

      savedWithdraw = withdraw;

      const mining = await Mining.findOne({ email }).session(session);
      if (mining) {
        let updatedMiningClaims = 0;

        mining.claimHistory.forEach(claim => {
          if (getMiningClaimStatus(claim, mining) !== 'claimed') {
            return;
          }

          claim.status = 'withdrawn';
          claim.withdrawalId = String(withdraw._id);
          updatedMiningClaims += 1;
        });

        if (updatedMiningClaims > 0) {
          mining.withdrawnAt = now;
          mining.withdrawalDate = now;
          mining.WithdrawId = String(withdraw._id);
          await mining.save({ session });
        }
      }

      await Promise.all([
        DailyReward.updateMany(
          {
            email,
            status: 'claimed',
          },
          {
            $set: {
              status: 'withdrawn',
              withdrawnAt: now,
            },
          },
          { session }
        ),
        ReferralReward.updateMany(
          {
            referrer: email,
            status: 'claimed',
          },
          {
            $set: {
              status: 'withdrawn',
              withdrawnAt: now,
            },
          },
          { session }
        ),
      ]);
    });

    if (!savedWithdraw) {
      throw new WithdrawServiceError('Withdraw request could not be created.', 500);
    }

    notifyWithdrawRequestSubmitted(email, savedWithdraw);
    return savedWithdraw;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new WithdrawServiceError('A withdraw request is already pending.', 409);
    }

    const validationError = buildValidationError(error);
    if (validationError) {
      throw validationError;
    }

    throw error;
  } finally {
    await session.endSession();
  }
};

export const getWithdrawList = async (
  input: GetWithdrawListInput
): Promise<IWithdraw[]> => {
  const userId = assertValidUserId(input.userId);
  const filters: {
    userId: string;
    status?: WithdrawStatus;
  } = { userId };

  if (typeof input.status !== 'undefined') {
    filters.status = assertValidStatus(input.status);
  }

  return Withdraw.find(filters).sort({ createdAt: -1 }).exec();
};

export const getWithdrawById = async (
  id: string,
  userId: string
): Promise<IWithdraw> => {
  const normalizedId = assertValidWithdrawId(id);
  const normalizedUserId = assertValidUserId(userId);

  const withdraw = await Withdraw.findOne({
    _id: normalizedId,
    userId: normalizedUserId,
  }).exec();

  if (!withdraw) {
    throw new WithdrawServiceError('Withdraw record not found.', 404);
  }

  return withdraw;
};

export const updateWithdrawStatus = async (
  input: UpdateWithdrawStatusInput
): Promise<IWithdraw> => {
  const normalizedId = assertValidWithdrawId(input.id);
  const normalizedUserId = assertValidUserId(input.userId);
  const nextStatus = assertValidStatus(input.status);

  const withdraw = await Withdraw.findOne({
    _id: normalizedId,
    userId: normalizedUserId,
  }).exec();

  if (!withdraw) {
    throw new WithdrawServiceError('Withdraw record not found.', 404);
  }

  const previousStatus = withdraw.status;
  withdraw.status = nextStatus;
  withdraw._lastDashboardEdit = new Date();
  withdraw.isActive = nextStatus === 'pending';

  try {
    const savedWithdraw = await withdraw.save();

    if (previousStatus !== nextStatus) {
      notifyWithdrawStatusUpdated(savedWithdraw.email, savedWithdraw);
    }

    return savedWithdraw;
  } catch (error) {
    const validationError = buildValidationError(error);
    if (validationError) {
      throw validationError;
    }

    throw error;
  }
};
