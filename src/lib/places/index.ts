import { createClient } from "@/lib/supabase/client";
import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { fetchCachedResource, invalidateCache } from "../cache/data-cache";

export type Place = { id: string; user_id: string; nome: string; endereco: string | null; valor_padrao: number | null; prazo_recebimento_dias: number | null; responsavel_contact_id: string | null; created_at: string; updated_at: string };
export type PlaceInput = Pick<Place, "nome" | "endereco"> & Partial<Pick<Place, "valor_padrao" | "prazo_recebimento_dias" | "responsavel_contact_id">>;
export type PlaceUpdate = Partial<PlaceInput>;

export async function listPlaces(options?: { force?: boolean }): Promise<Place[]> {
  const userId = await getAuthenticatedUserId();
  return fetchCachedResource(
    "places",
    userId,
    async () => {
      const { data, error } = await createClient()
        .from("places")
        .select("*")
        .eq("user_id", userId)
        .order("nome");
      await throwOnError(error);
      return (data ?? []) as Place[];
    },
    options,
  );
}
export async function getPlace(id: string): Promise<Place | null> { const userId = await getAuthenticatedUserId(); const { data, error } = await createClient().from("places").select("*").eq("id", id).eq("user_id", userId).maybeSingle(); await throwOnError(error); return data as Place | null; }
export async function createPlace(input: PlaceInput): Promise<Place> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("places").insert({ ...input, user_id: userId }).select("*").single();
  await throwOnError(error);
  invalidateCache("places");
  return data as Place;
}
export async function updatePlace(id: string, input: PlaceUpdate): Promise<Place> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("places").update(input).eq("id", id).eq("user_id", userId).select("*").single();
  await throwOnError(error);
  invalidateCache("places");
  return data as Place;
}
export async function removePlace(id: string): Promise<void> {
  const userId = await getAuthenticatedUserId();
  const { error } = await createClient().from("places").delete().eq("id", id).eq("user_id", userId);
  await throwOnError(error);
  invalidateCache("places");
}
