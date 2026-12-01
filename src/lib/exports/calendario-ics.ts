// Gerador puro de calendário iCalendar (RFC 5545, .ics) para o MeuPlantão.
// Sem React e sem imports `@/` para rodar direto em `node --experimental-strip-types --test`.
// Nenhum valor financeiro (R$) entra neste arquivo.

export type IcsShiftInput = {
  id: string;
  place_id: string;
  template_id?: string | null;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  status: string;
  updated_at?: string | null;
};

export type IcsPlaceInput = {
  id: string;
  nome: string;
};

export type IcsTemplateInput = {
  id: string;
  nome: string;
};

const TOKEN_RE = /^([0-9a-f]{64})(?:\.ics)?$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const UNKNOWN_PLACE = "Local não informado";
const CRLF = "\r\n";

/** Valida parâmetro `<64-hex>` ou `<64-hex>.ics` da URL do feed. */
export function parseCalendarFeedTokenParam(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const match = TOKEN_RE.exec(raw.trim());
  return match ? match[1].toLowerCase() : null;
}

export function calendarFeedUrl(origin: string, token: string): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `${cleanOrigin}/api/calendar/${token.toLowerCase()}.ics`;
}

export function calendarIcsFileName(todayIso?: string): string {
  if (todayIso && DATE_RE.test(todayIso)) {
    return `escala-meuplantao-${todayIso.slice(0, 7)}.ics`;
  }
  return "escala-meuplantao.ics";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseDateParts(iso: string): { year: number; month: number; day: number } | null {
  if (typeof iso !== "string") return null;
  const match = DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function parseTimeParts(value: string): { hour: number; minute: number; totalMinutes: number } | null {
  if (typeof value !== "string") return null;
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;
  if (hour > 23 || minute > 59 || second > 59) return null;
  return { hour, minute, totalMinutes: hour * 60 + minute };
}

function nextCalendarDay(parts: { year: number; month: number; day: number }) {
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1, 12, 0, 0));
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
}

function formatLocalDateTime(
  d: { year: number; month: number; day: number },
  t: { hour: number; minute: number },
): string {
  return `${d.year}${pad2(d.month)}${pad2(d.day)}T${pad2(t.hour)}${pad2(t.minute)}00`;
}

function formatUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/** Remove quantias explícitas (R$ / BRL) que possam ter sido digitadas em nomes livres. */
function cleanLabel(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/(?:R\s*\$|\bBRL\b)\s*[\d.,]*(?:\s*(?:mil|k)\b)?/gi, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—·|:,/]+|[\s\-–—·|:,/]+$/g, "");
}

/** Escape RFC 5545 para propriedades TEXT. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

/** Dobramento de linha RFC 5545 em no máximo 75 octetos UTF-8 por linha. */
export function foldIcsLine(line: string): string {
  const maxBytes = 75;
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxBytes) return line;

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = " " + ch;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.join(CRLF);
}

function resolveStamp(updatedAt: string | null | undefined, fallback: Date): string {
  if (updatedAt) {
    const parsed = new Date(updatedAt);
    if (!Number.isNaN(parsed.getTime())) return formatUtcStamp(parsed);
  }
  return formatUtcStamp(fallback);
}

export function buildIcsCalendar({
  shifts,
  places,
  templates = [],
  calendarName = "MeuPlantão",
  generatedAt = new Date(),
}: {
  shifts: readonly IcsShiftInput[];
  places: readonly IcsPlaceInput[];
  templates?: readonly IcsTemplateInput[];
  calendarName?: string;
  generatedAt?: Date;
}): string {
  const placeById = new Map(places.map((p) => [p.id, p]));
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const calName = cleanLabel(calendarName) || "MeuPlantão";

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MeuPlantao//Agenda de Plantoes//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    "X-WR-TIMEZONE:America/Bahia",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    "BEGIN:VTIMEZONE",
    "TZID:America/Bahia",
    "X-LIC-LOCATION:America/Bahia",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:-0300",
    "TZOFFSETTO:-0300",
    "TZNAME:-03",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];

  const activeShifts = shifts
    .filter((shift) => shift && shift.status !== "cancelado")
    .slice()
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) ||
        a.hora_inicio.localeCompare(b.hora_inicio) ||
        a.id.localeCompare(b.id),
    );

  for (const shift of activeShifts) {
    const startDate = parseDateParts(shift.data);
    const startTime = parseTimeParts(shift.hora_inicio);
    const endTime = parseTimeParts(shift.hora_fim);
    if (!startDate || !startTime || !endTime) continue;

    const crossesMidnight = endTime.totalMinutes <= startTime.totalMinutes;
    const endDate = crossesMidnight ? nextCalendarDay(startDate) : startDate;

    const placeName = cleanLabel(placeById.get(shift.place_id)?.nome) || UNKNOWN_PLACE;
    const templateName = shift.template_id
      ? cleanLabel(templateById.get(shift.template_id)?.nome) || null
      : null;
    const summary = templateName ? `${templateName} — ${placeName}` : `Plantão — ${placeName}`;
    const statusLabel = shift.status === "realizado" ? "Realizado" : "Agendado";
    const description = [
      `Local: ${placeName}`,
      ...(templateName ? [`Turno: ${templateName}`] : []),
      `Situação: ${statusLabel}`,
      "Sincronizado pelo MeuPlantão (sem valores financeiros).",
    ].join("\n");

    const safeUid = String(shift.id || `${shift.data}-${startTime.totalMinutes}`).replace(/[^a-zA-Z0-9._-]/g, "");

    lines.push(
      "BEGIN:VEVENT",
      `UID:shift-${safeUid}@meuplantao.pro`,
      `DTSTAMP:${resolveStamp(shift.updated_at, generatedAt)}`,
      `DTSTART;TZID=America/Bahia:${formatLocalDateTime(startDate, startTime)}`,
      `DTEND;TZID=America/Bahia:${formatLocalDateTime(endDate, endTime)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `LOCATION:${escapeIcsText(placeName)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
