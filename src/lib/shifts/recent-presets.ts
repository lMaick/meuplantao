/**
 * Atalhos de "plantão recente" no formulário de novo plantão.
 *
 * Em vez de um cadastro separado de modelos (que exigiria tabela nova no banco),
 * o app aprende com o que a pessoa já lançou: as combinações mais recentes de
 * local + horário + valor viram botões que preenchem o formulário com um toque.
 */

export type PresetSource = {
  place_id: string;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  valor_previsto: number | null;
  status: string;
  created_at?: string;
};

export type ShiftPreset = {
  key: string;
  place_id: string;
  hora_inicio: string; // HH:MM
  hora_fim: string; // HH:MM
  valor_previsto: number | null;
};

const hhmm = (value: string) => value.slice(0, 5);

function normalizeValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function presetKey(placeId: string, horaInicio: string, horaFim: string, valor: number | null): string {
  return `${placeId}|${hhmm(horaInicio)}|${hhmm(horaFim)}|${valor ?? ""}`;
}

/**
 * Até `limit` combinações distintas, da mais recente para a mais antiga.
 * Ignora plantões cancelados e locais que não existem mais.
 */
export function buildRecentPresets(
  shifts: readonly PresetSource[],
  availablePlaceIds: ReadonlySet<string>,
  limit = 3,
): ShiftPreset[] {
  const ordered = [...shifts]
    .filter((shift) => shift.status !== "cancelado" && availablePlaceIds.has(shift.place_id))
    .sort((a, b) => {
      const byDate = b.data.localeCompare(a.data);
      if (byDate !== 0) return byDate;
      return (b.created_at ?? "").localeCompare(a.created_at ?? "");
    });

  const seen = new Set<string>();
  const presets: ShiftPreset[] = [];
  for (const shift of ordered) {
    const valor = normalizeValue(shift.valor_previsto);
    const key = presetKey(shift.place_id, shift.hora_inicio, shift.hora_fim, valor);
    if (seen.has(key)) continue;
    seen.add(key);
    presets.push({
      key,
      place_id: shift.place_id,
      hora_inicio: hhmm(shift.hora_inicio),
      hora_fim: hhmm(shift.hora_fim),
      valor_previsto: valor,
    });
    if (presets.length >= limit) break;
  }
  return presets;
}

/** O formulário já está preenchido exatamente com este atalho? */
export function matchesPreset(
  preset: ShiftPreset,
  form: { placeId: string; horaInicio: string; horaFim: string; valor: string },
): boolean {
  return presetKey(form.placeId, form.horaInicio, form.horaFim, normalizeValue(form.valor.trim())) === preset.key;
}
