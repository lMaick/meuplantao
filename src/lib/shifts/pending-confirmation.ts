export type ConfirmableShift = {
  status: "agendado" | "realizado" | "cancelado";
  /** Data ISO (YYYY-MM-DD) do plantão. */
  data: string;
  hora_inicio?: string;
  hora_fim?: string;
};

const MINUTES_PER_DAY = 24 * 60;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

function parseEpochDays(dateIso: string): number | null {
  const match = DATE_PATTERN.exec(dateIso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return Math.round(utc / 86_400_000);
}

function parseTimeMinutes(value: string | undefined): number | null {
  if (!value) return null;
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function hasEnded(shift: ConfirmableShift, todayIso: string, nowHHMM: string): boolean {
  const shiftDay = parseEpochDays(shift.data);
  const todayDay = parseEpochDays(todayIso);
  const startMin = parseTimeMinutes(shift.hora_inicio);
  const endMin = parseTimeMinutes(shift.hora_fim);
  const nowMin = parseTimeMinutes(nowHHMM);

  if (shiftDay !== null && todayDay !== null && startMin !== null && endMin !== null && nowMin !== null) {
    const crossesMidnight = endMin <= startMin;
    const endMinutes = shiftDay * MINUTES_PER_DAY + endMin + (crossesMidnight ? MINUTES_PER_DAY : 0);
    const nowMinutes = todayDay * MINUTES_PER_DAY + nowMin;
    return nowMinutes >= endMinutes;
  }

  return shift.data < todayIso;
}

/**
 * Plantões ainda "agendado" cujo término real já passou (considerando data + hora
 * de fim e virada noturna): o usuário precisa dizer se aconteceram. Só quem passa
 * por save_shift_with_obligation cria obrigação, então plantão esquecido some do
 * painel financeiro. O "hoje" e o "agora" (fuso America/Bahia) vêm do chamador.
 * Ordem: do mais antigo para o mais novo.
 */
export function listPendingConfirmations<T extends ConfirmableShift>(
  shifts: readonly T[],
  todayIso: string,
  nowHHMM = "00:00"
): T[] {
  return shifts
    .filter((shift) => shift.status === "agendado" && hasEnded(shift, todayIso, nowHHMM))
    .sort((a, b) =>
      `${a.data}${a.hora_inicio ?? ""}`.localeCompare(`${b.data}${b.hora_inicio ?? ""}`)
    );
}
