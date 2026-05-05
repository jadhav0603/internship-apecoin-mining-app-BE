import type { ClientSession } from 'mongoose';
import Mining, { type IMining } from '../models/Mining.js';

const MINING_DECIMAL_PLACES = 6;

const roundAmount = (value: number) =>
  Number((Number.isFinite(value) ? value : 0).toFixed(MINING_DECIMAL_PLACES));

const normalizeEmail = (value: string) => value.trim().toLowerCase();

const baseSessionSort = {
  createdDate: -1 as const,
  lastUpdated: -1 as const,
  _id: -1 as const,
};

const claimedSort = {
  claimDate: -1 as const,
  createdDate: -1 as const,
  _id: -1 as const,
};

type QueryOptions = {
  session?: ClientSession | null;
};

type LegacyMiningDocument = IMining & {
  _doc?: Record<string, unknown>;
  claimHistory?: unknown;
};

const withOptionalSession = <T extends { session: (value: ClientSession | null) => T }>(
  query: T,
  session?: ClientSession | null,
) => query.session(session ?? null);

const eligibleClaimedWithdrawIdCondition = [
  { WithdrawId: null },
  { WithdrawId: '' },
  { WithdrawId: { $exists: false } },
];

const buildEligibleClaimedMiningFilter = (email: string) => ({
  email: normalizeEmail(email),
  status: 'claimed' as const,
  isActive: true,
  totalEarned: { $gt: 0 },
  claimDate: { $ne: null },
  $or: eligibleClaimedWithdrawIdCondition,
});

const buildClaimableMiningFilter = (email: string) => ({
  email: normalizeEmail(email),
  isActive: true,
  currentMiningPoints: { $gt: 0 },
  $or: [
    { status: 'mining' as const },
    {
      status: 'withdrawn' as const,
      claimDate: null,
      withdrawnAt: null,
      withdrawalDate: null,
      $or: eligibleClaimedWithdrawIdCondition,
    },
  ],
});

const unsetLegacyClaimHistory = async (
  miningId: string,
  email: string,
  options: QueryOptions = {},
) => {
  await Mining.updateOne(
    {
      _id: miningId,
      email: normalizeEmail(email),
      isActive: true,
    },
    { $unset: { claimHistory: 1 } },
  )
    .session(options.session ?? null)
    .exec();
};

const stripLegacyClaimHistoryFromInstance = (mining: IMining | null) => {
  if (!mining) {
    return mining;
  }

  const legacyMining = mining as LegacyMiningDocument;
  delete legacyMining.claimHistory;

  if (legacyMining._doc) {
    delete legacyMining._doc.claimHistory;
  }

  return mining;
};

const sanitizeLegacyMiningRecord = async (
  mining: IMining | null,
  options: QueryOptions = {},
): Promise<IMining | null> => {
  if (!mining) {
    return null;
  }

  await unsetLegacyClaimHistory(String(mining._id), mining.email, options);
  return stripLegacyClaimHistoryFromInstance(mining);
};

const findLatestMiningRecord = async (
  filter: Record<string, unknown>,
  sort: Record<string, 1 | -1>,
  options: QueryOptions = {},
): Promise<IMining | null> =>
  sanitizeLegacyMiningRecord(
    await withOptionalSession(
      Mining.findOne(filter).sort(sort),
      options.session,
    ),
    options,
  );

export const getActiveMiningSession = (
  email: string,
  options: QueryOptions = {},
) =>
  findLatestMiningRecord(
    {
      email: normalizeEmail(email),
      status: 'mining',
      isActive: true,
    },
    baseSessionSort,
    options,
  );

export const getLatestClaimableMiningRecord = (
  email: string,
  options: QueryOptions = {},
) =>
  findLatestMiningRecord(
    buildClaimableMiningFilter(email),
    baseSessionSort,
    options,
  );

export const getLatestClaimedMiningRecord = (
  email: string,
  options: QueryOptions = {},
) =>
  findLatestMiningRecord(
    {
      email: normalizeEmail(email),
      status: 'claimed',
      isActive: true,
    },
    claimedSort,
    options,
  );

export const getLatestMiningRecord = (email: string, options: QueryOptions = {}) =>
  findLatestMiningRecord(
    {
      email: normalizeEmail(email),
      isActive: true,
    },
    baseSessionSort,
    options,
  );

export const getMiningStatusRecord = async (
  email: string,
  options: QueryOptions = {},
): Promise<IMining | null> => {
  const activeSession = await getActiveMiningSession(email, options);
  if (activeSession) {
    return activeSession;
  }

  const claimableRecord = await getLatestClaimableMiningRecord(email, options);
  if (claimableRecord) {
    return claimableRecord;
  }

  const claimedRecord = await getLatestClaimedMiningRecord(email, options);
  if (claimedRecord) {
    return claimedRecord;
  }

  return getLatestMiningRecord(email, options);
};

export type MiningAmountSummary = {
  claimedBalance: number;
  withdrawnBalance: number;
  lifetimeClaimedTotal: number;
};

export type MiningClaimAggregate = {
  totalClaimedAmount: number;
  latestClaimDate: Date | null;
  latestMiningStartTime: Date | null;
};

export const getMiningAmountSummary = async (
  email: string,
  options: QueryOptions = {},
): Promise<MiningAmountSummary> => {
  const normalizedEmail = normalizeEmail(email);

  const [summary] = await Mining.aggregate<{
    claimedBalance: number;
    withdrawnBalance: number;
    lifetimeClaimedTotal: number;
  }>([
    {
      $match: {
        email: normalizedEmail,
        isActive: true,
      },
    },
    {
      $group: {
        _id: null,
        claimedBalance: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$status', 'claimed'] },
                  { $eq: ['$isActive', true] },
                  { $gt: [{ $ifNull: ['$totalEarned', 0] }, 0] },
                  { $ne: ['$claimDate', null] },
                  {
                    $or: [
                      { $eq: ['$WithdrawId', null] },
                      { $eq: ['$WithdrawId', ''] },
                    ],
                  },
                ],
              },
              { $ifNull: ['$totalEarned', 0] },
              0,
            ],
          },
        },
        withdrawnBalance: { $sum: 0 },
        lifetimeClaimedTotal: {
          $sum: {
            $cond: [
              { $ne: ['$claimDate', null] },
              { $ifNull: ['$totalEarned', 0] },
              0,
            ],
          },
        },
      },
    },
  ])
    .session(options.session ?? null)
    .exec();

  return {
    claimedBalance: roundAmount(summary?.claimedBalance ?? 0),
    withdrawnBalance: roundAmount(summary?.withdrawnBalance ?? 0),
    lifetimeClaimedTotal: roundAmount(summary?.lifetimeClaimedTotal ?? 0),
  };
};

export const getMiningClaimAggregate = async (
  email: string,
  options: QueryOptions = {},
): Promise<MiningClaimAggregate> => {
  const normalizedEmail = normalizeEmail(email);

  const [summary] = await Mining.aggregate<{
    totalClaimedAmount: number;
    latestClaimDate: Date | null;
    latestMiningStartTime: Date | null;
  }>([
    {
      $match: {
        email: normalizedEmail,
        isActive: true,
      },
    },
    {
      $group: {
        _id: null,
        totalClaimedAmount: {
          $sum: {
            $cond: [
              { $ne: ['$claimDate', null] },
              { $ifNull: ['$totalEarned', 0] },
              0,
            ],
          },
        },
        latestClaimDate: {
          $max: '$claimDate',
        },
        latestMiningStartTime: {
          $max: '$miningStartTime',
        },
      },
    },
  ])
    .session(options.session ?? null)
    .exec();

  return {
    totalClaimedAmount: roundAmount(summary?.totalClaimedAmount ?? 0),
    latestClaimDate: summary?.latestClaimDate ?? null,
    latestMiningStartTime: summary?.latestMiningStartTime ?? null,
  };
};

export const getMiningClaimHistoryByDate = async (
  email: string,
  startDate: Date,
  options: QueryOptions = {},
) => {
  const normalizedEmail = normalizeEmail(email);

  return Mining.aggregate<{
    date: string;
    totalAmount: number;
  }>([
    {
      $match: {
        email: normalizedEmail,
        isActive: true,
        status: 'claimed',
        claimDate: { $gte: startDate, $ne: null },
        totalEarned: { $gt: 0 },
        $or: [
          { WithdrawId: null },
          { WithdrawId: '' },
        ],
      },
    },
    {
      $project: {
        _id: 0,
        date: {
          $dateToString: {
            format: '%Y-%m-%d',
            date: '$claimDate',
            timezone: 'UTC',
          },
        },
        totalEarned: {
          $ifNull: ['$totalEarned', 0],
        },
      },
    },
    {
      $group: {
        _id: '$date',
        totalAmount: { $sum: '$totalEarned' },
      },
    },
    {
      $sort: { _id: 1 },
    },
    {
      $project: {
        _id: 0,
        date: '$_id',
        totalAmount: 1,
      },
    },
  ])
    .session(options.session ?? null)
    .exec();
};

export const getLatestMiningActivityByEmail = async () =>
  Mining.aggregate<{
    email: string;
    hasActiveMining: boolean;
    lastActivityAt: Date | null;
  }>([
    {
      $match: {
        isActive: true,
      },
    },
    {
      $sort: {
        lastUpdated: -1,
        createdDate: -1,
        _id: -1,
      },
    },
    {
      $group: {
        _id: '$email',
        hasActiveMining: {
          $max: {
            $cond: [
              {
                $and: [
                  { $eq: ['$status', 'mining'] },
                  { $eq: ['$isActive', true] },
                ],
              },
              1,
              0,
            ],
          },
        },
        lastActivityAt: {
          $max: {
            $ifNull: [
              '$withdrawnAt',
              {
                $ifNull: [
                  '$withdrawalDate',
                  {
                    $ifNull: [
                      '$claimDate',
                      {
                        $ifNull: ['$lastUpdated', '$miningStartTime'],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
    },
    {
      $project: {
        _id: 0,
        email: '$_id',
        hasActiveMining: { $eq: ['$hasActiveMining', 1] },
        lastActivityAt: 1,
      },
    },
  ]).exec();

export type CreateMiningRecordInput = {
  email: string;
  multiplier?: number;
  status: 'mining' | 'claimed' | 'withdrawn';
  miningStartTime?: Date | null;
  currentMultiplierStartTime?: Date | null;
  totalEarned?: number;
  previousTotalEarned?: number;
  currentMiningPoints?: number;
  selectedHour?: number;
  selectedMiningPower?: string;
  isActive: boolean;
  speed?: string;
  withdrawnAt?: Date | null;
  withdrawalDate?: Date | null;
  wallet?: string | null;
  WithdrawId?: string | null;
  baseDollarValue?: number;
  dollarToBonkRate?: number;
  adsWatchedCount?: number;
  isPaidPlan?: boolean;
  dollarPlanPerSec?: number;
  multiplierHistory?: IMining['multiplierHistory'];
  lastUpdated?: Date;
  claimDate?: Date | null;
  completionNotificationSentAt?: Date | null;
  createdDate?: Date;
};

export const createMiningRecord = async (
  input: CreateMiningRecordInput,
  options: QueryOptions = {},
) => {
  const created = await Mining.create(
    [
      {
        ...input,
        email: normalizeEmail(input.email),
        isActive: input.isActive,
      },
    ],
    options.session ? { session: options.session } : {},
  );

  return created[0] ?? null;
};

const cloneMultiplierHistory = (mining: IMining) =>
  (mining.multiplierHistory ?? []).map(item => ({
    multiplier: item.multiplier,
    startTime: item.startTime,
    endTime: item.endTime,
    earnedPoints: item.earnedPoints,
    expectedPoints: item.expectedPoints,
    duration: item.duration,
    adWatched: item.adWatched,
  }));

const buildReplacementMiningDoc = (
  source: IMining,
  overrides: Partial<IMining>,
): CreateMiningRecordInput => {
  const draft: CreateMiningRecordInput = {
    email: source.email,
    multiplier: source.multiplier,
    status: source.status,
    miningStartTime: source.miningStartTime ?? null,
    currentMultiplierStartTime: source.currentMultiplierStartTime ?? null,
    totalEarned: source.totalEarned,
    previousTotalEarned: source.previousTotalEarned,
    currentMiningPoints: source.currentMiningPoints,
    selectedHour: source.selectedHour,
    selectedMiningPower: source.selectedMiningPower,
    isActive: source.isActive,
    speed: source.speed,
    withdrawnAt: source.withdrawnAt,
    withdrawalDate: source.withdrawalDate,
    wallet: source.wallet,
    WithdrawId: source.WithdrawId,
    baseDollarValue: source.baseDollarValue,
    dollarToBonkRate: source.dollarToBonkRate,
    adsWatchedCount: source.adsWatchedCount,
    isPaidPlan: source.isPaidPlan,
    dollarPlanPerSec: source.dollarPlanPerSec,
    multiplierHistory: cloneMultiplierHistory(source),
    lastUpdated: source.lastUpdated,
    claimDate: source.claimDate ?? null,
    completionNotificationSentAt: source.completionNotificationSentAt,
    createdDate: source.createdDate,
    ...overrides,
  };

  return {
    ...draft,
    email: normalizeEmail(draft.email),
    isActive: draft.isActive,
    status: draft.status,
  };
};

export const replaceMiningDocument = async (
  sourceId: string,
  email: string,
  replacement: CreateMiningRecordInput,
  options: QueryOptions = {},
) => {
  const session = options.session ?? null;
  const source = await Mining.findOneAndDelete({
    _id: sourceId,
    email: normalizeEmail(email),
    isActive: true,
  }).session(session);

  if (!source) {
    return null;
  }

  return createMiningRecord(replacement, { session });
};

export const replaceWithCompletedMiningDocument = async (
  sourceId: string,
  email: string,
  overrides: {
    currentMiningPoints: number;
    lastUpdated: Date;
    completionNotificationSentAt?: Date | null;
  },
  options: QueryOptions = {},
) => {
  const session = options.session ?? null;
  const source = await Mining.findOneAndDelete({
    _id: sourceId,
    email: normalizeEmail(email),
    status: 'mining',
    isActive: true,
  }).session(session);

  if (!source) {
    return null;
  }

  return createMiningRecord(
    buildReplacementMiningDoc(source, {
      status: 'mining',
      isActive: true,
      currentMiningPoints: overrides.currentMiningPoints,
      totalEarned: 0,
      lastUpdated: overrides.lastUpdated,
      claimDate: null,
      withdrawnAt: null,
      withdrawalDate: null,
      WithdrawId: null,
      createdDate: overrides.lastUpdated,
      completionNotificationSentAt:
        typeof overrides.completionNotificationSentAt === 'undefined'
          ? source.completionNotificationSentAt
          : overrides.completionNotificationSentAt,
    }),
    { session },
  );
};

export const replaceWithClaimedMiningDocument = async (
  sourceId: string,
  email: string,
  overrides: {
    totalEarned: number;
    claimDate: Date;
    lastUpdated: Date;
  },
  options: QueryOptions = {},
) => {
  const session = options.session ?? null;
  const source = await Mining.findOneAndDelete({
    _id: sourceId,
    ...buildClaimableMiningFilter(email),
  }).session(session);

  if (!source) {
    return null;
  }

  return createMiningRecord(
    buildReplacementMiningDoc(source, {
      status: 'claimed',
      isActive: true,
      totalEarned: overrides.totalEarned,
      currentMiningPoints: 0,
      claimDate: overrides.claimDate,
      lastUpdated: overrides.lastUpdated,
      withdrawnAt: null,
      withdrawalDate: null,
      WithdrawId: null,
      createdDate: overrides.claimDate,
    }),
    { session },
  );
};

export const replaceWithWithdrawnMiningDocuments = async (
  email: string,
  withdrawId: string,
  withdrawnAt: Date,
  options: QueryOptions = {},
) => {
  const session = options.session ?? null;
  const claimedDocs = await Mining.find(
    buildEligibleClaimedMiningFilter(email),
  )
    .sort({
      claimDate: 1,
      createdDate: 1,
      _id: 1,
    })
    .session(session);

  const replacements: IMining[] = [];

  for (const doc of claimedDocs) {
    const replacement = await replaceMiningDocument(
      String(doc._id),
      email,
      buildReplacementMiningDoc(doc, {
        status: 'withdrawn',
        isActive: true,
        withdrawnAt,
        withdrawalDate: withdrawnAt,
        WithdrawId: withdrawId,
        lastUpdated: withdrawnAt,
      }),
      { session },
    );

    if (replacement) {
      replacements.push(replacement);
    }
  }

  return replacements;
};
