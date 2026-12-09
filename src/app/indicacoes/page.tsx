import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { getCanonicalOrigin } from "@/lib/config/site-url";
import { isReferralProgramEnabled } from "@/lib/referrals/config";
import { getReferralLink } from "@/lib/referrals/server";
import { ReferralCard } from "./referral-card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Indicar colega" };

export default async function ReferralPage() {
  if (!isReferralProgramEnabled()) notFound();
  const referral = await getReferralLink();
  const url = new URL("/", getCanonicalOrigin());
  url.searchParams.set("ref", referral.code);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-5 py-6">
      <PageHeader title="Indicar colega" />
      <ReferralCard
        link={url.toString()}
        bonusesGranted={referral.bonusesGranted}
        bonusLimit={referral.bonusLimit}
        canAdminister={referral.canAdminister}
      />
    </div>
  );
}
