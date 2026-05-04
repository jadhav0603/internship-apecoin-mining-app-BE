import mongoose, { Document, Schema } from 'mongoose';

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
  fcmTokens: string[];
  referredBy?: string | null;
  referredAt?: Date | null;
  referralEarnings?: number;
  referralCount?: number;
  status: string;
  bannedDate?: Date | null;
  bannedReason?: string;
  deletedDate?: Date | null;
  wallet?: string;
  acceptedTerms: boolean;
  termsAccepted: boolean;
  termsAcceptedAt?: Date | null;
  termsVersion?: string | null;
  notificationState?: {
    lastDailyRewardReminderAt?: Date | null;
    lastMiningReminderAt?: Date | null;
    lastInactiveReminderAt?: Date | null;
  };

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

const NotificationStateSchema = new Schema(
  {
    lastDailyRewardReminderAt: { type: Date, default: null },
    lastMiningReminderAt: { type: Date, default: null },
    lastInactiveReminderAt: { type: Date, default: null },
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
    fcmTokens: { type: [String], default: [] },
    referredBy: { type: String, default: null, trim: true, lowercase: true },
    referredAt: { type: Date, default: null },
    referralEarnings: { type: Number, default: 0 },
    referralCount: { type: Number, default: 0 },
    status: { type: String, default: 'active' },
    bannedDate: { type: Date, default: null },
    bannedReason: { type: String, default: '' },
    deletedDate: { type: Date, default: null },
    wallet: { type: String, default: '' },
    acceptedTerms: { type: Boolean, default: false },
    termsAccepted: { type: Boolean, default: false },
    termsAcceptedAt: { type: Date, default: null },
    termsVersion: { type: String, default: null },
    notificationState: {
      type: NotificationStateSchema,
      default: () => ({
        lastDailyRewardReminderAt: null,
        lastMiningReminderAt: null,
        lastInactiveReminderAt: null,
      }),
    },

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
