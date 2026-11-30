import { createClient } from "@/lib/supabase/client";
import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { fetchCachedResource, invalidateCache } from "../cache/data-cache";

export const templateColors = {
  azul: "bg-blue-600",
  verde: "bg-emerald-600",
  roxo: "bg-violet-600",
  laranja: "bg-orange-600",
  rosa: "bg-pink-600",
} as const;

export type TemplateColor = keyof typeof templateColors;
export type ShiftTemplate = {
  id: string;
  nome: string;
  cor: TemplateColor;
  place_id: string;
  hora_inicio: string;
  hora_fim: string;
  valor_previsto: number | null;
};

export async function listShiftTemplates(options?: { force?: boolean }): Promise<ShiftTemplate[]> {
  const userId = await getAuthenticatedUserId();
  return fetchCachedResource(
    "shift_templates",
    userId,
    async () => {
      const { data, error } = await createClient()
        .from("shift_templates")
        .select("id,nome,cor,place_id,hora_inicio,hora_fim,valor_previsto")
        .eq("user_id", userId)
        .order("nome");
      await throwOnError(error);
      return data ?? [];
    },
    options,
  );
}

export async function createShiftTemplate(input: Omit<ShiftTemplate, "id">): Promise<ShiftTemplate> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("shift_templates")
    .insert({ ...input, user_id: userId }).select().single();
  if (error?.code === "23505") throw new Error("Já existe um turno com esse nome neste local.");
  await throwOnError(error);
  invalidateCache("shift_templates");
  return data as ShiftTemplate;
}
