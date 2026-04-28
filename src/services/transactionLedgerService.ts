import DailyReward from '../models/DailyReward.js';
import Mining, { type IClaimHistory, type IMining } from '../models/Mining.js';
import ReferralReward, {
  type IReferralReward,
  type IReferralRewardHistoryEntry,
} from '../models/ReferralReward.js';
import Transaction, {
  type TransactionStatus,
  type TransactionType,
} from '../models/Transaction.js';
import User from '../models/User.js';
import Withdraw, { type IWithdraw } from '../models/Withdraw.js';

export type TransactionHistoryFilterInput = {
  userId: string;
  email: string;
  type?: string;
  status?: string;
};

export type TransactionHistoryItem = {
  id: string;
  userId: string;
  type: TransactionType;
  title: string;
  amount: number;
  status: TransactionStatus;
  date: Date;
  isCredit: boolean;
};

type UpsertTransactionInput = {
  userId: string;
  email: string;
  type: TransactionType;
  status: TransactionStatus;
  amount: number;
  date: Date;
  title: string;
  sourceKind: string;
  sourceId: string;
  sourceEntryId?: string;
  isCredit: boolean;
  metadata?: Record<string, unknown>;
};

const TRANSACTION_DECIMAL_PLACES = 6;

const VALID_TYPES = new Set<TransactionType>(['mining', 'reward', 'referral']);
const VALID_STATUSES = new Set<TransactionStatus>([
  'pending',
  'claimed',
  'withdrawn',
]);

const roundAmount = (value: number) =>
  Number((Number.isFinite(value) ? value : 0).toFixed(TRANSACTION_DECIMAL_PLACES));

const normalizeEmail = (value: string) => value.trim().toLowerCase();

const normalizeUserId = (value: string) => value.trim();

const toDate = (value: unknown, fallback = new Date(0)) => {
  const date = value instanceof Date ? value : value ? new Date(value as string) : fallback;
  return Number.isNaN(date.getTime()) ? fallback : date;
};

const toSourceEntryId = (value: unknown, fallback: string) => {
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return fallback;
};

type TransactionHistoryRecord = {
  id: string;
  userId: string;
  type: TransactionType;
  title: string;
  amount: number;
  status: TransactionStatus;
  date: Date;
  direction: 'credit' | 'debit';
};

const toTransactionHistoryItem = (
  transaction: TransactionHistoryRecord
): TransactionHistoryItem => ({
  id: String(transaction.id),
  userId: transaction.userId,
  type: transaction.type,
  title: transaction.title,
  amount: roundAmount(transaction.amount),
  status: transaction.status,
  date: toDate(transaction.date),
  isCredit: transaction.direction !== 'debit',
});

type PersistedTransactionInput = {
  userId: string;
  email: string;
  type: TransactionType;
  status: Exclude<TransactionStatus, 'pending'>;
  amount: number;
  date: Date;
  title: string;
  sourceKind: string;
  sourceId: string;
  sourceEntryId: string;
  isCredit: boolean;
  metadata?: Record<string, unknown>;
};

type ClaimTransactionSeed = {
  type: TransactionType;
  title: string;
  amount: number;
  date: Date;
  sourceKind: string;
  sourceId: string;
  sourceEntryId: string;
  metadata?: Record<string, unknown>;
  remainingAmount: number;
  withdrawnAllocations: Array<{
    amount: number;
    withdrawId: string;
    withdrawStatus: string;
  }>;
};

const TRANSACTION_EPSILON = 1 / 10 ** TRANSACTION_DECIMAL_PLACES;

const isClaimTransactionSeed = (
  value: ClaimTransactionSeed | null
): value is ClaimTransactionSeed => value !== null;

const normalizeTypeFilter = (value: unknown): TransactionType | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalizedValue = value.trim().toLowerCase() as TransactionType;
  return VALID_TYPES.has(normalizedValue) ? normalizedValue : undefined;
};

const normalizeStatusFilter = (value: unknown): TransactionStatus | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalizedValue = value.trim().toLowerCase() as TransactionStatus;
  return VALID_STATUSES.has(normalizedValue) ? normalizedValue : undefined;
};

const resolveUserIdentity = async (email: string, userId?: string) => {
  const normalizedEmail = normalizeEmail(email);
  const normalizedUserId = userId ? normalizeUserId(userId) : '';

  if (normalizedUserId) {
    return {
      userId: normalizedUserId,
      email: normalizedEmail,
    };
  }

  const user = await User.findOne({ email: normalizedEmail })
    .select({ uid: 1, email: 1, _id: 0 })
    .lean();

  if (!user?.uid || !user?.email) {
    return null;
  }

  return {
    userId: normalizeUserId(user.uid),
    email: normalizeEmail(user.email),
  };
};

const upsertTransaction = async (input: UpsertTransactionInput) => {
  const amount = roundAmount(input.amount);

  if (amount <= 0) {
    return null;
  }

  return Transaction.findOneAndUpdate(
    {
      userId: input.userId,
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      sourceEntryId: input.sourceEntryId ?? '',
      status: input.status,
    },
    {
      $set: {
        email: input.email,
        type: input.type,
        amount,
        date: input.date,
        title: input.title,
        direction: input.isCredit ? 'credit' : 'debit',
        metadata: input.metadata ?? {},
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    }
  ).exec();
};

const replaceTransactionsForUser = async (
  userId: string,
  transactions: PersistedTransactionInput[]
) => {
  await Transaction.deleteMany({ userId }).exec();

  if (!transactions.length) {
    return 0;
  }

  const docs = transactions
    .map(transaction => {
      const amount = roundAmount(transaction.amount);
      if (amount <= 0) {
        return null;
      }

      return {
        userId,
        email: transaction.email,
        type: transaction.type,
        status: transaction.status,
        amount,
        date: transaction.date,
        title: transaction.title,
        direction: transaction.isCredit ? 'credit' : 'debit',
        sourceKind: transaction.sourceKind,
        sourceId: transaction.sourceId,
        sourceEntryId: transaction.sourceEntryId,
        metadata: transaction.metadata ?? {},
      };
    })
    .filter(Boolean);

  if (!docs.length) {
    return 0;
  }

  await Transaction.insertMany(docs);
  return docs.length;
};

const markClaimedTransactionsAsWithdrawn = async (input: {
  userId: string;
  withdrawId: string;
  withdrawStatus: string;
}) => {
  const userId = normalizeUserId(input.userId);

  const result = await Transaction.updateMany(
    {
      userId,
      status: 'claimed',
      direction: 'credit',
    },
    {
      $set: {
        status: 'withdrawn',
        'metadata.withdrawId': input.withdrawId,
        'metadata.withdrawStatus': input.withdrawStatus,
      },
    }
  ).exec();

  return result.modifiedCount ?? 0;
};

const buildRewardTitle = (day: number) => `Daily Reward (Day ${day})`;

const buildReferralTitle = (invitee: string) => `Referral Reward from ${invitee}`;

const buildClaimTransactionSeeds = (
  rewards: Array<{
    _id: unknown;
    day?: number;
    amount?: number;
    claimedAt?: Date;
  }>,
  mining: Pick<IMining, '_id' | 'claimHistory' | 'claimDate' | 'lastUpdated'> | null,
  referrals: IReferralReward[]
): ClaimTransactionSeed[] => {
  const rewardSeeds = rewards
    .map((reward): ClaimTransactionSeed | null => {
      const amount = roundAmount(reward.amount ?? 0);
      if (amount <= 0) {
        return null;
      }

      return {
        type: 'reward',
        title: buildRewardTitle(reward.day ?? 0),
        amount,
        date: toDate(reward.claimedAt),
        sourceKind: 'daily_reward',
        sourceId: String(reward._id),
        sourceEntryId: 'reward',
        metadata: {
          day: reward.day ?? 0,
        },
        remainingAmount: amount,
        withdrawnAllocations: [],
      };
    })
    .filter(isClaimTransactionSeed);

  const miningSeeds =
    mining?.claimHistory
      ?.map((claim: IClaimHistory, index: number): ClaimTransactionSeed | null => {
        const amount = roundAmount(claim.amount ?? 0);
        if (amount <= 0) {
          return null;
        }

        return {
          type: 'mining',
          title: 'Mining Reward',
          amount,
          date: toDate(claim.claimedAt, toDate(mining.claimDate ?? mining.lastUpdated)),
          sourceKind: 'mining_claim',
          sourceId: String(mining._id),
          sourceEntryId: toSourceEntryId(claim.claimedAt, `claim-${index}`),
          remainingAmount: amount,
          withdrawnAllocations: [],
        };
      })
      .filter(isClaimTransactionSeed) ?? [];

  const referralSeeds = referrals.flatMap(referral => {
    const invitee = referral.invitee || 'Unknown user';
    const history = referral.rewardHistory ?? [];

    if (history.length > 0) {
      return history
        .map((entry: IReferralRewardHistoryEntry, index: number): ClaimTransactionSeed | null => {
          const amount = roundAmount(entry.reward ?? 0);
          if (amount <= 0) {
            return null;
          }

          return {
            type: 'referral',
            title: buildReferralTitle(invitee),
            amount,
            date: toDate(entry.createdAt, toDate(referral.updatedAt)),
            sourceKind: 'referral_reward',
            sourceId: String(referral._id),
            sourceEntryId: toSourceEntryId(entry.createdAt, `entry-${index}`),
            metadata: {
              invitee,
              trigger: entry.trigger ?? '',
            },
            remainingAmount: amount,
            withdrawnAllocations: [],
          };
        })
        .filter(isClaimTransactionSeed);
    }

    const amount = roundAmount(referral.reward ?? 0);
    if (amount <= 0) {
      return [];
    }

    return [
      {
        type: 'referral' as const,
        title: buildReferralTitle(invitee),
        amount,
        date: toDate(referral.updatedAt, toDate(referral.createdAt)),
        sourceKind: 'referral_reward',
        sourceId: String(referral._id),
        sourceEntryId: 'fallback',
        metadata: {
          invitee,
          trigger: '',
        },
        remainingAmount: amount,
        withdrawnAllocations: [],
      },
    ];
  });

  return [...rewardSeeds, ...miningSeeds, ...referralSeeds].sort(
    (left, right) => {
      const dateDelta = left.date.getTime() - right.date.getTime();
      if (dateDelta !== 0) {
        return dateDelta;
      }

      const typeDelta = left.type.localeCompare(right.type);
      if (typeDelta !== 0) {
        return typeDelta;
      }

      const sourceDelta = left.sourceId.localeCompare(right.sourceId);
      if (sourceDelta !== 0) {
        return sourceDelta;
      }

      return left.sourceEntryId.localeCompare(right.sourceEntryId);
    }
  );
};

const clampAmount = (value: number) => {
  const rounded = roundAmount(value);
  return rounded <= TRANSACTION_EPSILON ? 0 : rounded;
};

const buildWithdrawBreakdownByType = (withdraw: IWithdraw): Record<TransactionType, number> => ({
  mining: roundAmount(withdraw.breakdown?.mining ?? 0),
  reward: roundAmount(withdraw.breakdown?.rewards ?? 0),
  referral: roundAmount(withdraw.breakdown?.referral ?? 0),
});

const allocateWithdrawals = (
  claimSeeds: ClaimTransactionSeed[],
  withdraws: IWithdraw[]
) => {
  const claimSeedsByType: Record<TransactionType, ClaimTransactionSeed[]> = {
    mining: claimSeeds.filter(item => item.type === 'mining'),
    reward: claimSeeds.filter(item => item.type === 'reward'),
    referral: claimSeeds.filter(item => item.type === 'referral'),
  };

  const sortedWithdraws = [...withdraws].sort((left, right) => {
    const leftDate = toDate(left.withdrawalDate, toDate(left.updatedAt));
    const rightDate = toDate(right.withdrawalDate, toDate(right.updatedAt));
    return leftDate.getTime() - rightDate.getTime();
  });

  sortedWithdraws.forEach(withdraw => {
    const withdrawDate = toDate(withdraw.withdrawalDate, toDate(withdraw.updatedAt));
    const breakdownByType = buildWithdrawBreakdownByType(withdraw);

    (Object.keys(breakdownByType) as TransactionType[]).forEach(type => {
      let remainingAmount = breakdownByType[type];

      if (remainingAmount <= TRANSACTION_EPSILON) {
        return;
      }

      claimSeedsByType[type].forEach(claimSeed => {
        if (
          remainingAmount <= TRANSACTION_EPSILON ||
          claimSeed.remainingAmount <= TRANSACTION_EPSILON
        ) {
          return;
        }

        const allocatedAmount = clampAmount(
          Math.min(claimSeed.remainingAmount, remainingAmount)
        );

        if (allocatedAmount <= 0) {
          return;
        }

        claimSeed.withdrawnAllocations.push({
          amount: allocatedAmount,
          withdrawId: String(withdraw._id),
          withdrawStatus: withdraw.status,
        });
        claimSeed.remainingAmount = clampAmount(
          claimSeed.remainingAmount - allocatedAmount
        );
        remainingAmount = clampAmount(remainingAmount - allocatedAmount);
      });

      if (remainingAmount > TRANSACTION_EPSILON) {
        console.warn(
          `[transactions] unable to fully allocate ${remainingAmount.toFixed(
            TRANSACTION_DECIMAL_PLACES
          )} ${type} coins for withdraw ${String(withdraw._id)}`
        );
      }
    });
  });
};

const buildPersistedTransactions = (
  userId: string,
  email: string,
  claimSeeds: ClaimTransactionSeed[]
): PersistedTransactionInput[] =>
  claimSeeds.flatMap(seed => {
    const totalWithdrawn = seed.withdrawnAllocations.reduce(
      (sum, item) => sum + item.amount,
      0
    );

    const isWithdrawn = totalWithdrawn > 0;

    const item: PersistedTransactionInput = {
      userId,
      email,
      type: seed.type,
      status: isWithdrawn ? 'withdrawn' : 'claimed',
      amount: seed.amount,
      date: seed.date,
      title: seed.title,
      sourceKind: seed.sourceKind,
      sourceId: seed.sourceId,
      sourceEntryId: seed.sourceEntryId,
      isCredit: true,
      metadata: {
        ...(seed.metadata ?? {}),
        withdrawStatus: seed.withdrawnAllocations[0]?.withdrawStatus,
      },
    };

    return [item];
  });

const rebuildTransactionLedgerForUser = async (input: {
  userId: string;
  email: string;
}) => {
  const userId = normalizeUserId(input.userId);
  const email = normalizeEmail(input.email);

  const [rewards, mining, referrals, withdraws] = await Promise.all([
    DailyReward.find({ email, status: 'claimed' })
      .select({ day: 1, amount: 1, claimedAt: 1 })
      .lean(),
    Mining.findOne({ email })
      .select({
        claimHistory: 1,
        claimDate: 1,
        lastUpdated: 1,
      }),
    ReferralReward.find({ referrer: email })
      .select({
        invitee: 1,
        reward: 1,
        rewardHistory: 1,
        createdAt: 1,
        updatedAt: 1,
      }),
    Withdraw.find({ userId }).select({
      userId: 1,
      email: 1,
      amount: 1,
      status: 1,
      withdrawalDate: 1,
      breakdown: 1,
      updatedAt: 1,
    }),
  ]);

  const combinedClaimSeeds = buildClaimTransactionSeeds(rewards, mining, referrals);
  allocateWithdrawals(combinedClaimSeeds, withdraws);
  const persistedTransactions = buildPersistedTransactions(
    userId,
    email,
    combinedClaimSeeds
  );

  return replaceTransactionsForUser(userId, persistedTransactions);
};

export const recordClaimedRewardTransaction = async (input: {
  email: string;
  userId?: string;
  rewardId: string;
  day: number;
  amount: number;
  claimedAt: Date;
}) => {
  const identity = await resolveUserIdentity(input.email, input.userId);
  if (!identity) {
    return null;
  }

  return upsertTransaction({
    userId: identity.userId,
    email: identity.email,
    type: 'reward',
    status: 'claimed',
    amount: input.amount,
    date: input.claimedAt,
    title: buildRewardTitle(input.day),
    sourceKind: 'daily_reward',
    sourceId: input.rewardId,
    sourceEntryId: '',
    isCredit: true,
    metadata: {
      day: input.day,
    },
  });
};

export const recordClaimedMiningTransaction = async (input: {
  email: string;
  userId?: string;
  miningId: string;
  entryId: string;
  amount: number;
  claimedAt: Date;
}) => {
  const identity = await resolveUserIdentity(input.email, input.userId);
  if (!identity) {
    return null;
  }

  return upsertTransaction({
    userId: identity.userId,
    email: identity.email,
    type: 'mining',
    status: 'claimed',
    amount: input.amount,
    date: input.claimedAt,
    title: 'Mining Reward',
    sourceKind: 'mining_claim',
    sourceId: input.miningId,
    sourceEntryId: input.entryId,
    isCredit: true,
  });
};

export const recordClaimedReferralTransaction = async (input: {
  email: string;
  userId?: string;
  referralId: string;
  entryId: string;
  invitee: string;
  amount: number;
  createdAt: Date;
  trigger?: string;
}) => {
  const identity = await resolveUserIdentity(input.email, input.userId);
  if (!identity) {
    return null;
  }

  return upsertTransaction({
    userId: identity.userId,
    email: identity.email,
    type: 'referral',
    status: 'claimed',
    amount: input.amount,
    date: input.createdAt,
    title: buildReferralTitle(input.invitee),
    sourceKind: 'referral_reward',
    sourceId: input.referralId,
    sourceEntryId: input.entryId,
    isCredit: true,
    metadata: {
      invitee: input.invitee,
      trigger: input.trigger ?? '',
    },
  });
};

export const syncWithdrawTransactions = async (withdraw: IWithdraw) => {
  const userId = normalizeUserId(withdraw.userId);
  const email = normalizeEmail(withdraw.email);
  const existingTransactionCount = await Transaction.countDocuments({
    userId,
  }).exec();

  if (existingTransactionCount === 0) {
    return rebuildTransactionLedgerForUser({
      userId,
      email,
    });
  }

  return markClaimedTransactionsAsWithdrawn({
    userId,
    withdrawId: String(withdraw._id),
    withdrawStatus: withdraw.status,
  });
};

const buildPendingMiningTransaction = (
  userId: string,
  mining: Pick<
    IMining,
    '_id' | 'currentMiningPoints' | 'status' | 'lastUpdated' | 'createdDate' | 'miningStartTime'
  > | null
): TransactionHistoryItem | null => {
  if (!mining) {
    return null;
  }

  const amount = roundAmount(mining.currentMiningPoints ?? 0);
  if (amount <= 0 || mining.status === 'claimed') {
    return null;
  }

  const date = toDate(
    mining.lastUpdated ?? mining.miningStartTime ?? mining.createdDate,
    new Date()
  );

  return {
    id: `pending:mining:${String(mining._id)}`,
    userId,
    type: 'mining',
    title: 'Mining Reward',
    amount,
    status: 'pending',
    date,
    isCredit: true,
  };
};

export const syncLegacyTransactionsForUser = async (input: {
  userId: string;
  email: string;
}) => {
  const userId = normalizeUserId(input.userId);
  const existingTransactionCount = await Transaction.countDocuments({
    userId,
  }).exec();

  if (existingTransactionCount > 0) {
    return existingTransactionCount;
  }

  return rebuildTransactionLedgerForUser(input);
};

export const getTransactionHistory = async (
  input: TransactionHistoryFilterInput
): Promise<TransactionHistoryItem[]> => {
  const userId = normalizeUserId(input.userId);
  const email = normalizeEmail(input.email);
  const typeFilter = normalizeTypeFilter(input.type);
  const statusFilter = normalizeStatusFilter(input.status);

  await syncLegacyTransactionsForUser({ userId, email });

  const query: {
    userId: string;
    type?: TransactionType;
    status?: TransactionStatus;
  } = { userId };

  if (typeFilter) {
    query.type = typeFilter;
  }

  if (statusFilter && statusFilter !== 'pending') {
    query.status = statusFilter;
  }

  const persistedTransactions = await Transaction.find(query)
    .sort({ date: -1 })
    .lean();

  const items = persistedTransactions.map(transaction =>
    toTransactionHistoryItem({
      id: String(transaction._id),
      userId: transaction.userId,
      type: transaction.type,
      title: transaction.title,
      amount: transaction.amount,
      status: transaction.status,
      date: transaction.date,
      direction: transaction.direction,
    })
  );

  if (!statusFilter || statusFilter === 'pending') {
    if (!typeFilter || typeFilter === 'mining') {
      const mining = await Mining.findOne({ email })
        .select({
          currentMiningPoints: 1,
          status: 1,
          lastUpdated: 1,
          createdDate: 1,
          miningStartTime: 1,
        })
        .lean();

      const pendingMiningTransaction = buildPendingMiningTransaction(
        userId,
        mining as Pick<
          IMining,
          '_id' | 'currentMiningPoints' | 'status' | 'lastUpdated' | 'createdDate' | 'miningStartTime'
        > | null
      );

      if (pendingMiningTransaction) {
        items.unshift(pendingMiningTransaction);
      }
    }
  }

  return items.sort((left, right) => right.date.getTime() - left.date.getTime());
};
