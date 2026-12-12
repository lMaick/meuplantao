/**
 * Próximo plantão e janela de próximos dias da tela Início: regras puras, sem acesso a dados.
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

function parseTimeMinutes(value: string): number | null {
  const match = TIME_PATTERN.exec((value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function dateTimeMinutes(dateIso: string, hhmm: string): number | null {
  const day = parseEpochDays(dateIso);
  const time = parseTimeMinutes(hhmm);
  if (day === null || time === null) return null;
  return day * MINUTES_PER_DAY + time;
}

function shiftWindow(shift: Pick<NextShiftCandidate, "data" | "hora_inicio" | "hora_fim">): {
  start: number;
  end: number;
  crossesMidnight: boolean;
  endDateIso: string;
} | null {
  const day = parseEpochDays(shift.data);
  const startMin = parseTimeMinutes(shift.hora_inicio);
  const endMin = parseTimeMinutes(shift.hora_fim);
  if (day === null || startMin === null || endMin === null) return null;

  const crossesMidnight = endMin <= startMin;
  const start = day * MINUTES_PER_DAY + startMin;
  const end = day * MINUTES_PER_DAY + endMin + (crossesMidnight ? MINUTES_PER_DAY : 0);
  const endDateIso = new Date(Math.floor(end / MINUTES_PER_DAY) * 86_400_000).toISOString().slice(0, 10);
  return { start, end, crossesMidnight, endDateIso };
}

/** Soma N dias a uma data AAAA-MM-DD sem efeito de fuso ou horário de verão. */
export function addDaysIso(dateIso: string, days: number): string {
  const base = parseEpochDays(dateIso);
  if (base === null) return dateIso;
  return new Date((base + days) * 86_400_000).toISOString().slice(0, 10);
}

/** Verdadeiro quando o horário final é menor ou igual ao inicial (vira a noite ou dura 24h). */
export function isShiftCrossMidnight(horaInicio: string, horaFim: string): boolean {
  const startMin = parseTimeMinutes(horaInicio);
  const endMin = parseTimeMinutes(horaFim);
  return startMin !== null && endMin !== null && endMin <= startMin;
}

/** Data AAAA-MM-DD em que o plantão termina (dia seguinte quando vira a noite). */
export function shiftEndDateIso(data: string, horaInicio: string, horaFim: string): string {
  return shiftWindow({ data, hora_inicio: horaInicio, hora_fim: horaFim })?.endDateIso ?? data;
}

/** Verdadeiro quando o plantão agendado já começou e ainda não atingiu o horário de término. */
export function isShiftInProgress(
  shift: Pick<NextShiftCandidate, "data" | "hora_inicio" | "hora_fim" | "status">,
  todayIso: string,
  nowHHMM: string,
): boolean {
  if (shift.status !== "agendado") return false;
  const win = shiftWindow(shift);
  const now = dateTimeMinutes(todayIso, nowHHMM);
  if (!win || now === null) return false;
  return win.start <= now && now < win.end;
}

/** Verdadeiro quando o plantão já chegou ao horário real de término (considerando virada noturna). */
export function hasShiftEnded(
  shift: Pick<NextShiftCandidate, "data" | "hora_inicio" | "hora_fim">,
  todayIso: string,
  nowHHMM: string,
): boolean {
  const win = shiftWindow(shift);
  const now = dateTimeMinutes(todayIso, nowHHMM);
  if (!win || now === null) return shift.data < todayIso;
  return now >= win.end;
}

/**
 * Plantão agendado mais próximo: inclui plantão em andamento (inclusive o que
 * começou ontem e vira a noite) e os futuros; sai quando atinge o horário de término.
 */
export function findNextShift<T extends NextShiftCandidate>(
  shifts: readonly T[],
  todayIso: string,
  nowHHMM: string,
): T | null {
  const now = dateTimeMinutes(todayIso, nowHHMM);
  const upcoming = shifts
    .filter((shift) => {
      if (shift.status !== "agendado") return false;
      const win = shiftWindow(shift);
      if (win && now !== null) {
        return now < win.end;
      }
      if (shift.data > todayIso) return true;
      if (shift.data < todayIso) return false;
      const start = shift.hora_inicio.slice(0, 5);
      const end = shift.hora_fim.slice(0, 5);
      return end <= start || end > nowHHMM;
    })
    .sort((a, b) => `${a.data}${a.hora_inicio}`.localeCompare(`${b.data}${b.hora_inicio}`));
  return upcoming[0] ?? null;
}

export type UpcomingShiftsSummary<T extends NextShiftCandidate> = {
  startIso: string;
  endIso: string;
  /** Total real de plantões agendados futuros/em andamento na janela, antes do limite de exibição. */
  total: number;
  /** Prévia limitada (ex.: até 5), sem repetir o plantão em destaque se informado em `excludeShiftId`. */
  items: T[];
  excludedShown: boolean;
  remainingHidden: number;
};

/**
 * Seleciona os plantões agendados de hoje até hoje + 6 dias (7 dias corridos),
 * excluindo plantões de hoje que já terminaram e contando o total antes de limitar a prévia.
 */
export function selectUpcomingShifts<T extends NextShiftCandidate>(
  shifts: readonly T[],
  todayIso: string,
  nowHHMM: string,
  options: { excludeShiftId?: string | null; days?: number; limit?: number } = {},
): UpcomingShiftsSummary<T> {
  const days = options.days ?? 6;
  const limit = options.limit ?? 5;
  const endIso = addDaysIso(todayIso, days);

  const inWindow = shifts
    .filter(
      (shift) =>
        shift.status === "agendado" &&
        shift.data >= todayIso &&
        shift.data <= endIso &&
        !hasShiftEnded(shift, todayIso, nowHHMM),
    )
    .sort((a, b) => `${a.data}${a.hora_inicio}`.localeCompare(`${b.data}${b.hora_inicio}`));

  const total = inWindow.length;
  const withoutExcluded = options.excludeShiftId
    ? inWindow.filter((shift) => shift.id !== options.excludeShiftId)
    : inWindow;
  const excludedShown = withoutExcluded.length < total;
  const items = withoutExcluded.slice(0, limit);
  const remainingHidden = Math.max(0, withoutExcluded.length - items.length);

  return {
    startIso: todayIso,
    endIso,
    total,
    items,
    excludedShown,
    remainingHidden,
  };
}

/** Duração em horas (aceita plantão que passa da meia-noite, ex.: 19:00 → 07:00 = 12). */
export function shiftDurationHours(horaInicio: string, horaFim: string): number {
  const toMinutes = (value: string) => {
    const [h, m] = value.slice(0, 5).split(":").map(Number);
    return h * 60 + m;
  };
  let minutes = toMinutes(horaFim) - toMinutes(horaInicio);
  if (minutes <= 0) minutes += MINUTES_PER_DAY;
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

/** "Ontem", "Hoje", "Amanhã" ou "Em N dias". */
export function relativeDayLabel(dateIso: string, todayIso: string): string {
  const days = daysBetween(todayIso, dateIso);
  if (days === -1) return "Ontem";
  if (days < -1) return `Há ${Math.abs(days)} dias`;
  if (days === 0) return "Hoje";
  if (days === 1) return "Amanhã";
  return `Em ${days} dias`;
}

/** Duração para exibir: "12h" ou "6,5h". */
export function formatHours(hours: number): string {
  return `${String(hours).replace(".", ",")}h`;
}
