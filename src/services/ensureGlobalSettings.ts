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

const defaultFaqValue = [
  {
    question: 'Can I withdraw my Ape Coins?',
    answer:
      'Yes. Once your balance meets the withdrawal requirements, you can request a payout from your wallet.',
    icon: 'wallet-outline',
  },
  {
    question: 'How do I start mining?',
    answer:
      'Go to the mining screen, choose your preferred session duration, and tap start to begin earning Ape Coins.',
    icon: 'hammer-outline',
  },
  {
    question: 'How do daily rewards work?',
    answer:
      'Daily rewards give you an extra earning boost for checking in regularly. Visit the rewards page each day to claim what is available.',
    icon: 'gift-outline',
  },
  {
    question: 'How are referral rewards calculated?',
    answer:
      'When your invited friends stay active, you can earn bonus rewards based on their eligible mining activity.',
    icon: 'people-outline',
  },
  {
    question: 'Why does my mining session show a countdown?',
    answer:
      'Each mining session runs for the selected duration. The countdown helps you track when the session is ready to claim.',
    icon: 'timer-outline',
  },
  {
    question: 'Can I increase my mining speed?',
    answer:
      'Yes. You can use available speed boosts or multipliers to increase your earning rate during a mining session.',
    icon: 'flash-outline',
  },
  {
    question: 'What happens if I close the app while mining?',
    answer:
      'Your active session continues to be tracked, so you can come back later to check progress and claim rewards when the session is complete.',
    icon: 'cloud-done-outline',
  },
  {
    question: 'Where can I see my earned rewards?',
    answer:
      'You can review your balance, mined rewards, withdrawal activity, and completed payments from the wallet and transaction history screens.',
    icon: 'receipt-outline',
  },
];

const defaultOtherAppsValue = [
  {
    id: 'pengu',
    name: 'Pengu Mining',
    tagline: 'Chill & Earn',
    description: 'Earn rewards with Pengu ecosystem.',
    link: '',
    icon: 'pengu.png',
    gradient: ['#00c6ff', '#0072ff'],
    accentColor: '#00c6ff',
    badge: 'Coming Soon',
    comingSoon: true,
    isActive: true,
  },
  {
    id: 'floki',
    name: 'Floki Mining',
    tagline: 'Viking Rewards',
    description: 'Earn Floki rewards with powerful mining.',
    link: '',
    icon: 'floki.png',
    gradient: ['#f12711', '#f5af19'],
    accentColor: '#f5af19',
    badge: 'Coming Soon',
    comingSoon: true,
    isActive: true,
  },
  {
    id: 'xrp',
    name: 'XRP Rewards',
    tagline: 'Fast & Secure',
    description: 'Earn XRP rewards with lightning speed.',
    link: '',
    icon: 'xrp.png',
    gradient: ['#232526', '#414345'],
    accentColor: '#00AAE4',
    badge: 'Coming Soon',
    comingSoon: true,
    isActive: true,
  },
  {
    id: 'baby-doge',
    name: 'Baby Doge Mining',
    tagline: 'Cute but Powerful',
    description: 'Mine Baby Doge tokens easily.',
    link: '',
    icon: 'babydoge.png',
    gradient: ['#56ccf2', '#2f80ed'],
    accentColor: '#56ccf2',
    badge: 'Coming Soon',
    comingSoon: true,
    isActive: true,
  },
];

const defaultTermsConditionsValue = {
  title: 'Terms & Conditions',
  intro: {
    heading: 'Welcome to ApeCoin Miner',
    description:
      'By using this app, you agree to the following Terms & Conditions.',
  },
  sections: [
    {
      title: 'License',
      content:
        'We grant you a limited, non-exclusive, non-transferable license to use the ApeCoin Miner app for personal use only.',
    },
    {
      title: 'User Responsibilities',
      points: [
        'You must be at least 18 years old.',
        'Keep your account and wallet secure.',
        'Do not misuse or exploit the system.',
      ],
    },
    {
      title: 'Mining & Rewards',
      content:
        'Rewards are calculated based on activity, hashpower, and app rules. Rewards may change without prior notice.',
    },
    {
      title: 'Withdrawals',
      content:
        'All withdrawals are subject to verification and may take time for processing.',
    },
    {
      title: 'Prohibited Activities',
      points: [
        'Multiple accounts abuse',
        'Using bots or automation',
        'Fraud or manipulation',
      ],
    },
    {
      title: 'Termination',
      content:
        'We reserve the right to suspend or terminate accounts violating our policies.',
    },
  ],
  buttonText: 'Agree & Continue',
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

    const otherAppsSettingsConfig = {
      title: 'OtherAppsSettings',
      type: 'otherapps',
      apps: defaultOtherAppsValue,
      isActive: true,
      version: 1,
    };

    const termsConditionsSettingsConfig = {
      title: 'TermsConditionsSettings',
      key: 'terms_conditions',
      value: defaultTermsConditionsValue,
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
      GlobalSetting.findOneAndUpdate(
        { key: 'FAQ' },
        {
          $setOnInsert: {
            title: 'FAQ',
            key: 'FAQ',
            value: defaultFaqValue,
            isActive: true,
            version: 1,
          },
        },
        { upsert: true, new: true }
      ),
      GlobalSetting.findOneAndUpdate(
        { type: 'otherapps' },
        { $setOnInsert: otherAppsSettingsConfig },
        { upsert: true, new: true }
      ),
      GlobalSetting.findOneAndUpdate(
        { key: termsConditionsSettingsConfig.key },
        { $setOnInsert: termsConditionsSettingsConfig },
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
