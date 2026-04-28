import mongoose from 'mongoose';
import Withdraw, {
  type IWithdraw,
  type IWithdrawBreakdown,
  type WithdrawStatus,
} from '../models/Withdraw.js';
import { syncWithdrawTransactions } from './transactionLedgerService.js';
import { getWalletBalanceSummary } from './walletService.js';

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
  amount: number;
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

const normalizeAmount = (value: unknown) => {
  const amount = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(amount) ? amount : NaN;
};

const roundAmount = (value: number) => Number(value.toFixed(6));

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

const assertValidAmount = (amount: unknown) => {
  const normalizedAmount = normalizeAmount(amount);

  if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
    throw new WithdrawServiceError('Amount must be greater than 0.', 400);
  }

  return roundAmount(normalizedAmount);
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

const getWithdrawBreakdown = async (email: string): Promise<IWithdrawBreakdown> => {
  const walletSummary = await getWalletBalanceSummary(email);

  return {
    mining: walletSummary.miningBalance,
    referral: walletSummary.referralBalance,
    rewards: walletSummary.rewardsBalance,
  };
};

export const requestWithdraw = async (
  input: RequestWithdrawInput
): Promise<IWithdraw> => {
  const userId = assertValidUserId(input.userId);
  const email = assertValidEmail(input.email);
  const amount = assertValidAmount(input.amount);

  const now = new Date();
  const [breakdown, walletSummary] = await Promise.all([
    getWithdrawBreakdown(email),
    getWalletBalanceSummary(email),
  ]);

  if (amount > walletSummary.walletBalance) {
    throw new WithdrawServiceError(
      `Requested withdraw amount exceeds available wallet balance of ${walletSummary.walletBalance.toFixed(6)} APE.`,
      400,
    );
  }

  try {
    const withdraw = new Withdraw({
      userId,
      email,
      amount,
      isActive: true,
      status: 'pending',
      withdrawalDate: now,
      _lastDashboardEdit: now,
      breakdown,
    });

    const savedWithdraw = await withdraw.save();
    await syncWithdrawTransactions(savedWithdraw);
    return savedWithdraw;
  } catch (error) {
    const validationError = buildValidationError(error);
    if (validationError) {
      throw validationError;
    }

    throw error;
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

  withdraw.status = nextStatus;
  withdraw._lastDashboardEdit = new Date();
  withdraw.isActive = nextStatus === 'pending';

  try {
    const savedWithdraw = await withdraw.save();
    await syncWithdrawTransactions(savedWithdraw);
    return savedWithdraw;
  } catch (error) {
    const validationError = buildValidationError(error);
    if (validationError) {
      throw validationError;
    }

    throw error;
  }
};
