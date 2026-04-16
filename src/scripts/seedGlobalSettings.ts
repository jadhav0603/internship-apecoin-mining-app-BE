import dotenv from 'dotenv';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import GlobalSetting from '../models/GlobalSetting.js';

dotenv.config();

const run = async () => {
  try {
    await connectDB();

    const dailyRewardsConfig = {
      title: "DailyRewardsConstantValues",
      dailyRewardValues: {
        "Free": [
          0.014,
          0.017,
          0.021,
          0.023,
          0.029,
          0.035,
          0.036
        ]
      },
      isActive: true,
      version: 1
    };

    const setting = await GlobalSetting.findOneAndUpdate(
      { title: dailyRewardsConfig.title },
      { $set: dailyRewardsConfig },
      { upsert: true, new: true }
    );

    console.log(`Global settings seeded: ${setting.title}`);
  } catch (error) {
    console.error('Failed to seed global settings:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
