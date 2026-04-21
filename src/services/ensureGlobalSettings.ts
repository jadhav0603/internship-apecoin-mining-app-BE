import GlobalSetting from '../models/GlobalSetting.js';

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

    // Use findOneAndUpdate with upsert: true for atomicity and idempotency
    await Promise.all([
      GlobalSetting.findOneAndUpdate(
        { title: dailyRewardsConfig.title },
        { $setOnInsert: dailyRewardsConfig },
        { upsert: true, new: true }
      ),
      GlobalSetting.findOneAndUpdate(
        { title: referralRewardConfig.title },
        { $setOnInsert: referralRewardConfig },
        { upsert: true, new: true }
      ),
    ]);

    console.log('[GlobalSettings] Validated and ensured default configurations.');
  } catch (error) {
    console.error('[GlobalSettings] Failed to ensure global settings:', error);
  }
};
