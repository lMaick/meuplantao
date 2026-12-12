/** Textos de duração e saída do plantão. Módulo puro: sem rede e sem alias. */

const pad = (value: number) => String(value).padStart(2, "0");

function minutesOfDay(time: string): number | null {
  const match = /^(\d{2}):(\d{2})/.exec(time);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? null : hours * 60 + minutes;
}

/** "25/12" a partir de "2026-12-25". */
export function formatDayMonth(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  return `${day}/${month}`;
}

function nextDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
}

function durationLabel(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} minutos`;
  if (minutes === 0) return `${hours} ${hours === 1 ? "hora" : "horas"}`;
  return `${hours} h ${minutes} min`;
}

/**
 * "12 horas · termina em 01/01 (dia seguinte), às 7h". Saída igual ou anterior
 * à entrada é no dia seguinte, a mesma regra do aviso de conflito.
 * Retorna null enquanto entrada e saída não estiverem preenchidas.
 */
export function describeShiftSpan(date: string, start: string, end: string): string | null {
  const from = minutesOfDay(start);
  const to = minutesOfDay(end);
  if (from === null || to === null) return null;

  const overnight = to <= from;
  const total = to - from + (overnight ? 24 * 60 : 0);
  const time = `${Math.floor(to / 60)}h${to % 60 ? pad(to % 60) : ""}`;
  const when = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `em ${formatDayMonth(overnight ? nextDay(date) : date)}${overnight ? " (dia seguinte)" : ""}`
    : overnight
      ? "no dia seguinte"
      : "no mesmo dia";
  return `${durationLabel(total)} · termina ${when}, às ${time}`;
}
