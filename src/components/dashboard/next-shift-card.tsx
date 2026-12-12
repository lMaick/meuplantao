import Link from "next/link";
import { ArrowRight, Moon, Sun } from "lucide-react";
import type { Shift } from "@/lib/shifts";
import {
  formatHours,
  isShiftCrossMidnight,
  isShiftInProgress,
  relativeDayLabel,
  shiftDurationHours,
  shiftEndDateIso,
} from "@/lib/dashboard/next-shift";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const longDate = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short" });
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });

/**
 * Destaque do próximo plantão (ou do plantão em andamento) na tela Início:
 * visual limpo estilo cartão bancário com local, horário, dia, duração e valor.
 * Toque abre a ficha.
 */
export function NextShiftCard({
  shift,
  placeName,
  todayIso,
  nowHHMM,
}: {
  shift: Shift;
  placeName: string;
  todayIso: string;
  nowHHMM?: string;
}) {
  const hours = shiftDurationHours(shift.hora_inicio, shift.hora_fim);
  const isNight = shift.hora_inicio >= "18:00" || shift.hora_inicio < "06:00";
  const inProgress = nowHHMM ? isShiftInProgress(shift, todayIso, nowHHMM) : false;
  const crossesMidnight = isShiftCrossMidnight(shift.hora_inicio, shift.hora_fim);
  const when = relativeDayLabel(shift.data, todayIso);
  const rawDate = longDate.format(new Date(`${shift.data}T12:00:00`)).replace(/\./g, "");
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);
  const startHHMM = shift.hora_inicio.slice(0, 5);
  const endHHMM = shift.hora_fim.slice(0, 5);
  const timeLabel = `${startHHMM} às ${endHHMM}`;
  const endIso = shiftEndDateIso(shift.data, shift.hora_inicio, shift.hora_fim);
  const endWhen = relativeDayLabel(endIso, todayIso).toLowerCase();
  const endDescription = `Termina ${endWhen} às ${endHHMM}`;
  // O tipo diz number, mas plantão agendado pode vir sem valor do banco.
  const rawValue = shift.valor_previsto as number | null | undefined;
  const value = rawValue === null || rawValue === undefined ? null : Number(rawValue);

  const dayLabel = shortDate.format(new Date(`${shift.data}T12:00:00`)).replace(/\./g, "").replace(" de ", " ");

  const facts: { label: string; value: string; sensitive?: boolean }[] = [
    { label: "Dia", value: dayLabel },
    { label: "Duração", value: formatHours(hours) },
    { label: "Valor", value: value === null ? "Sem valor" : money.format(value), sensitive: value !== null },
  ];

  const ariaLabel = inProgress
    ? `Plantão em andamento, ${dateLabel}, em ${placeName}, ${endDescription.toLowerCase()}, das ${timeLabel}. Abrir plantão`
    : `Próximo plantão: ${when.toLowerCase()}, ${dateLabel}, em ${placeName}, das ${timeLabel}. Abrir plantão`;

  return (
    <Link
      href={`/calendario/plantao/${shift.id}`}
      aria-label={ariaLabel}
      className="motion-success group block overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-700 to-teal-800 p-5 text-white shadow-md shadow-emerald-900/15 transition-shadow hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        {inProgress ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white">
            <span className="size-2 rounded-full bg-emerald-300 motion-safe:animate-pulse" aria-hidden="true" />
            Em andamento
          </p>
        ) : (
          <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
            Próximo plantão · <span className="text-white">{when}</span>
          </p>
        )}
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium text-white">
          {isNight ? <Moon className="size-3.5" aria-hidden="true" /> : <Sun className="size-3.5" aria-hidden="true" />}
          {isNight ? "Noturno" : "Diurno"}
        </span>
      </div>

      <p className="mt-2.5 line-clamp-2 break-words text-xl font-bold leading-snug tracking-tight sm:text-2xl">
        {placeName}
      </p>
      <p className="mt-1 text-sm font-medium text-white/90 tabular-nums">
        {inProgress ? (
          <>
            {endDescription} · {timeLabel}
          </>
        ) : crossesMidnight ? (
          <>
            {timeLabel} · termina {when === "Hoje" ? "amanhã" : "no dia seguinte"}
          </>
        ) : (
          timeLabel
        )}
        <span className="sr-only">, {dateLabel}</span>
      </p>

      <dl className="mt-4 grid grid-cols-[1fr_1fr_1.6fr] gap-2 sm:grid-cols-3 sm:gap-3 border-t border-white/15 pt-3.5 sm:max-w-lg">
        {facts.map(({ label, value: factValue, sensitive }) => (
          <div key={label} className="min-w-0">
            <dt className="truncate text-[0.7rem] font-medium text-white/75">{label}</dt>
            <dd
              className={
                sensitive
                  ? "valor-sensivel mt-0.5 [overflow-wrap:anywhere] text-base font-bold tabular-nums tracking-tight"
                  : "mt-0.5 truncate text-base font-bold tabular-nums tracking-tight"
              }
            >
              {factValue}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-2 flex min-h-[44px] items-center justify-between border-t border-white/15 pt-2 text-sm font-semibold text-white">
        <span>Abrir plantão</span>
        <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </div>
    </Link>
  );
}
