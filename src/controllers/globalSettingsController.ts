import type { Request, Response } from 'express';
import GlobalSetting from '../models/GlobalSetting.js';

const ABOUT_US_SETTING_KEY = 'aboutUs';
const ABOUT_US_SETTING_TITLE = 'AboutUsSettings';
const CORE_SETTING_TITLE = 'GlobalCoreSettings';
const DAILY_REWARDS_SETTING_TITLE = 'DailyRewardsConstantValues';
const REFERRAL_SETTING_TITLE = 'ReferralRewardSettings';
const FAQ_SETTING_KEY = 'FAQ';
const OTHER_APPS_SETTING_TYPE = 'otherapps';
const TERMS_CONDITIONS_SETTING_KEY = 'terms_conditions';

type TextSection = {
  title?: string | undefined;
  description?: string | undefined;
};

type SocialLink = {
  label: string;
  icon: string;
  url: string;
};

type AboutUsSettings = {
  pageTitle?: string | undefined;
  aboutCard?: TextSection | undefined;
  mining?: TextSection & {
    apeDollarValue?: number | undefined;
    apeCoinPerUsd?: number | undefined;
    displayValue?: string | undefined;
  };
  dailyRewards?: TextSection & {
    rewardDays?: number | undefined;
    rewardValues?: number[] | undefined;
  };
  referral?: TextSection & {
    percentage?: number | undefined;
    displayValue?: string | undefined;
  };
  appWorking?: TextSection | undefined;
  social?: {
    title?: string | undefined;
    links: SocialLink[];
  };
};

type OtherApp = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  link: string;
  icon: string;
  gradient: [string, string];
  accentColor: string;
  badge?: string;
  comingSoon: boolean;
  isActive: boolean;
};

type TermsSection = {
  title: string;
  content?: string;
  points?: string[];
};

type TermsConditionsSettings = {
  title: string;
  intro?: {
    heading?: string;
    description?: string;
  };
  sections: TermsSection[];
  buttonText: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const asNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const asBoolean = (value: unknown, fallback = false) =>
  typeof value === 'boolean' ? value : fallback;

const roundNumber = (value: number) => Number(value.toFixed(6));

const normalizeSection = (
  value: unknown,
  fallbackTitle?: string,
  fallbackDescription?: string
): TextSection | undefined => {
  if (!isRecord(value)) {
    if (!fallbackTitle && !fallbackDescription) {
      return undefined;
    }

    return {
      title: fallbackTitle,
      description: fallbackDescription,
    };
  }

  return {
    title: asString(value.title) || fallbackTitle,
    description: asString(value.description) || fallbackDescription,
  };
};

const normalizeSocialLinks = (value: unknown): SocialLink[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item): SocialLink | null => {
      if (!isRecord(item)) {
        return null;
      }

      const label = asString(item.label);
      const icon = asString(item.icon);
      const url = asString(item.url);

      if (!label || !icon || !url) {
        return null;
      }

      return { label, icon, url };
    })
    .filter((item): item is SocialLink => Boolean(item));
};

const getRewardValues = (dailyRewardValues: unknown): number[] => {
  if (!isRecord(dailyRewardValues)) {
    return [];
  }

  const freeRewards = dailyRewardValues.Free;
  if (!Array.isArray(freeRewards)) {
    return [];
  }

  return freeRewards.filter(
    (reward): reward is number =>
      typeof reward === 'number' && Number.isFinite(reward)
  );
};

const normalizeAboutUs = (
  aboutValue: unknown,
  coreValue: unknown,
  dailyValue: unknown,
  referralValue: unknown
): AboutUsSettings | null => {
  if (!isRecord(aboutValue)) {
    return null;
  }

  const coreRecord = isRecord(coreValue) ? coreValue : undefined;
  const dailyRecord = isRecord(dailyValue) ? dailyValue : undefined;
  const referralRecord = isRecord(referralValue) ? referralValue : undefined;

  const apeDollarValue = asNumber(coreRecord?.apeDollarValue);
  const apeCoinPerUsd = apeDollarValue && apeDollarValue > 0
    ? roundNumber(1 / apeDollarValue)
    : undefined;
  const referralPercentage = asNumber(referralRecord?.referralPercentage);
  const rewardValues = getRewardValues(dailyRecord?.dailyRewardValues);

  const aboutCard =
    normalizeSection(aboutValue.aboutCard) ||
    normalizeSection(aboutValue, asString(aboutValue.title), asString(aboutValue.description));
  const mining = normalizeSection(aboutValue.mining);
  const dailyRewards = normalizeSection(aboutValue.dailyRewards);
  const referral = normalizeSection(aboutValue.referral);
  const appWorking =
    normalizeSection(aboutValue.appWorking) ||
    normalizeSection(undefined, asString(aboutValue.mission), asString(aboutValue.vision));
  const socialValue = isRecord(aboutValue.social) ? aboutValue.social : {};

  const aboutUs: AboutUsSettings = {
    pageTitle: asString(aboutValue.pageTitle) || aboutCard?.title,
    aboutCard,
    mining: {
      ...mining,
      apeDollarValue,
      apeCoinPerUsd,
      displayValue: apeCoinPerUsd ? `1 USD = ${apeCoinPerUsd} ApeCoin` : undefined,
    },
    dailyRewards: {
      ...dailyRewards,
      rewardDays: rewardValues.length || undefined,
      rewardValues,
    },
    referral: {
      ...referral,
      percentage: referralPercentage,
      displayValue:
        typeof referralPercentage === 'number'
          ? `${referralPercentage}%`
          : undefined,
    },
    appWorking,
    social: {
      title: asString(socialValue.title),
      links: normalizeSocialLinks(socialValue.links),
    },
  };

  const hasContent = Boolean(
    aboutUs.pageTitle ||
      aboutUs.aboutCard?.title ||
      aboutUs.aboutCard?.description ||
      aboutUs.mining?.title ||
      aboutUs.dailyRewards?.title ||
      aboutUs.referral?.title ||
      aboutUs.appWorking?.title ||
      aboutUs.social?.links.length
  );

  return hasContent ? aboutUs : null;
};

export const getGlobalSettings = async (_req: Request, res: Response) => {
  try {
    const settings = await GlobalSetting.find({ isActive: true }).lean();
    const aboutUsSetting = settings.find(
      setting =>
        setting.key === ABOUT_US_SETTING_KEY ||
        setting.title === ABOUT_US_SETTING_TITLE
    );
    const coreSetting = settings.find(setting => setting.title === CORE_SETTING_TITLE);
    const dailyRewardsSetting = settings.find(
      setting => setting.title === DAILY_REWARDS_SETTING_TITLE
    );
    const referralSetting = settings.find(
      setting => setting.title === REFERRAL_SETTING_TITLE
    );

    res.status(200).json({
      success: true,
      aboutUs: normalizeAboutUs(
        aboutUsSetting?.value,
        coreSetting,
        dailyRewardsSetting,
        referralSetting
      ),
      settings,
    });
  } catch (error) {
    console.error('[GlobalSettings] Failed to fetch settings:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch global settings.',
    });
  }
};

const normalizeFaqItems = (value: unknown) => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map(item => {
      if (!isRecord(item)) {
        return null;
      }

      const question = asString(item.question);
      const answer = asString(item.answer);
      const icon = asString(item.icon);

      if (!question || !answer) {
        return null;
      }

      return {
        question,
        answer,
        ...(icon ? { icon } : {}),
      };
    })
    .filter(Boolean);
};

const normalizeOtherApps = (value: unknown): OtherApp[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item): OtherApp | null => {
      if (!isRecord(item)) {
        return null;
      }

      const id = asString(item.id);
      const name = asString(item.name);
      const icon = asString(item.icon);
      const gradient = Array.isArray(item.gradient)
        ? item.gradient.map(color => asString(color)).filter(Boolean)
        : [];

      if (!id || !name || !icon || gradient.length < 2) {
        return null;
      }

      const badge = asString(item.badge);
      const normalizedItem: OtherApp = {
        id,
        name,
        tagline: asString(item.tagline),
        description: asString(item.description),
        link: asString(item.link),
        icon,
        gradient: [gradient[0]!, gradient[1]!],
        accentColor: asString(item.accentColor) || gradient[0]!,
        comingSoon: asBoolean(item.comingSoon, false),
        isActive: asBoolean(item.isActive, true),
      };

      if (badge) {
        normalizedItem.badge = badge;
      }

      return normalizedItem;
    })
    .filter((item): item is OtherApp => Boolean(item));
};

const normalizeTermsConditions = (
  value: unknown
): TermsConditionsSettings | null => {
  if (!isRecord(value)) {
    return null;
  }

  const title = asString(value.title);
  const buttonText = asString(value.buttonText);
  const introValue = isRecord(value.intro) ? value.intro : {};
  const introHeading = asString(introValue.heading);
  const introDescription = asString(introValue.description);
  const sections = Array.isArray(value.sections)
    ? value.sections
        .map((section): TermsSection | null => {
          if (!isRecord(section)) {
            return null;
          }

          const sectionTitle = asString(section.title);
          const content = asString(section.content);
          const points = Array.isArray(section.points)
            ? section.points
                .map(point => asString(point))
                .filter(Boolean)
            : [];

          if (!sectionTitle || (!content && points.length === 0)) {
            return null;
          }

          return {
            title: sectionTitle,
            ...(content ? { content } : {}),
            ...(points.length ? { points } : {}),
          };
        })
        .filter((section): section is TermsSection => Boolean(section))
    : [];

  if (!title || !buttonText || sections.length === 0) {
    return null;
  }

  const terms: TermsConditionsSettings = {
    title,
    sections,
    buttonText,
  };

  if (introHeading || introDescription) {
    terms.intro = {
      ...(introHeading ? { heading: introHeading } : {}),
      ...(introDescription ? { description: introDescription } : {}),
    };
  }

  return terms;
};

export const getFaqSettings = async (_req: Request, res: Response) => {
  try {
    const faqSetting = await GlobalSetting.findOne({
      key: FAQ_SETTING_KEY,
      isActive: true,
    }).lean();

    res.status(200).json({
      key: FAQ_SETTING_KEY,
      value: normalizeFaqItems(faqSetting?.value),
    });
  } catch (error) {
    console.error('[GlobalSettings] Failed to fetch FAQ settings:', error);
    res.status(500).json({
      key: FAQ_SETTING_KEY,
      value: [],
      message: 'Failed to fetch FAQ settings.',
    });
  }
};

export const getOtherAppsSettings = async (_req: Request, res: Response) => {
  try {
    const otherAppsSetting = await GlobalSetting.findOne({
      type: OTHER_APPS_SETTING_TYPE,
      isActive: true,
    }).lean();

    res.status(200).json({
      type: OTHER_APPS_SETTING_TYPE,
      apps: normalizeOtherApps(otherAppsSetting?.apps),
    });
  } catch (error) {
    console.error('[GlobalSettings] Failed to fetch other apps settings:', error);
    res.status(500).json({
      type: OTHER_APPS_SETTING_TYPE,
      apps: [],
      message: 'Failed to fetch other apps settings.',
    });
  }
};

export const getTermsConditionsSettings = async (_req: Request, res: Response) => {
  try {
    const termsSetting = await GlobalSetting.findOne({
      key: TERMS_CONDITIONS_SETTING_KEY,
      isActive: true,
    }).lean();

    res.status(200).json({
      key: TERMS_CONDITIONS_SETTING_KEY,
      value: normalizeTermsConditions(termsSetting?.value),
    });
  } catch (error) {
    console.error('[GlobalSettings] Failed to fetch terms settings:', error);
    res.status(500).json({
      key: TERMS_CONDITIONS_SETTING_KEY,
      value: null,
      message: 'Failed to fetch terms settings.',
    });
  }
};

export const getAdUnitsSettings = async (_req: Request, res: Response) => {
  try {
    const adUnitsSetting = await GlobalSetting.findOne({
      type: 'adunits',
      isActive: true,
    }).lean();

    res.status(200).json({
      success: true,
      adUnits: adUnitsSetting?.value || null,
    });
  } catch (error) {
    console.error('[GlobalSettings] Failed to fetch ad units settings:', error);
    res.status(500).json({
      success: false,
      adUnits: null,
      message: 'Failed to fetch ad units settings.',
    });
  }
};
