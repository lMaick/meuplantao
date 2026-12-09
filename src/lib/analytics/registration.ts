export const ANALYTICS_CONSENT_COOKIE = "mp_analytics_consent";
export const GOOGLE_SIGNUP_ATTEMPT_COOKIE = "mp_google_signup_attempt";
export const GOOGLE_SIGNUP_RECEIPT_COOKIE = "mp_google_signup_receipt";
export const GOOGLE_SIGNUP_WINDOW_SECONDS = 600;

export type SignupMethod = "email" | "google";

export interface SignupIdentity {
  created_at?: string;
  app_metadata?: { provider?: string };
  identities?: { provider: string }[];
}

export function isNewSignup(
  user: SignupIdentity | null | undefined,
  method: SignupMethod,
  startedAt: number,
  now = Date.now(),
): boolean {
  const createdAt = Date.parse(user?.created_at ?? "");
  return (
    Number.isFinite(startedAt) &&
    startedAt <= now &&
    now - startedAt <= GOOGLE_SIGNUP_WINDOW_SECONDS * 1000 &&
    createdAt >= startedAt &&
    createdAt <= now + 1000 &&
    user?.app_metadata?.provider === method &&
    user.identities?.some((identity) => identity.provider === method) === true
  );
}
