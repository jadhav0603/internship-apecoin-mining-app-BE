import mongoose, { Document, Schema } from 'mongoose';

export interface IGlobalSetting extends Document {
  title: string;
  type?: string;
  dailyRewardValues?: Map<string, number[]>;
  referralPercentage?: number;
  apeDollarValue?: number;
  miningMultipliers?: number[];
  apps?: {
    id: string;
    name: string;
    tagline: string;
    description: string;
    link: string;
    icon: string;
    gradient: string[];
    accentColor: string;
    badge?: string;
    comingSoon: boolean;
    isActive: boolean;
  }[];
  key?: string;
  value?: any;
  isActive: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const GlobalSettingSchema: Schema = new Schema(
  {
    title: { type: String, required: true, unique: true },
    type: { type: String, index: true },
    dailyRewardValues: {
      type: Map,
      of: [Number],
      validate: {
        validator: function (v?: Map<string, number[]>) {
          if (!v) {
            return true;
          }

          for (const val of v.values()) {
            if (val.length !== 7) return false;
            if (val.some(n => n < 0)) return false;
          }

          return true;
        },
        message: 'Daily reward values must be an array of exactly 7 positive numbers.',
      },
    },
    referralPercentage: {
      type: Number,
      min: 0,
      max: 100,
    },
    apeDollarValue: {
      type: Number,
      default: 0.1,
    },
    miningMultipliers: {
      type: [Number],
      default: [1, 2, 4, 8, 10, 12],
    },
    apps: [
      {
        id: { type: String, required: true },
        name: { type: String, required: true },
        tagline: { type: String, default: '' },
        description: { type: String, default: '' },
        link: { type: String, default: '' },
        icon: { type: String, required: true },
        gradient: {
          type: [String],
          default: [],
          validate: {
            validator: (value: string[]) => value.length === 2,
            message: 'App gradient must contain exactly two colors.',
          },
        },
        accentColor: { type: String, default: '#A6FF00' },
        badge: { type: String },
        comingSoon: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true },
      },
    ],
    key: { type: String, unique: true, sparse: true },
    value: { type: Schema.Types.Mixed },
    isActive: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
  },
  { timestamps: true }
);

export default mongoose.model<IGlobalSetting>(
  'GlobalSetting',
  GlobalSettingSchema,
  'globalsettings'
);
