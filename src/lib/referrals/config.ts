export { isReferralProgramEnabled } from "./feature.mjs";

export const REFERRAL_COOKIE = "mp_referral";
export const REFERRAL_VISIT_SECONDS = 30 * 24 * 60 * 60;

export function referralToken(value: string | undefined): string | null {
  return value && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value) ? value : null;
}

export function referralCode(value: string | null): value is string {
  return value !== null && /^[0-9a-f]{32}$/.test(value);
}
