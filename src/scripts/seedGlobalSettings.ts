import dotenv from 'dotenv';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import GlobalSetting from '../models/GlobalSetting.js';

const defaultAboutUsValue = {
  pageTitle: 'About ApeCoin',
  headerImageUrl: 'DEFAULT_MONKEY',
  aboutCard: {
    title: 'Welcome to ApeCoin',
    description:
      'ApeCoin is a premium digital rewards ecosystem designed for the modern crypto enthusiast. Our platform provides a secure and engaging environment to participate in cloud mining simulations and earn exclusive rewards.',
  },
  mining: {
    title: 'Cloud Mining',
    description:
      'Experience high-speed mining simulations. Your earnings are calculated based on the real-time market value',
  },
  dailyRewards: {
    title: 'Daily Rewards',
    description:
      'Consistency is rewarded. Check in every day to claim your free rewards and boost your balance. The more active you are, the faster you grow.',
  },
  referral: {
    title: 'Network Growth',
    description:
      'Invite your friends to the ApeCoin community and earn a massive {{value}} bonus on every successful referral mining session.',
  },
  appWorking: {
    title: 'How it Works',
    description:
      'Simply start a mining session, track your live progress, and claim your rewards. Boost your speed with multipliers and expand your network to maximize your daily earnings.',
  },
  social: {
    title: 'Connect With Us',
    links: [
      {
        label: 'Facebook',
        icon: 'logo-facebook',
        url: 'https://facebook.com',
      },
      {
        label: 'Twitter',
        icon: 'logo-twitter',
        url: 'https://x.com',
      },
      {
        label: 'Instagram',
        icon: 'logo-instagram',
        url: 'https://instagram.com',
      },
      {
        label: 'Telegram',
        icon: 'paper-plane',
        url: 'https://t.me',
      },
    ],
  },
  images: [],
  contactInfo: [],
};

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
    const coreSettingsConfig = {
      title: 'GlobalCoreSettings',
      apeDollarValue: 0.1,
      miningMultipliers: [1, 2, 4, 8, 10, 15, 20, 25],
      isActive: true,
      version: 1,
    };
    const aboutUsSettingsConfig = {
      title: 'AboutUsSettings',
      key: 'aboutUs',
      value: defaultAboutUsValue,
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
    const coreSetting = await GlobalSetting.findOneAndUpdate(
      { title: coreSettingsConfig.title },
      { $set: coreSettingsConfig },
      { upsert: true, new: true }
    );
    const aboutUsSetting = await GlobalSetting.findOneAndUpdate(
      { title: aboutUsSettingsConfig.title },
      { $set: aboutUsSettingsConfig },
      { upsert: true, new: true }
    );

    console.log(
      `Global settings seeded: ${dailySetting.title}, ${referralSetting.title}, ${coreSetting.title}, ${aboutUsSetting.title}`
    );
  } catch (error) {
    console.error('Failed to seed global settings:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
