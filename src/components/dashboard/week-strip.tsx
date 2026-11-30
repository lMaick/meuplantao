import Link from "next/link";
import { cn } from "cn";
import type { Shift } from "@/lib/shifts";
import { overnightSpillDays, shiftCountByDay, weekDays } from "@/lib/dashboard/week";

const weekdayInitial = ["D", "S", "T", "Q", "Q", "S", "S"];
const weekdayName = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/**
 * Faixa "Esta semana" do Início: os 7 dias com hoje em destaque e um ponto
 * nos dias com plantão (cancelados não contam; plantão da noite anterior que
 * termina de manhã também marca o dia). Toque abre o dia na Agenda. Quando hoje
 * está livre, avisa logo abaixo. `placeFiltered` diz que a lista já veio filtrada
 * por local, para o aviso não afirmar que o dia está livre em geral.
 */
export function WeekStrip({
  shifts,
  todayIso,
  placeFiltered = false,
}: {
  shifts: Shift[];
  todayIso: string;
  placeFiltered?: boolean;
}) {
  const days = weekDays(todayIso);
  const counts = shiftCountByDay(shifts);
  const spill = overnightSpillDays(shifts);
  const todayFree = (counts.get(todayIso) ?? 0) === 0 && !spill.has(todayIso);

  return (
    <section aria-labelledby="week-strip-title" className="min-w-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 id="week-strip-title" className="text-sm font-semibold text-muted-foreground">
          Esta semana
        </h2>
        <Link href="/calendario" className="min-h-[44px] content-center text-xs font-semibold text-primary hover:underline">
          Ver agenda
        </Link>
      </div>
      <ol className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {days.map((iso, index) => {
          const isToday = iso === todayIso;
          const count = counts.get(iso) ?? 0;
          const fromPreviousNight = spill.has(iso);
          const busy = count > 0 || fromPreviousNight;
          const dayNumber = Number(iso.slice(8, 10));
          const countLabel = count === 0 ? "" : count === 1 ? "1 plantão" : `${count} plantões`;
          const label = `${isToday ? "Hoje, " : ""}${weekdayName[index]}, dia ${dayNumber}: ${
            !busy
              ? "sem plantão"
              : [countLabel, fromPreviousNight ? "plantão da noite anterior termina de manhã" : ""]
                  .filter(Boolean)
                  .join(" e ")
          }`;
          return (
            <li key={iso} className="min-w-0">
              <Link
                href={`/calendario?dia=${iso}`}
                aria-label={label}
                aria-current={isToday ? "date" : undefined}
                className={cn(
                  "flex min-h-[4.25rem] flex-col items-center justify-center gap-0.5 rounded-2xl border text-center transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  isToday
                    ? "border-transparent bg-gradient-to-b from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-700/25"
                    : "border-border/80 bg-card text-foreground shadow-xs"
                )}
              >
                <span className={cn("text-[0.65rem] font-semibold", isToday ? "text-white" : "text-muted-foreground")}>
                  {weekdayInitial[index]}
                </span>
                <span className="text-base font-bold leading-none">{dayNumber}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 size-1.5 rounded-full",
                    !busy ? "bg-transparent" : isToday ? "bg-white" : "bg-emerald-500"
                  )}
                />
              </Link>
            </li>
          );
        })}
      </ol>
      {todayFree && (
        <p className="mt-2.5 text-sm text-muted-foreground">
          Sem plantão agendado hoje{placeFiltered ? " neste local" : ""}
        </p>
      )}
    </section>
  );
}
