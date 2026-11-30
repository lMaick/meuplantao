/** Datas (AAAA-MM-DD) de domingo a sábado da semana que contém `todayIso`. */
export function weekDays(todayIso: string): string[] {
  const base = new Date(`${todayIso}T12:00:00Z`);
  const start = new Date(base);
  start.setUTCDate(base.getUTCDate() - base.getUTCDay());
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
}

type WeekShift = { data: string; status: string; hora_inicio?: string; hora_fim?: string };

/** Quantos plantões (sem os cancelados) começam em cada data. */
export function shiftCountByDay(shifts: WeekShift[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const shift of shifts) {
    if (shift.status === "cancelado") continue;
    counts.set(shift.data, (counts.get(shift.data) ?? 0) + 1);
  }
  return counts;
}

/** Plantão que vira a noite: termina às ou antes da hora em que começa (ex.: 19:00 → 07:00). */
function crossesMidnight(shift: WeekShift): boolean {
  if (!shift.hora_inicio || !shift.hora_fim) return false;
  const end = shift.hora_fim.slice(0, 5);
  return end !== "00:00" && end <= shift.hora_inicio.slice(0, 5);
}

function nextDayIso(iso: string): string {
  const next = new Date(`${iso}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/**
 * Datas em que um plantão da noite anterior ainda está rodando de manhã
 * (cancelados não contam). Um plantão que começa dia 10 às 19h e acaba dia 11
 * às 07h deixa o dia 11 ocupado, mesmo sem nenhum plantão começando nele.
 */
export function overnightSpillDays(shifts: WeekShift[]): Set<string> {
  const days = new Set<string>();
  for (const shift of shifts) {
    if (shift.status === "cancelado" || !crossesMidnight(shift)) continue;
    days.add(nextDayIso(shift.data));
  }
  return days;
}

/** O dia está livre: nenhum plantão (não cancelado) começa nele nem vem da noite anterior. */
export function isDayFree(shifts: WeekShift[], dayIso: string): boolean {
  return (shiftCountByDay(shifts).get(dayIso) ?? 0) === 0 && !overnightSpillDays(shifts).has(dayIso);
}
