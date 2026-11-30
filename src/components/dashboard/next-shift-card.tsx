import Link from "next/link";
import { ArrowRight, CalendarClock, Clock3, MapPin, Moon, Sun, WalletCards } from "lucide-react";
import { cn } from "cn";
import type { Shift } from "@/lib/shifts";
import { formatHours, relativeDayLabel, shiftDurationHours } from "@/lib/dashboard/next-shift";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const longDate = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short" });

/**
 * Destaque do próximo plantão na tela Início: quando, onde, horário, duração
 * e valor combinado. Toque abre a ficha do plantão.
 */
export function NextShiftCard({
  shift,
  placeName,
  todayIso,
}: {
  shift: Shift;
  placeName: string;
  todayIso: string;
}) {
  const hours = shiftDurationHours(shift.hora_inicio, shift.hora_fim);
  const isNight = shift.hora_inicio >= "18:00" || shift.hora_inicio < "06:00";
  const when = relativeDayLabel(shift.data, todayIso);
  const rawDate = longDate.format(new Date(`${shift.data}T12:00:00`)).replace(/\./g, "");
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);
  const timeLabel = `${shift.hora_inicio.slice(0, 5)} às ${shift.hora_fim.slice(0, 5)}`;
  // O tipo diz number, mas plantão agendado pode vir sem valor do banco.
  const rawValue = shift.valor_previsto as number | null | undefined;
  const value = rawValue === null || rawValue === undefined ? null : Number(rawValue);

  const facts: { icon: typeof Clock3; label: string; value: string; sensitive?: boolean }[] = [
    { icon: Clock3, label: "Duração", value: formatHours(hours) },
    { icon: WalletCards, label: "Valor", value: value === null ? "Sem valor" : money.format(value), sensitive: value !== null },
  ];

  return (
    <Link
      href={`/calendario/plantao/${shift.id}`}
      aria-label={`Próximo plantão: ${when.toLowerCase()}, ${dateLabel}, em ${placeName}, das ${timeLabel}. Abrir plantão`}
      className="motion-success group block rounded-2xl bg-gradient-to-br from-emerald-700 to-teal-800 p-5 text-white shadow-md shadow-emerald-700/20 transition-shadow hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-6"
    >
      <p className="text-xs font-bold uppercase tracking-wider text-white/90">
        Próximo plantão · <span className="text-white">{when}</span>
      </p>
      <p className="mt-2 flex min-w-0 items-start gap-2 text-xl font-extrabold leading-tight tracking-tight sm:text-2xl">
        <MapPin className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <span className="line-clamp-2 break-words">{placeName}</span>
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-white/90">
        <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
        <span>{dateLabel}</span>
        <span aria-hidden="true">·</span>
        <span className="font-semibold text-white">{timeLabel}</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-black/15 px-2 py-0.5 text-xs font-semibold text-white ring-1 ring-white/25">
          {isNight ? <Moon className="size-3.5" aria-hidden="true" /> : <Sun className="size-3.5" aria-hidden="true" />}
          {isNight ? "Noturno" : "Diurno"}
        </span>
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:max-w-md sm:gap-3">
        {facts.map(({ icon: Icon, label, value: factValue, sensitive }) => (
          <div key={label} className="flex min-w-0 items-center gap-3 rounded-xl bg-black/15 px-3.5 py-2.5 ring-1 ring-white/15">
            <Icon className="hidden size-5 shrink-0 text-white/90 sm:block" aria-hidden="true" />
            <div className="flex min-w-0 flex-col">
              <dt className="order-2 truncate text-[0.68rem] font-semibold uppercase tracking-wide text-white/90">{label}</dt>
              <dd className={cn("order-1 truncate text-base font-bold", sensitive && "valor-sensivel")}>{factValue}</dd>
            </div>
          </div>
        ))}
      </dl>

      <p className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-white">
        Abrir plantão
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </p>
    </Link>
  );
}
