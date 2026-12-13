"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { captureError } from "@/lib/observability";
import { isReferralProgramEnabled, referralToken } from "@/lib/referrals/config";
import { referralDate } from "@/lib/referrals/copy";
import { submitReferralAdjustment } from "@/lib/referrals/server";

export type AdjustmentState = {
  message: string;
  error: boolean;
  nextRequestId?: string;
};

export async function updateReferralAccess(_previous: AdjustmentState, form: FormData): Promise<AdjustmentState> {
  if (!isReferralProgramEnabled()) return { message: "Painel indisponível.", error: true };
  const requestId = referralToken(String(form.get("requestId") ?? ""));
  if (!requestId) return { message: "Atualize a página para tentar de novo.", error: true };

  const email = String(form.get("email") ?? "").trim();
  const reason = String(form.get("reason") ?? "").trim();
  const bonusId = referralToken(String(form.get("bonusId") ?? ""));
  const operation = form.get("operation");
  const days = Number(form.get("days"));

  if (bonusId ? operation !== "keep" && operation !== "remove"
    : !email || !Number.isSafeInteger(days) || days < 1 || days > 365 || (operation !== "add" && operation !== "remove")) {
    return { message: "Confira os dados e escolha a ação.", error: true };
  }

  try {
    const updated = await submitReferralAdjustment({
      email: bonusId ? null : email,
      days: bonusId ? null : operation === "remove" ? -days : days,
      reason,
      bonusId,
      keep: bonusId ? operation === "keep" : null,
      requestId,
    });
    revalidatePath("/admin/indicacoes");

    return {
      message: updated.previousEnd === updated.newEnd
        ? "Revisão registrada. A vigência segue " + referralDate(updated.newEnd) + "."
        : "Vigência atualizada de " + referralDate(updated.previousEnd) + " para " + referralDate(updated.newEnd) + ".",
      error: false,
      nextRequestId: randomUUID(),
    };
  } catch (error) {
    if (error instanceof Error) return { message: error.message, error: true };
    captureError(error, { route: "/admin/indicacoes", rpcName: "referral_admin_adjust" });
    return { message: "O ajuste está indisponível. Tente de novo.", error: true };
  }
}
