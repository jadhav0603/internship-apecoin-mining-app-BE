import mongoose, { Schema, Document } from 'mongoose';

export interface IUserReward extends Document {
  userId: string;
  currentStreak: number;
  lastClaimedAt: Date | null;
  totalBonkEarned: number;
}

const UserRewardSchema: Schema = new Schema(
  {
    userId: { type: String, required: true, unique: true },
    currentStreak: { type: Number, default: 0 },
    lastClaimedAt: { type: Date, default: null },
    totalBonkEarned: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default mongoose.model<IUserReward>('UserReward', UserRewardSchema);
