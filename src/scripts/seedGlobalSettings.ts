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

const defaultAdUnitsValue = {
  bannerHome: 'ca-app-pub-3405960271734310/5451874514',
  bannerProfile: 'ca-app-pub-3405960271734310/3982360652',
  rewardedClaim: 'ca-app-pub-3405960271734310/2605699808',
  rewardedMining: 'ca-app-pub-3405960271734310/2605699808',
  interstitialProfile: 'ca-app-pub-3405960271734310/8321060914',
  bannerWallet: 'ca-app-pub-3405960271734310/4552857244',
  rewardedDaily: 'ca-app-pub-3405960271734310/2818197650',
  rewardedBoost: 'ca-app-pub-3405960271734310/2818197650',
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
    const adUnitsSettingsConfig = {
      title: 'AdUnitsSettings',
      type: 'adunits',
      value: defaultAdUnitsValue,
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
    const faqSetting = await GlobalSetting.findOneAndUpdate(
      { key: 'FAQ' },
      {
        $set: {
          title: 'FAQ',
          key: 'FAQ',
          value: defaultFaqValue,
          isActive: true,
          version: 1,
        },
      },
      { upsert: true, new: true }
    );
    const otherAppsSetting = await GlobalSetting.findOneAndUpdate(
      { type: 'otherapps' },
      { $set: otherAppsSettingsConfig },
      { upsert: true, new: true }
    );
    const termsConditionsSetting = await GlobalSetting.findOneAndUpdate(
      { key: termsConditionsSettingsConfig.key },
      { $set: termsConditionsSettingsConfig },
      { upsert: true, new: true }
    );
    const adUnitsSetting = await GlobalSetting.findOneAndUpdate(
      { type: 'adunits' },
      { $set: adUnitsSettingsConfig },
      { upsert: true, new: true }
    );

    console.log(
      `Global settings seeded: ${dailySetting.title}, ${referralSetting.title}, ${coreSetting.title}, ${aboutUsSetting.title}, ${faqSetting.title}, ${otherAppsSetting.title}, ${termsConditionsSetting.title}, ${adUnitsSetting.title}`
    );
  } catch (error) {
    console.error('Failed to seed global settings:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
