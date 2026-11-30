import Link from "next/link";
import { ArrowRight, CalendarDays, Clock3, MapPin, Moon, Sun, WalletCards } from "lucide-react";
import type { Shift } from "@/lib/shifts";
import { formatHours, relativeDayLabel, shiftDurationHours } from "@/lib/dashboard/next-shift";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const longDate = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short" });
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });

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

  const dayLabel = shortDate.format(new Date(`${shift.data}T12:00:00`)).replace(/\./g, "").replace(" de ", " ");

  const facts: { icon: typeof Clock3; label: string; value: string; sensitive?: boolean }[] = [
    { icon: Clock3, label: "Duração", value: formatHours(hours) },
    { icon: CalendarDays, label: "Dia", value: dayLabel },
    { icon: WalletCards, label: "Valor", value: value === null ? "Sem valor" : money.format(value), sensitive: value !== null },
  ];

  return (
    <Link
      href={`/calendario/plantao/${shift.id}`}
      aria-label={`Próximo plantão: ${when.toLowerCase()}, ${dateLabel}, em ${placeName}, das ${timeLabel}. Abrir plantão`}
      className="motion-success group relative block overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-700 to-teal-800 p-5 text-white shadow-lg shadow-emerald-700/25 transition-shadow hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-6"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-white/10" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-16 right-16 size-32 rounded-full bg-white/5" />
      <div className="relative flex items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-wider text-white/90">
          Próximo plantão · <span className="text-white">{when}</span>
        </p>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/15 px-2.5 py-1 text-xs font-semibold text-white ring-1 ring-white/25">
          {isNight ? <Moon className="size-3.5" aria-hidden="true" /> : <Sun className="size-3.5" aria-hidden="true" />}
          {isNight ? "Noturno" : "Diurno"}
        </span>
      </div>
      <p className="relative mt-2.5 flex min-w-0 items-start gap-2 text-2xl font-extrabold leading-tight tracking-tight">
        <MapPin className="mt-1 size-5 shrink-0" aria-hidden="true" />
        <span className="line-clamp-2 break-words">{placeName}</span>
      </p>
      <p className="relative mt-1.5 text-base font-semibold text-white">
        {timeLabel}
        <span className="sr-only">, {dateLabel}</span>
      </p>

      <dl className="relative mt-4 grid grid-cols-3 gap-2 sm:max-w-lg sm:gap-3">
        {facts.map(({ icon: Icon, label, value: factValue, sensitive }) => (
          <div key={label} className="flex min-w-0 flex-col items-center rounded-2xl bg-white/15 px-2 py-3 text-center ring-1 ring-white/20">
            <Icon className="order-1 mb-1 size-4 shrink-0 text-white/90" aria-hidden="true" />
            <dt className="order-3 max-w-full truncate text-[0.65rem] font-semibold uppercase tracking-wide text-white/90">{label}</dt>
            <dd className={sensitive ? "valor-sensivel order-2 max-w-full truncate text-base font-bold" : "order-2 max-w-full truncate text-base font-bold"}>{factValue}</dd>
          </div>
        ))}
      </dl>

      <p className="relative mt-2 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-white">
        Abrir plantão
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </p>
    </Link>
  );
}
