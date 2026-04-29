import mongoose, { Document, Schema } from 'mongoose';

export const ACCOUNT_STATUS_VALUES = ['ACTIVE', 'SUSPENDED', 'BANNED', 'DELETED'] as const;

export type AccountStatus = (typeof ACCOUNT_STATUS_VALUES)[number];

export interface IDevice {
  deviceId: string;
  deviceName: string;
  model: string;
  brand: string;
  systemVersion: string;
  isActive: boolean;
  lastSeen: Date;
}

export interface IUser extends Document {
  uid: string;
  email: string;
  displayName?: string;
  name?: string;
  photoURL?: string;
  imageUrl?: string;
  accountType?: string;
  fcmToken?: string;
  referredBy?: string | null;
  referralEarnings?: number;
  referralCount?: number;
  status: string;
  accountStatus: AccountStatus;
  banReason: string | null;
  bannedAt: Date | null;
  bannedBy: string | null;
  deletedAt: Date | null;
  deleteReason: string | null;
  bannedDate?: Date | null;
  bannedReason?: string;
  deletedDate?: Date | null;
  wallet?: string;

  // Financial
  usdBalance: number;
  plan: string;

  devices: IDevice[];

  lastLogin: Date;
  createdAt: Date;
  updatedAt: Date;
  createdDate: Date;
}

const DeviceSchema = new Schema<IDevice>(
  {
    deviceId: { type: String, required: true },
    deviceName: { type: String, default: '' },
    model: { type: String, default: '' },
    brand: { type: String, default: '' },
    systemVersion: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    lastSeen: { type: Date, default: Date.now },
  },
  { _id: false }
);

const UserSchema: Schema = new Schema(
  {
    uid: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    displayName: { type: String },
    name: { type: String },
    photoURL: { type: String },
    imageUrl: { type: String },
    accountType: { type: String, default: 'standard' },
    fcmToken: { type: String },
    referredBy: { type: String, default: null, trim: true, lowercase: true },
    referralEarnings: { type: Number, default: 0 },
    referralCount: { type: Number, default: 0 },
    status: { type: String, default: 'active' },
    accountStatus: { type: String, enum: ACCOUNT_STATUS_VALUES, default: 'ACTIVE' },
    banReason: { type: String, default: null, trim: true },
    bannedAt: { type: Date, default: null },
    bannedBy: { type: String, default: null, trim: true },
    deletedAt: { type: Date, default: null },
    deleteReason: { type: String, default: null, trim: true },
    bannedDate: { type: Date, default: null },
    bannedReason: { type: String, default: '' },
    deletedDate: { type: Date, default: null },
    wallet: { type: String, default: '' },

    // Financial
    plan: { type: String, default: 'Free' },
    usdBalance: { type: Number, default: 0 },

    devices: { type: [DeviceSchema], default: [] },

    lastLogin: { type: Date, default: Date.now },
    createdDate: { type: Date, default: Date.now },
  },
  { timestamps: true } // adds createdAt + updatedAt automatically
);

UserSchema.index({ referredBy: 1 });
UserSchema.index({ usdBalance: -1 });

export default mongoose.model<IUser>('User', UserSchema);
