import mongoose, { Schema, Document } from 'mongoose';

export interface IDailyReward extends Document {
  email: string;
  day: number;
  amount: number;
  status: string;
  claimedAt: Date;
  isActive: boolean;
}

const DailyRewardSchema: Schema = new Schema(
  {
    email: { type: String, required: true, index: true },
    day: { type: Number, required: true },
    amount: { type: Number, required: true },
    status: { type: String, default: 'claimed' },
    claimedAt: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Index for performance when finding latest reward for an email
DailyRewardSchema.index({ email: 1, createdAt: -1 });

export default mongoose.model<IDailyReward>('DailyReward', DailyRewardSchema, 'dailyRewards');
