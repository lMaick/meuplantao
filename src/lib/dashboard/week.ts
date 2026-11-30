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

/** Quantos plantões (sem os cancelados) caem em cada data. */
export function shiftCountByDay(shifts: { data: string; status: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const shift of shifts) {
    if (shift.status === "cancelado") continue;
    counts.set(shift.data, (counts.get(shift.data) ?? 0) + 1);
  }
  return counts;
}
