import { createClient } from "@/lib/supabase/client";
import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { captureFinancialRpcError } from "@/lib/observability";
import { assertPaymentDateNotFuture } from "@/lib/obligations/financial";
import { fetchCachedResource, invalidateCache } from "../cache/data-cache";
import { listObligations } from "../obligations/index";
export type PaymentStatus = "registrado" | "cancelado";
export type Payment = { id:string; user_id:string; obligation_id:string; shift_id:string; valor:number; data_pagamento:string; status:PaymentStatus; created_at:string; updated_at:string };
export type PaymentInput = Pick<Payment,"obligation_id"|"valor"|"data_pagamento">;
/** Qualquer lançamento, inclusive estornado, preserva o plantão no histórico. */
export async function hasPaymentForObligation(obligationId: string): Promise<boolean> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("payments")
    .select("id").eq("user_id", userId).eq("obligation_id", obligationId).limit(1);
  await throwOnError(error);
  return Boolean(data?.length);
}

export async function listPayments(options?: { force?: boolean }): Promise<Payment[]> {
  const u = await getAuthenticatedUserId();
  return fetchCachedResource(
    "payments",
    u,
    async () => {
      const [{ data, error }, obligations] = await Promise.all([
        createClient().from("payments").select("*").eq("user_id", u).order("data_pagamento", { ascending: false }),
        listObligations(),
      ]);
      await throwOnError(error);
      const shiftByObligation = new Map(obligations.map((obligation) => [obligation.id, obligation.shift_id]));
      return (data ?? []).map((payment) => ({
        ...payment,
        shift_id: shiftByObligation.get(payment.obligation_id) ?? "",
      })) as Payment[];
    },
    options,
  );
}
export async function getPayment(id:string):Promise<Payment|null>{const u=await getAuthenticatedUserId();const client=createClient();const [{data,error},{data:obligations, error:obligationError}]=await Promise.all([client.from("payments").select("*").eq("id",id).eq("user_id",u).maybeSingle(),client.from("obligations").select("id,shift_id").eq("user_id",u)]);await throwOnError(error);await throwOnError(obligationError);return data?({...data,shift_id:obligations?.find((obligation)=>obligation.id===data.obligation_id)?.shift_id??""} as Payment):null;}
export async function createPayment(input: PaymentInput): Promise<Payment> {
  assertPaymentDateNotFuture(input.data_pagamento);
  const u = await getAuthenticatedUserId();
  const { data, error } = await createClient().rpc("register_payment", {
    p_obligation_id: input.obligation_id,
    p_valor: input.valor,
    p_data_pagamento: input.data_pagamento,
  });
  if (error) {
    captureFinancialRpcError(error, {
      rpcName: "register_payment",
      userId: u,
      extra: { obligation_id: input.obligation_id, valor: input.valor },
    });
  }
  await throwOnError(error);
  invalidateCache("payments", "obligations");
  return data as Payment;
}
export async function cancelPayment(id: string): Promise<void> {
  const u = await getAuthenticatedUserId();
  const { error } = await createClient()
    .from("payments")
    .update({status:"cancelado"})
    .eq("id", id)
    .eq("user_id", u)
    .eq("status", "registrado");
  await throwOnError(error);
  invalidateCache("payments", "obligations");
}
export const removePayment = cancelPayment;
