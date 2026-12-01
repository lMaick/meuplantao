import { createClient } from "@/lib/supabase/client";
import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { fetchCachedResource, invalidateCache } from "../cache/data-cache";
import { validateHandoffInput, type ShiftHandoff, type ShiftHandoffInput } from "./handoff";

export type { HandoffKind, ShiftHandoff, ShiftHandoffInput } from "./handoff";

function isMissingHandoffTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (msg.includes("shift_handoffs") && (msg.includes("does not exist") || msg.includes("schema cache")))
  );
}

export async function listShiftHandoffs(options?: { force?: boolean }): Promise<ShiftHandoff[]> {
  const userId = await getAuthenticatedUserId();
  return fetchCachedResource(
    "shift_handoffs",
    userId,
    async () => {
      const { data, error } = await createClient()
        .from("shift_handoffs")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
      if (isMissingHandoffTableError(error)) return [];
      await throwOnError(error);
      return (data ?? []) as ShiftHandoff[];
    },
    options,
  );
}

export async function getShiftHandoff(shiftId: string): Promise<ShiftHandoff | null> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient()
    .from("shift_handoffs")
    .select("*")
    .eq("shift_id", shiftId)
    .eq("user_id", userId)
    .maybeSingle();
  if (isMissingHandoffTableError(error)) return null;
  await throwOnError(error);
  return (data as ShiftHandoff | null) ?? null;
}

export async function upsertShiftHandoff(input: ShiftHandoffInput): Promise<ShiftHandoff> {
  const validated = validateHandoffInput(input);
  if (!validated.ok) throw new Error(validated.error);

  const userId = await getAuthenticatedUserId();
  const payload = {
    user_id: userId,
    shift_id: validated.data.shift_id,
    kind: validated.data.kind,
    contact_id: validated.data.contact_id,
    colleague_name: validated.data.colleague_name,
    return_date: validated.data.return_date,
    resolved: validated.data.resolved ?? false,
    notes: validated.data.notes,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await createClient()
    .from("shift_handoffs")
    .upsert(payload, { onConflict: "shift_id" })
    .select("*")
    .single();
  if (isMissingHandoffTableError(error)) {
    throw new Error("A tabela de trocas e repasses será ativada assim que esta atualização for publicada.");
  }
  await throwOnError(error);
  invalidateCache("shift_handoffs");
  return data as ShiftHandoff;
}

export async function setShiftHandoffResolved(shiftId: string, resolved: boolean): Promise<ShiftHandoff> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient()
    .from("shift_handoffs")
    .update({ resolved, updated_at: new Date().toISOString() })
    .eq("shift_id", shiftId)
    .eq("user_id", userId)
    .select("*")
    .single();
  await throwOnError(error);
  invalidateCache("shift_handoffs");
  return data as ShiftHandoff;
}

export async function removeShiftHandoff(shiftId: string): Promise<void> {
  const userId = await getAuthenticatedUserId();
  const { error } = await createClient()
    .from("shift_handoffs")
    .delete()
    .eq("shift_id", shiftId)
    .eq("user_id", userId);
  await throwOnError(error);
  invalidateCache("shift_handoffs");
}
