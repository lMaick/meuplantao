/**
 * Conflito de horario entre plantoes. Modulo puro: nada aqui conhece React,
 * banco de dados ou imports com alias, para rodar direto no teste do Node.
 *
 * Regras:
 * - So conta plantao ativo (`status !== "cancelado"`).
 * - Plantao que vira a noite (fim <= inicio, ex.: 19:00 -> 07:00) termina no
 *   dia seguinte. Fim igual ao inicio vale 24h, como no cartao do proximo plantao.
 * - Encostar na troca (um acaba as 07:00, o outro comeca as 07:00) NAO e conflito.
 * - E so um aviso: quem chama decide mostrar, nunca bloquear.
 */

export type ConflictCandidate = {
  /** Data AAAA-MM-DD em que o plantao comeca. */
  data: string;
  /** HH:MM ou HH:MM:SS. */
  hora_inicio: string;
  hora_fim: string;
};

export type ConflictExisting = ConflictCandidate & {
  id: string;
  status: string;
};

export type ShiftConflict<T extends ConflictExisting = ConflictExisting> = {
  /** Data candidata (a do formulario) que bate com o plantao ja cadastrado. */
  data: string;
  shift: T;
};

const MINUTES_PER_DAY = 24 * 60;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;
const TIME_PATTERN = /^(\d{1,2}):(\d{2})/;

function minutesOfTime(value: string): number | null {
  const match = TIME_PATTERN.exec(value ?? "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function dayNumber(value: string): number | null {
  const match = DATE_PATTERN.exec(value ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  // Dias corridos desde 1970: imune a fuso e horario de verao.
  return Math.round(utc / 86_400_000);
}

/** Intervalo [inicio, fim) em minutos desde 1970-01-01, ou null se os dados forem invalidos. */
export function shiftInterval(
  data: string,
  horaInicio: string,
  horaFim: string,
): { start: number; end: number } | null {
  const day = dayNumber(data);
  const from = minutesOfTime(horaInicio);
  const to = minutesOfTime(horaFim);
  if (day === null || from === null || to === null) return null;
  const start = day * MINUTES_PER_DAY + from;
  let end = day * MINUTES_PER_DAY + to;
  if (end <= start) end += MINUTES_PER_DAY;
  return { start, end };
}

/** Verdadeiro quando o plantao termina no dia seguinte (ou dura 24h). */
export function crossesMidnight(horaInicio: string, horaFim: string): boolean {
  const from = minutesOfTime(horaInicio);
  const to = minutesOfTime(horaFim);
  return from !== null && to !== null && to <= from;
}

/** Dois intervalos se sobrepoem de verdade; encostar nas pontas nao conta. */
export function intervalsOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Conflitos de uma ou varias datas candidatas (criacao em lote) com os
 * plantoes ja cadastrados. `excludeShiftId` ignora o proprio plantao em edicao.
 * Resultado ordenado por data candidata e depois pelo inicio do plantao existente.
 */
export function findShiftConflicts<T extends ConflictExisting>(
  candidateDates: readonly string[],
  horaInicio: string,
  horaFim: string,
  existing: readonly T[],
  options: { excludeShiftId?: string | null } = {},
): ShiftConflict<T>[] {
  const active = existing
    .filter((shift) => shift.status !== "cancelado" && shift.id !== options.excludeShiftId)
    .map((shift) => ({ shift, interval: shiftInterval(shift.data, shift.hora_inicio, shift.hora_fim) }))
    .filter((item): item is { shift: T; interval: { start: number; end: number } } => item.interval !== null);
  if (active.length === 0) return [];

  const conflicts: (ShiftConflict<T> & { start: number })[] = [];
  const seenDates = new Set<string>();
  for (const data of candidateDates) {
    if (seenDates.has(data)) continue;
    seenDates.add(data);
    const candidate = shiftInterval(data, horaInicio, horaFim);
    if (!candidate) continue;
    for (const item of active) {
      if (intervalsOverlap(candidate, item.interval)) {
        conflicts.push({ data, shift: item.shift, start: item.interval.start });
      }
    }
  }
  return conflicts
    .sort((a, b) => a.data.localeCompare(b.data) || a.start - b.start)
    .map(({ data, shift }) => ({ data, shift }));
}
