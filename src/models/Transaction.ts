import mongoose, { Document, Schema } from 'mongoose';

export type TransactionType = 'mining' | 'reward' | 'referral';
export type TransactionStatus = 'pending' | 'claimed' | 'withdrawn';
export type TransactionDirection = 'credit' | 'debit';

export interface ITransaction extends Document {
  userId: string;
  email: string;
  type: TransactionType;
  status: TransactionStatus;
  amount: number;
  date: Date;
  title: string;
  direction: TransactionDirection;
  sourceKind: string;
  sourceId: string;
  sourceEntryId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const TransactionSchema = new Schema<ITransaction>(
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
      index: true,
    },
    type: {
      type: String,
      enum: ['mining', 'reward', 'referral'],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'claimed', 'withdrawn'],
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    date: {
      type: Date,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    direction: {
      type: String,
      enum: ['credit', 'debit'],
      required: true,
      default: 'credit',
    },
    sourceKind: {
      type: String,
      required: true,
      trim: true,
    },
    sourceId: {
      type: String,
      required: true,
      trim: true,
    },
    sourceEntryId: {
      type: String,
      default: '',
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

TransactionSchema.index({ userId: 1, date: -1 });
TransactionSchema.index({ userId: 1, type: 1, status: 1, date: -1 });
TransactionSchema.index(
  { userId: 1, sourceKind: 1, sourceId: 1, sourceEntryId: 1, status: 1 },
  { unique: true }
);

export default mongoose.model<ITransaction>('Transaction', TransactionSchema);
