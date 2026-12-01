/**
 * Escala do mês para compartilhar (imagem e PDF). Módulo puro: nada aqui conhece
 * React, banco de dados ou imports com alias, para rodar direto no teste do Node.
 *
 * Privacidade: a saída não tem NENHUM dado financeiro. Os campos são copiados um
 * a um (nunca `...shift`), então valor, saldo e pagamento não passam daqui.
 */

export type ScheduleShiftInput = {
  id?: string;
  /** Data AAAA-MM-DD em que o plantão começa. */
  data: string;
  /** HH:MM ou HH:MM:SS. */
  hora_inicio: string;
  hora_fim: string;
  status: string;
  place_id: string;
  template_id?: string | null;
};

export type SchedulePlaceInput = { id: string; nome: string };
export type ScheduleTemplateInput = { id: string; nome: string; cor: string };

export type ScheduleStatus = "agendado" | "realizado";

export type ScheduleEntry = {
  id: string;
  data: string;
  /** "05/12 · Sáb" */
  dateLabel: string;
  startTime: string;
  endTime: string;
  /** "19:00 – 07:00 (+1d)" */
  timeLabel: string;
  crossesMidnight: boolean;
  durationMinutes: number;
  placeName: string;
  shiftName: string | null;
  /** Cor do turno em HEX, para o canvas e a folha impressa. */
  shiftColor: string | null;
  status: ScheduleStatus;
  statusLabel: "Agendado" | "Realizado";
};

export type MonthlyScheduleData = {
  year: number;
  /** 0 = janeiro. */
  monthIndex: number;
  /** "Dezembro/2026" */
  monthLabel: string;
  displayName: string | null;
  entries: ScheduleEntry[];
  totalMinutes: number;
  /** "96h" ou "96h30" */
  totalHoursLabel: string;
  /** "8 plantões · 96h no mês" */
  summaryLabel: string;
};

export const UNKNOWN_PLACE_NAME = "Local não informado";

const MONTH_NAMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Mesmas cores dos turnos na Agenda (`templateColors`), em HEX. */
const SHIFT_COLORS: Record<string, string> = {
  azul: "#2563eb",
  verde: "#059669",
  roxo: "#7c3aed",
  laranja: "#ea580c",
  rosa: "#db2777",
};
const DEFAULT_SHIFT_COLOR = "#64748b";

const MINUTES_PER_DAY = 24 * 60;

const pad = (value: number) => String(value).padStart(2, "0");

function minutesOfTime(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value ?? "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Nomes são texto livre: se alguém escreveu uma quantia no nome do local, do
 * turno ou no apelido ("Noturno" seguido do preço), a quantia sai da escala.
 */
function cleanLabel(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/(?:R\s*\$|\bBRL\b)\s*[\d.,]*(?:\s*(?:mil|k)\b)?/gi, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—·|:,/]+|[\s\-–—·|:,/]+$/g, "");
}

/** 720 → "12h"; 750 → "12h30". */
export function formatHours(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const minutes = safe % 60;
  return `${Math.floor(safe / 60)}h${minutes ? pad(minutes) : ""}`;
}

const countLabel = (count: number) => `${count} ${count === 1 ? "plantão" : "plantões"}`;

export function buildMonthlyScheduleData({
  year,
  monthIndex,
  shifts,
  places,
  templates = [],
  displayName,
}: {
  year: number;
  monthIndex: number;
  shifts: readonly ScheduleShiftInput[];
  places: readonly SchedulePlaceInput[];
  templates?: readonly ScheduleTemplateInput[];
  displayName?: string | null;
}): MonthlyScheduleData {
  const monthPrefix = `${year}-${pad(monthIndex + 1)}-`;
  const placeById = new Map(places.map((place) => [place.id, place]));
  const templateById = new Map(templates.map((template) => [template.id, template]));

  const entries = shifts
    .filter((shift) => shift.status !== "cancelado" && shift.data.startsWith(monthPrefix))
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) ||
        a.hora_inicio.localeCompare(b.hora_inicio) ||
        a.hora_fim.localeCompare(b.hora_fim),
    )
    .map((shift, index): ScheduleEntry => {
      const day = Number(shift.data.slice(8, 10));
      const weekday = WEEKDAYS[new Date(Date.UTC(year, monthIndex, day)).getUTCDay()];
      const from = minutesOfTime(shift.hora_inicio);
      const to = minutesOfTime(shift.hora_fim);
      const valid = from !== null && to !== null;
      // Fim menor ou igual ao início termina no dia seguinte (igual = 24h).
      const crossesMidnight = valid && to <= from;
      const durationMinutes = valid ? to - from + (crossesMidnight ? MINUTES_PER_DAY : 0) : 0;
      const startTime = shift.hora_inicio.slice(0, 5);
      const endTime = shift.hora_fim.slice(0, 5);
      const template = shift.template_id ? templateById.get(shift.template_id) : undefined;
      const status: ScheduleStatus = shift.status === "realizado" ? "realizado" : "agendado";

      return {
        id: shift.id ?? `${shift.data}-${index}`,
        data: shift.data,
        dateLabel: `${pad(day)}/${pad(monthIndex + 1)} · ${weekday}`,
        startTime,
        endTime,
        timeLabel: `${startTime} – ${endTime}${crossesMidnight ? " (+1d)" : ""}`,
        crossesMidnight,
        durationMinutes,
        placeName: cleanLabel(placeById.get(shift.place_id)?.nome) || UNKNOWN_PLACE_NAME,
        shiftName: cleanLabel(template?.nome) || null,
        shiftColor: template ? SHIFT_COLORS[template.cor] ?? DEFAULT_SHIFT_COLOR : null,
        status,
        statusLabel: status === "realizado" ? "Realizado" : "Agendado",
      };
    });

  const totalMinutes = entries.reduce((sum, entry) => sum + entry.durationMinutes, 0);
  const totalHoursLabel = formatHours(totalMinutes);

  return {
    year,
    monthIndex,
    monthLabel: `${MONTH_NAMES[monthIndex]}/${year}`,
    displayName: cleanLabel(displayName) || null,
    entries,
    totalMinutes,
    totalHoursLabel,
    summaryLabel: `${countLabel(entries.length)} · ${totalHoursLabel} no mês`,
  };
}

/** Texto curto que acompanha a imagem no compartilhamento. */
export function formatScheduleShareText(data: MonthlyScheduleData): string {
  return `Escala de ${data.monthLabel} — ${countLabel(data.entries.length)} (${data.totalHoursLabel})`;
}

export function scheduleFileName(year: number, monthIndex: number, ext: "png" | "pdf"): string {
  return `escala-meuplantao-${year}-${pad(monthIndex + 1)}.${ext}`;
}
