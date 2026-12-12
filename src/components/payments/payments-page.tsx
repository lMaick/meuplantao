"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CreditCard,
  DollarSign,
  Download,
  FilterX,
  MessageCircle,
  Moon,
  Plus,
  Sun,
  User,
  WalletCards,
  X,
} from "lucide-react";
import { createPayment, listPayments, removePayment, type Payment } from "@/lib/payments";
import { listShifts, type Shift } from "@/lib/shifts";
import { listObligations, type Obligation, isOverdue } from "@/lib/obligations";
import { listPlaces, type Place } from "@/lib/places";
import { listContacts, type Contact } from "@/lib/contacts";
import { getCachedResource } from "@/lib/cache/data-cache";
import {
  buildChargeMessage,
  buildWhatsAppUrl,
  groupOverdueByPhone,
  normalizeBrazilianPhone,
} from "@/lib/contacts/whatsapp";
import { cn } from "cn";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select, FinancialStatusBadge } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/empty-state";
import { PaymentsSkeleton } from "@/components/ui/skeletons";
import { buildExtratoCsv, downloadExtratoCsv, extratoFilename, type ExtratoRow } from "@/lib/exports/extrato-csv";
import { FinanceFilters } from "@/components/finance/finance-filters";
import { ALL_PERIODS, ALL_PLACES, byDueDate, byOpenBalanceAndDueDate, formatPeriodLabel, isMonthValue, matchesPeriod, matchesPlace, receivedInPeriod, receivedLabel } from "@/lib/finance-filters";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { useBackGuard } from "@/lib/shifts/use-back-guard";
import { useValuesHidden } from "@/components/privacy/hide-values-toggle";
import { PageTour } from "@/components/tour/page-tour";
import { TOURS } from "@/lib/tour/steps";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const formatDate = (value: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
const bahiaTodayIso = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());
// Dias corridos entre a data prevista (ISO) e hoje em Bahia, em UTC puro para não depender do fuso local.
const daysSinceIso = (isoDate: string) =>
  Math.round((Date.parse(`${bahiaTodayIso()}T00:00:00Z`) - Date.parse(`${isoDate}T00:00:00Z`)) / 86_400_000);

type Filter = "todos" | "atrasados" | "a-vencer" | "pagos";

type Row = {
  shift: Shift;
  obligation: Obligation;
  placeName: string;
  responsible: string;
  responsibleName: string | null;
  whatsappPhone: string | null;
  expected: number;
  received: number;
  balance: number;
  isOverdue: boolean;
};

function parseValidFilter(value: string | null): Filter | null {
  if (value === "todos" || value === "atrasados" || value === "a-vencer" || value === "pagos") return value;
  return null;
}

export default function PaymentsPage() {
  const searchParams = useSearchParams();
  const paramFilter = parseValidFilter(searchParams.get("filter") || searchParams.get("status"));
  const month = searchParams.get("period");
  const paramPeriod = month && isMonthValue(month) ? month : null;
  const statement = searchParams.get("filter") === "recebidos";
  const [byForecast, setByForecast] = useState(false);
  const paramPlaceId = searchParams.get("placeId");
  const openObligationId = searchParams.get("open");

  const [initialCache] = useState(() => {
    const p = getCachedResource<Payment[]>("payments");
    const s = getCachedResource<Shift[]>("shifts");
    const o = getCachedResource<Obligation[]>("obligations");
    const l = getCachedResource<Place[]>("places");
    const c = getCachedResource<Contact[]>("contacts");
    const ready = p !== null && s !== null && o !== null && l !== null && c !== null;
    return { p, s, o, l, c, ready };
  });

  const [payments, setPayments] = useState<Payment[]>(initialCache.p ?? []);
  const [shifts, setShifts] = useState<Shift[]>(initialCache.s ?? []);
  const [obligations, setObligations] = useState<Obligation[]>(initialCache.o ?? []);
  const [places, setPlaces] = useState<Place[]>(initialCache.l ?? []);
  const [contacts, setContacts] = useState<Contact[]>(initialCache.c ?? []);
  const [loading, setLoading] = useState(!initialCache.ready);

  const [userPeriod, setPeriod] = useState<string | null>(null);
  const [userPlaceId, setPlaceId] = useState<string | null>(null);
  const [userFilter, setFilter] = useState<Filter | null>(null);

  // Quick Action "Receber" Modal State
  const [modalRow, setModalRow] = useState<Row | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const paymentModalRef = useRef<HTMLDivElement>(null);
  useFocusTrap(modalRow !== null, paymentModalRef);
  useBackGuard(modalRow !== null, () => {
    if (modalSaving) return "keep-open";
    closePaymentModal();
  });
  const valuesHidden = useValuesHidden();
  const [revealed, setRevealed] = useState<"inline" | "modal" | null>(null);
  // A permissão vale apenas para o formulário atual, enquanto o olho está fechado.
  if (!valuesHidden && revealed !== null) setRevealed(null);
  const hideInline = valuesHidden && revealed !== "inline";
  const hideModal = valuesHidden && revealed !== "modal";
  // Mantém o botão Confirmar acima do teclado virtual no celular (Android Chrome).
  const [modalViewport, setModalViewport] = useState<{ bottom: number; top: number; height: number } | null>(null);
  const activeModalViewport = modalRow ? modalViewport : null;

  useEffect(() => {
    if (!modalRow) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const bottom = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      if (bottom > 80) {
        setModalViewport({
          bottom,
          top: Math.max(0, Math.round(vv.offsetTop)),
          height: Math.max(220, Math.round(vv.height) - 12),
        });
      } else {
        setModalViewport(null);
      }
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, [modalRow]);
  useEffect(() => {
    if (!confirmation) return;
    const timeout = window.setTimeout(() => setConfirmation(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [confirmation]);
  const [modalAmount, setModalAmount] = useState("");
  const [modalDate, setModalDate] = useState(() => bahiaTodayIso());
  const [modalError, setModalError] = useState("");
  const [modalSaving, setModalSaving] = useState(false);
  // Trava síncrona: dois toques seguidos em "Confirmar" não podem gerar dois pagamentos.
  const modalSubmittingRef = useRef(false);
  const autoOpenedRef = useRef(false);
  const filterScrollRef = useRef<HTMLDivElement>(null);
  const [filterScroll, setFilterScroll] = useState({ left: false, right: false });

  // Inline general form state (for backward compatibility & accessibility)
  const [inlineShiftId, setInlineShiftId] = useState("");
  const [inlineAmount, setInlineAmount] = useState("");
  const [inlineDate, setInlineDate] = useState(() => bahiaTodayIso());
  const [loadError, setLoadError] = useState("");
  const [inlineError, setInlineError] = useState("");
  const [inlineSaving, setInlineSaving] = useState(false);

  const period = userPeriod ?? paramPeriod ?? ALL_PERIODS;
  const placeId = userPlaceId ?? paramPlaceId ?? ALL_PLACES;
  const filter = userFilter ?? paramFilter ?? "todos";

  async function load() {
    try {
      const [p, s, o, l, c] = await Promise.all([
        listPayments(),
        listShifts(),
        listObligations(),
        listPlaces(),
        listContacts(),
      ]);
      setLoadError("");
      setPayments(p);
      setShifts(s);
      setObligations(o);
      setPlaces(l);
      setContacts(c);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve()
      .then(load)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : "Não foi possível carregar os recebimentos."));
  }, []);

  const rows = useMemo<Row[]>(() => {
    const byShift = new Map(obligations.map((o) => [o.shift_id, o]));
    const placeNames = new Map(places.map((p) => [p.id, p.nome]));
    const contactNames = new Map(contacts.map((c) => [c.id, c.nome]));
    const contactPhones = new Map(contacts.map((c) => [c.id, normalizeBrazilianPhone(c.telefone)]));

    return shifts
      .filter((s) => s.status === "realizado" && matchesPlace(s.place_id, placeId))
      .flatMap((shift) => {
        const obligation = byShift.get(shift.id);
        if (!obligation || obligation.valor_devido === null) return [];
        if (!matchesPeriod(byForecast ? obligation.data_prevista : shift.data, period)) return [];

        const expected = Number(obligation.valor_devido);
        const balance = Math.max(0, Number(obligation.saldo ?? 0));
        const overdue = balance > 0 && isOverdue(obligation.data_prevista);
        const contactName = obligation.responsavel_contact_id
          ? contactNames.get(obligation.responsavel_contact_id) ?? null
          : null;

        return [
          {
            shift,
            obligation,
            placeName: placeNames.get(shift.place_id) ?? "Local não informado",
            responsible: obligation.responsavel_contact_id
              ? `Contato · ${contactName ?? "não informado"}`
              : `Local · ${placeNames.get(obligation.responsavel_place_id ?? "") ?? "não informado"}`,
            responsibleName: contactName,
            whatsappPhone: obligation.responsavel_contact_id
              ? contactPhones.get(obligation.responsavel_contact_id) ?? null
              : null,
            expected,
            received: Math.max(0, expected - balance),
            balance,
            isOverdue: overdue,
          },
        ];
      });
  }, [contacts, obligations, places, shifts, period, placeId, byForecast]);

  const visible = useMemo(() => {
    if (filter === "todos") return [...rows].sort(byOpenBalanceAndDueDate);
    if (filter === "pagos") return rows.filter(({ balance }) => balance === 0);
    return rows
      .filter(({ balance, isOverdue }) => balance > 0 && isOverdue === (filter === "atrasados"))
      .sort(byDueDate);
  }, [filter, rows]);

  const totals = useMemo(
    () =>
      visible.reduce(
        (r, row) => ({
          expected: r.expected + row.expected,
          received: r.received + row.received,
          balance: r.balance + row.balance,
        }),
        { expected: 0, received: 0, balance: 0 }
      ),
    [visible]
  );

  // Counts for filter pills
  const counts = useMemo(() => {
    let pagos = 0;
    let atrasados = 0;
    let aVencer = 0;
    for (const r of rows) {
      if (r.balance === 0) pagos++;
      else if (r.isOverdue) atrasados++;
      else aVencer++;
    }
    return { todos: rows.length, atrasados, aVencer, pagos };
  }, [rows]);

  const groupedOverdue = useMemo(
    () =>
      groupOverdueByPhone(
        rows
          .filter((row) => row.isOverdue && row.whatsappPhone)
          .map((row) => ({
            phone: row.whatsappPhone,
            responsibleName: row.responsibleName ?? row.placeName,
            shiftDate: row.shift.data,
            placeName: row.placeName,
            balance: row.balance,
            daysOverdue: Math.max(0, daysSinceIso(row.obligation.data_prevista)),
          })),
      ),
    [rows],
  );

  useEffect(() => {
    if (loading) return;
    const el = filterScrollRef.current;
    if (!el) return;

    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const maxScroll = el.scrollWidth - el.clientWidth;
        const nextLeft = el.scrollLeft > 2;
        const nextRight = maxScroll > 2 && el.scrollLeft < maxScroll - 2;
        setFilterScroll((prev) =>
          prev.left === nextLeft && prev.right === nextRight
            ? prev
            : { left: nextLeft, right: nextRight },
        );
      });
    };

    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(el);

    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [statement, loading, counts.todos, counts.atrasados, counts.aVencer, counts.pagos]);

  function scrollFilters(direction: "left" | "right") {
    const el = filterScrollRef.current;
    if (!el) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = Math.max(140, Math.round(el.clientWidth * 0.65));
    el.scrollBy({
      left: direction === "right" ? step : -step,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }

  const selectedInline = rows.find(({ shift }) => shift.id === inlineShiftId);
  const inlineRemaining = selectedInline?.balance ?? 0;
  const inlineAmountValue = Number(inlineAmount);
  const inlineAmountMissing = inlineAmount.trim() === "" || !Number.isFinite(inlineAmountValue) || inlineAmountValue <= 0;
  const inlineButtonDisabled =
    hideInline || inlineSaving || !selectedInline || inlineRemaining === 0 || inlineAmountMissing || !inlineDate;
  // O que falta para habilitar o "Registrar" (nunca regra financeira: só orientação).
  const inlineMissingHint = !selectedInline
    ? "Escolha o plantão com saldo em aberto para registrar o pagamento."
    : hideInline
      ? "Mostre o valor para conferir antes de registrar."
      : inlineRemaining === 0
        ? "Este plantão não tem saldo em aberto."
        : inlineAmountMissing || !inlineDate
          ? "Informe o valor e a data do pagamento."
          : "";
  const today = bahiaTodayIso();
  const registered = payments.filter((p) => p.status === "registrado" && p.data_pagamento <= today);

  useEffect(() => {
    if (statement || loading || autoOpenedRef.current || !openObligationId) return;
    const target = rows.find(({ obligation }) => obligation.id === openObligationId);
    if (!target) return;

    const timer = window.setTimeout(() => {
      autoOpenedRef.current = true;
      setRevealed(null);
      setModalRow(target);
      setModalAmount(target.balance > 0 ? target.balance.toFixed(2) : "");
      setModalDate(bahiaTodayIso());
      setModalError("");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [statement, loading, openObligationId, rows]);

  // Modal actions
  function openPaymentModal(row: Row) {
    setRevealed(null);
    setModalRow(row);
    setModalAmount(row.balance > 0 ? row.balance.toFixed(2) : "");
    setModalDate(bahiaTodayIso());
    setModalError("");
  }

  function closePaymentModal() {
    setRevealed(null);
    setModalRow(null);
    setModalAmount("");
    setModalError("");
  }

  async function handleModalSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hideModal || !modalRow || modalSubmittingRef.current) return;

    setModalError("");
    const value = Number(modalAmount);

    if (!Number.isFinite(value) || value <= 0) {
      setModalError("Informe um valor positivo para o pagamento.");
      return;
    }

    if (value > modalRow.balance) {
      setModalError("O valor não pode exceder o saldo restante.");
      return;
    }

    if (!modalDate) {
      setModalError("Informe a data do pagamento.");
      return;
    }

    if (modalDate > bahiaTodayIso()) {
      setModalError("Data de recebimento não pode ser futura.");
      return;
    }

    modalSubmittingRef.current = true;
    setModalSaving(true);
    try {
      await createPayment({
        obligation_id: modalRow.obligation.id,
        valor: value,
        data_pagamento: modalDate,
      });
      closePaymentModal();
      setConfirmation(
        value === modalRow.balance
          ? "Plantão quitado. Recebimento registrado."
          : "Recebimento registrado. Saldo atualizado."
      );
      await load();
    } catch (e: unknown) {
      setModalError(e instanceof Error ? e.message : "Não foi possível registrar o pagamento.");
    } finally {
      modalSubmittingRef.current = false;
      setModalSaving(false);
    }
  }

  // Inline submit (general form)
  async function handleInlineSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hideInline || inlineSaving) return;
    setInlineError("");
    const value = Number(inlineAmount);

    if (!inlineDate) {
      setInlineError("Informe a data do pagamento.");
      return;
    }

    if (inlineDate > bahiaTodayIso()) {
      setInlineError("Data de recebimento não pode ser futura.");
      return;
    }

    if (!selectedInline || !Number.isFinite(value) || value <= 0 || value > inlineRemaining) {
      setInlineError("Informe um valor positivo, até o saldo restante da obrigação.");
      return;
    }

    setInlineSaving(true);
    try {
      await createPayment({
        obligation_id: selectedInline.obligation.id,
        valor: value,
        data_pagamento: inlineDate,
      });
      setRevealed(null);
      setInlineAmount("");
      setConfirmation("Recebimento registrado. Saldo atualizado.");
      setInlineShiftId("");
      await load();
    } catch (e: unknown) {
      setInlineError(e instanceof Error ? e.message : "Não foi possível registrar o pagamento.");
    } finally {
      setInlineSaving(false);
    }
  }

  async function cancel(payment: Payment) {
    if (!window.confirm("Cancelar este pagamento? O valor voltará ao saldo da obrigação.")) return;
    try {
      await removePayment(payment.id);
      await load();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Não foi possível cancelar o pagamento.");
    }
  }

  function exportCsv() {
    if (valuesHidden && !window.confirm("O arquivo inclui os valores ocultos. Exportar mesmo assim?")) return;
    const extrato: ExtratoRow[] = visible.map(
      ({ shift, obligation, placeName, responsible, expected, received, balance, isOverdue: overdue }) => ({
        dataPlantao: shift.data,
        local: placeName,
        tipo: null,
        statusPlantao: shift.status,
        responsavel: responsible,
        dataPrevista: obligation.data_prevista,
        valorPrevisto: expected,
        valorRecebido: received,
        saldo: balance,
        atrasado: overdue,
      })
    );
    downloadExtratoCsv(extratoFilename(), buildExtratoCsv(extrato));
  }

  if (loading) {
    return <PaymentsSkeleton />;
  }

  if (loadError) {
    return (
      <div className="space-y-4 p-5">
        <p role="alert">{loadError}</p>
        <Button type="button" onClick={() => {
          setLoading(true);
          void load().catch(() => setLoadError("Não foi possível carregar os recebimentos."));
        }}>Tentar novamente</Button>
      </div>
    );
  }

  if (statement) {
    const { entries, total } = receivedInPeriod(payments, obligations, shifts, today, period, placeId);
    const names = new Map(places.map((place) => [place.id, place.nome]));
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-5">
        <Link className="inline-flex min-h-[44px] items-center gap-1 font-medium text-primary"
          href={{ pathname: "/pagamentos", query: { period, placeId, filter: "todos" } }}>
          <ChevronLeft aria-hidden="true" className="size-4" /> A receber por plantão
        </Link>
        <h1 className="text-2xl font-bold">Recebimentos por data</h1>
        <FinanceFilters periodLabel="Mês do pagamento" period={period} placeId={placeId} places={places}
          onPeriodChange={setPeriod} onPlaceChange={setPlaceId} />
        <section aria-live="polite" className="rounded-2xl border border-primary/25 bg-primary/5 p-4">
          <h2 className="text-sm font-medium">{receivedLabel(period)}</h2>
          <p className="valor-sensivel text-2xl font-bold tabular-nums">{money.format(total)}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {entries.length} {entries.length === 1 ? "pagamento" : "pagamentos"} · Inclui parcelas de plantões de outros meses.
          </p>
        </section>
        {entries.length === 0 && <p>Nenhum pagamento registrado neste período e local.</p>}
        <ul className="divide-y rounded-2xl bg-card px-4">
          {entries.map(({ payment, shift }) => {
            const details = (
              <div className="flex flex-wrap items-center justify-between gap-2 py-4">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{shift ? names.get(shift.place_id) ?? "Local não informado" : "Plantão indisponível"}</p>
                  <p className="text-sm">Recebido em {formatDate(payment.data_pagamento)}</p>
                  {shift && <p className="text-sm text-muted-foreground">Plantão de {formatDate(shift.data)}</p>}
                </div>
                <span className="valor-sensivel font-bold tabular-nums text-primary">{money.format(Number(payment.valor))}</span>
              </div>
            );
            return (
              <li key={payment.id}>
                {shift ? (
                  <Link className="block rounded-lg hover:bg-muted focus-visible:ring-2"
                    href={{ pathname: '/calendario/plantao/' + shift.id, query: { pagamento: payment.id } }}>
                    {details}
                  </Link>
                ) : details}
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const filters: [Filter, string, number][] = [
    ["todos", "Todos", counts.todos],
    ["atrasados", "Atrasados", counts.atrasados],
    ["a-vencer", "A vencer", counts.aVencer],
    ["pagos", "Pagos", counts.pagos],
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-4 sm:px-6 text-foreground">
      {confirmation && (
        <div
          role="status"
          aria-live="polite"
          className="motion-success fixed bottom-24 left-4 right-4 z-50 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-semibold text-foreground shadow-lg sm:left-auto sm:right-6 sm:max-w-sm"
        >
          {confirmation}
        </div>
      )}
      {/* Page Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">A receber</h1>
        <Button
          type="button"
          variant="outline"
          className="h-11 min-h-[44px] gap-2 font-medium"
          onClick={exportCsv}
          disabled={visible.length === 0}
          data-tour="receber-exportar"
        >
          <Download className="size-4" />
          Exportar CSV
        </Button>
      </header>

      {/* Period & Place Filter Bar + Statement Summary */}
      <div className="space-y-3">
        <details className="group rounded-xl border bg-card px-3">
          <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 text-sm">
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 group-open:rotate-90" />
            <span className="font-semibold">Filtros</span>
            <span className="min-w-0 truncate text-muted-foreground">
              {period === ALL_PERIODS ? "Todos os meses" : (byForecast ? "Previsão " : "Plantões ") + formatPeriodLabel(period)}
              {" · "}{places.find((place) => place.id === placeId)?.nome ?? "Todos os locais"}
            </span>
          </summary>
          <div className="pb-3">
            <label className="flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-primary" checked={byForecast}
                onChange={(event) => setByForecast(event.target.checked)} />
              Filtrar pela data prevista
            </label>
            <FinanceFilters
              periodLabel={byForecast ? "Mês previsto para receber" : "Mês do plantão"}
              period={period}
              placeId={placeId}
              places={places}
              onPeriodChange={setPeriod}
              onPlaceChange={setPlaceId}
            />
          </div>
        </details>

        <section data-tour="receber-resumo" aria-labelledby="receivables-summary-title">
          <h2 id="receivables-summary-title" className="sr-only">
            Resumo dos plantões selecionados
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-live="polite">
            <div className="col-span-2 rounded-xl border border-amber-500/35 bg-amber-500/5 p-3 sm:col-span-1">
              <p className="flex items-center gap-1 text-sm font-medium">
                <CircleAlert className="size-4" aria-hidden="true" />
                {filter === "atrasados" ? "Em atraso" : filter === "a-vencer" ? "A vencer" : "Ainda falta receber"}
              </p>
              <p className="valor-sensivel text-xl font-bold tabular-nums">{money.format(totals.balance)}</p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="flex items-center gap-1 text-sm"><ArrowDownToLine className="size-4" /> Já recebido</p>
              <p className="valor-sensivel break-words font-bold tabular-nums">{money.format(totals.received)}</p>
            </div>
            <div className="rounded-xl border bg-card p-3">
              <p className="flex items-center gap-1 text-sm"><WalletCards className="size-4" /> Total dos plantões</p>
              <p className="valor-sensivel break-words font-bold tabular-nums">{money.format(totals.expected)}</p>
            </div>
          </div>
          <Link className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-primary"
            href={{ pathname: "/pagamentos", query: { period, placeId, filter: "recebidos" } }}>
            Recebimentos por data <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </section>
      </div>

      {/* Receivables List Section */}
      <section data-tour="receber-lista" className="space-y-5" aria-labelledby="receivables-title">
        {/* Section Header & Status Tabs */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="receivables-title" className="text-xl font-bold tracking-tight">
              Plantões selecionados
            </h2>
            <p className="text-sm text-muted-foreground">
              {visible.length} {visible.length === 1 ? "registro encontrado" : "registros encontrados"}
            </p>
          </div>

          {/* Filter Pills with >= 44px Touch Targets */}
          <div className="relative min-w-0">
            <div
              ref={filterScrollRef}
              className="flex gap-2 overflow-x-auto pb-1 text-sm no-scrollbar"
              role="group"
              aria-label="Filtrar recebimentos por status"
            >
              {filters.map(([val, label, count]) => {
                const active = filter === val;
                return (
                  <Button
                    key={val}
                    type="button"
                    variant={active ? "default" : "outline"}
                    className="h-11 min-h-[44px] shrink-0 gap-2 px-4 font-medium"
                    onClick={() => setFilter(val)}
                    aria-pressed={active}
                  >
                    <span>{label}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {count}
                    </span>
                  </Button>
                );
              })}
            </div>

            {filterScroll.left && (
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pb-1 pr-6 bg-gradient-to-r from-background/95 via-background/85 to-transparent">
                <button
                  type="button"
                  onClick={() => scrollFilters("left")}
                  aria-label="Rolar filtros para a esquerda"
                  className="pointer-events-auto inline-flex size-11 min-h-[44px] min-w-[44px] items-center justify-start rounded-full text-foreground cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex size-8 items-center justify-center rounded-full border border-muted-foreground/25 bg-card/95 shadow-sm transition-colors hover:bg-muted">
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </span>
                </button>
              </div>
            )}

            {filterScroll.right && (
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pb-1 pl-6 bg-gradient-to-l from-background/95 via-background/85 to-transparent">
                <button
                  type="button"
                  onClick={() => scrollFilters("right")}
                  aria-label="Rolar filtros para a direita"
                  className="pointer-events-auto inline-flex size-11 min-h-[44px] min-w-[44px] items-center justify-end rounded-full text-foreground cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex size-8 items-center justify-center rounded-full border border-muted-foreground/25 bg-card/95 shadow-sm transition-colors hover:bg-muted">
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {(filter === "todos" || filter === "atrasados") && groupedOverdue.length > 0 && (
          <div
            aria-labelledby="grouped-whatsapp-title"
            className="rounded-2xl border border-success/30 bg-success/10 p-4 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-success/15 text-emerald-700 dark:text-emerald-400 ring-1 ring-success/25">
                <MessageCircle className="size-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <h3 id="grouped-whatsapp-title" className="text-sm font-bold tracking-tight text-foreground">
                    Cobrança agrupada por WhatsApp
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Envie todos os plantões atrasados do mesmo responsável em uma única mensagem.
                  </p>
                </div>
                <ul className="space-y-2">
                  {groupedOverdue.map((group) => (
                    <li
                      key={group.phone}
                      className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{group.responsibleName}</p>
                        <p className="text-xs text-muted-foreground">
                          {group.items.length} plantões em atraso · Total{" "}
                          <span className="valor-sensivel tabular-nums font-semibold text-foreground">
                            {money.format(group.totalBalance)}
                          </span>
                        </p>
                      </div>
                      <a
                        href={group.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Cobrar ${group.responsibleName} no WhatsApp (${group.items.length} plantões em atraso)`}
                        className={cn(
                          buttonVariants({ variant: "default", size: "default" }),
                          "h-11 min-h-[44px] min-w-[44px] shrink-0 gap-2 px-4 font-semibold",
                        )}
                      >
                        <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                        <span>Cobrar no WhatsApp</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Content Body: EmptyState vs Card Grid */}
        {visible.length === 0 ? (
          rows.length === 0 && period === ALL_PERIODS && placeId === ALL_PLACES ? (
            <EmptyState
              icon={CreditCard}
              title="Nenhum recebimento encontrado"
              description="Registre um plantão realizado com valor devido para acompanhar seus recebimentos e saldos em aberto."
              action={
                <Link
                  href="/calendario?novo=1"
                  className={cn(buttonVariants({ variant: "default", size: "default" }), "h-11 min-h-[44px] gap-2 px-5 font-medium")}
                >
                  <Plus className="size-4" />
                  Registrar plantão
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={FilterX}
              title={
                filter === "pagos"
                  ? "Nenhum plantão pago encontrado"
                  : filter === "atrasados"
                  ? "Nenhum recebimento atrasado"
                  : filter === "a-vencer"
                  ? "Nenhum recebimento a vencer"
                  : "Nenhum recebimento no período"
              }
              description="Não há recebimentos correspondentes aos filtros selecionados. Tente ajustar o período ou o status."
              action={
                <Button
                  variant="outline"
                  className="h-11 min-h-[44px] px-5 font-medium"
                  onClick={() => {
                    setByForecast(false);
                    setFilter("todos");
                    setPeriod(ALL_PERIODS);
                    setPlaceId(ALL_PLACES);
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          )
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visible.map((row) => {
              const { shift, obligation, placeName, responsible, whatsappPhone, expected, received, balance, isOverdue: overdue } = row;
              const isPaid = balance === 0;
              const chargeUrl =
                overdue && whatsappPhone
                  ? buildWhatsAppUrl(
                      whatsappPhone,
                      buildChargeMessage({
                        placeName,
                        shiftDate: shift.data,
                        balance,
                        daysOverdue: daysSinceIso(obligation.data_prevista),
                      }),
                    )
                  : null;

              return (
                <article
                  key={obligation.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-card p-4 sm:p-5 transition-colors ${
                    overdue
                      ? "border-destructive/40 bg-destructive/5"
                      : isPaid
                      ? "border-border/60 bg-muted/20"
                      : "border-border/80"
                  }`}
                >
                  <div>
                    {/* Top Row: Meta and Status Badge */}
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1 break-words">
                        {obligation.responsavel_contact_id || obligation.responsavel_place_id !== shift.place_id ? (
                          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <User className="size-3.5 shrink-0" />
                            {responsible}
                          </p>
                        ) : null}
                        <h3 className="text-base font-bold tracking-tight text-foreground">{placeName}</h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Calendar className="size-3.5 shrink-0" />
                            <span>
                              Plantão de {formatDate(shift.data)} · {shift.hora_inicio.slice(0, 5)}–{shift.hora_fim.slice(0, 5)}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                            {shift.hora_inicio >= "18:00" || shift.hora_inicio < "06:00" ? (
                              <Moon className="size-3 text-indigo-500" />
                            ) : (
                              <Sun className="size-3 text-amber-500" />
                            )}
                            <span>{shift.hora_inicio >= "18:00" || shift.hora_inicio < "06:00" ? "Noturno" : "Diurno"}</span>
                          </span>
                        </div>
                      </div>

                      <FinancialStatusBadge status="realizado" isOverdue={overdue} balance={balance} />
                    </div>

                    <p className={cn("mt-2 text-sm", overdue && "font-semibold text-destructive")}>
                      Data prevista · {formatDate(obligation.data_prevista)}
                    </p>
                    {received > 0 && !isPaid && (
                      <p className="text-sm text-muted-foreground">
                        Recebido <span className="valor-sensivel">{money.format(received)}</span> de{" "}
                        <span className="valor-sensivel">{money.format(expected)}</span>
                      </p>
                    )}

                    {/* Balance and Shift Link */}
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-muted-foreground">{isPaid ? "Recebido" : "Saldo restante"}</p>
                        <p
                          className={`valor-sensivel text-lg font-bold tabular-nums tracking-tight ${
                            isPaid
                              ? "text-muted-foreground"
                              : overdue
                              ? "text-destructive"
                              : "text-foreground"
                          }`}
                        >
                          {money.format(isPaid ? received : balance)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                        {chargeUrl && (
                          <a
                            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-md text-sm font-semibold text-emerald-700 transition-colors hover:underline dark:text-emerald-400"
                            href={chargeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                            <span>Cobrar no WhatsApp</span>
                          </a>
                        )}
                        <Link
                          className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-primary hover:underline"
                          href={`/calendario/plantao/${shift.id}`}
                        >
                          <span>Ver plantão</span>
                          <ArrowUpRight className="size-4" />
                        </Link>
                      </div>
                    </div>

                    {/* Registered Payments History */}
                    {registered.filter((p) => p.obligation_id === obligation.id).length > 0 && (
                      <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                          Pagamentos registrados
                        </p>
                        {registered
                          .filter((p) => p.obligation_id === obligation.id)
                          .map((payment) => (
                            <div
                              key={payment.id}
                              className="flex flex-wrap items-center justify-between gap-x-2 rounded-lg bg-background px-3 py-1.5 text-xs text-muted-foreground"
                            >
                              <span>
                                <span className="valor-sensivel">{money.format(Number(payment.valor))}</span> em {formatDate(payment.data_pagamento)}
                              </span>
                              <Link
                                href={{ pathname: `/calendario/plantao/${shift.id}`, query: { pagamento: payment.id } }}
                                scroll={false}
                                className="inline-flex min-h-[44px] items-center text-primary hover:underline"
                              >
                                Comprovante
                              </Link>
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-11 min-h-[44px] px-3 text-xs font-medium text-destructive hover:bg-destructive/10 cursor-pointer"
                                onClick={() => void cancel(payment)}
                              >
                                Cancelar
                              </Button>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Quick-Action Button "Receber" */}
                  <div className="mt-2">
                    {balance > 0 ? (
                      <Button
                        type="button"
                        className="h-11 min-h-[44px] w-full gap-2 font-semibold"
                        onClick={() => openPaymentModal(row)}
                      >
                        <DollarSign className="size-4.5" />
                        Registrar recebimento
                      </Button>
                    ) : (
                      <div className="flex h-11 min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-emerald-500/10 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="size-4" />
                        Totalmente quitado
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* General Payment Registration Bar (Collapsible / Backward-Compatible) */}
      <section data-tour="receber-rapido" className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5">
        <h2 className="text-base font-semibold tracking-tight">Registrar pagamento rápido</h2>
        <form onSubmit={handleInlineSubmit} className="mt-4 grid gap-4 sm:grid-cols-[1fr_160px_170px_auto] sm:items-end">
          <label className="grid gap-1.5 text-sm font-medium">
            <span>Plantão com saldo em aberto</span>
            <Select
              className="h-11 min-h-[44px] text-base md:text-sm font-normal"
              value={inlineShiftId}
              onChange={(e) => {
                setInlineShiftId(e.target.value);
                const found = rows.find((r) => r.shift.id === e.target.value);
                setRevealed(null);
                setInlineAmount(found ? found.balance.toFixed(2) : "");
              }}
            >
              <option value="">Selecione um plantão</option>
              {rows
                .filter((r) => r.balance > 0)
                .map(({ shift, placeName, balance }) => (
                  <option key={shift.id} value={shift.id}>
                    {formatDate(shift.data)} · {placeName} · {valuesHidden ? "Saldo oculto" : `Saldo ${money.format(balance)}`}
                  </option>
                ))}
            </Select>
          </label>

          {hideInline ? (
            <Button type="button" variant="outline" className="min-h-[44px]" disabled={!selectedInline} onClick={() => setRevealed("inline")}>
              Mostrar valor
            </Button>
          ) : (
            <div className="grid gap-1.5 text-sm font-medium">
              <div className="flex items-center justify-between">
                <label htmlFor="inline-amount">Valor (R$)</label>
                {valuesHidden && (
                  <button type="button" className="min-h-[44px] px-2 text-primary" onClick={() => setRevealed(null)}>
                    Ocultar
                  </button>
                )}
              </div>
              <Input
                id="inline-amount"
                type="number"
                min="0.01"
                max={inlineRemaining || undefined}
                step="0.01"
                value={inlineAmount}
                onChange={(e) => setInlineAmount(e.target.value)}
                placeholder="0,00"
                className="h-11 min-h-[44px] text-base md:text-sm font-normal"
              />
            </div>
          )}

          <label className="grid gap-1.5 text-sm font-medium">
            <span>Data de recebimento</span>
            <Input
              type="date"
              value={inlineDate}
              max={bahiaTodayIso()}
              onChange={(e) => setInlineDate(e.target.value)}
              className="h-11 min-h-[44px] text-base md:text-sm font-normal"
            />
          </label>

          <Button
            type="submit"
            className="h-11 min-h-[44px] rounded-xl px-6 font-medium"
            disabled={inlineButtonDisabled}
            aria-describedby="inline-submit-hint"
          >
            {inlineSaving ? "Salvando..." : "Registrar"}
          </Button>
        </form>
        <p
          id="inline-submit-hint"
          aria-live="polite"
          className={cn("mt-2 text-sm text-muted-foreground", !(inlineButtonDisabled && inlineMissingHint) && "sr-only")}
        >
          {inlineButtonDisabled ? inlineMissingHint : ""}
        </p>
        {inlineError && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {inlineError}
          </p>
        )}
      </section>

      {/* Quick-Action "Receber" Modal / Mobile Drawer (z-50) */}
      {modalRow && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
          style={
            activeModalViewport
              ? { paddingBottom: `${activeModalViewport.bottom}px`, paddingTop: `${activeModalViewport.top}px` }
              : undefined
          }
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !modalSaving) closePaymentModal();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !modalSaving) closePaymentModal();
          }}
        >
          <div
            ref={paymentModalRef}
            tabIndex={-1}
            className="max-h-folha overflow-y-auto w-full max-w-md rounded-t-2xl border border-border bg-card p-5 sm:p-6 shadow-xl text-card-foreground sm:rounded-2xl pb-[max(1.5rem,env(safe-area-inset-bottom))] animate-in fade-in duration-200"
            style={activeModalViewport ? { maxHeight: `${activeModalViewport.height}px` } : undefined}
          >
            {/* Mobile drag handle indicator */}
            <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-muted-foreground/30 sm:hidden" />

            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="payment-modal-title" className="text-xl font-bold tracking-tight text-foreground">
                  Registrar recebimento
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {modalRow.placeName} · Plantão de {formatDate(modalRow.shift.data)}
                </p>
              </div>
              <button
                type="button"
                disabled={modalSaving}
                onClick={closePaymentModal}
                aria-label="Fechar modal"
                className="inline-flex size-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="size-5" />
              </button>
            </div>

            {/* Summary Box */}
            <div className="mt-4 rounded-xl bg-muted/40 p-3.5 text-sm space-y-1">
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Valor previsto:</span>
                <span className="valor-sensivel">{money.format(modalRow.expected)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Já recebido:</span>
                <span className="valor-sensivel text-emerald-600 dark:text-emerald-400 font-medium">
                  {money.format(modalRow.received)}
                </span>
              </div>
              <div className="flex justify-between border-t border-border/80 pt-1.5 font-bold text-foreground">
                <span>Saldo em aberto:</span>
                <span className="valor-sensivel text-amber-600 dark:text-amber-400">{money.format(modalRow.balance)}</span>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleModalSubmit} className="mt-5 space-y-4">
              {hideModal ? (
                <Button type="button" variant="outline" className="min-h-[44px] w-full" onClick={() => setRevealed("modal")}>
                  Mostrar valor para conferir
                </Button>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="modal-amount" className="text-sm font-semibold text-foreground">
                      Valor a receber (R$)
                    </label>
                    <button
                      type="button"
                      className="min-h-[44px] text-xs font-semibold text-primary hover:underline cursor-pointer"
                      onClick={() => setModalAmount(modalRow.balance.toFixed(2))}
                    >
                      Valor integral
                    </button>
                  </div>
                  <Input
                    id="modal-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={modalRow.balance}
                    required
                    autoFocus
                    value={modalAmount}
                    onChange={(e) => setModalAmount(e.target.value)}
                    placeholder="0,00"
                    className="h-11 min-h-[44px] text-base md:text-sm font-semibold text-lg"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="modal-date" className="text-sm font-semibold text-foreground">
                  Data do pagamento
                </label>
                <Input
                  id="modal-date"
                  type="date"
                  required
                  value={modalDate}
                  max={bahiaTodayIso()}
                  onChange={(e) => setModalDate(e.target.value)}
                  className="h-11 min-h-[44px] text-base md:text-sm"
                />
              </div>

              {modalError && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {modalError}
                </p>
              )}

              <div className="flex gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={modalSaving}
                  onClick={closePaymentModal}
                  className="h-11 min-h-[44px] flex-1 font-medium"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={modalSaving || hideModal}
                  className="h-11 min-h-[44px] flex-1 font-semibold"
                >
                  {modalSaving ? "Salvando..." : "Confirmar"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PageTour id="receber" steps={TOURS.receber} ready={!modalRow} />
    </div>
  );
}

