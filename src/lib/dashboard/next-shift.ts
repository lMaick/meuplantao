/**
 * Próximo plantão da tela Início: regras puras, sem acesso a dados.
 * Datas no formato AAAA-MM-DD e horas HH:MM[:SS], no fuso America/Bahia
 * (quem chama passa o "hoje" e o "agora" já nesse fuso).
 */

export type NextShiftCandidate = {
  id: string;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  status: string;
  place_id: string;
};

/** Plantão agendado mais próximo; os de hoje só contam se ainda não terminaram. */
export function findNextShift<T extends NextShiftCandidate>(
  shifts: readonly T[],
  todayIso: string,
  nowHHMM: string,
): T | null {
  const upcoming = shifts
    .filter((shift) => {
      if (shift.status !== "agendado") return false;
      if (shift.data > todayIso) return true;
      if (shift.data < todayIso) return false;
      // Hoje: some quando acaba. Plantão que vira a noite (fim <= início) termina amanhã.
      const start = shift.hora_inicio.slice(0, 5);
      const end = shift.hora_fim.slice(0, 5);
      const crossesMidnight = end <= start;
      return crossesMidnight || end > nowHHMM;
    })
    .sort((a, b) => `${a.data}${a.hora_inicio}`.localeCompare(`${b.data}${b.hora_inicio}`));
  return upcoming[0] ?? null;
}

/** Duração em horas (aceita plantão que passa da meia-noite, ex.: 19:00 → 07:00 = 12). */
export function shiftDurationHours(horaInicio: string, horaFim: string): number {
  const toMinutes = (value: string) => {
    const [h, m] = value.slice(0, 5).split(":").map(Number);
    return h * 60 + m;
  };
  let minutes = toMinutes(horaFim) - toMinutes(horaInicio);
  if (minutes <= 0) minutes += 24 * 60;
  return Math.round((minutes / 60) * 10) / 10;
}

/** Dias corridos entre duas datas AAAA-MM-DD (sem efeito de fuso ou horário de verão). */
export function daysBetween(fromIso: string, toIso: string): number {
  const toUtc = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(toIso) - toUtc(fromIso)) / 86_400_000);
}

/** "Hoje", "Amanhã" ou "Em N dias". */
export function relativeDayLabel(dateIso: string, todayIso: string): string {
  const days = daysBetween(todayIso, dateIso);
  if (days <= 0) return "Hoje";
  if (days === 1) return "Amanhã";
  return `Em ${days} dias`;
}

/** Duração para exibir: "12h" ou "6,5h". */
export function formatHours(hours: number): string {
  return `${String(hours).replace(".", ",")}h`;
}
