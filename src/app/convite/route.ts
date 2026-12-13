import { NextResponse, type NextRequest } from "next/server";
import { getCanonicalOrigin } from "@/lib/config/site-url";
import { createAdminClient } from "@/lib/supabase/server";
import { captureError } from "@/lib/observability";
import {
  isReferralProgramEnabled, REFERRAL_COOKIE, REFERRAL_VISIT_SECONDS, referralCode, referralToken,
} from "@/lib/referrals/config";

export async function GET(request: NextRequest) {
  const landing = new URL("/", getCanonicalOrigin(request.url));
  for (const [key, value] of request.nextUrl.searchParams) {
    if (key !== "ref") landing.searchParams.append(key, value);
  }
  const response = NextResponse.redirect(landing);
  response.headers.set("Cache-Control", "private, no-store");

  const code = request.nextUrl.searchParams.get("ref");
  if (!isReferralProgramEnabled() || !referralCode(code)) return response;

  try {
    const { data, error } = await createAdminClient().rpc("start_referral_visit", {
      p_code: code,
      p_existing_token: referralToken(request.cookies.get(REFERRAL_COOKIE)?.value),
    });
    if (error) throw error;

    if (data) {
      response.cookies.set(REFERRAL_COOKIE, data, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: landing.protocol === "https:",
        maxAge: REFERRAL_VISIT_SECONDS,
      });
    }
  } catch (error) {
    captureError(error, { route: "/convite" });
  }
  return response;
}
