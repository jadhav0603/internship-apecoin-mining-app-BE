import DailyReward from '../models/DailyReward.js';
import Mining, { type IMining } from '../models/Mining.js';
import type { IReferralRewardHistoryEntry } from '../models/ReferralReward.js';
import ReferralReward from '../models/ReferralReward.js';
import { getLatestClaimableMiningRecord } from './miningSessionService.js';

export type TransactionType = 'mining' | 'reward' | 'referral';
export type TransactionStatus = 'pending' | 'claimed' | 'withdrawn';

export type TransactionHistoryFilterInput = {
  userId: string;
  email: string;
  type?: string;
  status?: string;
  month?: string;
  limit?: number;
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

export type TransactionHistorySummaryPoint = {
  day: string;
  totalMining: number;
  totalReward: number;
  totalReferral: number;
  totalWithdrawal: number;
};

export type TransactionHistorySummary = {
  month: string;
  points: TransactionHistorySummaryPoint[];
  availableMonths: string[];
  totals: {
    totalMining: number;
    totalReward: number;
    totalReferral: number;
    totalWithdrawal: number;
  };
  totalTransactions: number;
  hasData: boolean;
};

type MonthRange = {
  key: string;
  start: Date;
  end: Date;
  daysInMonth: number;
};

type RewardSource = {
  _id: unknown;
  day?: number;
  amount?: number;
  status?: 'claimed' | 'withdrawn';
  claimedAt?: Date;
  withdrawnAt?: Date | null;
};

type MiningSource = Pick<
  IMining,
  | '_id'
  | 'totalEarned'
  | 'claimDate'
  | 'lastUpdated'
  | 'currentMiningPoints'
  | 'status'
  | 'withdrawnAt'
  | 'withdrawalDate'
>;

type ReferralSource = {
  _id: unknown;
  invitee?: string;
  reward?: number;
  status?: 'claimed' | 'withdrawn';
  withdrawnAt?: Date | null;
  rewardHistory?: IReferralRewardHistoryEntry[];
  createdAt?: Date;
  updatedAt?: Date;
};

const TRANSACTION_DECIMAL_PLACES = 6;
const DEFAULT_HISTORY_LIMIT = 200;
const MAX_HISTORY_LIMIT = 300;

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

const toMonthKey = (date: Date) =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

const parseMonthRange = (value?: string | null): MonthRange | null => {
  if (!value) {
    return null;
  }

  const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);

  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }

  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));

  return {
    key: `${year}-${String(month).padStart(2, '0')}`,
    start,
    end,
    daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
};

const getCurrentMonthRange = () => parseMonthRange(toMonthKey(new Date()))!;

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

const normalizeLimit = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_HISTORY_LIMIT;
  }

  return Math.min(Math.floor(parsed), MAX_HISTORY_LIMIT);
};

const buildRewardTitle = (day: number) => `Daily Reward (Day ${day})`;
const buildReferralTitle = (invitee: string) => `Referral Reward from ${invitee}`;

const sortTransactionsLatestFirst = (
  left: TransactionHistoryItem,
  right: TransactionHistoryItem,
) => {
  const dateDelta = right.date.getTime() - left.date.getTime();
  if (dateDelta !== 0) {
    return dateDelta;
  }

  return right.id.localeCompare(left.id);
};

const isWithinMonthRange = (date: Date, monthRange: MonthRange | null) =>
  !monthRange || (date >= monthRange.start && date < monthRange.end);

const buildPendingMiningTransaction = (
  userId: string,
  mining: Pick<
    IMining,
    | '_id'
    | 'currentMiningPoints'
    | 'status'
    | 'lastUpdated'
    | 'createdDate'
    | 'miningStartTime'
    | 'isActive'
  > | null,
): TransactionHistoryItem | null => {
  if (!mining || !mining.isActive) {
    return null;
  }

  const amount = roundAmount(mining.currentMiningPoints ?? 0);
  if (amount <= 0 || mining.status === 'claimed') {
    return null;
  }

  return {
    id: `pending:mining:${String(mining._id)}`,
    userId,
    type: 'mining',
    title: 'Mining Reward',
    amount,
    status: 'pending',
    date: toDate(
      mining.lastUpdated ?? mining.miningStartTime ?? mining.createdDate,
      new Date(),
    ),
    isCredit: true,
  };
};

const buildRewardTransactions = (
  rewards: RewardSource[],
  userId: string,
): TransactionHistoryItem[] =>
  rewards.flatMap(reward => {
    const amount = roundAmount(reward.amount ?? 0);
    if (amount <= 0) {
      return [];
    }

    return [
      {
        id: `reward:${String(reward._id)}`,
        userId,
        type: 'reward',
        title: buildRewardTitle(reward.day ?? 0),
        amount,
        status: reward.status === 'withdrawn' ? 'withdrawn' : 'claimed',
        date: toDate(reward.claimedAt, toDate(reward.withdrawnAt)),
        isCredit: true,
      },
    ];
  });

const buildMiningTransactions = (
  miningSessions: MiningSource[],
  userId: string,
): TransactionHistoryItem[] =>
  miningSessions.flatMap(session => {
    const amount = roundAmount(session.totalEarned ?? 0);
    if (amount <= 0) {
      return [];
    }

    return [
      {
        id: `mining:${String(session._id)}`,
        userId,
        type: 'mining',
        title: 'Mining Reward',
        amount,
        status: session.status === 'withdrawn' ? 'withdrawn' : 'claimed',
        date: toDate(
          session.claimDate,
          toDate(session.withdrawalDate, toDate(session.withdrawnAt, toDate(session.lastUpdated))),
        ),
        isCredit: true,
      },
    ];
  });

const buildReferralTransactions = (
  referrals: ReferralSource[],
  userId: string,
): TransactionHistoryItem[] =>
  referrals.flatMap(referral => {
    const invitee = referral.invitee || 'Unknown user';
    const history = Array.isArray(referral.rewardHistory) ? referral.rewardHistory : [];

    if (history.length > 0) {
      return history.flatMap((entry, index) => {
        const amount = roundAmount(entry.reward ?? 0);
        if (amount <= 0) {
          return [];
        }

        return [
          {
            id: `referral:${String(referral._id)}:${index}`,
            userId,
            type: 'referral' as const,
            title: buildReferralTitle(invitee),
            amount,
            status:
              referral.status === 'withdrawn' ? ('withdrawn' as const) : ('claimed' as const),
            date: toDate(entry.createdAt, toDate(referral.updatedAt, toDate(referral.createdAt))),
            isCredit: true,
          },
        ];
      });
    }

    const amount = roundAmount(referral.reward ?? 0);
    if (amount <= 0) {
      return [];
    }

    return [
      {
        id: `referral:${String(referral._id)}:fallback`,
        userId,
        type: 'referral',
        title: buildReferralTitle(invitee),
        amount,
        status: referral.status === 'withdrawn' ? 'withdrawn' : 'claimed',
        date: toDate(referral.updatedAt, toDate(referral.createdAt)),
        isCredit: true,
      },
    ];
  });

const buildSourceTransactions = async (
  userId: string,
  email: string,
): Promise<TransactionHistoryItem[]> => {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedEmail = normalizeEmail(email);

  const [rewards, miningSessions, referrals, pendingMining] =
    await Promise.all([
      DailyReward.find({
        email: normalizedEmail,
        status: { $in: ['claimed', 'withdrawn'] },
        isActive: true,
      })
        .select({ day: 1, amount: 1, status: 1, claimedAt: 1, withdrawnAt: 1 })
        .lean<RewardSource[]>(),
      Mining.find({
        email: normalizedEmail,
        status: { $in: ['claimed', 'withdrawn'] },
        isActive: true,
        totalEarned: { $gt: 0 },
        claimDate: { $ne: null },
      })
        .select({
          totalEarned: 1,
          claimDate: 1,
          lastUpdated: 1,
          currentMiningPoints: 1,
          status: 1,
          withdrawnAt: 1,
          withdrawalDate: 1,
        })
        .lean<MiningSource[]>(),
      ReferralReward.find({
        referrer: normalizedEmail,
        status: { $in: ['claimed', 'withdrawn'] },
        isActive: true,
      })
        .select({
          invitee: 1,
          reward: 1,
          status: 1,
          withdrawnAt: 1,
          rewardHistory: 1,
          createdAt: 1,
          updatedAt: 1,
        })
        .lean<ReferralSource[]>(),
      getLatestClaimableMiningRecord(normalizedEmail),
    ]);

  const items = [
    ...buildRewardTransactions(rewards, normalizedUserId),
    ...buildMiningTransactions(miningSessions, normalizedUserId),
    ...buildReferralTransactions(referrals, normalizedUserId),
  ];

  const pendingItem = buildPendingMiningTransaction(
    normalizedUserId,
    pendingMining as Pick<
      IMining,
      | '_id'
      | 'currentMiningPoints'
      | 'status'
      | 'lastUpdated'
      | 'createdDate'
      | 'miningStartTime'
      | 'isActive'
    > | null,
  );

  if (pendingItem) {
    items.push(pendingItem);
  }

  return items.sort(sortTransactionsLatestFirst);
};

const buildAvailableMonths = (
  items: TransactionHistoryItem[],
  selectedMonth: string,
) => {
  const monthSet = new Set<string>([selectedMonth, toMonthKey(new Date())]);

  items.forEach(item => {
    monthSet.add(toMonthKey(item.date));
  });

  return Array.from(monthSet)
    .sort((left, right) => right.localeCompare(left))
    .slice(0, 12);
};

export const getTransactionHistory = async (
  input: TransactionHistoryFilterInput,
): Promise<TransactionHistoryItem[]> => {
  const userId = normalizeUserId(input.userId);
  const email = normalizeEmail(input.email);
  const typeFilter = normalizeTypeFilter(input.type);
  const statusFilter = normalizeStatusFilter(input.status);
  const monthRange = parseMonthRange(input.month) ?? null;
  const historyLimit = normalizeLimit(input.limit);

  const items = await buildSourceTransactions(userId, email);

  return items
    .filter(item => !typeFilter || item.type === typeFilter)
    .filter(item => !statusFilter || item.status === statusFilter)
    .filter(item => isWithinMonthRange(item.date, monthRange))
    .sort(sortTransactionsLatestFirst)
    .slice(0, historyLimit);
};

export const getTransactionHistorySummary = async (
  input: Pick<TransactionHistoryFilterInput, 'userId' | 'email' | 'month'>,
): Promise<TransactionHistorySummary> => {
  const userId = normalizeUserId(input.userId);
  const email = normalizeEmail(input.email);
  const monthRange = parseMonthRange(input.month) ?? getCurrentMonthRange();

  const items = await buildSourceTransactions(userId, email);
  const availableMonths = buildAvailableMonths(items, monthRange.key);
  const pointsByDay = new Map<number, TransactionHistorySummaryPoint>();
  let totalTransactions = 0;

  for (let day = 1; day <= monthRange.daysInMonth; day += 1) {
    pointsByDay.set(day, {
      day: String(day).padStart(2, '0'),
      totalMining: 0,
      totalReward: 0,
      totalReferral: 0,
      totalWithdrawal: 0,
    });
  }

  items.forEach(item => {
    if (!isWithinMonthRange(item.date, monthRange)) {
      return;
    }

    const dayPoint = pointsByDay.get(item.date.getUTCDate());
    if (!dayPoint) {
      return;
    }

    if (item.type === 'reward') {
      dayPoint.totalReward = roundAmount(dayPoint.totalReward + item.amount);
    } else if (item.type === 'referral') {
      dayPoint.totalReferral = roundAmount(dayPoint.totalReferral + item.amount);
    } else {
      dayPoint.totalMining = roundAmount(dayPoint.totalMining + item.amount);
    }

    totalTransactions += 1;
  });

  const points = Array.from(pointsByDay.values());
  const totals = points.reduce(
    (sum, point) => ({
      totalMining: roundAmount(sum.totalMining + point.totalMining),
      totalReward: roundAmount(sum.totalReward + point.totalReward),
      totalReferral: roundAmount(sum.totalReferral + point.totalReferral),
      totalWithdrawal: roundAmount(sum.totalWithdrawal + point.totalWithdrawal),
    }),
    {
      totalMining: 0,
      totalReward: 0,
      totalReferral: 0,
      totalWithdrawal: 0,
    },
  );

  const hasData =
    totalTransactions > 0 ||
    totals.totalMining > 0 ||
    totals.totalReward > 0 ||
    totals.totalReferral > 0;

  return {
    month: monthRange.key,
    points,
    availableMonths,
    totals,
    totalTransactions,
    hasData,
  };
};
