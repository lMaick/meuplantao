import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "@/lib/supabase/config";

async function referralClient() {
  const store = await cookies();
  const config = getSupabaseConfig();
  if (!config) throw new Error("Supabase não configurado");
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (changes) => {
        try {
          for (const { name, value, options } of changes) store.set(name, value, options);
        } catch {
          // A renovação de cookies durante a renderização fica com o middleware.
        }
      },
    },
  });
}

export type ReferralLink = {
  code: string;
  bonusesGranted: number;
  bonusLimit: number;
  canAdminister: boolean;
};

export async function getReferralLink(): Promise<ReferralLink> {
  const client = await referralClient();
  const { data, error } = await client.rpc("get_my_referral_link");
  if (error) throw error;
  return data as ReferralLink;
}

type DateChange = {
  previousEnd: string | null;
  newEnd: string | null;
};

export type ReferralReport = {
  signups: number;
  paid: number;
  bonuses: number;
  pendingCount: number;
  pending: Array<{ id: string; email: string | null; kind: "referrer" | "referred"; flaggedAt: string }>;
  adjustments: Array<DateChange & {
    id: string;
    email: string | null;
    reason: string;
    createdAt: string;
    resolution: "kept" | "removed" | null;
  }>;
};

export async function getReferralReport(): Promise<ReferralReport | null> {
  const client = await referralClient();
  const { data, error } = await client.rpc("referral_admin_report");
  if (error?.code === "42501") return null;
  if (error) throw error;
  return data as ReferralReport;
}

export async function submitReferralAdjustment(input: {
  email: string | null;
  days: number | null;
  reason: string;
  bonusId: string | null;
  keep: boolean | null;
  requestId: string;
}): Promise<DateChange> {
  const client = await referralClient();
  const { data, error } = await client.rpc("referral_admin_adjust", {
    p_email: input.email,
    p_days: input.days,
    p_reason: input.reason,
    p_bonus_id: input.bonusId,
    p_keep: input.keep,
    p_request_id: input.requestId,
  });
  if (error?.code === "22023") throw new Error(error.message);
  if (error?.code === "42501") throw new Error("Seu acesso a este painel não está autorizado.");
  if (error) throw error;
  return data as DateChange;
}
