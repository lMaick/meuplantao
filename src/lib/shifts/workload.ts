// Cálculos puros de carga horária e bem-estar mensal no fuso America/Bahia.
// Sem React e sem imports `@/` para rodar direto em `node --experimental-strip-types --test`.

export type WorkloadShiftInput = {
  data: string;
  hora_inicio: string;
  hora_fim: string;
  status: string;
};

export type WorkloadLevel = "leve" | "equilibrado" | "intenso" | "alerta";

export type MonthlyWorkload = {
  monthKey: string;
  monthLabel: string;
  shiftCount: number;
  totalMinutes: number;
  totalHours: number;
  realizedHours: number;
  scheduledHours: number;
  nightShifts: number;
  weekendShifts: number;
  maxConsecutiveDays: number;
  peakWeekHours: number;
  shortRestCount: number;
  level: WorkloadLevel;
  notices: string[];
};

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

const MINUTES_PER_DAY = 24 * 60;
const SHORT_REST_THRESHOLD_MINUTES = 11 * 60;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

type ParsedDate = {
  year: number;
  month: number;
  day: number;
  epochDays: number;
  weekday: number;
};

function parseIsoDate(iso: string): ParsedDate | null {
  if (typeof iso !== "string") return null;
  const match = DATE_RE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    year,
    month,
    day,
    epochDays: Math.floor(Date.UTC(year, month - 1, day) / 86_400_000),
    weekday: utc.getUTCDay(),
  };
}

function parseTimeMinutes(value: string): number | null {
  if (typeof value !== "string") return null;
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] ? Number(match[3]) : 0;
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return hours * 60 + minutes;
}

function resolveTodayIso(todayIso: string): { iso: string; parsed: ParsedDate } {
  const direct = parseIsoDate(todayIso);
  if (direct) return { iso: todayIso, parsed: direct };
  const fallback = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());
  const parsed = parseIsoDate(fallback)!;
  return { iso: fallback, parsed };
}

function epochDaysToIso(epochDays: number): string {
  return new Date(epochDays * 86_400_000).toISOString().slice(0, 10);
}

function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 10) / 10;
}

export function formatWorkloadHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return `${String(rounded).replace(".", ",")}h`;
}

function classifyLevel({
  shiftCount,
  shortRestCount,
  peakWeekHours,
  maxConsecutiveDays,
  totalHours,
  nightShifts,
}: {
  shiftCount: number;
  shortRestCount: number;
  peakWeekHours: number;
  maxConsecutiveDays: number;
  totalHours: number;
  nightShifts: number;
}): WorkloadLevel {
  if (shortRestCount > 0 || peakWeekHours > 60 || maxConsecutiveDays >= 5 || totalHours > 220) {
    return "alerta";
  }
  if (peakWeekHours > 48 || nightShifts >= 6 || maxConsecutiveDays >= 4 || totalHours > 168) {
    return "intenso";
  }
  if (shiftCount > 0) return "equilibrado";
  return "leve";
}

function buildNotices({
  shortRestCount,
  peakWeekHours,
  maxConsecutiveDays,
  totalHours,
  nightShifts,
}: {
  shortRestCount: number;
  peakWeekHours: number;
  maxConsecutiveDays: number;
  totalHours: number;
  nightShifts: number;
}): string[] {
  const notices: string[] = [];

  if (shortRestCount > 0) {
    notices.push(
      shortRestCount === 1
        ? "1 intervalo com menos de 11h de descanso entre plantões"
        : `${shortRestCount} intervalos com menos de 11h de descanso entre plantões`,
    );
  }
  if (peakWeekHours > 48) {
    notices.push(`Semana mais puxada com ${formatWorkloadHours(peakWeekHours)} de plantão`);
  }
  if (maxConsecutiveDays >= 4) {
    notices.push(`${maxConsecutiveDays} dias seguidos com plantão neste mês`);
  }
  if (totalHours > 168) {
    notices.push(`Carga mensal acumulada de ${formatWorkloadHours(totalHours)}`);
  }
  if (nightShifts >= 6) {
    notices.push(`${nightShifts} plantões noturnos neste mês`);
  }

  return notices.slice(0, 3);
}

type TimelineShift = {
  startEpochMin: number;
  endEpochMin: number;
  inMonth: boolean;
};

export function computeMonthlyWorkload(
  shifts: readonly WorkloadShiftInput[],
  todayIso: string,
): MonthlyWorkload {
  const { iso: resolvedToday, parsed: todayParsed } = resolveTodayIso(todayIso);
  const monthKey = resolvedToday.slice(0, 7);
  const monthLabel = `${MONTH_NAMES[todayParsed.month - 1]}/${todayParsed.year}`;

  const firstDayOfMonthEpoch = Math.floor(Date.UTC(todayParsed.year, todayParsed.month - 1, 1) / 86_400_000);
  const prevMonthLastDayIso = epochDaysToIso(firstDayOfMonthEpoch - 1);

  let shiftCount = 0;
  let totalMinutes = 0;
  let realizedMinutes = 0;
  let scheduledMinutes = 0;
  let nightShifts = 0;
  let weekendShifts = 0;

  const occupiedEpochDays = new Set<number>();
  const weekMinutes = new Map<number, number>();
  const timeline: TimelineShift[] = [];

  for (const shift of shifts) {
    if (!shift || (shift.status !== "realizado" && shift.status !== "agendado")) continue;

    const parsedDate = parseIsoDate(shift.data);
    if (!parsedDate) continue;

    const startMin = parseTimeMinutes(shift.hora_inicio);
    const endMin = parseTimeMinutes(shift.hora_fim);
    if (startMin === null || endMin === null) continue;

    let durationMinutes = endMin - startMin;
    if (durationMinutes <= 0) durationMinutes += MINUTES_PER_DAY;

    const inMonth = shift.data.startsWith(monthKey);
    const isPrevMonthLastDay = shift.data === prevMonthLastDayIso;

    if (inMonth || isPrevMonthLastDay) {
      const startEpochMin = parsedDate.epochDays * MINUTES_PER_DAY + startMin;
      timeline.push({
        startEpochMin,
        endEpochMin: startEpochMin + durationMinutes,
        inMonth,
      });
    }

    if (!inMonth) continue;

    shiftCount++;
    totalMinutes += durationMinutes;
    if (shift.status === "realizado") realizedMinutes += durationMinutes;
    else scheduledMinutes += durationMinutes;

    const crossesMidnightPastZero = endMin <= startMin && endMin > 0;
    if (startMin >= 19 * 60 || startMin < 5 * 60 || crossesMidnightPastZero) {
      nightShifts++;
    }

    if (parsedDate.weekday === 0 || parsedDate.weekday === 6) {
      weekendShifts++;
    }

    occupiedEpochDays.add(parsedDate.epochDays);
    if (crossesMidnightPastZero) {
      const nextDayIso = epochDaysToIso(parsedDate.epochDays + 1);
      if (nextDayIso.startsWith(monthKey)) {
        occupiedEpochDays.add(parsedDate.epochDays + 1);
      }
    }

    const weekStartEpochDay = parsedDate.epochDays - parsedDate.weekday;
    weekMinutes.set(weekStartEpochDay, (weekMinutes.get(weekStartEpochDay) ?? 0) + durationMinutes);
  }

  const sortedDays = Array.from(occupiedEpochDays).sort((a, b) => a - b);
  let maxConsecutiveDays = 0;
  let currentStreak = 0;
  let prevDay: number | null = null;
  for (const day of sortedDays) {
    currentStreak = prevDay !== null && day - prevDay === 1 ? currentStreak + 1 : 1;
    if (currentStreak > maxConsecutiveDays) maxConsecutiveDays = currentStreak;
    prevDay = day;
  }

  let maxWeekMinutes = 0;
  for (const minutes of weekMinutes.values()) {
    if (minutes > maxWeekMinutes) maxWeekMinutes = minutes;
  }

  timeline.sort((a, b) => a.startEpochMin - b.startEpochMin || a.endEpochMin - b.endEpochMin);
  let shortRestCount = 0;
  for (let i = 1; i < timeline.length; i++) {
    const prev = timeline[i - 1];
    const curr = timeline[i];
    if (!curr.inMonth) continue;
    const restMinutes = curr.startEpochMin - prev.endEpochMin;
    if (restMinutes >= 0 && restMinutes < SHORT_REST_THRESHOLD_MINUTES) {
      shortRestCount++;
    }
  }

  const totalHours = roundHours(totalMinutes);
  const realizedHours = roundHours(realizedMinutes);
  const scheduledHours = roundHours(scheduledMinutes);
  const peakWeekHours = roundHours(maxWeekMinutes);

  const level = classifyLevel({
    shiftCount,
    shortRestCount,
    peakWeekHours,
    maxConsecutiveDays,
    totalHours,
    nightShifts,
  });

  const notices =
    shiftCount === 0
      ? []
      : buildNotices({
          shortRestCount,
          peakWeekHours,
          maxConsecutiveDays,
          totalHours,
          nightShifts,
        });

  return {
    monthKey,
    monthLabel,
    shiftCount,
    totalMinutes,
    totalHours,
    realizedHours,
    scheduledHours,
    nightShifts,
    weekendShifts,
    maxConsecutiveDays,
    peakWeekHours,
    shortRestCount,
    level,
    notices,
  };
}
