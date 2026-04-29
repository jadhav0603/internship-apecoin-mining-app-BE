import GlobalSetting from '../models/GlobalSetting.js';

const defaultAboutUsValue = {
  pageTitle: 'About ApeCoin',
  aboutCard: {
    title: 'About ApeCoin',
    description:
      'ApeCoin Mining is a digital rewards platform where users can mine APC coins through a cloud-based simulation, claim daily rewards, and grow their earnings through referrals.',
  },
  mining: {
    title: 'Mining',
    description:
      'ApeCoin value is calculated from the active backend coin value and shown as the ApeCoin equivalent of 1 USD.',
  },
  dailyRewards: {
    title: 'Daily Rewards',
    description:
      'Daily rewards encourage consistent participation by letting users claim configured rewards from the app.',
  },
  referral: {
    title: 'Referral',
    description:
      'Referral rewards are calculated from the active backend referral percentage.',
  },
  appWorking: {
    title: 'How the App Works',
    description:
      'Users start a mining session, keep track of live earnings, claim rewards after eligible sessions, collect daily rewards, and invite friends to grow referral earnings.',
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
        label: 'Twitter/X',
        icon: 'logo-twitter',
        url: 'https://x.com',
      },
      {
        label: 'Instagram',
        icon: 'logo-instagram',
        url: 'https://instagram.com',
      },
    ],
  },
  images: [],
  contactInfo: [],
};

const hasAboutUsContent = (value: unknown): boolean => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const aboutUsValue = value as Record<string, unknown>;

  return ['pageTitle', 'title', 'description', 'mission', 'vision'].some(
    key =>
      typeof aboutUsValue[key] === 'string' &&
      Boolean((aboutUsValue[key] as string).trim())
  ) || hasAboutUsContent(aboutUsValue.aboutCard);
};

/**
 * Ensures that the required global settings exist in the database.
 * If they are missing, it initializes them with default values.
 * This prevents the backend from falling back to hardcoded defaults on every request
 * and removes unnecessary warning logs.
 */
export const ensureGlobalSettings = async () => {
  try {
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

    // Use findOneAndUpdate with upsert: true for atomicity and idempotency
    await Promise.all([
      GlobalSetting.findOneAndUpdate(
        { title: dailyRewardsConfig.title },
        { $set: dailyRewardsConfig },
        { upsert: true, new: true }
      ),
      GlobalSetting.findOneAndUpdate(
        { title: referralRewardConfig.title },
        { $set: referralRewardConfig },
        { upsert: true, new: true }
      ),
      GlobalSetting.findOneAndUpdate(
        { title: coreSettingsConfig.title },
        { $set: coreSettingsConfig },
        { upsert: true, new: true }
      ),
      GlobalSetting.findOneAndUpdate(
        { title: aboutUsSettingsConfig.title },
        { $setOnInsert: aboutUsSettingsConfig },
        { upsert: true, new: true }
      ),
    ]);

    const aboutUsSetting = await GlobalSetting.findOne({
      title: aboutUsSettingsConfig.title,
    });

    if (aboutUsSetting && !hasAboutUsContent(aboutUsSetting.value)) {
      aboutUsSetting.key = aboutUsSettingsConfig.key;
      aboutUsSetting.value = defaultAboutUsValue;
      aboutUsSetting.isActive = true;
      aboutUsSetting.version = Math.max(aboutUsSetting.version ?? 1, 1);
      await aboutUsSetting.save();
    }

    console.log('[GlobalSettings] Validated and ensured default configurations.');
  } catch (error) {
    console.error('[GlobalSettings] Failed to ensure global settings:', error);
  }
};
