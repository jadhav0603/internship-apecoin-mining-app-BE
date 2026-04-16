import mongoose, { Schema, Document } from 'mongoose';

export interface IGlobalSetting extends Document {
  title: string;
  dailyRewardValues: Map<string, number[]>;
  isActive: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const GlobalSettingSchema: Schema = new Schema(
  {
    title: { type: String, required: true, unique: true },
    dailyRewardValues: {
      type: Map,
      of: [Number],
      validate: {
        validator: function (v: Map<string, number[]>) {
          for (const val of v.values()) {
            if (val.length !== 7) return false;
            if (val.some(n => n < 0)) return false;
          }
          return true;
        },
        message: 'Daily reward values must be an array of exactly 7 positive numbers.',
      },
    },
    isActive: { type: Boolean, default: true },
    version: { type: Number, default: 1 },
  },
  { timestamps: true }
);

export default mongoose.model<IGlobalSetting>('GlobalSetting', GlobalSettingSchema, 'globalsettings');
