export const ALL_PERIODS = "all";
export const ALL_PLACES = "all";

export type PeriodFilter = string;

export function currentMonthValue(today = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia", year: "numeric", month: "2-digit" }).format(today);
}

export function isMonthValue(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function normalizePeriod(value: string | null | undefined, fallbackToday = new Date()): PeriodFilter {
  if (value === ALL_PERIODS || value === "todos" || value === "") return ALL_PERIODS;
  if (value && isMonthValue(value)) return value;
  return currentMonthValue(fallbackToday);
}

export function normalizePlace(value: string | null | undefined): string {
  if (!value || value === ALL_PLACES || value === "todos") return ALL_PLACES;
  return value;
}

export function matchesPeriod(dateIso: string, period: PeriodFilter): boolean {
  if (period === ALL_PERIODS) return true;
  return dateIso.startsWith(period);
}

export function matchesPlace(placeId: string, placeFilter: string): boolean {
  const normalized = normalizePlace(placeFilter);
  if (normalized === ALL_PLACES) return true;
  return placeId === normalized;
}

export function matchesShift(shift: { data: string; place_id: string }, period: PeriodFilter, placeFilter: string): boolean {
  return matchesPeriod(shift.data, period) && matchesPlace(shift.place_id, placeFilter);
}

export function formatPeriodLabel(period: PeriodFilter): string {
  if (period === ALL_PERIODS) return "Todos os periodos";
  const [year, month] = period.split("-").map(Number);
  const label = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return label.replace(".", "");
}

export function receivedLabel(period: PeriodFilter): string {
  if (period === ALL_PERIODS) return "Recebido (todos)";
  return `Recebido em ${formatPeriodLabel(period)}`;
}

/** O extrato segue o dia em que o dinheiro entrou, mesmo em plantões de outro mês. */
export function receivedInPeriod<
  P extends { status: string; data_pagamento: string; obligation_id: string; valor: number },
  S extends { id: string; place_id: string },
>(
  payments: readonly P[],
  obligations: readonly { id: string; shift_id: string }[],
  shifts: readonly S[],
  today: string,
  period: PeriodFilter,
  placeId: string,
) {
  const shiftsById = new Map(shifts.map((shift) => [shift.id, shift]));
  const shiftByObligation = new Map(obligations.map((o) => [o.id, shiftsById.get(o.shift_id)]));
  const entries = payments.flatMap((payment) => {
    if (payment.status !== "registrado" || payment.data_pagamento > today) return [];
    if (!matchesPeriod(payment.data_pagamento, period)) return [];
    const shift = shiftByObligation.get(payment.obligation_id);
    if (placeId !== ALL_PLACES && shift?.place_id !== placeId) return [];
    return [{ payment, shift }];
  });
  const total = entries.reduce((sum, { payment }) => sum + Math.round(Number(payment.valor) * 100), 0) / 100;
  return { entries, total };
}

export function byDueDate<T extends { obligation: { data_prevista: string } }>(a: T, b: T) {
  return a.obligation.data_prevista.localeCompare(b.obligation.data_prevista);
}

/** Primeiro o que falta receber, por vencimento. Quitados conservam a ordem dos plantões. */
export function byOpenBalanceAndDueDate<T extends { balance: number; obligation: { data_prevista: string } }>(a: T, b: T) {
  if (a.balance === 0 || b.balance === 0) return Number(a.balance === 0) - Number(b.balance === 0);
  return byDueDate(a, b);
}
