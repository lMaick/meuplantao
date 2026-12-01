/**
 * Motor puro de interpretação de escalas hospitalares em planilhas.
 * Suporta três layouts reais sem IA e sem custo:
 * 1. `list` — uma linha por plantão (Data, Início/Fim ou Turno, Local, Valor, Profissional)
 * 2. `grid_rows` — grade mensal clássica (profissionais nas linhas, dias 1..31 nas colunas, siglas nas células)
 * 3. `grid_columns` — grade por data (datas nas linhas, setores/turnos nas colunas, nomes nas células)
 *
 * Também anota duplicados exatos, conflitos de horário (`findShiftConflicts`) e
 * gerencia a criação em lote sequencial e idempotente (`ImportBatchSession`).
 *
 * Módulo puro (sem React/DOM/aliases `@/`), rodando direto no `node --test`.
 */

import type { ConflictExisting, ShiftConflict } from "../shifts/conflict";
import type { RawCellValue } from "./spreadsheet-reader";

export type SiglaRule = {
  /** Sigla normalizada (ex.: "SD", "UTI-D", "P12"). */
  code: string;
  /** Rótulo amigável opcional (ex.: "Diurno 12h"). */
  label: string;
  /** HH:MM (vazio quando `ignore: true`). */
  hora_inicio: string;
  /** HH:MM (vazio quando `ignore: true`). */
  hora_fim: string;
  /** Verdadeiro para folgas, férias, atestados e códigos que devem ser ignorados. */
  ignore?: boolean;
  /** Local sugerido para esta sigla (opcional). */
  place_id?: string | null;
  /** Valor sugerido para esta sigla (opcional). */
  valor_previsto?: number | null;
};

export type SiglaMemory = Record<string, SiglaRule>;

export type TemplateHint = {
  id: string;
  nome: string;
  place_id: string;
  hora_inicio: string;
  hora_fim: string;
  valor_previsto: number | null;
};

export type ResolvedShiftSpec = {
  hora_inicio: string;
  hora_fim: string;
  sourceCode: string;
  label: string;
  place_id?: string | null;
  valor_previsto?: number | null;
  template_id?: string | null;
};

export type CellResolution =
  | { kind: "empty" }
  | { kind: "ignored"; code: string }
  | { kind: "shifts"; shifts: ResolvedShiftSpec[] }
  | { kind: "unknown"; code: string };

const TIME_HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Normaliza uma sigla para chave estável de comparação e armazenamento. */
export function normalizeSiglaKey(raw: string): string {
  return stripAccents(raw)
    .toUpperCase()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidHHMM(value: string): boolean {
  return TIME_HHMM.test(value);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatHourMin(hour: number, minute: number): string | null {
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour === 24 && minute === 0) return "00:00";
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${pad2(hour)}:${pad2(minute)}`;
}

/**
 * Interpreta horários explícitos em uma célula:
 * "07:00-19:00", "7h às 19h", "19-07", "07h30 a 13h30", "19:00 / 07:00".
 */
export function parseExplicitTimeRange(raw: string): { hora_inicio: string; hora_fim: string } | null {
  const clean = stripAccents(raw).toLowerCase().trim();
  if (!clean) return null;

  // Evita confundir datas como "01/12" ou "12-2026" com intervalo de horário:
  // exige ":" ou "h" ou separador "as"/"a"/"ate" OU dois números de hora com "-".
  const fullMatch =
    /^(?:[a-z]{1,4}\s+)?(\d{1,2})(?::(\d{2})|h(\d{2})?)?\s*(?:-|–|—|as|a|ate|\/)\s*(\d{1,2})(?::(\d{2})|h(\d{2})?)?$/.exec(
      clean,
    );
  if (!fullMatch) return null;

  const hasExplicitTimeMarker = /[:h]|as|ate/.test(clean);
  const usesSlash = clean.includes("/");
  const h1 = Number(fullMatch[1]);
  const m1 = Number(fullMatch[2] ?? fullMatch[3] ?? 0);
  const h2 = Number(fullMatch[4]);
  const m2 = Number(fullMatch[5] ?? fullMatch[6] ?? 0);

  // "01/12" sem marcador de hora é data, não horário!
  if (usesSlash && !hasExplicitTimeMarker) return null;
  // "1-2" sem marcador de hora também pode ser faixa numérica, não turno: exige ao menos 4h de duração ou marcador.
  if (!hasExplicitTimeMarker) {
    const startMin = h1 * 60 + m1;
    let endMin = h2 * 60 + m2;
    if (endMin <= startMin) endMin += 24 * 60;
    const durationHours = (endMin - startMin) / 60;
    if (durationHours < 4 || durationHours > 24) return null;
  }

  const start = formatHourMin(h1, m1);
  const end = formatHourMin(h2, m2);
  if (!start || !end) return null;
  return { hora_inicio: start, hora_fim: end };
}

/** Normaliza uma hora isolada de coluna ("7", "07:00", "7h", "19h30", 0.291666). */
export function parseSingleTime(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Fração de dia do Excel (ex.: 0.2916667 = 07:00)
    if (raw >= 0 && raw < 1) {
      const totalMinutes = Math.round(raw * 24 * 60) % (24 * 60);
      return formatHourMin(Math.floor(totalMinutes / 60), totalMinutes % 60);
    }
    if (Number.isInteger(raw) && raw >= 0 && raw <= 23) {
      return formatHourMin(raw, 0);
    }
    return null;
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatHourMin(raw.getUTCHours(), raw.getUTCMinutes());
  }
  if (typeof raw !== "string") return null;
  const clean = stripAccents(raw).toLowerCase().trim();
  if (!clean) return null;
  const m = /^(\d{1,2})(?::(\d{2})(?::\d{2})?|h(\d{2})?)$/.exec(clean);
  if (!m) return null;
  return formatHourMin(Number(m[1]), Number(m[2] ?? m[3] ?? 0));
}

function makeDefault(
  codes: readonly string[],
  label: string,
  hora_inicio: string,
  hora_fim: string,
  ignore = false,
): [string, SiglaRule][] {
  return codes.map((code) => [
    normalizeSiglaKey(code),
    { code: normalizeSiglaKey(code), label, hora_inicio, hora_fim, ignore },
  ]);
}

/** Siglas padrão comuns em escalas hospitalares e de clínicas no Brasil. */
export const DEFAULT_SHIFT_SIGLAS: Readonly<Record<string, SiglaRule>> = Object.fromEntries([
  ...makeDefault(
    ["SD", "D", "DIU", "DIURNO", "PD", "P12D", "12D", "12HD", "12H D", "DIA", "MT", "M/T", "PLANTAO DIURNO", "PLANTAO DIA"],
    "Diurno 12h",
    "07:00",
    "19:00",
  ),
  ...makeDefault(
    ["SN", "N", "NOT", "NOTURNO", "PN", "P12N", "12N", "12HN", "12H N", "NOITE", "PLANTAO NOTURNO", "PLANTAO NOITE"],
    "Noturno 12h",
    "19:00",
    "07:00",
  ),
  ...makeDefault(
    ["SDN", "DN", "24H", "24HS", "24", "P24", "PLANTAO 24H", "PLANTAO 24", "D+N", "SD+SN"],
    "Plantão 24h",
    "07:00",
    "07:00",
  ),
  ...makeDefault(
    ["M", "MANHA", "MAT", "MATUTINO", "P6M", "6M", "6HM", "6H M"],
    "Manhã 6h",
    "07:00",
    "13:00",
  ),
  ...makeDefault(
    ["T", "TARDE", "V", "VESP", "VESPERTINO", "P6T", "6T", "6HT", "6H T"],
    "Tarde 6h",
    "13:00",
    "19:00",
  ),
  ...makeDefault(
    ["C", "COM", "COMERCIAL", "DIARISTA", "8H"],
    "Comercial",
    "08:00",
    "17:00",
  ),
  ...makeDefault(
    ["P6", "6H"],
    "Plantão 6h",
    "07:00",
    "13:00",
  ),
  ...makeDefault(
    ["P12", "12H", "P"],
    "Plantão 12h",
    "07:00",
    "19:00",
  ),
  // Folgas e ausências (ignoradas automaticamente)
  ...makeDefault(
    [
      "F",
      "FOLGA",
      "DSR",
      "OFF",
      "FER",
      "FERIAS",
      "AT",
      "ATESTADO",
      "LIC",
      "LICENCA",
      "LM",
      "LP",
      "COMP",
      "BH",
      "BANCO",
      "BANCO DE HORAS",
      "FALTA",
      "ABONO",
      "TREINAMENTO",
      "AFAST",
      "AFASTADO",
      "X",
      "-",
      "--",
      "—",
      "0",
      "N/A",
      "NA",
      "S/P",
      "SP",
      "SEM PLANTAO",
    ],
    "Folga / ausência",
    "",
    "",
    true,
  ),
]);

/** Verifica se uma célula parece um código de sigla (e não um total numérico ou frase). */
export function looksLikeSiglaCode(raw: string): boolean {
  const key = normalizeSiglaKey(raw);
  if (!key) return false;
  if (key.length > 18) return false;
  // Números puros altos (ex.: carga horária total 144, 180, ou valor R$) não são siglas.
  if (/^\d+(?:[.,]\d+)?\s*(?:HS?|HRS?)?$/.test(key)) {
    return key === "24" || key === "24H" || key === "24HS" || key === "12H" || key === "6H" || key === "8H";
  }
  if (/^R\$\s*\d/.test(key)) return false;
  if (/^(TOTAL|SOMA|HORAS|CH|CARGA|OBS|OBSERVACAO|PLANTAO|PLANTAOS|PLANTOES|DIA|DATA|SEMANA)$/.test(key)) {
    return false;
  }
  return /[A-Z0-9]/.test(key);
}

function resolveSingleToken(
  token: string,
  memory: Readonly<SiglaMemory>,
  templates: readonly TemplateHint[],
): CellResolution {
  const key = normalizeSiglaKey(token);
  if (!key) return { kind: "empty" };

  // 1. Memória salva do usuário tem prioridade absoluta (permite sobrescrever SD/SN etc.)
  const saved = memory[key];
  if (saved) {
    if (saved.ignore) return { kind: "ignored", code: key };
    if (isValidHHMM(saved.hora_inicio) && isValidHHMM(saved.hora_fim)) {
      return {
        kind: "shifts",
        shifts: [
          {
            hora_inicio: saved.hora_inicio,
            hora_fim: saved.hora_fim,
            sourceCode: key,
            label: saved.label || key,
            place_id: saved.place_id ?? null,
            valor_previsto: saved.valor_previsto ?? null,
          },
        ],
      };
    }
  }

  // 2. Turnos salvos da conta (ex.: usuário cadastrou turno "UTI-D")
  const matchedTemplate = templates.find((item) => normalizeSiglaKey(item.nome) === key);
  if (matchedTemplate) {
    return {
      kind: "shifts",
      shifts: [
        {
          hora_inicio: matchedTemplate.hora_inicio.slice(0, 5),
          hora_fim: matchedTemplate.hora_fim.slice(0, 5),
          sourceCode: key,
          label: matchedTemplate.nome,
          place_id: matchedTemplate.place_id,
          valor_previsto: matchedTemplate.valor_previsto,
          template_id: matchedTemplate.id,
        },
      ],
    };
  }

  // 3. Horário explícito ("07:00-19:00", "7h às 19h", "19-07")
  const explicit = parseExplicitTimeRange(token);
  if (explicit) {
    return {
      kind: "shifts",
      shifts: [
        {
          hora_inicio: explicit.hora_inicio,
          hora_fim: explicit.hora_fim,
          sourceCode: key,
          label: `${explicit.hora_inicio}–${explicit.hora_fim}`,
        },
      ],
    };
  }

  // 4. Dicionário padrão brasileiro
  const builtin = DEFAULT_SHIFT_SIGLAS[key];
  if (builtin) {
    if (builtin.ignore) return { kind: "ignored", code: key };
    return {
      kind: "shifts",
      shifts: [
        {
          hora_inicio: builtin.hora_inicio,
          hora_fim: builtin.hora_fim,
          sourceCode: key,
          label: builtin.label,
        },
      ],
    };
  }

  if (!looksLikeSiglaCode(token)) return { kind: "empty" };
  return { kind: "unknown", code: key };
}

/**
 * Resolve o conteúdo de uma célula de escala (pode conter uma sigla,
 * um horário explícito ou dois turnos combinados como "M + N" ou "SD / SN").
 */
export function resolveCellToShifts(
  rawCell: string,
  memory: Readonly<SiglaMemory> = {},
  templates: readonly TemplateHint[] = [],
): CellResolution {
  const trimmed = rawCell.trim();
  if (!trimmed) return { kind: "empty" };

  // Tenta primeiro a célula inteira (cobre "SD+SN", "M/T", "07:00-19:00", "PLANTAO DIURNO" e regras salvas)
  const whole = resolveSingleToken(trimmed, memory, templates);
  if (whole.kind !== "unknown") return whole;

  // Tenta dividir múltiplos turnos separados por "+", "/", ";" ou "," (ex.: "M / N", "SD + SN")
  const parts = trimmed
    .split(/\s*(?:\+|\/|;|,|\be\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length > 1 && parts.length <= 3) {
    const resolved: ResolvedShiftSpec[] = [];
    let allKnown = true;
    for (const part of parts) {
      const res = resolveSingleToken(part, memory, templates);
      if (res.kind === "shifts") {
        resolved.push(...res.shifts);
      } else if (res.kind === "ignored" || res.kind === "empty") {
        continue;
      } else {
        allKnown = false;
        break;
      }
    }
    if (allKnown && resolved.length > 0) {
      return { kind: "shifts", shifts: resolved };
    }
  }

  return whole;
}

/** Serializa e lê a memória de siglas com validação estrita contra dados corrompidos. */
export function parseSiglaMemory(raw: string | null): SiglaMemory {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: SiglaMemory = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const item = value as Record<string, unknown>;
      const code = normalizeSiglaKey(typeof item.code === "string" ? item.code : key);
      if (!code) continue;
      const ignore = item.ignore === true;
      const hora_inicio = typeof item.hora_inicio === "string" ? item.hora_inicio.trim() : "";
      const hora_fim = typeof item.hora_fim === "string" ? item.hora_fim.trim() : "";
      if (!ignore && (!isValidHHMM(hora_inicio) || !isValidHHMM(hora_fim))) continue;
      const label = typeof item.label === "string" ? item.label.trim().slice(0, 40) : code;
      const place_id = typeof item.place_id === "string" && item.place_id.trim() ? item.place_id.trim() : null;
      const valor_previsto =
        typeof item.valor_previsto === "number" && Number.isFinite(item.valor_previsto) && item.valor_previsto >= 0
          ? item.valor_previsto
          : null;
      out[code] = {
        code,
        label: label || code,
        hora_inicio: ignore ? "" : hora_inicio,
        hora_fim: ignore ? "" : hora_fim,
        ignore,
        place_id,
        valor_previsto,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeSiglaMemory(memory: Readonly<SiglaMemory>): string {
  return JSON.stringify(memory);
}

export function upsertSiglaRule(memory: Readonly<SiglaMemory>, rule: SiglaRule): SiglaMemory {
  const code = normalizeSiglaKey(rule.code);
  if (!code) return { ...memory };
  const ignore = rule.ignore === true;
  if (!ignore && (!isValidHHMM(rule.hora_inicio) || !isValidHHMM(rule.hora_fim))) {
    return { ...memory };
  }
  return {
    ...memory,
    [code]: {
      code,
      label: (rule.label || code).trim().slice(0, 40),
      hora_inicio: ignore ? "" : rule.hora_inicio,
      hora_fim: ignore ? "" : rule.hora_fim,
      ignore,
      place_id: rule.place_id ?? null,
      valor_previsto:
        typeof rule.valor_previsto === "number" && Number.isFinite(rule.valor_previsto) && rule.valor_previsto >= 0
          ? rule.valor_previsto
          : null,
    },
  };
}

export function removeSiglaRule(memory: Readonly<SiglaMemory>, code: string): SiglaMemory {
  const key = normalizeSiglaKey(code);
  const next = { ...memory };
  delete next[key];
  return next;
}


export const MAX_IMPORT_SHIFTS = 62;

export type DetectedLayout = "list" | "grid_rows" | "grid_columns" | "empty";

export type UnknownSiglaSummary = {
  code: string;
  count: number;
  sampleDates: string[];
};

export type ImportedShiftCandidate = {
  /** ID estável na sessão (usado para seleção, edição e chave de idempotência). */
  id: string;
  /** Data AAAA-MM-DD. */
  data: string;
  /** HH:MM. */
  hora_inicio: string;
  /** HH:MM. */
  hora_fim: string;
  /** Nome do local/setor lido na planilha (quando existir). */
  placeName: string | null;
  /** Local pré-vinculado via sigla, turno salvo ou nome igual ao cadastrado. */
  placeId: string | null;
  /** Valor previsto lido na planilha ou na regra da sigla (quando existir). */
  valor_previsto: number | null;
  /** Sigla/horário original da célula para transparência na conferência. */
  sourceCode: string;
  /** Turno salvo correspondente, se casou. */
  templateId: string | null;
  /** Número da linha na planilha (base 1) para conferência. */
  sourceRow: number;
  /** Observação amigável (ex.: coluna de origem). */
  note: string | null;
};

export type AnnotatedImportCandidate<T extends ConflictExisting = ConflictExisting> =
  ImportedShiftCandidate & {
    /** Verdadeiro quando já existe um plantão ativo na mesma data e horário exatos. */
    isDuplicate: boolean;
    /** Conflitos de sobreposição com plantões ativos já cadastrados na Agenda. */
    conflicts: ShiftConflict<T>[];
  };

export type ParseScheduleOptions = {
  sheetName?: string;
  /** Ano usado quando a planilha só tem dias 1..31 sem ano explícito. */
  fallbackYear: number;
  /** Mês (0..11) usado quando a planilha só tem dias 1..31 sem mês explícito. */
  fallbackMonthIndex: number;
  /** Se o usuário escolheu manualmente outro Mês/Ano no topo da conferência. */
  overrideYear?: number | null;
  overrideMonthIndex?: number | null;
  /** Filtro pelo nome do profissional (em grades ou listas com várias pessoas). */
  professionalFilter?: string | null;
  /** Memória de siglas personalizada do usuário. */
  siglaMemory?: Readonly<SiglaMemory>;
  /** Turnos salvos da conta (usados como dica automática). */
  templates?: readonly TemplateHint[];
};

export type ParsedScheduleResult = {
  layout: DetectedLayout;
  detectedYear: number;
  detectedMonthIndex: number;
  monthSource: "override" | "sheet" | "fallback";
  professionals: string[];
  selectedProfessional: string | null;
  shifts: ImportedShiftCandidate[];
  unknownSiglas: UnknownSiglaSummary[];
  ignoredCount: number;
  warnings: string[];
};

const MONTH_PATTERNS: readonly [RegExp, number][] = [
  [/\bjaneiro\b|\bjan\b/i, 0],
  [/\bfevereiro\b|\bfev\b/i, 1],
  [/\bmarco\b|\bmar\b/i, 2],
  [/\babril\b|\babr\b/i, 3],
  [/\bmaio\b|\bmai\b/i, 4],
  [/\bjunho\b|\bjun\b/i, 5],
  [/\bjulho\b|\bjul\b/i, 6],
  [/\bagosto\b|\bago\b/i, 7],
  [/\bsetembro\b|\bset\b/i, 8],
  [/\boutubro\b|\bout\b/i, 9],
  [/\bnovembro\b|\bnov\b/i, 10],
  [/\bdezembro\b|\bdez\b/i, 11],
];


function cellText(cell: RawCellValue | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return "";
    return `${cell.getUTCFullYear()}-${pad2(cell.getUTCMonth() + 1)}-${pad2(cell.getUTCDate())}`;
  }
  return String(cell).trim();
}

function normWord(value: string): string {
  return stripAccents(value).toLowerCase().replace(/\s+/g, " ").trim();
}

function isValidYmd(year: number, monthIndex: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, monthIndex, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === monthIndex && dt.getUTCDate() === day;
}

function toIsoDate(year: number, monthIndex: number, day: number): string | null {
  if (!isValidYmd(year, monthIndex, day)) return null;
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

/** Interpreta uma data completa ou parcial (DD/MM/AAAA, AAAA-MM-DD, Date, DD/MM). */
export function parseDateCell(
  cell: RawCellValue | undefined,
  defaultYear: number,
): string | null {
  if (cell === null || cell === undefined) return null;
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    return toIsoDate(cell.getUTCFullYear(), cell.getUTCMonth(), cell.getUTCDate());
  }
  const text = String(cell).trim();
  if (!text) return null;

  // ISO: 2026-12-05 (opcionalmente com hora)
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(text);
  if (isoMatch) {
    return toIsoDate(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }

  // Brasileiro: 05/12/2026 ou 05-12-2026 ou 05/12/26 (pode ter dia da semana junto: "Seg 05/12/2026")
  const brFull = /(?:^|\s)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:\s|$)/.exec(text);
  if (brFull) {
    const rawYear = Number(brFull[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    return toIsoDate(year, Number(brFull[2]) - 1, Number(brFull[1]));
  }

  // Dia/Mês sem ano: "05/12" ou "Seg 05/12"
  const brShort = /(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\s|$)/.exec(text);
  if (brShort) {
    return toIsoDate(defaultYear, Number(brShort[2]) - 1, Number(brShort[1]));
  }

  return null;
}

/** Interpreta um valor monetário brasileiro ou americano ("R$ 1.200,50", "1200", 1500). */
export function parseCurrencyCell(cell: RawCellValue | undefined): number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === "number") {
    return Number.isFinite(cell) && cell >= 0 ? Math.round(cell * 100) / 100 : null;
  }
  const raw = String(cell).replace(/R\$/gi, "").replace(/\s+/g, "").trim();
  if (!raw || !/\d/.test(raw)) return null;
  let normalized = raw;
  if (normalized.includes(",") && normalized.includes(".")) {
    // 1.200,50 -> 1200.50 | 1,200.50 -> 1200.50
    normalized =
      normalized.lastIndexOf(",") > normalized.lastIndexOf(".")
        ? normalized.replace(/\./g, "").replace(",", ".")
        : normalized.replace(/,/g, "");
  } else if (normalized.includes(",")) {
    normalized = normalized.replace(",", ".");
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > 1_000_000) return null;
  return Math.round(num * 100) / 100;
}

/** Procura mês e ano no título das primeiras linhas ou no nome da aba. */
export function detectMonthYearFromText(
  rows: readonly (readonly RawCellValue[])[],
  sheetName?: string,
): { year: number | null; monthIndex: number | null } {
  const texts: string[] = [];
  if (sheetName) texts.push(sheetName);
  for (let r = 0; r < Math.min(rows.length, 8); r++) {
    for (const cell of rows[r]) {
      if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
        return { year: cell.getUTCFullYear(), monthIndex: cell.getUTCMonth() };
      }
      const txt = cellText(cell);
      if (txt) texts.push(txt);
    }
  }

  let foundYear: number | null = null;
  let foundMonth: number | null = null;

  for (const raw of texts) {
    const clean = stripAccents(raw);
    if (foundYear === null) {
      const y4 = /\b(20\d{2})\b/.exec(clean);
      if (y4) foundYear = Number(y4[1]);
    }
    if (foundMonth === null) {
      for (const [pattern, idx] of MONTH_PATTERNS) {
        if (pattern.test(clean)) {
          foundMonth = idx;
          break;
        }
      }
    }
    if (foundMonth === null || foundYear === null) {
      const mmYyyy = /\b(0?[1-9]|1[0-2])[\/\-](20\d{2})\b/.exec(clean);
      if (mmYyyy) {
        if (foundMonth === null) foundMonth = Number(mmYyyy[1]) - 1;
        if (foundYear === null) foundYear = Number(mmYyyy[2]);
      }
    }
    if (foundYear !== null && foundMonth !== null) break;
  }

  return { year: foundYear, monthIndex: foundMonth };
}

/** Extrai o número do dia (1..31) ou data completa de uma célula de cabeçalho de grade. */
function parseGridHeaderDay(
  cell: RawCellValue | undefined,
  year: number,
  monthIndex: number,
): string | null {
  if (cell === null || cell === undefined) return null;
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    return toIsoDate(cell.getUTCFullYear(), cell.getUTCMonth(), cell.getUTCDate());
  }
  if (typeof cell === "number" && Number.isInteger(cell) && cell >= 1 && cell <= 31) {
    return toIsoDate(year, monthIndex, cell);
  }
  const text = String(cell).trim();
  if (!text) return null;

  // Data completa DD/MM/AAAA ou DD/MM
  const asDate = parseDateCell(text, year);
  if (asDate) return asDate;

  // Número puro "1".."31" ou "01" ou "Seg 01" / "01 Seg" / "Dia 1"
  const dayOnly = /^(?:dia\s+)?(?:(?:dom|seg|ter|qua|qui|sex|sab)[a-z]*\.?\s*)?(\d{1,2})(?:\s*(?:dom|seg|ter|qua|qui|sex|sab)[a-z]*\.?)?$/i.exec(
    stripAccents(text),
  );
  if (dayOnly) {
    const day = Number(dayOnly[1]);
    if (day >= 1 && day <= 31) return toIsoDate(year, monthIndex, day);
  }
  return null;
}

function isSummaryOrNoiseName(name: string): boolean {
  const n = normWord(name);
  if (!n || n.length < 2) return true;
  if (/^\d+$/.test(n)) return true;
  return /^(total|totais|soma|media|legenda|observacoes|observacao|obs|escala|plantao|plantoes|profissional|medico|medicos|enfermeiro|enfermeiros|tecnico|tecnicos|nome|setor|turno|data|dia|semana|assinatura|coordenacao|responsavel|crm|coren|cargo|funcao|matricula|carga horaria)$/.test(
    n,
  );
}

/** Sugere automaticamente o profissional da escala que melhor bate com o apelido/nome do usuário. */
export function suggestProfessional(
  professionals: readonly string[],
  userHint: string | null | undefined,
): string | null {
  if (professionals.length === 0) return null;
  if (professionals.length === 1) return professionals[0];
  if (!userHint) return null;

  const cleanHint = normWord(userHint).replace(/^(dr\.?|dra\.?|enf\.?|tec\.?)\s+/, "");
  if (!cleanHint || cleanHint.length < 2) return null;
  const hintTokens = cleanHint.split(" ").filter((t) => t.length >= 2);

  // 1. Match exato (ignorando Dr./Dra. e acentos)
  for (const name of professionals) {
    const cleanName = normWord(name).replace(/^(dr\.?|dra\.?|enf\.?|tec\.?)\s+/, "");
    if (cleanName === cleanHint) return name;
  }

  // 2. Todos os tokens do apelido presentes no nome da escala
  if (hintTokens.length > 0) {
    for (const name of professionals) {
      const cleanName = normWord(name);
      if (hintTokens.every((token) => cleanName.includes(token))) return name;
    }
  }

  // 3. Primeiro nome bate exatamente com uma palavra do nome na escala
  const first = hintTokens[0];
  if (first && first.length >= 3) {
    for (const name of professionals) {
      const words = normWord(name).split(/[^a-z0-9]+/);
      if (words.includes(first)) return name;
    }
  }

  return null;
}

function matchProfessional(cellPerson: string, filter: string): boolean {
  const a = normWord(cellPerson).replace(/^(dr\.?|dra\.?|enf\.?|tec\.?)\s+/, "");
  const b = normWord(filter).replace(/^(dr\.?|dra\.?|enf\.?|tec\.?)\s+/, "");
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const bTokens = b.split(/\s+/).filter((t) => t.length >= 2);
  return bTokens.length > 0 && bTokens.every((t) => a.includes(t));
}

function recordUnknown(
  map: Map<string, { count: number; sampleDates: string[] }>,
  code: string,
  isoDate: string,
) {
  const entry = map.get(code) ?? { count: 0, sampleDates: [] };
  entry.count++;
  if (entry.sampleDates.length < 3 && !entry.sampleDates.includes(isoDate)) {
    entry.sampleDates.push(isoDate);
  }
  map.set(code, entry);
}

// ---------- DETECÇÃO E PARSE DE LISTA (1 PLANTÃO POR LINHA) ----------

type ListColumns = {
  headerRow: number;
  dataCol: number;
  inicioCol: number;
  fimCol: number;
  horarioCol: number;
  turnoCol: number;
  localCol: number;
  valorCol: number;
  profissionalCol: number;
};

function detectListLayout(rows: readonly (readonly RawCellValue[])[]): ListColumns | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const row = rows[r];
    let dataCol = -1;
    let inicioCol = -1;
    let fimCol = -1;
    let horarioCol = -1;
    let turnoCol = -1;
    let localCol = -1;
    let valorCol = -1;
    let profissionalCol = -1;

    for (let c = 0; c < row.length; c++) {
      const h = normWord(cellText(row[c]));
      if (!h) continue;
      if (dataCol === -1 && /^(data|dt|dia|data plantao|data do plantao|date)$/.test(h)) {
        dataCol = c;
      } else if (inicioCol === -1 && /^(inicio|hora inicio|hora de inicio|entrada|de|hora_inicio|start)$/.test(h)) {
        inicioCol = c;
      } else if (fimCol === -1 && /^(fim|termino|hora fim|hora de fim|saida|ate|hora_fim|end)$/.test(h)) {
        fimCol = c;
      } else if (horarioCol === -1 && /^(horario|horarios|hora|periodo)$/.test(h)) {
        horarioCol = c;
      } else if (turnoCol === -1 && /^(turno|sigla|plantao|escala|tipo|regime|codigo)$/.test(h)) {
        turnoCol = c;
      } else if (localCol === -1 && /^(local|hospital|unidade|clinica|clinica\/hospital|setor|posto|estabelecimento)$/.test(h)) {
        localCol = c;
      } else if (valorCol === -1 && /^(valor|valor previsto|valor_previsto|remuneracao|pagamento|r\$|preco|honorario)$/.test(h)) {
        valorCol = c;
      } else if (
        profissionalCol === -1 &&
        /^(profissional|medico|medica|plantonista|nome|colaborador|funcionario|enfermeiro|enfermeira)$/.test(h)
      ) {
        profissionalCol = c;
      }
    }

    const hasTimeSource = (inicioCol !== -1 && fimCol !== -1) || horarioCol !== -1 || turnoCol !== -1;
    if (dataCol !== -1 && hasTimeSource) {
      return {
        headerRow: r,
        dataCol,
        inicioCol,
        fimCol,
        horarioCol,
        turnoCol,
        localCol,
        valorCol,
        profissionalCol,
      };
    }
  }
  return null;
}

// ---------- DETECÇÃO DE GRADE MENSAL (PESSOAS NAS LINHAS, DIAS NAS COLUNAS) ----------

type GridRowsLayout = {
  headerRow: number;
  nameCol: number;
  dayCols: { col: number; isoDate: string }[];
};

function detectGridRowsLayout(
  rows: readonly (readonly RawCellValue[])[],
  year: number,
  monthIndex: number,
): GridRowsLayout | null {
  let best: GridRowsLayout | null = null;

  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const row = rows[r];
    const dayCols: { col: number; isoDate: string }[] = [];
    const seenDates = new Set<string>();

    for (let c = 0; c < row.length; c++) {
      const iso = parseGridHeaderDay(row[c], year, monthIndex);
      if (iso && !seenDates.has(iso)) {
        seenDates.add(iso);
        dayCols.push({ col: c, isoDate: iso });
      }
    }

    // Uma grade mensal tem pelo menos 5 colunas de dias no cabeçalho.
    if (dayCols.length >= 5) {
      const firstDayCol = dayCols[0].col;
      // Escolhe a coluna de nome à esquerda do primeiro dia (preferindo a coluna com texto mais preenchido abaixo).
      let nameCol = 0;
      if (firstDayCol > 1) {
        let bestCount = -1;
        for (let c = 0; c < firstDayCol; c++) {
          let nonEmpty = 0;
          for (let rr = r + 1; rr < Math.min(rows.length, r + 25); rr++) {
            const txt = cellText(rows[rr]?.[c]);
            if (txt && !/^\d+$/.test(txt) && !isSummaryOrNoiseName(txt)) nonEmpty++;
          }
          if (nonEmpty > bestCount) {
            bestCount = nonEmpty;
            nameCol = c;
          }
        }
      }
      if (!best || dayCols.length > best.dayCols.length) {
        best = { headerRow: r, nameCol, dayCols };
      }
    }
  }

  return best;
}

// ---------- DETECÇÃO DE GRADE POR DATA (DATAS NAS LINHAS, SETORES/TURNOS NAS COLUNAS) ----------

type GridColumnsLayout = {
  headerRow: number;
  dateCol: number;
  shiftCols: { col: number; headerText: string; spec: { hora_inicio: string; hora_fim: string; label: string } }[];
};

function inferShiftFromColumnHeader(
  headerText: string,
  memory: Readonly<SiglaMemory>,
  templates: readonly TemplateHint[],
): { hora_inicio: string; hora_fim: string; label: string } | null {
  const direct = resolveCellToShifts(headerText, memory, templates);
  if (direct.kind === "shifts" && direct.shifts.length > 0) {
    return {
      hora_inicio: direct.shifts[0].hora_inicio,
      hora_fim: direct.shifts[0].hora_fim,
      label: headerText,
    };
  }
  // Procura horário dentro do cabeçalho: "UTI Diurno (07:00-19:00)" ou "Plantão Noturno 19h-07h"
  const rangeMatch = /(\d{1,2}(?::\d{2}|h\d{0,2})?\s*(?:-|–|—|as|a|ate)\s*\d{1,2}(?::\d{2}|h\d{0,2})?)/i.exec(
    stripAccents(headerText),
  );
  if (rangeMatch) {
    const parsed = parseExplicitTimeRange(rangeMatch[1]);
    if (parsed) return { ...parsed, label: headerText };
  }
  const n = normWord(headerText);
  if (/\b(diurno|dia|sd|manha\/tarde|12h d)\b/.test(n)) {
    return { hora_inicio: "07:00", hora_fim: "19:00", label: headerText };
  }
  if (/\b(noturno|noite|sn|12h n)\b/.test(n)) {
    return { hora_inicio: "19:00", hora_fim: "07:00", label: headerText };
  }
  if (/\b(24h|24hs|sdn)\b/.test(n)) {
    return { hora_inicio: "07:00", hora_fim: "07:00", label: headerText };
  }
  if (/\b(manha|matutino)\b/.test(n)) {
    return { hora_inicio: "07:00", hora_fim: "13:00", label: headerText };
  }
  if (/\b(tarde|vespertino)\b/.test(n)) {
    return { hora_inicio: "13:00", hora_fim: "19:00", label: headerText };
  }
  return null;
}

function detectGridColumnsLayout(
  rows: readonly (readonly RawCellValue[])[],
  year: number,
  memory: Readonly<SiglaMemory>,
  templates: readonly TemplateHint[],
): GridColumnsLayout | null {
  for (let r = 0; r < Math.min(rows.length, 12); r++) {
    const row = rows[r];
    let dateCol = -1;
    for (let c = 0; c < Math.min(row.length, 4); c++) {
      const h = normWord(cellText(row[c]));
      if (/^(data|dia|dt|data\/dia)$/.test(h)) {
        dateCol = c;
        break;
      }
    }
    if (dateCol === -1) continue;

    // Confirma que abaixo existem pelo menos 3 datas válidas
    let validDateRows = 0;
    for (let rr = r + 1; rr < Math.min(rows.length, r + 15); rr++) {
      if (parseDateCell(rows[rr]?.[dateCol], year)) validDateRows++;
    }
    if (validDateRows < 2) continue;

    const shiftCols: GridColumnsLayout["shiftCols"] = [];
    for (let c = 0; c < row.length; c++) {
      if (c === dateCol) continue;
      const headerText = cellText(row[c]);
      if (!headerText) continue;
      const spec = inferShiftFromColumnHeader(headerText, memory, templates);
      if (spec) shiftCols.push({ col: c, headerText, spec });
    }
    if (shiftCols.length > 0) {
      return { headerRow: r, dateCol, shiftCols };
    }
  }
  return null;
}

/**
 * Interpreta uma aba inteira da planilha em plantões candidatos prontos para conferência.
 */
export function parseScheduleSheet(
  rows: readonly (readonly RawCellValue[])[],
  options: ParseScheduleOptions,
): ParsedScheduleResult {
  const memory = options.siglaMemory ?? {};
  const templates = options.templates ?? [];

  const detected = detectMonthYearFromText(rows, options.sheetName);
  const hasOverride =
    typeof options.overrideYear === "number" &&
    typeof options.overrideMonthIndex === "number" &&
    options.overrideMonthIndex >= 0 &&
    options.overrideMonthIndex <= 11;

  const detectedYear = hasOverride
    ? options.overrideYear!
    : detected.year ?? options.fallbackYear;
  const detectedMonthIndex = hasOverride
    ? options.overrideMonthIndex!
    : detected.monthIndex ?? options.fallbackMonthIndex;
  const monthSource: ParsedScheduleResult["monthSource"] = hasOverride
    ? "override"
    : detected.monthIndex !== null || detected.year !== null
    ? "sheet"
    : "fallback";

  const unknownMap = new Map<string, { count: number; sampleDates: string[] }>();
  const warnings: string[] = [];
  let ignoredCount = 0;

  // 1. Tenta primeiro layout de LISTA (colunas Data + Início/Fim ou Turno/Horário)
  const listLayout = detectListLayout(rows);
  if (listLayout) {
    const professionalsSet = new Set<string>();
    if (listLayout.profissionalCol !== -1) {
      for (let r = listLayout.headerRow + 1; r < rows.length; r++) {
        const name = cellText(rows[r]?.[listLayout.profissionalCol]);
        if (name && !isSummaryOrNoiseName(name)) professionalsSet.add(name);
      }
    }
    const professionals = Array.from(professionalsSet);
    const activeFilter =
      options.professionalFilter && options.professionalFilter.trim()
        ? options.professionalFilter.trim()
        : null;

    const shifts: ImportedShiftCandidate[] = [];
    for (let r = listLayout.headerRow + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.every((c) => c === null || c === undefined || String(c).trim() === "")) continue;

      if (listLayout.profissionalCol !== -1 && activeFilter) {
        const rowPerson = cellText(row[listLayout.profissionalCol]);
        if (!rowPerson || !matchProfessional(rowPerson, activeFilter)) continue;
      }

      const isoDate = parseDateCell(row[listLayout.dataCol], detectedYear);
      if (!isoDate) continue;

      const placeName = listLayout.localCol !== -1 ? cellText(row[listLayout.localCol]) || null : null;
      const valor = listLayout.valorCol !== -1 ? parseCurrencyCell(row[listLayout.valorCol]) : null;

      // Caso A: colunas separadas de Início e Fim
      const startTime = listLayout.inicioCol !== -1 ? parseSingleTime(row[listLayout.inicioCol]) : null;
      const endTime = listLayout.fimCol !== -1 ? parseSingleTime(row[listLayout.fimCol]) : null;
      if (startTime && endTime) {
        const turnoLabel = listLayout.turnoCol !== -1 ? cellText(row[listLayout.turnoCol]) : "";
        shifts.push({
          id: `r${r + 1}-0-${isoDate}-${startTime}-${endTime}`,
          data: isoDate,
          hora_inicio: startTime,
          hora_fim: endTime,
          placeName,
          placeId: null,
          valor_previsto: valor,
          sourceCode: turnoLabel || `${startTime}–${endTime}`,
          templateId: null,
          sourceRow: r + 1,
          note: null,
        });
        continue;
      }

      // Caso B: coluna Horário ou Turno/Sigla
      const rawSpec =
        (listLayout.horarioCol !== -1 ? cellText(row[listLayout.horarioCol]) : "") ||
        (listLayout.turnoCol !== -1 ? cellText(row[listLayout.turnoCol]) : "");
      if (!rawSpec) continue;

      const resolution = resolveCellToShifts(rawSpec, memory, templates);
      if (resolution.kind === "ignored") {
        ignoredCount++;
      } else if (resolution.kind === "unknown") {
        recordUnknown(unknownMap, resolution.code, isoDate);
      } else if (resolution.kind === "shifts") {
        resolution.shifts.forEach((spec, idx) => {
          shifts.push({
            id: `r${r + 1}-${idx}-${isoDate}-${spec.hora_inicio}-${spec.hora_fim}`,
            data: isoDate,
            hora_inicio: spec.hora_inicio,
            hora_fim: spec.hora_fim,
            placeName,
            placeId: spec.place_id ?? null,
            valor_previsto: valor ?? spec.valor_previsto ?? null,
            sourceCode: spec.sourceCode,
            templateId: spec.template_id ?? null,
            sourceRow: r + 1,
            note: spec.label !== spec.sourceCode ? spec.label : null,
          });
        });
      }
    }

    shifts.sort((a, b) => a.data.localeCompare(b.data) || a.hora_inicio.localeCompare(b.hora_inicio));
    return {
      layout: "list",
      detectedYear,
      detectedMonthIndex,
      monthSource,
      professionals,
      selectedProfessional: activeFilter,
      shifts,
      unknownSiglas: Array.from(unknownMap.entries()).map(([code, info]) => ({ code, ...info })),
      ignoredCount,
      warnings,
    };
  }

  // 2. Tenta GRADE MENSAL CLÁSSICA (pessoas nas linhas, dias 1..31 nas colunas)
  const gridRows = detectGridRowsLayout(rows, detectedYear, detectedMonthIndex);
  if (gridRows) {
    const personRows: { rowIndex: number; name: string }[] = [];
    for (let r = gridRows.headerRow + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const name = cellText(row[gridRows.nameCol]);
      if (!name || isSummaryOrNoiseName(name)) continue;
      // Garante que a linha tem ao menos 1 célula preenchida nas colunas de dias
      const hasAnyDayCell = gridRows.dayCols.some(({ col }) => cellText(row[col]) !== "");
      if (!hasAnyDayCell) continue;
      personRows.push({ rowIndex: r, name });
    }

    const professionals = Array.from(new Set(personRows.map((p) => p.name)));
    const activeFilter =
      options.professionalFilter && options.professionalFilter.trim()
        ? options.professionalFilter.trim()
        : professionals.length === 1
        ? professionals[0]
        : null;

    const targetRows = activeFilter
      ? personRows.filter((p) => matchProfessional(p.name, activeFilter))
      : personRows.length === 1
      ? personRows
      : [];

    const shifts: ImportedShiftCandidate[] = [];
    for (const person of targetRows) {
      const row = rows[person.rowIndex];
      for (const { col, isoDate } of gridRows.dayCols) {
        const raw = cellText(row[col]);
        if (!raw) continue;
        const resolution = resolveCellToShifts(raw, memory, templates);
        if (resolution.kind === "ignored") {
          ignoredCount++;
        } else if (resolution.kind === "unknown") {
          recordUnknown(unknownMap, resolution.code, isoDate);
        } else if (resolution.kind === "shifts") {
          resolution.shifts.forEach((spec, idx) => {
            shifts.push({
              id: `g${person.rowIndex + 1}-c${col}-${idx}-${isoDate}-${spec.hora_inicio}-${spec.hora_fim}`,
              data: isoDate,
              hora_inicio: spec.hora_inicio,
              hora_fim: spec.hora_fim,
              placeName: null,
              placeId: spec.place_id ?? null,
              valor_previsto: spec.valor_previsto ?? null,
              sourceCode: spec.sourceCode,
              templateId: spec.template_id ?? null,
              sourceRow: person.rowIndex + 1,
              note: spec.label !== spec.sourceCode ? spec.label : null,
            });
          });
        }
      }
    }

    if (professionals.length > 1 && !activeFilter) {
      warnings.push("Selecione seu nome acima para filtrar só os seus plantões desta escala.");
    }

    shifts.sort((a, b) => a.data.localeCompare(b.data) || a.hora_inicio.localeCompare(b.hora_inicio));
    return {
      layout: "grid_rows",
      detectedYear,
      detectedMonthIndex,
      monthSource,
      professionals,
      selectedProfessional: activeFilter,
      shifts,
      unknownSiglas: Array.from(unknownMap.entries()).map(([code, info]) => ({ code, ...info })),
      ignoredCount,
      warnings,
    };
  }

  // 3. Tenta GRADE POR DATA (datas nas linhas, setores/turnos nas colunas, nomes nas células)
  const gridCols = detectGridColumnsLayout(rows, detectedYear, memory, templates);
  if (gridCols) {
    const namesSet = new Set<string>();
    const splitNames = (raw: string): string[] =>
      raw
        .split(/\s*(?:\/|,|;|\+|&|\be\b|\n)\s*/i)
        .map((n) => n.trim())
        .filter((n) => n.length >= 2 && !isSummaryOrNoiseName(n));

    for (let r = gridCols.headerRow + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !parseDateCell(row[gridCols.dateCol], detectedYear)) continue;
      for (const colMeta of gridCols.shiftCols) {
        const raw = cellText(row[colMeta.col]);
        if (!raw) continue;
        for (const person of splitNames(raw)) namesSet.add(person);
      }
    }

    const professionals = Array.from(namesSet).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const activeFilter =
      options.professionalFilter && options.professionalFilter.trim()
        ? options.professionalFilter.trim()
        : professionals.length === 1
        ? professionals[0]
        : null;

    const shifts: ImportedShiftCandidate[] = [];
    if (activeFilter) {
      for (let r = gridCols.headerRow + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row) continue;
        const isoDate = parseDateCell(row[gridCols.dateCol], detectedYear);
        if (!isoDate) continue;
        for (const colMeta of gridCols.shiftCols) {
          const raw = cellText(row[colMeta.col]);
          if (!raw) continue;
          const people = splitNames(raw);
          if (!people.some((person) => matchProfessional(person, activeFilter))) continue;
          shifts.push({
            id: `gc${r + 1}-c${colMeta.col}-${isoDate}-${colMeta.spec.hora_inicio}-${colMeta.spec.hora_fim}`,
            data: isoDate,
            hora_inicio: colMeta.spec.hora_inicio,
            hora_fim: colMeta.spec.hora_fim,
            placeName: null,
            placeId: null,
            valor_previsto: null,
            sourceCode: normalizeSiglaKey(colMeta.headerText).slice(0, 18),
            templateId: null,
            sourceRow: r + 1,
            note: colMeta.headerText,
          });
        }
      }
    } else if (professionals.length > 1) {
      warnings.push("Selecione seu nome acima para extrair só os dias em que você está escalado.");
    }

    shifts.sort((a, b) => a.data.localeCompare(b.data) || a.hora_inicio.localeCompare(b.hora_inicio));
    return {
      layout: "grid_columns",
      detectedYear,
      detectedMonthIndex,
      monthSource,
      professionals,
      selectedProfessional: activeFilter,
      shifts,
      unknownSiglas: [],
      ignoredCount: 0,
      warnings,
    };
  }

  return {
    layout: "empty",
    detectedYear,
    detectedMonthIndex,
    monthSource,
    professionals: [],
    selectedProfessional: null,
    shifts: [],
    unknownSiglas: [],
    ignoredCount: 0,
    warnings: [
      "Não encontramos colunas de data ou grade mensal nessa aba. Tente escolher outra aba ou confira se há cabeçalho com Data/Dias.",
    ],
  };
}

// ---------- ANOTAÇÃO DE LOCAIS, DUPLICADOS E CONFLITOS ----------

export type PlaceHint = {
  id: string;
  nome: string;
  valor_padrao: number | null;
};

function hhmm(value: string): string {
  return value.slice(0, 5);
}

/**
 * Cruza os candidatos com os locais e plantões já existentes na Agenda:
 * - pré-vincula local pelo nome (ignorando acentos/maiúsculas)
 * - marca duplicados exatos (`isDuplicate`)
 * - detecta sobreposição de horário (`conflicts`) usando `findShiftConflicts`
 */

function fallbackFindConflicts<T extends ConflictExisting>(
  candidateDates: readonly string[],
  horaInicio: string,
  horaFim: string,
  existing: readonly T[],
): ShiftConflict<T>[] {
  const toMin = (hhmm: string) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const toDay = (d: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
    return m ? Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000) : null;
  };
  const interval = (d: string, a: string, b: string) => {
    const day = toDay(d);
    const s = toMin(a);
    const e = toMin(b);
    if (day === null || s === null || e === null) return null;
    const start = day * 1440 + s;
    const end = day * 1440 + e + (e <= s ? 1440 : 0);
    return { start, end };
  };
  const out: ShiftConflict<T>[] = [];
  for (const data of candidateDates) {
    const cand = interval(data, horaInicio, horaFim);
    if (!cand) continue;
    for (const shift of existing) {
      if (shift.status === "cancelado") continue;
      const ex = interval(shift.data, shift.hora_inicio, shift.hora_fim);
      if (ex && cand.start < ex.end && ex.start < cand.end) out.push({ data, shift });
    }
  }
  return out;
}

export function annotateImportedShifts<T extends ConflictExisting>(
  candidates: readonly ImportedShiftCandidate[],
  existingShifts: readonly T[],
  places: readonly PlaceHint[],
  findConflicts: (
    candidateDates: readonly string[],
    horaInicio: string,
    horaFim: string,
    existing: readonly T[],
  ) => ShiftConflict<T>[] = fallbackFindConflicts,
): AnnotatedImportCandidate<T>[] {
  const activeExisting = existingShifts.filter((s) => s.status !== "cancelado");
  const placeByNormName = new Map(places.map((p) => [normWord(p.nome), p]));

  return candidates.map((candidate) => {
    let placeId = candidate.placeId;
    let valor = candidate.valor_previsto;

    if (!placeId && candidate.placeName) {
      const target = normWord(candidate.placeName);
      const exact = placeByNormName.get(target);
      const fuzzy =
        exact ??
        places.find((p) => {
          const pn = normWord(p.nome);
          return pn.length >= 3 && (pn.includes(target) || target.includes(pn));
        });
      if (fuzzy) {
        placeId = fuzzy.id;
        if (valor === null && fuzzy.valor_padrao !== null) valor = fuzzy.valor_padrao;
      }
    }

    const isDuplicate = activeExisting.some(
      (s) =>
        s.data === candidate.data &&
        hhmm(s.hora_inicio) === hhmm(candidate.hora_inicio) &&
        hhmm(s.hora_fim) === hhmm(candidate.hora_fim),
    );

    const conflicts = findConflicts(
      [candidate.data],
      candidate.hora_inicio,
      candidate.hora_fim,
      activeExisting,
    );

    return {
      ...candidate,
      placeId,
      valor_previsto: valor,
      isDuplicate,
      conflicts,
    };
  });
}

// ---------- SESSÃO DE SALVAMENTO EM LOTE SEQUENCIAL E IDEMPOTENTE ----------

export type ImportBatchItem = {
  id: string;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  place_id: string;
  valor_previsto: number | null;
  template_id?: string | null;
};

export type ImportBatchFailure = {
  item: ImportBatchItem;
  key: string;
  message: string;
};

export type ImportBatchResult<R> = {
  saved: { item: ImportBatchItem; key: string; result: R }[];
  failed: ImportBatchFailure[];
  complete: boolean;
};

/**
 * Executa a criação sequencial dos plantões importados com chave de idempotência
 * estável por item. Se a rede cair no meio, o reenvio tenta só os pendentes com
 * a mesma chave, impedindo duplicação no banco.
 */
export class ImportBatchSession<R> {
  private readonly newKey: () => string;
  private readonly keys = new Map<string, string>();
  private readonly done = new Set<string>();
  private planned: ImportBatchItem[] = [];
  private discarded = false;

  constructor(newKey: () => string) {
    this.newKey = newKey;
  }

  keyFor(itemId: string): string {
    if (this.discarded) throw new Error("sessao de importacao descartada");
    const existing = this.keys.get(itemId);
    if (existing) return existing;
    const key = this.newKey();
    this.keys.set(itemId, key);
    return key;
  }

  get pendingItems(): ImportBatchItem[] {
    return this.planned.filter((item) => !this.done.has(item.id));
  }

  get isActive(): boolean {
    return !this.discarded;
  }

  async run(
    save: (item: ImportBatchItem, key: string) => Promise<R>,
    items?: readonly ImportBatchItem[],
    onProgress?: (completed: number, total: number) => void,
  ): Promise<ImportBatchResult<R>> {
    if (this.discarded) throw new Error("sessao de importacao descartada");
    if (items) {
      if (items.length > MAX_IMPORT_SHIFTS) {
        throw new Error(`Importe no máximo ${MAX_IMPORT_SHIFTS} plantões por vez.`);
      }
      this.planned = [...items];
    }

    const total = this.planned.length;
    const saved: ImportBatchResult<R>["saved"] = [];
    const failed: ImportBatchFailure[] = [];

    for (const item of this.pendingItems) {
      const key = this.keyFor(item.id);
      try {
        const result = await save(item, key);
        this.done.add(item.id);
        saved.push({ item, key, result });
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : "Falha ao salvar plantão.";
        failed.push({ item, key, message });
      }
      onProgress?.(this.done.size, total);
    }

    return { saved, failed, complete: this.pendingItems.length === 0 };
  }

  discard(): void {
    this.discarded = true;
    this.keys.clear();
    this.done.clear();
    this.planned = [];
  }
}
