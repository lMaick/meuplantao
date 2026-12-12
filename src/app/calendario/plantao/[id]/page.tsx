"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Calendar,
  Clock3,
  Check,
  CreditCard,
  Pencil,
  Trash2,
  User,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CardSkeleton } from "@/components/ui/skeletons";
import { Badge, FinancialStatusBadge, Card } from "@/components/ui/primitives";
import { getShift, saveShiftWithObligation, type Shift } from "@/lib/shifts";
import { financialAmounts, getShiftObligation, isOverdue, type Obligation } from "@/lib/obligations";
import { listPayments, removePayment, type Payment } from "@/lib/payments";
import { listPlaces, type Place } from "@/lib/places";
import { resolveRealizedDefaults } from "@/lib/shifts/place-defaults";
import { PaywallModal } from "@/components/subscription";
import { canCreateShift, useSubscription } from "@/lib/subscription";
import { useIsTwa } from "@/lib/twa/use-is-twa";
import { listContacts, type Contact } from "@/lib/contacts";
import { ShiftHandoffCard } from "@/components/shifts/shift-handoff-card";
import { HideValuesToggle, useValuesHidden } from "@/components/privacy/hide-values-toggle";
import { canRepassShift, HANDOFF_KIND_SHORT, isPendingHandoff } from "@/lib/shifts/handoff";
import {
  getShiftHandoff,
  removeShiftHandoff,
  setShiftHandoffResolved,
  upsertShiftHandoff,
  type ShiftHandoff,
  type ShiftHandoffInput,
} from "@/lib/shifts/handoffs-dal";
import { cn } from "cn";

const ShiftCostsCard = dynamic(
  () => import("@/components/shifts/shift-costs-card").then(module => module.ShiftCostsCard),
  { loading: () => <CardSkeleton lines={2} /> },
);
const PaymentReceipt = dynamic(
  () => import("@/components/payments/payment-receipt").then(module => module.PaymentReceipt),
);

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmtDate = (v: string) => new Date(`${v}T12:00:00`).toLocaleDateString("pt-BR");
const labels = { agendado: "Agendado", realizado: "Realizado", cancelado: "Cancelado" } as const;

type Detail = {
  shift: Shift;
  obligation: Obligation | null;
  payments: Payment[];
  place: string;
  /** Local completo (com valor e prazo padrão), para sugerir os dados do plantão realizado. */
  placeData: Place | null;
  responsible: string;
  contacts: Contact[];
  handoff: ShiftHandoff | null;
};

// Referência estável para rolar só quando a orientação aparecer.
function scrollToCancelHint(node: HTMLDivElement | null) {
  node?.scrollIntoView({ block: "nearest" });
}

export default function ShiftDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const valuesHidden = useValuesHidden();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [id, setId] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [cancelHintId, setCancelHintId] = useState<string | null>(null);
  if (!valuesHidden && cancelHintId !== null) setCancelHintId(null);
  const [notice, setNotice] = useState("");
  const [paywallOpen, setPaywallOpen] = useState(false);
  const router = useRouter();
  const paymentId = useSearchParams().get("pagamento");
  const isTwa = useIsTwa();
  const { trial } = useSubscription();
  // Trava síncrona: `busy` só muda no próximo render, e dois toques seguidos passariam.
  const confirmingRef = useRef(false);

  async function load(shiftId: string) {
    setState("loading");
    try {
      const shift = await getShift(shiftId);
      if (!shift) {
        setState("missing");
        return;
      }
      const [o, ps, places, contacts, handoff] = await Promise.all([
        getShiftObligation(shift.id),
        listPayments(),
        listPlaces(),
        listContacts(),
        getShiftHandoff(shift.id),
      ]);
      setDetail({
        shift,
        obligation: o,
        payments: o ? ps.filter((x) => x.obligation_id === o.id) : [],
        place: places.find((x) => x.id === shift.place_id)?.nome ?? "Local não encontrado",
        placeData: places.find((x) => x.id === shift.place_id) ?? null,
        responsible: o?.responsavel_place_id
          ? places.find((x) => x.id === o.responsavel_place_id)?.nome ?? "Local não encontrado"
          : contacts.find((x) => x.id === o?.responsavel_contact_id)?.nome ??
            (o ? "Contato não encontrado" : "Não informado"),
        contacts,
        handoff,
      });
      setState("ready");
    } catch {
      setState("error");
    }
  }

  useEffect(() => {
    void params.then((p) => {
      setId(p.id);
      void load(p.id);
    });
  }, [params]);

  useEffect(() => {
    if (state !== "ready") return;
    // Links antigos da ficha usavam #pagamento-<id>.
    const target = paymentId ? `pagamento-${paymentId}` : window.location.hash.slice(1).split("#")[0];
    if (!target.startsWith("pagamento-")) return;
    document.getElementById(target)?.scrollIntoView({ block: "center" });
  }, [state, id, paymentId]);

  async function cancelPaymentAction(payment: Payment) {
    if (valuesHidden) {
      setCancelHintId(payment.id);
      return;
    }
    if (!confirm(`Deseja cancelar o pagamento de ${brl.format(Number(payment.valor))}?`)) return;
    setBusy(payment.id);
    setMessage("");
    setNotice("");
    try {
      await removePayment(payment.id);
      await load(id);
    } catch {
      setMessage("Não foi possível cancelar o pagamento. Tente novamente.");
    } finally {
      setBusy("");
    }
  }

  // Mesmas regras do cartão "Esses plantões aconteceram?" do Início.
  async function confirmShiftAction() {
    if (!detail || detail.shift.status !== "agendado" || confirmingRef.current) return;
    if (trial && !canCreateShift(trial)) {
      if (isTwa) setPaywallOpen(true);
      else router.push("/assinatura");
      return;
    }
    const { shift: current, placeData } = detail;
    const editUrl = `/calendario?editar=${current.id}`;
    if (!placeData) {
      router.push(editUrl);
      return;
    }
    const defaults = resolveRealizedDefaults(current, placeData);
    const valor = defaults.valor === null ? null : Number(defaults.valor);
    if (!defaults.completo || valor === null || !Number.isFinite(valor) || valor <= 0) {
      // Falta valor ou prazo (ou o valor é zero): o formulário completo confirma.
      router.push(editUrl);
      return;
    }
    confirmingRef.current = true;
    setBusy("confirm_shift");
    setMessage("");
    setNotice("");
    try {
      await saveShiftWithObligation(current.id, {
        place_id: current.place_id,
        data: current.data,
        hora_inicio: current.hora_inicio,
        hora_fim: current.hora_fim,
        valor_previsto: valor,
        status: "realizado",
        data_prevista: defaults.dataPrevista,
        responsavel_place_id: defaults.responsavelTipo === "local" ? defaults.responsavelId : null,
        responsavel_contact_id: defaults.responsavelTipo === "contato" ? defaults.responsavelId : null,
        idempotency_key: null,
      });
      await load(id);
      // Sem o valor no texto: a mensagem não pode vazar com "Ocultar valores" ligado.
      setNotice("Plantão confirmado como realizado. O valor já entrou nos seus recebimentos.");
    } catch {
      setMessage("Não foi possível confirmar o plantão. Tente novamente.");
    } finally {
      confirmingRef.current = false;
      setBusy("");
    }
  }

  async function cancelShiftAction() {
    if (!detail) return;
    if (detail.payments.length > 0) return;
    if (!confirm("Tem certeza que deseja cancelar este plantão?")) return;
    setBusy("cancel_shift");
    setMessage("");
    setNotice("");
    try {
      await saveShiftWithObligation(detail.shift.id, {
        place_id: detail.shift.place_id,
        data: detail.shift.data,
        hora_inicio: detail.shift.hora_inicio,
        hora_fim: detail.shift.hora_fim,
        valor_previsto: null,
        status: "cancelado",
        data_prevista: null,
        responsavel_place_id: null,
        responsavel_contact_id: null,
      });
      await load(id);
    } catch {
      setMessage("Não foi possível cancelar o plantão. Tente novamente.");
    } finally {
      setBusy("");
    }
  }

  function ensureCanMutate(): boolean {
    if (trial && !canCreateShift(trial)) {
      if (isTwa) setPaywallOpen(true);
      else router.push("/assinatura");
      return false;
    }
    return true;
  }

  async function saveHandoffAction(input: ShiftHandoffInput) {
    if (!detail) return;
    setMessage("");
    setNotice("");
    const repass = canRepassShift(detail.payments.length > 0);
    if (input.kind === "repassado" && !repass.ok) throw new Error(repass.error);
    // Se repassou a colega e o plantão ainda está ativo, cancela primeiro via RPC atômica
    // para manter 100% da integridade financeira antes de gravar o histórico do repasse.
    if (input.kind === "repassado" && detail.shift.status !== "cancelado") {
      await saveShiftWithObligation(detail.shift.id, {
        place_id: detail.shift.place_id,
        data: detail.shift.data,
        hora_inicio: detail.shift.hora_inicio,
        hora_fim: detail.shift.hora_fim,
        valor_previsto: null,
        status: "cancelado",
        data_prevista: null,
        responsavel_place_id: null,
        responsavel_contact_id: null,
      });
    }
    await upsertShiftHandoff(input);
    await load(id);
    setNotice(
      input.kind === "repassado"
        ? `Plantão repassado para ${input.colleague_name} e marcado como cancelado na sua Agenda.`
        : `Registro de troca/repasse com ${input.colleague_name} salvo.`,
    );
  }

  async function toggleHandoffResolvedAction(resolved: boolean) {
    if (!detail) return;
    await setShiftHandoffResolved(detail.shift.id, resolved);
    await load(id);
    setNotice(resolved ? "Troca marcada como acertada." : "Troca reaberta como pendente de devolução.");
  }

  async function removeHandoffAction() {
    if (!detail) return;
    await removeShiftHandoff(detail.shift.id);
    await load(id);
    setNotice("Registro de troca/repasse removido.");
  }

  if (state === "loading") {
    return (
      <main
        className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6"
        role="status"
        aria-label="Carregando ficha do plantão..."
      >
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <ArrowLeft className="size-4" />
          <span>Voltar ao calendário</span>
        </div>
        <div className="space-y-3">
          <div className="h-4 w-28 animate-pulse rounded bg-muted" />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="h-8 w-56 animate-pulse rounded-lg bg-muted sm:w-72" />
              <div className="flex gap-2">
                <div className="h-6 w-24 animate-pulse rounded-full bg-muted" />
                <div className="h-6 w-24 animate-pulse rounded-full bg-muted" />
              </div>
            </div>
            <div className="h-11 w-36 animate-pulse rounded-lg bg-muted" />
          </div>
        </div>
        <CardSkeleton lines={4} />
        <CardSkeleton lines={3} />
      </main>
    );
  }

  if (state === "missing") {
    return (
      <main className="mx-auto max-w-xl space-y-4 px-4 py-12 text-center sm:px-6">
        <h1 className="text-2xl font-bold tracking-tight">Plantão não encontrado</h1>
        <p className="text-muted-foreground">Este plantão não existe ou não pertence à sua conta.</p>
        <Link
          href="/calendario"
          className={cn(buttonVariants({ variant: "default", size: "default" }), "min-h-[44px]")}
        >
          <ArrowLeft className="size-4" />
          Voltar ao calendário
        </Link>
      </main>
    );
  }

  if (state === "error" || !detail) {
    return (
      <main className="mx-auto max-w-xl space-y-4 px-4 py-12 text-center sm:px-6">
        <h1 className="text-2xl font-bold tracking-tight">Ficha do plantão</h1>
        <p role="alert" className="text-destructive">
          Não foi possível carregar as informações deste plantão.
        </p>
        <Button onClick={() => void load(id)} className="min-h-[44px]">
          Tentar novamente
        </Button>
      </main>
    );
  }

  const { shift, obligation: o } = detail;
  const amounts = financialAmounts(shift.status, o);
  const overdue = o?.data_prevista ? isOverdue(o.data_prevista) : false;
  const progress = amounts.expected ? Math.min(100, Math.max(0, (amounts.received / amounts.expected) * 100)) : 0;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 pb-24 sm:pb-12">
      {/* Botão de retorno com área de toque >= 44x44px */}
      <Link
        href="/calendario"
        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-sm font-medium text-primary hover:text-primary/80 transition-colors"
      >
        <ArrowLeft className="size-4" />
        <span>Voltar ao calendário</span>
      </Link>

      {/* Header com Badges Semânticos e Ações */}
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Ficha do plantão
        </p>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{detail.place}</h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Badge variant="neutral">{labels[shift.status]}</Badge>
              {shift.status === "realizado" ? (
                o ? (
                  <FinancialStatusBadge
                    status="realizado"
                    isOverdue={overdue}
                    balance={amounts.balance}
                  />
                ) : (
                  <Badge variant="warning" dot>
                    Sem obrigação
                  </Badge>
                )
              ) : (
                <FinancialStatusBadge status={shift.status} />
              )}
              {detail.handoff && (
                <Badge
                  variant={isPendingHandoff(detail.handoff) ? "warning" : "info"}
                  dot={isPendingHandoff(detail.handoff)}
                >
                  {HANDOFF_KIND_SHORT[detail.handoff.kind]} · {detail.handoff.colleague_name}
                </Badge>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/calendario?editar=${shift.id}`}
              className={cn(buttonVariants({ variant: "outline", size: "default" }), "min-h-[44px]")}
            >
              <Pencil className="size-4" />
              <span>Editar plantão</span>
            </Link>
            {shift.status === "agendado" && (
              <Button
                type="button"
                variant="default"
                size="default"
                disabled={busy !== ""}
                onClick={() => void confirmShiftAction()}
                className="min-h-[44px] w-full font-semibold sm:w-auto"
              >
                <Check className="size-4" />
                <span>{busy === "confirm_shift" ? "Confirmando..." : "Confirmar plantão realizado"}</span>
              </Button>
            )}
            {shift.status !== "cancelado" && detail.payments.length > 0 && (
              <p className="w-full text-sm text-muted-foreground">
                Este plantão tem histórico de pagamentos. Mesmo após um estorno, ele não pode ser cancelado ou excluído.
              </p>
            )}
            {shift.status !== "cancelado" && detail.payments.length === 0 && (
              <Button
                variant="ghost"
                size="default"
                disabled={busy === "cancel_shift"}
                onClick={() => void cancelShiftAction()}
                className="min-h-[44px] text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-4" />
                <span>{busy === "cancel_shift" ? "Cancelando..." : "Cancelar plantão"}</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 p-4 text-sm text-foreground"
        >
          <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {message && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Informações Cadastrais */}
      <section className="grid gap-3.5 sm:grid-cols-2">
        <Card className="p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-muted text-muted-foreground">
            <Calendar className="size-4" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Data</p>
            <p className="mt-0.5 font-semibold text-foreground">{fmtDate(shift.data)}</p>
          </div>
        </Card>
        <Card className="p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-muted text-muted-foreground">
            <Clock3 className="size-4" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Horário</p>
            <p className="mt-0.5 font-semibold text-foreground">
              {shift.hora_inicio.slice(0, 5)} – {shift.hora_fim.slice(0, 5)}
            </p>
          </div>
        </Card>
        <Card className="p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-muted text-muted-foreground">
            <Building2 className="size-4" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Local</p>
            <p className="mt-0.5 font-semibold text-foreground">{detail.place}</p>
          </div>
        </Card>
        <Card className="p-4 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-muted text-muted-foreground">
            <User className="size-4" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Responsável financeiro</p>
            <p className="mt-0.5 font-semibold text-foreground">{detail.responsible}</p>
          </div>
        </Card>
      </section>

      {/* Troca e Repasse com Colega */}
      <ShiftHandoffCard
        shift={shift}
        placeName={detail.place}
        hasPaymentHistory={detail.payments.length > 0}
        handoff={detail.handoff}
        contacts={detail.contacts}
        onContactCreated={(contact) =>
          setDetail((prev) =>
            prev
              ? {
                  ...prev,
                  contacts: prev.contacts.some((c) => c.id === contact.id)
                    ? prev.contacts
                    : [...prev.contacts, contact],
                }
              : prev,
          )
        }
        onSave={saveHandoffAction}
        onToggleResolved={toggleHandoffResolvedAction}
        onRemove={removeHandoffAction}
        onRequireEntitlement={ensureCanMutate}
      />

      {shift.status !== "cancelado" && (
        <ShiftCostsCard key={shift.id} shift={shift} onRequireEntitlement={ensureCanMutate} />
      )}

      {/* Seção Financeira e Progresso */}
      {shift.status !== "realizado" ? (
        <Card className="p-5">
          <h2 className="font-semibold tracking-tight">Financeiro</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {shift.status === "cancelado"
              ? "Plantões cancelados não geram saldo ou recebimento."
              : "Plantão agendado: o valor e a data prevista se tornam exigíveis após a realização."}
          </p>
        </Card>
      ) : !o ? (
        <Card className="border-dashed p-6 text-center">
          <h2 className="font-semibold text-foreground">Obrigação financeira ausente</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Este plantão realizado ainda não possui obrigação financeira vinculada.
          </p>
        </Card>
      ) : (
        <Card className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight">Resumo financeiro</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Data prevista para recebimento: {fmtDate(o.data_prevista)}
              </p>
            </div>
            <FinancialStatusBadge status="realizado" isOverdue={overdue} balance={amounts.balance} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-muted/40 p-3.5">
              <p className="text-xs text-muted-foreground font-medium">Valor devido</p>
              <p className="valor-sensivel mt-1 text-lg font-bold text-foreground">{brl.format(amounts.expected)}</p>
            </div>
            <div className="rounded-xl border border-border bg-muted/40 p-3.5">
              <p className="text-xs text-muted-foreground font-medium">Recebido</p>
              <p className="valor-sensivel mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {brl.format(amounts.received)}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-muted/40 p-3.5">
              <p className="text-xs text-muted-foreground font-medium">Saldo a receber</p>
              <p className={cn("valor-sensivel mt-1 text-lg font-bold", amounts.balance > 0 ? (overdue ? "text-destructive" : "text-amber-600 dark:text-amber-400") : "text-foreground")}>
                {brl.format(amounts.balance)}
              </p>
            </div>
          </div>

          {/* Barra de Progresso com Tokens Semânticos */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-medium">Progresso do recebimento</span>
              <span className="font-semibold">{Math.round(progress)}% recebido</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={Math.round(progress)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Progresso do recebimento: ${Math.round(progress)}%`}
              className="h-3 w-full overflow-hidden rounded-full bg-muted ring-1 ring-border/50"
            >
              <div
                className={cn(
                  "h-full transition-all duration-500 ease-out",
                  progress >= 100
                    ? "bg-emerald-500"
                    : overdue
                      ? "bg-destructive"
                      : "bg-primary"
                )}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Lista de Pagamentos e Ações */}
          <div className="space-y-3 pt-2">
            <h3 className="font-semibold text-sm">Histórico de pagamentos</h3>
            {detail.payments.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">Nenhum pagamento registrado até o momento.</p>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                {detail.payments.map((p) => (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-sm bg-card" id={`pagamento-${p.id}`} key={p.id}>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <CreditCard className="size-4 text-muted-foreground" />
                        <span className="valor-sensivel font-semibold">{brl.format(Number(p.valor))}</span>
                        {p.status === "cancelado" && <Badge variant="neutral">Cancelado</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">Pago em {fmtDate(p.data_pagamento)}</p>
                    </div>

                    {p.status === "registrado" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy === p.id}
                        onClick={() => void cancelPaymentAction(p)}
                        aria-describedby={valuesHidden && cancelHintId === p.id ? "cancel-payment-hint" : undefined}
                        aria-label={valuesHidden ? "Cancelar pagamento" : `Cancelar pagamento de ${brl.format(Number(p.valor))}`}
                        className="min-h-[44px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        {busy === p.id ? "Cancelando..." : "Cancelar pagamento"}
                      </Button>
                    )}
                    {p.status === "registrado" && valuesHidden && cancelHintId === p.id && (
                      <div
                        className="flex w-full scroll-mb-28 items-center gap-2 rounded-lg bg-muted p-2"
                        ref={scrollToCancelHint}
                      >
                        <HideValuesToggle />
                        <p id="cancel-payment-hint" role="status" className="text-sm">
                          Toque no olho para mostrar os valores. Confira o pagamento antes de cancelar.
                        </p>
                      </div>
                    )}
                    <div className="w-full">
                      <PaymentReceipt paymentId={p.id} readOnly={p.status === "cancelado"} onRequireEntitlement={ensureCanMutate} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {amounts.balance > 0 && (
              <div className="pt-2">
                <Link
                  href="/pagamentos"
                  className={cn(buttonVariants({ variant: "default", size: "default" }), "w-full sm:w-auto min-h-[44px]")}
                >
                  Registrar pagamento
                </Link>
              </div>
            )}
          </div>
        </Card>
      )}
      <PaywallModal open={paywallOpen} onClose={() => setPaywallOpen(false)} />
    </main>
  );
}
