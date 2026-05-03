import type { IClaimHistory } from '../models/Mining.js';

export type MiningClaimStatus = 'mining' | 'claimed' | 'withdrawn';

type MiningClaimHistoryParent = {
  withdrawnAt?: Date | string | null;
  withdrawalDate?: Date | string | null;
  WithdrawId?: string | null;
};

const VALID_CLAIM_STATUSES = new Set<MiningClaimStatus>([
  'mining',
  'claimed',
  'withdrawn',
]);

const toDate = (value: unknown) => {
  const date = value instanceof Date ? value : value ? new Date(value as string) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

const normalizeStatus = (value: unknown): MiningClaimStatus | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const status = value.trim().toLowerCase() as MiningClaimStatus;
  return VALID_CLAIM_STATUSES.has(status) ? status : null;
};

type ClaimHistoryLike = Partial<
  Pick<IClaimHistory, 'status' | 'claimedAt' | 'withdrawalId'>
>;

const wasLegacyClaimWithdrawn = (
  claim: ClaimHistoryLike,
  mining?: MiningClaimHistoryParent | null,
) => {
  if (typeof claim.withdrawalId === 'string' && claim.withdrawalId.trim()) {
    return true;
  }

  const claimedAt = toDate(claim.claimedAt);
  const withdrawnAt = toDate(mining?.withdrawnAt ?? mining?.withdrawalDate);

  if (!claimedAt || !withdrawnAt) {
    return false;
  }

  return claimedAt.getTime() <= withdrawnAt.getTime();
};

export const getMiningClaimStatus = (
  claim: ClaimHistoryLike,
  mining?: MiningClaimHistoryParent | null,
): MiningClaimStatus => {
  const normalizedStatus = normalizeStatus(claim.status);
  if (normalizedStatus) {
    return normalizedStatus;
  }

  return wasLegacyClaimWithdrawn(claim, mining) ? 'withdrawn' : 'claimed';
};

export const getMiningClaimWithdrawalId = (
  claim: ClaimHistoryLike,
  mining?: MiningClaimHistoryParent | null,
) => {
  if (typeof claim.withdrawalId === 'string' && claim.withdrawalId.trim()) {
    return claim.withdrawalId.trim();
  }

  if (wasLegacyClaimWithdrawn(claim, mining)) {
    return typeof mining?.WithdrawId === 'string' && mining.WithdrawId.trim()
      ? mining.WithdrawId.trim()
      : null;
  }

  return null;
};
