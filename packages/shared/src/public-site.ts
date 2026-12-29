/**
 * Browser imports for the public site. Keep this entry point independent of
 * the package root so a price or referral link never loads app settings,
 * validation schemas or the full area code directory.
 */
export { attributionParams, isMeaningfulTouch, referrerHost, sanitizeLandingPath } from "./attribution";
export { avatarInitials } from "./avatar-initials";
export {
  formatMoney,
  OVERAGE_CENTS_PER_SEGMENT,
  PLAN_PRICE_CENTS,
  US_REGISTRATION_FEE_CENTS,
} from "./billing-currency";
export { LEGAL_ENTITY_NAME, MAILING_ADDRESS } from "./business-identity";
export { normalizeDeviceLocale } from "./device-locale";
export { EXTRA_NUMBER_CURRENCY, EXTRA_NUMBER_MONTHLY_CENTS } from "./extra-numbers";
export { isReferralCode, normalizeReferralCode } from "./referrals";
export { PLAN_SEATS } from "./seats";
export { estimateSegments } from "./segments";
