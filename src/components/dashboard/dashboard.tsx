"use client";
/* eslint-disable react-hooks/set-state-in-effect -- initial data load is asynchronous */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  Calendar,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  Hospital,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  WalletCards,
} from "lucide-react";
import { listContacts, type Contact } from "@/lib/contacts";
import { listPlaces, type Place } from "@/lib/places";
import { listPayments, type Payment } from "@/lib/payments";
import { listShifts, type Shift } from "@/lib/shifts";
import { isOverdue, listObligations, type Obligation } from "@/lib/obligations";
import { getCachedResource } from "@/lib/cache/data-cache";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { DashboardSkeleton } from "@/components/ui/skeletons";
import { FinanceFilters } from "@/components/finance/finance-filters";
import {
  ALL_PLACES,
  ALL_PERIODS,
  matchesPeriod,
  matchesPlace,
  matchesShift,
  receivedLabel,
} from "@/lib/finance-filters";
import { computeDashboardAlerts } from "@/lib/dashboard/alerts";
import { DashboardAlerts } from "@/components/dashboard/dashboard-alerts";
import { PendingConfirmation } from "@/components/dashboard/pending-confirmation";
import { NextShiftCard } from "@/components/dashboard/next-shift-card";
import { WeekStrip } from "@/components/dashboard/week-strip";
import { findNextShift } from "@/lib/dashboard/next-shift";
import { DashboardGuide } from "@/components/tour/dashboard-guide";
import { cn } from "cn";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
const bahiaDate = (value = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(value);
const bahiaTime = (value = new Date()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "America/Bahia", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(value);

export function Dashboard() {
  const [initialCache] = useState(() => {
    const s = getCachedResource<Shift[]>("shifts");
    const p = getCachedResource<Payment[]>("payments");
    const o = getCachedResource<Obligation[]>("obligations");
    const l = getCachedResource<Place[]>("places");
    const c = getCachedResource<Contact[]>("contacts");
    const ready = s !== null && p !== null && o !== null && l !== null && c !== null;
    return { s, p, o, l, c, ready };
  });
  const [shifts, setShifts] = useState<Shift[]>(initialCache.s ?? []);
  const [payments, setPayments] = useState<Payment[]>(initialCache.p ?? []);
  const [obligations, setObligations] = useState<Obligation[]>(initialCache.o ?? []);
  const [places, setPlaces] = useState<Place[]>(initialCache.l ?? []);
  const [contacts, setContacts] = useState<Contact[]>(initialCache.c ?? []);
  const [loading, setLoading] = useState(!initialCache.ready);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<string>(ALL_PERIODS);
  const [placeId, setPlaceId] = useState<string>(ALL_PLACES);
  const [onboardingReady, setOnboardingReady] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);

  async function load({ background = false, force = false }: { background?: boolean; force?: boolean } = {}) {
    if (!background) setLoading(true);
    setError(null);
    try {
      const [nextShifts, nextPayments, nextObligations, nextPlaces, nextContacts] =
        await Promise.all([
          listShifts({ force }),
          listPayments({ force }),
          listObligations({ force }),
          listPlaces({ force }),
          listContacts({ force }),
        ]);
      setShifts(nextShifts);
      setPayments(nextPayments);
      setObligations(nextObligations);
      setPlaces(nextPlaces);
      setContacts(nextContacts);
    } catch (reason) {
      if (!background) {
        setError(reason instanceof Error ? reason.message : "Não foi possível carregar o dashboard.");
      }
    } finally {
      if (!background) setLoading(false);
    }
  }

  useEffect(() => {
    void load({ background: initialCache.ready });
  }, [initialCache.ready]);

  // Plantão confirmado/cancelado no cartão: atualiza o item na hora e recarrega
  // as obrigações (criadas pelo RPC) sem voltar ao skeleton.
  async function handleShiftSaved(saved: Shift) {
    setShifts((current) => current.map((shift) => (shift.id === saved.id ? saved : shift)));
    try {
      setObligations(await listObligations());
    } catch {
      void load({ background: true, force: true });
    }
  }

  useEffect(() => {
    setOnboardingDismissed(window.localStorage.getItem("meuplantao:onboarding-dismissed") === "true");
    setOnboardingReady(true);
  }, []);

  function dismissOnboarding() {
    window.localStorage.setItem("meuplantao:onboarding-dismissed", "true");
    setOnboardingDismissed(true);
  }

  const alertsSummary = useMemo(() => {
    return computeDashboardAlerts({
      shifts,
      obligations,
      places,
      contacts,
      placeId,
    });
  }, [shifts, obligations, places, contacts, placeId]);

  const data = useMemo(() => {
    const today = bahiaDate();
    const end = new Date(`${today}T12:00:00-03:00`);
    end.setDate(end.getDate() + 7);
    const endIso = bahiaDate(end);
    const shiftsById = new Map(shifts.map((shift) => [shift.id, shift]));
    const obligationById = new Map(obligations.map((obligation) => [obligation.id, obligation]));
    const placesById = new Map(places.map((place) => [place.id, place.nome]));
    const contactsById = new Map(contacts.map((contact) => [contact.id, contact.nome]));
    const filteredShifts = shifts.filter((shift) => matchesShift(shift, period, placeId));
    const realized = new Set(
      filteredShifts.filter((shift) => shift.status === "realizado").map((shift) => shift.id)
    );
    const financial = obligations.filter(
      (obligation) => realized.has(obligation.shift_id) && obligation.valor_devido !== null
    );
    const pending = financial
      .filter((obligation) => Number(obligation.saldo ?? 0) > 0)
      .sort((a, b) => a.data_prevista.localeCompare(b.data_prevista))
      .slice(0, 4);

    return {
      due: financial.reduce(
        (sum, obligation) => sum + Math.max(0, Number(obligation.saldo ?? 0)),
        0
      ),
      received: payments
        .filter((payment) => {
          if (payment.status !== "registrado") return false;
          // Recebimento futuro/agendado nao conta como quitado (MAI-140, fuso America/Bahia).
          if (payment.data_pagamento > today) return false;
          if (!matchesPeriod(payment.data_pagamento, period)) return false;
          if (placeId === ALL_PLACES) return true;
          const obligation = obligationById.get(payment.obligation_id);
          const shift = obligation ? shiftsById.get(obligation.shift_id) : undefined;
          return shift ? matchesPlace(shift.place_id, placeId) : false;
        })
        .reduce((sum, payment) => sum + Number(payment.valor), 0),
      overdue: financial
        .filter(
          (obligation) => Number(obligation.saldo ?? 0) > 0 && isOverdue(obligation.data_prevista)
        )
        .reduce((sum, obligation) => sum + Number(obligation.saldo ?? 0), 0),
      pending,
      shiftsById,
      placesById,
      contactsById,
      next: findNextShift(
        shifts.filter((shift) => matchesPlace(shift.place_id, placeId)),
        today,
        bahiaTime()
      ),
      today,
      upcoming: shifts
        .filter(
          (shift) =>
            shift.status === "agendado" &&
            shift.data >= today &&
            shift.data <= endIso &&
            matchesPlace(shift.place_id, placeId)
        )
        .sort((a, b) => `${a.data}${a.hora_inicio}`.localeCompare(`${b.data}${b.hora_inicio}`))
        .slice(0, 5),
    };
  }, [contacts, obligations, payments, places, shifts, period, placeId]);

  const responsible = (obligation: Obligation) =>
    obligation.responsavel_place_id
      ? data.placesById.get(obligation.responsavel_place_id)
      : obligation.responsavel_contact_id
        ? data.contactsById.get(obligation.responsavel_contact_id)
        : undefined;

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error) {
    return (
      <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col items-center justify-center gap-4 bg-background px-4 py-6 text-foreground sm:px-8">
        <div className="rounded-full bg-destructive/10 p-3 text-destructive">
          <CircleAlert className="size-6" />
        </div>
        <p role="alert" className="text-center text-sm font-medium text-destructive">
          {error}
        </p>
        <Button variant="outline" onClick={() => void load({ force: true })}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  const paymentsHref = (filter: "todos" | "pagos" | "atrasados") => {
    const params = new URLSearchParams({ filter, period });
    if (placeId !== ALL_PLACES) params.set("placeId", placeId);
    return `/pagamentos?${params.toString()}`;
  };

  const kpis = [
    {
      label: "A receber",
      value: data.due,
      Icon: WalletCards,
      money: true,
      tone: "primary",
      href: paymentsHref("todos"),
    },
    {
      label: receivedLabel(period),
      value: data.received,
      Icon: ArrowDownToLine,
      money: true,
      tone: "success",
      href: paymentsHref("pagos"),
    },
    {
      label: "Em atraso",
      value: data.overdue,
      Icon: CircleAlert,
      money: true,
      tone: data.overdue > 0 ? "danger" : "muted",
      href: paymentsHref("atrasados"),
    },
    {
      label: "Próximos 7 dias",
      value: data.upcoming.length,
      Icon: CalendarDays,
      money: false,
      tone: "info",
      href: "/calendario",
    },
  ] as const;

  const iconToneClasses = {
    primary: "text-emerald-700 dark:text-emerald-400",
    success: "text-teal-700 dark:text-teal-400",
    danger: "text-destructive",
    muted: "text-muted-foreground",
    info: "text-sky-700 dark:text-sky-400",
  } as const;

  const isNewUser = shifts.length === 0 && places.length === 0;
  const showFirstStep = onboardingReady && !onboardingDismissed && isNewUser;

  return (
    // MAI-115: wrapper <div> fluido (sem <main> duplicado — o AppShell já provê o
    // <main> global). max-w-7xl adapta-se com elegância a monitores grandes/ultrawide.
    // Celular: o topo do AppShell já mostra saudação e data; o título aqui fica
    // só para leitores de tela e para o computador.
    <div className="w-full min-w-0 max-w-7xl mx-auto px-4 py-6 text-foreground sm:px-8 space-y-6 lg:space-y-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="sr-only lg:not-sr-only lg:text-3xl lg:font-bold lg:tracking-tight lg:text-foreground">Início</h1>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load({ background: true, force: true })}
          className="hidden min-h-[44px] rounded-xl border-border/70 font-medium hover:border-primary/40 lg:inline-flex"
        >
          <RefreshCw className="mr-2 size-4" />
          Atualizar
        </Button>
      </header>

      {showFirstStep && (
        <section
          aria-labelledby="first-value-title"
          className="motion-success relative overflow-hidden rounded-3xl border border-primary/20 bg-primary/5 p-5 sm:p-6"
        >
          <button
            type="button"
            onClick={dismissOnboarding}
            className="absolute right-3 top-3 min-h-[44px] rounded-lg px-3 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Explorar sozinho
          </button>
          <div className="max-w-2xl pr-24">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Primeiro passo</p>
            <h2 id="first-value-title" className="mt-1.5 text-xl font-bold tracking-tight text-foreground">
              Vamos registrar seu primeiro plantão?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Lance o plantão e crie o local ali mesmo, sem trocar de tela. Se quiser, lance também os plantões dos últimos 3 meses e veja quanto você tem a receber.
            </p>
            <Link
              href="/calendario?novo=1"
              className={cn(buttonVariants({ variant: "default", size: "default" }), "mt-4 min-h-[44px] rounded-xl")}
            >
              <Hospital className="mr-2 size-4" />
              Lançar meu primeiro plantão
            </Link>
          </div>
        </section>
      )}

      {data.next && (
        <NextShiftCard
          shift={data.next}
          placeName={data.placesById.get(data.next.place_id) ?? "Local não informado"}
          todayIso={data.today}
        />
      )}
      {!data.next && !showFirstStep && (
        <section className="flex flex-col items-start gap-3 rounded-3xl border border-dashed border-primary/30 bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Próximo plantão</p>
            <p className="mt-1 font-semibold text-foreground">Nenhum plantão agendado</p>
            <p className="text-sm text-muted-foreground">Lance o próximo para acompanhar horas e valores.</p>
          </div>
          <Link
            href="/calendario?novo=1"
            className={cn(buttonVariants({ variant: "default", size: "default" }), "min-h-[44px] rounded-xl")}
          >
            <Plus className="mr-1.5 size-4" />
            Lançar plantão
          </Link>
        </section>
      )}

      <WeekStrip
        shifts={shifts.filter((shift) => matchesPlace(shift.place_id, placeId))}
        todayIso={data.today}
        placeFiltered={placeId !== ALL_PLACES}
      />

      <div className="space-y-3">
        <FinanceFilters
          period={period}
          placeId={placeId}
          places={places}
          onPeriodChange={setPeriod}
          onPlaceChange={setPlaceId}
        />

        <section
          data-tour="inicio-resumo"
          aria-label="Resumo financeiro"
          className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4"
        >
          {kpis.map(({ label, value, Icon, money: isMoney, tone, href }) => (
            <Link
              key={label}
              href={href}
              className={cn(
                "group flex min-h-[44px] min-w-0 flex-col justify-between rounded-2xl border bg-card p-4 text-card-foreground transition-colors hover:border-primary/40 active:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                tone === "danger" ? "border-destructive/30" : "border-border/60"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Icon className={cn("size-4 shrink-0", iconToneClasses[tone])} aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-primary"
                  aria-hidden="true"
                />
              </div>
              <span
                className={cn(
                  "mt-3 min-w-0 truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl",
                  isMoney && "valor-sensivel",
                  tone === "danger" ? "text-destructive" : "text-foreground"
                )}
              >
                {isMoney ? money.format(Number(value)) : value}
              </span>
            </Link>
          ))}
        </section>
      </div>

      <DashboardAlerts summary={alertsSummary} placeId={placeId} />

      <PendingConfirmation
        shifts={shifts}
        places={places}
        todayIso={bahiaDate()}
        onSaved={(saved) => void handleShiftSaved(saved)}
      />

      <section className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card data-tour="inicio-pendentes" className="border-border/60 p-4 shadow-none sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-foreground">Recebimentos pendentes</h2>
            {data.pending.length > 0 && (
              <Link
                href={paymentsHref("todos")}
                className="min-h-[44px] content-center text-xs font-semibold text-primary hover:underline"
              >
                Ver todos
              </Link>
            )}
          </div>

          {data.pending.length > 0 ? (
            <div className="-mx-2 divide-y divide-border/60">
              {data.pending.map((obligation) => {
                const shift = data.shiftsById.get(obligation.shift_id);
                const balance = Number(obligation.saldo ?? 0);
                const overdue = balance > 0 && isOverdue(obligation.data_prevista);
                const title =
                  responsible(obligation) ??
                  (shift ? data.placesById.get(shift.place_id) : undefined) ??
                  "Responsável não informado";
                return (
                  <Link
                    key={obligation.id}
                    href={`/calendario/plantao/${shift?.id ?? obligation.shift_id}`}
                    className="group flex min-h-[56px] items-center justify-between gap-3 rounded-xl px-2.5 py-3 transition-colors hover:bg-muted/50 active:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span>Previsto {date.format(new Date(`${obligation.data_prevista}T12:00:00`))}</span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 font-semibold",
                            overdue ? "text-destructive" : "text-amber-700 dark:text-amber-400"
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn("size-1.5 rounded-full", overdue ? "bg-destructive" : "bg-warning")}
                          />
                          {overdue ? "Atrasado" : "A vencer"}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={cn(
                          "valor-sensivel text-sm font-bold tabular-nums tracking-tight",
                          overdue ? "text-destructive" : "text-foreground"
                        )}
                      >
                        {money.format(balance)}
                      </span>
                      <ChevronRight
                        className="size-4 text-muted-foreground/60 transition-colors group-hover:text-primary"
                        aria-hidden="true"
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <EmptyState
              compact
              icon={WalletCards}
              title="Nenhum valor pendente"
              description="Todos os seus plantões realizados estão quitados ou sem pendências financeiras."
              action={
                <Link
                  href="/calendario?novo=1"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[44px] rounded-xl")}
                >
                  <Calendar className="mr-1.5 size-4" />
                  Cadastrar plantão
                </Link>
              }
            />
          )}
        </Card>

        <Card data-tour="inicio-proximos" className="border-border/60 p-4 shadow-none sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-foreground">Próximos 7 dias</h2>
            {data.upcoming.length > 0 && (
              <Link
                href="/calendario"
                className="min-h-[44px] content-center text-xs font-semibold text-primary hover:underline"
              >
                Ver agenda
              </Link>
            )}
          </div>

          {data.upcoming.length > 0 ? (
            <div className="-mx-2 divide-y divide-border/60">
              {data.upcoming.map((shift) => {
                const isNight = shift.hora_inicio >= "18:00" || shift.hora_inicio < "06:00";
                return (
                  <Link
                    key={shift.id}
                    href={`/calendario/plantao/${shift.id}`}
                    className="group flex min-h-[56px] items-center justify-between gap-3 rounded-xl px-2.5 py-3 transition-colors hover:bg-muted/50 active:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {data.placesById.get(shift.place_id) ?? "Local não informado"}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                        <span>
                          {date.format(new Date(`${shift.data}T12:00:00`))} · {shift.hora_inicio.slice(0, 5)}–
                          {shift.hora_fim.slice(0, 5)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                          {isNight ? (
                            <Moon className="size-3 text-indigo-500" aria-hidden="true" />
                          ) : (
                            <Sun className="size-3 text-amber-500" aria-hidden="true" />
                          )}
                          <span>{isNight ? "Noturno" : "Diurno"}</span>
                        </span>
                      </div>
                    </div>
                    <ChevronRight
                      className="size-4 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-primary"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          ) : (
            <EmptyState
              compact
              icon={CalendarDays}
              title="Nenhum plantão agendado"
              description="Você não possui plantões marcados para os próximos 7 dias."
              action={
                <Link
                  href="/calendario?novo=1"
                  className={cn(buttonVariants({ variant: "default", size: "sm" }), "min-h-[44px]")}
                >
                  <Plus className="mr-1.5 size-4" />
                  Cadastrar plantão
                </Link>
              }
            />
          )}
        </Card>
      </section>

      <DashboardGuide ready isNewUser={isNewUser} />
    </div>
  );
}
