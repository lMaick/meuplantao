export function isReferralProgramEnabled() {
  const override = process.env.REFERRALS_ENABLED;
  if (override !== undefined) return override === "true";
  return process.env.VERCEL_ENV === "production"
    || (process.env.VERCEL === "1" && process.env.VERCEL_GIT_COMMIT_REF === "main");
}
