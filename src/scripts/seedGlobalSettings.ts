import dotenv from 'dotenv';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import GlobalSetting from '../models/GlobalSetting.js';

dotenv.config();

const run = async () => {
  try {
    await connectDB();

    const dailyRewardsConfig = {
      title: 'DailyRewardsConstantValues',
      dailyRewardValues: {
        Free: [
          0.0012,
          0.001533,
          0.0018667,
          0.002,
          0.0025333,
          0.0030667,
          0.0032,
        ],
      },
      isActive: true,
      version: 1,
    };
    const referralRewardConfig = {
      title: 'ReferralRewardSettings',
      referralPercentage: 5,
      isActive: true,
      version: 1,
    };

    const dailySetting = await GlobalSetting.findOneAndUpdate(
      { title: dailyRewardsConfig.title },
      { $set: dailyRewardsConfig },
      { upsert: true, new: true }
    );
    const referralSetting = await GlobalSetting.findOneAndUpdate(
      { title: referralRewardConfig.title },
      { $set: referralRewardConfig },
      { upsert: true, new: true }
    );

    console.log(`Global settings seeded: ${dailySetting.title}, ${referralSetting.title}`);
  } catch (error) {
    console.error('Failed to seed global settings:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
