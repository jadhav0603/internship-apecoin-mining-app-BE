import mongoose, { Document, Schema } from 'mongoose';

export type ReferralRewardTrigger =
  | 'signup_apply'
  | 'profile_apply'
  | 'mining_start'
  | 'mining_claim'
  | 'daily_reward_claim';

export interface IReferralRewardHistoryEntry {
  reward: number;
  sourceAmount: number;
  percentage: number;
  trigger: ReferralRewardTrigger;
  sourceCreatedAt?: Date;
  createdAt: Date;
}

export interface IReferralReward extends Document {
  referrer: string;
  invitee: string;
  reward: number;
  processedEarnings: number;
  status: 'claimed' | 'withdrawn';
  withdrawnAt: Date | null;
  isActive: boolean;
  rewardHistory: IReferralRewardHistoryEntry[];
  miningStartTime?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ReferralRewardHistorySchema = new Schema(
  {
    reward: { type: Number, required: true },
    sourceAmount: { type: Number, required: true },
    percentage: { type: Number, required: true },
    trigger: {
      type: String,
      enum: [
        'signup_apply',
        'profile_apply',
        'mining_start',
        'mining_claim',
        'daily_reward_claim',
      ],
      required: true,
    },
    sourceCreatedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ReferralRewardSchema = new Schema(
  {
    referrer: { type: String, required: true, trim: true, lowercase: true },
    invitee: { type: String, required: true, trim: true, lowercase: true },
    reward: { type: Number, default: 0 },
    processedEarnings: { type: Number, default: 0 },
    status: { type: String, enum: ['claimed', 'withdrawn'], default: 'claimed' },
    withdrawnAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    rewardHistory: { type: [ReferralRewardHistorySchema], default: [] },
    miningStartTime: { type: Date },
  },
  { timestamps: true }
);

ReferralRewardSchema.index({ invitee: 1, referrer: 1 });
ReferralRewardSchema.index({ referrer: 1, createdAt: -1 });
ReferralRewardSchema.index({ invitee: 1 });

export default mongoose.model<IReferralReward>(
  'ReferralReward',
  ReferralRewardSchema,
  'referralReward'
);
