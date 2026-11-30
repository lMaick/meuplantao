import { createClient } from "@/lib/supabase/client";
import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { captureFinancialRpcError } from "@/lib/observability";
import { fetchCachedResource, invalidateCache } from "../cache/data-cache";
export type ShiftStatus = "agendado" | "realizado" | "cancelado";
export type Shift = { template_id?: string | null; id:string; user_id:string; place_id:string; data:string; hora_inicio:string; hora_fim:string; valor_previsto:number; status:ShiftStatus; created_at:string; updated_at:string };
export type ShiftInput = Omit<Pick<Shift,"place_id"|"data"|"hora_inicio"|"hora_fim"|"valor_previsto">, "valor_previsto"> & { valor_previsto: number | null; status?: ShiftStatus };
export type ShiftUpdate = Partial<ShiftInput>;
export async function listShifts(options?: { force?: boolean }): Promise<Shift[]> {
  const u = await getAuthenticatedUserId();
  return fetchCachedResource(
    "shifts",
    u,
    async () => {
      const { data, error } = await createClient()
        .from("shifts")
        .select("*")
        .eq("user_id", u)
        .order("data", { ascending: false });
      await throwOnError(error);
      return (data ?? []) as Shift[];
    },
    options,
  );
}
export async function getShift(id:string):Promise<Shift|null>{const u=await getAuthenticatedUserId();const {data,error}=await createClient().from("shifts").select("*").eq("id",id).eq("user_id",u).maybeSingle();await throwOnError(error);return data as Shift|null;}
export async function createShift(input:ShiftInput):Promise<Shift>{return saveShiftWithObligation(null, input);}
export async function updateShift(id:string,input:ShiftUpdate):Promise<Shift>{const existing=await getShift(id);if(!existing)throw new Error("Plantão não encontrado.");return saveShiftWithObligation(id,{place_id:input.place_id??existing.place_id,data:input.data??existing.data,hora_inicio:input.hora_inicio??existing.hora_inicio,hora_fim:input.hora_fim??existing.hora_fim,valor_previsto:input.valor_previsto!==undefined?input.valor_previsto:existing.valor_previsto,status:input.status??existing.status});}
export type ShiftObligationInput = ShiftInput & { template_id?: string | null; data_prevista?: string | null; responsavel_place_id?: string | null; responsavel_contact_id?: string | null; idempotency_key?: string | null };
export async function saveShiftWithObligation(id: string | null, input: ShiftObligationInput): Promise<Shift> {
  const userId = await getAuthenticatedUserId();
  const client = createClient();
  const args = {
    p_shift_id: id,
    p_place_id: input.place_id,
    p_data: input.data,
    p_hora_inicio: input.hora_inicio,
    p_hora_fim: input.hora_fim,
    p_valor_previsto: input.valor_previsto,
    p_status: input.status ?? "agendado",
    p_data_prevista: input.data_prevista ?? null,
    p_responsavel_place_id: input.responsavel_place_id ?? null,
    p_responsavel_contact_id: input.responsavel_contact_id ?? null,
    p_idempotency_key: input.idempotency_key ?? null,
  };
  const { data, error } = input.template_id === undefined
    ? await client.rpc("save_shift_with_obligation", args)
    : await client.rpc("save_shift_with_template", { ...args, p_template_id: input.template_id });
  if (error) captureFinancialRpcError(error, { rpcName: "save_shift_with_obligation", userId, extra: { shift_id: id, place_id: input.place_id } });
  await throwOnError(error);
  invalidateCache("shifts", "obligations");
  return data as Shift;
}
export async function removeShift(id: string): Promise<void> {
  const u = await getAuthenticatedUserId();
  const { error } = await createClient().from("shifts").delete().eq("id", id).eq("user_id", u);
  await throwOnError(error);
  invalidateCache("shifts", "obligations");
}
