/**
 * Feriados estaduais (lei estadual ou distrital em vigor), por UF.
 * Fonte de cada um: campo `lei`. Conferidos em fontes oficiais; ver
 * `tests/feriados-estaduais.test.mjs` para os casos cobertos.
 *
 * `fixo`: mesmo dia todo ano. `pascoa`: N dias depois do domingo de Páscoa.
 */
export type StateHolidaySpec =
  | { name: string; type: "fixo"; month: number; day: number; lei: string }
  | { name: string; type: "pascoa"; offset: number; lei: string };

export const STATE_HOLIDAYS: Readonly<Record<string, readonly StateHolidaySpec[]>> = {};

export type HolidayKind = "nacional" | "estadual" | "facultativo";

/** O que mostrar além dos feriados nacionais (escolha da pessoa, guardada no aparelho). */
export type HolidayOptions = {
  /** Sigla do estado para incluir os feriados estaduais. */
  uf?: string | null;
  /** Pontos facultativos (Carnaval, Corpus Christi). Padrão: sim. */
  facultativos?: boolean;
};

export type Holiday = {
  date: string;
  name: string;
  kind: HolidayKind;
};

type FixedHolidaySpec = {
  month: number;
  day: number;
  name: string;
};

const FIXED_NATIONAL_HOLIDAYS: readonly FixedHolidaySpec[] = [
  { month: 1, day: 1, name: "Confraternização Universal" },
  { month: 4, day: 21, name: "Tiradentes" },
  { month: 5, day: 1, name: "Dia do Trabalho" },
  { month: 9, day: 7, name: "Independência" },
  { month: 10, day: 12, name: "Nossa Senhora Aparecida" },
  { month: 11, day: 2, name: "Finados" },
  { month: 11, day: 15, name: "Proclamação da República" },
  { month: 11, day: 20, name: "Dia Nacional de Zumbi e da Consciência Negra" },
  { month: 12, day: 25, name: "Natal" },
];

const ISO_DATE_RE = /^(\d{4})-\d{2}-\d{2}$/;

function assertGregorianYear(year: number): void {
  if (!Number.isInteger(year) || year < 1583) {
    throw new RangeError(`Ano inválido para feriados gregorianos: ${year}`);
  }
}

function formatUtcDate(year: number, month: number, day: number, offsetDays = 0): string {
  // Date.UTC com componentes explícitos evita deslocamento por fuso horário local.
  const date = new Date(Date.UTC(year, month - 1, day + offsetDays));
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeEasterParts(year: number): { month: number; day: number } {
  assertGregorianYear(year);
  // Algoritmo gregoriano anônimo (Meeus/Jones/Butcher).
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** Retorna a data do domingo de Páscoa no formato AAAA-MM-DD. */
export function getEasterDate(year: number): string {
  const { month, day } = computeEasterParts(year);
  return formatUtcDate(year, month, day);
}

/** Lista os feriados do ano (nacionais, estaduais e facultativos conforme `options`) ordenados por data. */
export function getHolidays(year: number, options: HolidayOptions = {}): Holiday[] {
  const { month: easterMonth, day: easterDay } = computeEasterParts(year);

  const fixed: Holiday[] = FIXED_NATIONAL_HOLIDAYS.map(({ month, day, name }) => ({
    date: formatUtcDate(year, month, day),
    name,
    kind: "nacional",
  }));

  const movable: Holiday[] = [
    {
      date: formatUtcDate(year, easterMonth, easterDay, -48),
      name: "Carnaval",
      kind: "facultativo",
    },
    {
      date: formatUtcDate(year, easterMonth, easterDay, -47),
      name: "Carnaval",
      kind: "facultativo",
    },
    {
      date: formatUtcDate(year, easterMonth, easterDay, -2),
      name: "Sexta-feira Santa",
      kind: "nacional",
    },
    {
      date: formatUtcDate(year, easterMonth, easterDay, 60),
      name: "Corpus Christi",
      kind: "facultativo",
    },
  ];

  const state: Holiday[] = (options.uf ? STATE_HOLIDAYS[options.uf] ?? [] : []).map((spec) => ({
    date:
      spec.type === "fixo"
        ? formatUtcDate(year, spec.month, spec.day)
        : formatUtcDate(year, easterMonth, easterDay, spec.offset),
    name: spec.name,
    kind: "estadual",
  }));

  const showOptional = options.facultativos !== false;
  return [...fixed, ...movable, ...state]
    .filter((holiday) => showOptional || holiday.kind !== "facultativo")
    .sort((a, b) => a.date.localeCompare(b.date));
}

const KIND_WEIGHT: Record<HolidayKind, number> = { nacional: 3, estadual: 2, facultativo: 1 };

/** Devolve um Map indexado por data (AAAA-MM-DD) para consulta rápida no calendário. */
export function getHolidayMap(year: number, options: HolidayOptions = {}): Map<string, Holiday> {
  const map = new Map<string, Holiday>();
  for (const holiday of getHolidays(year, options)) {
    const existing = map.get(holiday.date);
    if (!existing) {
      map.set(holiday.date, holiday);
      continue;
    }
    // Se dois feriados coincidirem no mesmo dia (ex.: Tiradentes e Sexta-feira Santa), preserva ambos.
    // O mais forte vence: nacional > estadual > facultativo.
    const kind: HolidayKind = KIND_WEIGHT[existing.kind] >= KIND_WEIGHT[holiday.kind] ? existing.kind : holiday.kind;
    const name = existing.name === holiday.name ? existing.name : `${existing.name} / ${holiday.name}`;
    map.set(holiday.date, { date: holiday.date, name, kind });
  }
  return map;
}

/** Consulta o feriado de uma data AAAA-MM-DD específica. */
export function getHolidayForDate(isoDate: string, options: HolidayOptions = {}): Holiday | undefined {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) return undefined;
  const year = Number(match[1]);
  if (year < 1583) return undefined;
  return getHolidayMap(year, options).get(isoDate);
}
