import mongoose, { Document, Schema } from 'mongoose';

export type WithdrawStatus = 'pending' | 'paid';

export interface IWithdrawBreakdown {
  mining: number;
  referral: number;
  rewards: number;
}

export interface IWithdraw extends Document {
  userId: string;
  email: string;
  amount: number;
  isActive: boolean;
  status: WithdrawStatus;
  withdrawalDate: Date;
  _lastDashboardEdit?: Date;
  breakdown: IWithdrawBreakdown;
  createdAt: Date;
  updatedAt: Date;
}

const WithdrawBreakdownSchema = new Schema<IWithdrawBreakdown>(
  {
    mining: { type: Number, default: 0, min: 0 },
    referral: { type: Number, default: 0, min: 0 },
    rewards: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const WithdrawSchema = new Schema<IWithdraw>(
  {
    userId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.000001,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ['pending', 'paid'],
      default: 'pending',
    },
    withdrawalDate: {
      type: Date,
      required: true,
    },
    _lastDashboardEdit: {
      type: Date,
      default: null,
    },
    breakdown: {
      type: WithdrawBreakdownSchema,
      default: () => ({
        mining: 0,
        referral: 0,
        rewards: 0,
      }),
    },
  },
  { timestamps: true }
);

WithdrawSchema.index({ userId: 1, status: 1 });
WithdrawSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: 'pending',
    },
  }
);

export default mongoose.model<IWithdraw>('Withdraw', WithdrawSchema);
