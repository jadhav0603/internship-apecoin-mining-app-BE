import mongoose, { Schema, Document } from 'mongoose';

export interface IMultiplierHistory {
  multiplier: number;
  startTime: Date;
  endTime: Date | null;
  earnedPoints: number;
  expectedPoints: number;
  duration: number;
  adWatched: boolean;
}

export interface IMining extends Document {
  email: string;
  multiplier: number;
  status: 'mining' | 'claimed' | 'withdrawn';
  miningStartTime?: Date | null;
  currentMultiplierStartTime?: Date | null;
  totalEarned: number;
  previousTotalEarned: number;
  currentMiningPoints: number;
  selectedHour: number;
  selectedMiningPower: string;
  isActive: boolean;
  speed: string;
  withdrawnAt: Date | null;
  withdrawalDate: Date | null;
  wallet: string | null;
  WithdrawId: string | null;
  baseDollarValue: number;
  dollarToBonkRate: number;
  adsWatchedCount: number;
  isPaidPlan: boolean;
  dollarPlanPerSec: number;
  multiplierHistory: IMultiplierHistory[];
  lastUpdated: Date;
  claimDate?: Date | null;
  completionNotificationSentAt: Date | null;
  createdDate: Date;
}

const MultiplierHistorySchema = new Schema({
  multiplier: { type: Number, required: true },
  startTime: { type: Date, required: true },
  endTime: { type: Date, default: null },
  earnedPoints: { type: Number, default: 0 },
  expectedPoints: { type: Number, default: 0 },
  duration: { type: Number, default: 0 },
  adWatched: { type: Boolean, default: false },
});

const MiningSchema: Schema = new Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true },
    multiplier: { type: Number, default: 1 },
    status: { type: String, enum: ['mining', 'claimed', 'withdrawn'], default: 'mining' },
    miningStartTime: { type: Date },
    currentMultiplierStartTime: { type: Date },
    totalEarned: { type: Number, default: 0 },
    previousTotalEarned: { type: Number, default: 0 },
    currentMiningPoints: { type: Number, default: 0 },
    selectedHour: { type: Number, default: 1 },
    selectedMiningPower: { type: String, default: '0 - 0' },
    isActive: { type: Boolean, default: false },
    speed: { type: String, default: '1 KH/s' },
    withdrawnAt: { type: Date, default: null },
    withdrawalDate: { type: Date, default: null },
    wallet: { type: String, default: null },
    WithdrawId: { type: String, default: null },
    baseDollarValue: { type: Number, default: 0.002 },
    dollarToBonkRate: { type: Number, default: 0.00000604 },
    adsWatchedCount: { type: Number, default: 0 },
    isPaidPlan: { type: Boolean, default: false },
    dollarPlanPerSec: { type: Number, default: 0 },
    multiplierHistory: { type: [MultiplierHistorySchema], default: [] },
    lastUpdated: { type: Date, default: Date.now },
    claimDate: { type: Date, default: null },
    completionNotificationSentAt: { type: Date, default: null },
    createdDate: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

MiningSchema.index({ email: 1, isActive: 1 });
MiningSchema.index({ email: 1, status: 1, isActive: 1, createdDate: -1 });
MiningSchema.index({ email: 1, claimDate: -1 });
MiningSchema.index({
  status: 1,
  isActive: 1,
  miningStartTime: 1,
  completionNotificationSentAt: 1,
});

export default mongoose.model<IMining>('Mining', MiningSchema);
