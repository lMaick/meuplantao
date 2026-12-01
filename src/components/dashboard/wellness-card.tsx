"use client";

import Link from "next/link";
import { useMemo } from "react";
import { AlertCircle, Calendar, HeartPulse } from "lucide-react";
import { cn } from "cn";
import { buttonVariants } from "@/components/ui/button";
import {
  computeMonthlyWorkload,
  formatWorkloadHours,
  type WorkloadLevel,
  type WorkloadShiftInput,
} from "@/lib/shifts/workload";

const MONTHLY_REFERENCE_HOURS = 160;

const LEVEL_STYLES: Record<
  WorkloadLevel,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
    iconBoxClass: string;
    barClass: string;
  }
> = {
  leve: {
    label: "Rotina leve",
    badgeClass: "border-border/60 bg-muted text-muted-foreground",
    dotClass: "bg-muted-foreground/60",
    iconBoxClass: "bg-muted text-muted-foreground",
    barClass: "bg-primary",
  },
  equilibrado: {
    label: "Ritmo equilibrado",
    badgeClass: "border-success/30 bg-success/15 text-emerald-700 dark:text-emerald-300",
    dotClass: "bg-success",
    iconBoxClass: "bg-success/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-success/25",
    barClass: "bg-success",
  },
  intenso: {
    label: "Rotina intensa",
    badgeClass: "border-warning/30 bg-warning/15 text-amber-800 dark:text-amber-300",
    dotClass: "bg-warning",
    iconBoxClass: "bg-warning/15 text-amber-800 dark:text-amber-300 ring-1 ring-warning/25",
    barClass: "bg-warning",
  },
  alerta: {
    label: "Atenção ao descanso",
    badgeClass: "border-destructive/30 bg-destructive/15 text-destructive",
    dotClass: "bg-destructive",
    iconBoxClass: "bg-destructive/15 text-destructive ring-1 ring-destructive/25",
    barClass: "bg-destructive",
  },
};

export function WellnessCard({
  shifts,
  todayIso,
  placeFiltered = false,
}: {
  shifts: readonly WorkloadShiftInput[];
  todayIso: string;
  placeFiltered?: boolean;
}) {
  const workload = useMemo(() => computeMonthlyWorkload(shifts, todayIso), [shifts, todayIso]);
  const style = LEVEL_STYLES[workload.level];
  const progressPercent = Math.min(100, Math.round((workload.totalHours / MONTHLY_REFERENCE_HOURS) * 100));

  return (
    <section
      aria-labelledby="wellness-card-title"
      className="rounded-2xl border border-border/80 bg-card p-4 text-card-foreground shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", style.iconBoxClass)}>
            <HeartPulse className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="wellness-card-title" className="text-base font-bold tracking-tight text-foreground">
                Bem-estar e carga horária
              </h2>
              {placeFiltered && (
                <span className="rounded-full border border-border/70 bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Neste local
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{workload.monthLabel}</p>
          </div>
        </div>

        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold tracking-tight select-none",
            style.badgeClass,
          )}
        >
          <span className={cn("size-1.5 shrink-0 rounded-full", style.dotClass)} aria-hidden="true" />
          {style.label}
        </span>
      </div>

      {workload.shiftCount === 0 ? (
        <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-dashed border-border/80 bg-muted/30 p-4 sm:flex-row sm:items-center">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Nenhum plantão ativo em {workload.monthLabel}
            {placeFiltered ? " neste local" : ""}. Seus plantões do mês aparecem aqui para acompanhar descanso e carga horária.
          </p>
          <Link
            href="/calendario"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[44px] shrink-0 rounded-xl")}
          >
            <Calendar className="mr-1.5 size-4" aria-hidden="true" />
            Ver agenda
          </Link>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">Horas no mês</p>
              <p className="mt-1 text-lg font-bold tracking-tight text-foreground sm:text-xl">
                {formatWorkloadHours(workload.totalHours)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatWorkloadHours(workload.realizedHours)} feitas · {formatWorkloadHours(workload.scheduledHours)} agendadas
              </p>
            </div>

            <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">Noturnos</p>
              <p className="mt-1 text-lg font-bold tracking-tight text-foreground sm:text-xl">
                {workload.nightShifts}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {workload.nightShifts === 1 ? "plantão noturno" : "plantões noturnos"}
              </p>
            </div>

            <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">Fins de semana</p>
              <p className="mt-1 text-lg font-bold tracking-tight text-foreground sm:text-xl">
                {workload.weekendShifts}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {workload.weekendShifts === 1 ? "sábado ou domingo" : "sábados e domingos"}
              </p>
            </div>

            <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
              <p className="text-xs font-medium text-muted-foreground">Sequência máx.</p>
              <p className="mt-1 text-lg font-bold tracking-tight text-foreground sm:text-xl">
                {workload.maxConsecutiveDays}{" "}
                {workload.maxConsecutiveDays === 1 ? "dia seguido" : "dias seguidos"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                pico {formatWorkloadHours(workload.peakWeekHours)}/sem
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {workload.shiftCount} {workload.shiftCount === 1 ? "plantão ativo" : "plantões ativos"} no mês
              </span>
              <span className="font-medium text-foreground">
                {formatWorkloadHours(workload.totalHours)} / {MONTHLY_REFERENCE_HOURS}h ref.
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={workload.totalHours}
              aria-valuemin={0}
              aria-valuemax={MONTHLY_REFERENCE_HOURS}
              aria-label={`Carga horária do mês: ${formatWorkloadHours(workload.totalHours)} de ${MONTHLY_REFERENCE_HOURS}h de referência`}
              className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none",
                  style.barClass,
                )}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {workload.notices.length > 0 && (
            <div className="rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-foreground">
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0 text-amber-800 dark:text-amber-300"
                  aria-hidden="true"
                />
                <ul className="space-y-1 text-xs leading-relaxed text-foreground">
                  {workload.notices.map((notice) => (
                    <li key={notice}>{notice}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
