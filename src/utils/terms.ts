export const CURRENT_TERMS_VERSION = 'v1.0';

type TermsStateSource = {
  acceptedTerms?: boolean | null;
  termsAccepted?: boolean | null;
  termsAcceptedAt?: Date | string | null;
  termsVersion?: string | null;
};

export const hasAcceptedCurrentTerms = (user: TermsStateSource | null | undefined) =>
  (user?.termsAccepted === true || user?.acceptedTerms === true) &&
  user?.termsVersion === CURRENT_TERMS_VERSION;

export const buildTermsState = (user: TermsStateSource | null | undefined) => ({
  termsAccepted: hasAcceptedCurrentTerms(user),
  termsAcceptedAt: user?.termsAcceptedAt ?? null,
  termsVersion: user?.termsVersion ?? null,
  currentTermsVersion: CURRENT_TERMS_VERSION,
  acceptedTerms: hasAcceptedCurrentTerms(user),
});
