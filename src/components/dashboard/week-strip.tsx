import Link from "next/link";
import { cn } from "cn";
import type { Shift } from "@/lib/shifts";
import { overnightSpillDays, shiftCountByDay, weekDays } from "@/lib/dashboard/week";

const weekdayInitial = ["D", "S", "T", "Q", "Q", "S", "S"];
const weekdayName = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/**
 * Faixa "Esta semana" do Início: os 7 dias numa superfície única limpa, com hoje
 * em destaque e um ponto nos dias com plantão (cancelados não contam; plantão da
 * noite anterior que termina de manhã também marca o dia). Toque abre o dia na Agenda.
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
      <div className="mb-2 flex items-center justify-between">
        <h2 id="week-strip-title" className="text-sm font-semibold tracking-tight text-foreground">
          Esta semana
        </h2>
        <Link href="/calendario" className="min-h-[44px] content-center text-xs font-semibold text-primary hover:underline">
          Ver agenda
        </Link>
      </div>
      <div className="rounded-2xl border border-border/60 bg-card p-1.5">
        <ol className="grid grid-cols-7 gap-1">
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
                    "flex min-h-[4.25rem] flex-col items-center justify-center gap-0.5 rounded-xl text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    isToday
                      ? "bg-gradient-to-b from-emerald-600 to-teal-600 text-white shadow-xs"
                      : "text-foreground hover:bg-muted/70 active:bg-muted"
                  )}
                >
                  <span className={cn("text-[0.65rem] font-semibold", isToday ? "text-white/90" : "text-muted-foreground")}>
                    {weekdayInitial[index]}
                  </span>
                  <span className="text-base font-bold leading-none tabular-nums">{dayNumber}</span>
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
      </div>
      {todayFree && (
        <p className="mt-2 text-xs font-medium text-muted-foreground">
          Sem plantão agendado hoje{placeFiltered ? " neste local" : ""}
        </p>
      )}
    </section>
  );
}
