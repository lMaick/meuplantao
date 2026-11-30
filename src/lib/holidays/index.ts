/**
 * Feriados estaduais (lei estadual ou distrital em vigor), por UF.
 * Pesquisa conferida em 30/11/2026 nas fontes oficiais (Assembleias, portais
 * de legislação e governos); a lei de cada um está no campo `lei`.
 * Ver `tests/feriados-estaduais.test.mjs`.
 *
 * Fora de propósito: GO 26/7 e 24/10 (só folga dos servidores estaduais),
 * SC 25/11 (fora do calendário oficial de 2026); MT e PR não têm feriado
 * estadual. Remanejamentos decididos por decreto a cada ano (ex.: AC, TO)
 * não entram: a agenda mostra a data da lei.
 *
 * `fixo`: mesmo dia todo ano. `pascoa`: N dias depois do domingo de Páscoa.
 * `domingo`: a data da lei, passada para o domingo seguinte quando não cai
 * num domingo (feriado transferível de SC, Lei 18.531/2022).
 */
export type StateHolidaySpec =
  | { name: string; type: "fixo"; month: number; day: number; lei: string }
  | { name: string; type: "pascoa"; offset: number; lei: string }
  | { name: string; type: "domingo"; month: number; day: number; lei: string };

const fixo = (name: string, month: number, day: number, lei: string): StateHolidaySpec => ({ name, type: "fixo", month, day, lei });
const pascoa = (name: string, offset: number, lei: string): StateHolidaySpec => ({ name, type: "pascoa", offset, lei });

export const STATE_HOLIDAYS: Readonly<Record<string, readonly StateHolidaySpec[]>> = {
  AC: [
    fixo("Dia do Católico", 1, 20, "Lei estadual 3.137/2016"),
    fixo("Dia do Evangélico", 1, 23, "Lei estadual 1.538/2004"),
    fixo("Dia Internacional da Mulher", 3, 8, "Lei estadual 1.411/2001"),
    fixo("Aniversário do Acre", 6, 15, "Lei estadual 14/1964"),
    fixo("Dia da Amazônia", 9, 5, "Lei estadual 243/1968"),
    fixo("Tratado de Petrópolis", 11, 17, "Lei estadual 57/1965"),
  ],
  AL: [
    fixo("São João", 6, 24, "Lei estadual 5.508/1993"),
    fixo("São Pedro", 6, 29, "Lei estadual 5.509/1993"),
    fixo("Emancipação de Alagoas", 9, 16, "Lei estadual 9.358/2024"),
    fixo("Dia do Evangélico", 11, 30, "Lei estadual 7.530/2013 (Decreto 95.021/2023)"),
  ],
  AP: [
    fixo("São José", 3, 19, "Lei estadual 667/2002"),
    fixo("Dia de Cabralzinho", 5, 15, "Lei estadual 2.213/2017"),
    fixo("Data Magna do Amapá", 9, 13, "Constituição do Amapá, art. 355"),
  ],
  AM: [fixo("Elevação do Amazonas a Província", 9, 5, "Lei Promulgada 25/1977")],
  BA: [fixo("Independência da Bahia", 7, 2, "Constituição da Bahia, art. 6º, § 3º")],
  CE: [fixo("Data Magna do Ceará", 3, 25, "Constituição do Ceará, art. 18 (EC 73/2011)")],
  DF: [
    fixo("Aniversário de Brasília", 4, 21, "Lei distrital 72/1989"),
    pascoa("Corpus Christi", 60, "Lei distrital 72/1989"),
    fixo("Dia do Evangélico", 11, 30, "Lei distrital 963/1995"),
  ],
  ES: [pascoa("Nossa Senhora da Penha", 8, "Lei estadual 11.010/2019")],
  GO: [],
  MA: [fixo("Adesão do Maranhão à Independência", 7, 28, "Lei estadual 2.457/1964")],
  MT: [],
  MS: [fixo("Criação de Mato Grosso do Sul", 10, 11, "Lei estadual 10/1979")],
  MG: [fixo("Data Magna de Minas Gerais", 4, 21, "Constituição de Minas Gerais, art. 256")],
  PA: [fixo("Adesão do Pará à Independência", 8, 15, "Lei estadual 5.999/1996")],
  PB: [fixo("Data Magna da Paraíba", 8, 5, "Lei estadual 10.601/2015")],
  PR: [],
  PE: [fixo("Data Magna de Pernambuco", 3, 6, "Lei estadual 16.241/2017")],
  PI: [fixo("Dia do Piauí", 10, 19, "Lei estadual 176/1937")],
  RJ: [
    pascoa("Carnaval", -47, "Lei estadual 5.243/2008"),
    fixo("São Jorge", 4, 23, "Lei estadual 5.198/2008"),
    pascoa("Corpus Christi", 60, "Lei estadual 11.002/2025"),
  ],
  RN: [fixo("Mártires de Cunhaú e Uruaçu", 10, 3, "Lei estadual 8.913/2006")],
  RS: [fixo("Revolução Farroupilha", 9, 20, "Constituição do RS, art. 6º (EC 11/1995)")],
  RO: [fixo("Data Magna de Rondônia", 1, 4, "Lei estadual 2.291/2010")],
  RR: [fixo("Aniversário de Roraima", 10, 5, "Constituição de Roraima, art. 9º")],
  SC: [{ name: "Dia de Santa Catarina", type: "domingo", month: 8, day: 11, lei: "Lei estadual 18.531/2022" }],
  SP: [fixo("Revolução Constitucionalista", 7, 9, "Lei estadual 9.497/1997")],
  SE: [fixo("Independência de Sergipe", 7, 8, "Constituição de Sergipe, art. 269")],
  TO: [
    fixo("Senhor do Bonfim", 8, 15, "Lei estadual 4.509/2024"),
    fixo("Nossa Senhora da Natividade", 9, 8, "Lei estadual 627/1993"),
    fixo("Criação do Tocantins", 10, 5, "Lei estadual 98/1989"),
  ],
};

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

/** Dias até o domingo seguinte (0 se a data já cai num domingo). */
function daysToSunday(year: number, month: number, day: number): number {
  return (7 - new Date(Date.UTC(year, month - 1, day)).getUTCDay()) % 7;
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
      spec.type === "pascoa"
        ? formatUtcDate(year, easterMonth, easterDay, spec.offset)
        : formatUtcDate(year, spec.month, spec.day, spec.type === "domingo" ? daysToSunday(year, spec.month, spec.day) : 0),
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
