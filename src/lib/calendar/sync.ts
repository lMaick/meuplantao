import { createClient } from "@/lib/supabase/client";
import { throwOnError } from "@/lib/dal";

/**
 * DAL da sincronização de calendário (.ics).
 * Usa exclusivamente as RPCs `security definer` isoladas por `auth.uid()`.
 */
export async function getMyCalendarFeedToken(): Promise<string | null> {
  const { data, error } = await createClient().rpc("get_my_calendar_feed_token");
  await throwOnError(error);
  return typeof data === "string" && data.length > 0 ? data : null;
}

export async function rotateMyCalendarFeedToken(): Promise<string> {
  const { data, error } = await createClient().rpc("rotate_my_calendar_feed_token");
  await throwOnError(error);
  if (typeof data !== "string" || data.length === 0) {
    throw new Error("Não foi possível gerar o link da agenda agora.");
  }
  return data;
}

export async function revokeMyCalendarFeedToken(): Promise<boolean> {
  const { data, error } = await createClient().rpc("revoke_my_calendar_feed_token");
  await throwOnError(error);
  return data === true;
}
