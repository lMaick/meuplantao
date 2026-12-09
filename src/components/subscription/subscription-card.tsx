"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  CreditCard,
  Zap,
  ArrowRight,
  Clock,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  useSubscription,
  deriveVerifyFeedback,
  deriveSyncFeedback,
  type VerifyPayload,
  type SyncPayload,
} from "@/lib/subscription";
import { getSubscriptionPeriod, type SubscriptionMonths } from "@/lib/subscription/types";
import { useIsTwa } from "@/lib/twa/use-is-twa";
import { PlanPeriodSelector } from "./plan-period-selector";
import { cn } from "cn";

interface SubscriptionCardProps {
  className?: string;
  payment?: string | null;
  paymentId?: string | null;
}

export function SubscriptionCard({ className, payment, paymentId }: SubscriptionCardProps) {
  const isTwa = useIsTwa();
  const { trial, isLoading: isSubscriptionLoading, isUnconfirmed, refresh } = useSubscription();
  // Falha de leitura mostra "carregando", nunca um teste grátis inventado.
  const isLoading = isSubscriptionLoading || isUnconfirmed;
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [feedbackType, setFeedbackType] = useState<"info" | "success" | "error">("info");
  const [selectedMonths, setSelectedMonths] = useState<SubscriptionMonths>(1);
  const catalogVersion = trial?.catalogVersion;
  const selectedPeriod = getSubscriptionPeriod(selectedMonths, catalogVersion) ?? getSubscriptionPeriod(1, catalogVersion)!;

  useEffect(() => {
    if (isTwa || payment !== "success" || !paymentId) return;

    let cancelled = false;
    const verifyPayment = async () => {
      setFeedbackMessage("Confirmando seu pagamento com o Mercado Pago...");
      setFeedbackType("info");
      try {
        const response = await fetch(`/api/mercadopago/verify?payment_id=${encodeURIComponent(paymentId)}`, {
          headers: { Accept: "application/json" },
        });
        const payload = (await response.json()) as VerifyPayload;
        if (cancelled) return;
        if (!response.ok) throw new Error(payload.error || "Nao foi possivel confirmar o pagamento.");

        const feedback = deriveVerifyFeedback(payload);
        if (feedback.isProActive) {
          await refresh();
        }
        if (!cancelled) {
          setFeedbackMessage(feedback.message);
          setFeedbackType(feedback.type);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedbackMessage(err instanceof Error ? err.message : "Nao foi possivel confirmar o pagamento agora.");
          setFeedbackType("error");
        }
      }
    };

    void verifyPayment();
    return () => {
      cancelled = true;
    };
  }, [isTwa, payment, paymentId, refresh]);

  const handleSubscribe = async () => {
    if (isTwa) return;
    setIsProcessing(true);
    setFeedbackMessage(null);

    try {
      const response = await fetch("/api/mercadopago/checkout", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ months: selectedMonths }),
      });
      const payload = (await response.json()) as { init_point?: string; error?: string };
      if (!response.ok || !payload.init_point) throw new Error(payload.error || "Nao foi possivel iniciar o checkout.");
      window.location.href = payload.init_point;
      return;
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : "Nao foi possivel iniciar o checkout no momento. Tente novamente.";
      setFeedbackMessage(message);
      setFeedbackType("error");
      setIsProcessing(false);
      return;
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    setFeedbackMessage("Consultando pagamentos recentes no Mercado Pago...");
    setFeedbackType("info");

    try {
      const response = await fetch("/api/mercadopago/sync", {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const payload = (await response.json()) as SyncPayload;

      if (!response.ok) {
        throw new Error(payload.error || "Não foi possível verificar seu pagamento no momento.");
      }

      const feedback = deriveSyncFeedback(payload);
      if (feedback.isProActive || (payload.subscription_status === "expired" || payload.status === "expired")) {
        await refresh();
      }
      setFeedbackMessage(feedback.message);
      setFeedbackType(feedback.type);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : "Não foi possível verificar seu pagamento no momento. Tente novamente.";
      setFeedbackMessage(message);
      setFeedbackType("error");
    } finally {
      setIsSyncing(false);
    }
  };

  if (isLoading) {
    return (
      <Card className={cn("overflow-hidden p-6 space-y-6", className)}>
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-6 w-44 animate-pulse rounded-md bg-muted/70" />
            <div className="h-4 w-64 animate-pulse rounded-md bg-muted/50" />
          </div>
          <div className="h-7 w-24 animate-pulse rounded-full bg-muted/60" />
        </div>
        <div className="h-24 w-full animate-pulse rounded-xl bg-muted/40" />
        <div className="space-y-3">
          <div className="h-5 w-3/4 animate-pulse rounded-md bg-muted/50" />
          <div className="h-5 w-2/3 animate-pulse rounded-md bg-muted/50" />
          <div className="h-5 w-4/5 animate-pulse rounded-md bg-muted/50" />
        </div>
        <div className="h-12 w-full animate-pulse rounded-xl bg-muted/70" />
      </Card>
    );
  }

  const isWarning = trial ? trial.daysRemaining <= 3 && trial.isTrialing : false;

  if (isTwa) {
    return (
      <Card className={cn("overflow-hidden border-border/90 bg-card p-6 shadow-sm", className)}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-border/70 pb-5">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Acesso da Conta
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Consulte a situação de acesso da sua conta e acompanhe seus plantões.
            </p>
          </div>

          {trial && (
            <div className="shrink-0">
              {trial.isActive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                  <Sparkles className="size-3.5" />
                  Acesso Ativo
                </span>
              ) : trial.isExpired ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground border border-border">
                  <Clock className="size-3.5" />
                  Modo leitura
                </span>
              ) : (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border",
                    isWarning
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30"
                      : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
                  )}
                >
                  <Clock className="size-3.5" />
                  {trial.daysRemaining === 1
                    ? "1 dia restante de avaliação"
                    : `${trial.daysRemaining} dias restantes de avaliação`}
                </span>
              )}
            </div>
          )}
        </div>

        {trial?.isActive && (
          <div className="mt-5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-200">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div>
                <p className="font-semibold">
                  {trial.proDaysRemaining > 0 && (trial.proEndsAt ?? trial.currentPeriodEnd)
                    ? `Acesso completo ativo — ${trial.proDaysRemaining === 1 ? "1 dia restante" : `${trial.proDaysRemaining} dias restantes`} (até ${new Date((trial.proEndsAt ?? trial.currentPeriodEnd) as string).toLocaleDateString("pt-BR", { timeZone: "America/Bahia" })})`
                    : "Acesso completo ativo"}
                </p>
                <p className="mt-0.5 text-xs opacity-90">
                  Todos os recursos de gestão de plantões, locais, contatos e recebimentos estão liberados.
                </p>
              </div>
            </div>
          </div>
        )}

        {trial && !trial.isActive && (
          <div
            className={cn(
              "mt-5 rounded-xl p-4 text-sm border",
              trial.isExpired
                ? "bg-muted/40 border-border text-foreground"
                : isWarning
                ? "bg-amber-500/10 border-amber-500/25 text-amber-900 dark:text-amber-200"
                : "bg-emerald-500/10 border-emerald-500/25 text-emerald-900 dark:text-emerald-200",
            )}
          >
            <div className="flex items-start gap-3">
              <Clock
                className={cn(
                  "size-5 shrink-0 mt-0.5",
                  trial.isExpired
                    ? "text-muted-foreground"
                    : isWarning
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
              />
              <div>
                <p className="font-semibold">
                  {trial.isExpired
                    ? "Seu período de avaliação gratuita de 30 dias encerrou."
                    : `Você tem ${trial.daysRemaining} ${
                        trial.daysRemaining === 1 ? "dia restante" : "dias restantes"
                      } de avaliação gratuita.`}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {trial.isExpired
                    ? "Seu histórico, plantões registrados e saldos a receber permanecem disponíveis em modo leitura."
                    : "Aproveite os recursos do aplicativo durante o seu período de avaliação."}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Controle organizado</strong> de plantões, locais e contatos
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Alertas automáticos</strong> de atrasos e conciliação
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Extratos detalhados</strong> e exportação em CSV (RFC 4180)
            </span>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card data-twa-hide="true" className={cn("overflow-hidden border-border/90 bg-card p-6 shadow-sm", className)}>
      {/* Header section */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-border/70 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Assinatura & Plano
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
              <Sparkles className="size-3 text-emerald-600 dark:text-emerald-400" />
              Pro
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Gerencie seu plano e continue com controle financeiro cirúrgico dos seus plantões.
          </p>
        </div>

        {/* Current status pill */}
        {trial && (
          <div className="shrink-0">
            {trial.isActive ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                <Sparkles className="size-3.5" />
                Assinatura Ativa
              </span>
            ) : trial.isExpired ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/15 px-3 py-1 text-xs font-semibold text-destructive border border-destructive/30">
                <AlertTriangle className="size-3.5" />
                Trial Expirado
              </span>
            ) : (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border",
                  isWarning
                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30"
                    : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30",
                )}
              >
                <Clock className="size-3.5" />
                {trial.daysRemaining === 1
                  ? "1 dia restante de teste"
                  : `${trial.daysRemaining} dias restantes de teste`}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Pro Vigência Banner (MAI-126: dias restantes + vencimento cumulativo) */}
      {trial?.isActive && (
        <div className="mt-5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="font-semibold">
                {trial.proDaysRemaining > 0 && (trial.proEndsAt ?? trial.currentPeriodEnd)
                  ? `Plano Pro Ativo — ${trial.proDaysRemaining === 1 ? "1 dia restante" : `${trial.proDaysRemaining} dias restantes`} (até ${new Date((trial.proEndsAt ?? trial.currentPeriodEnd) as string).toLocaleDateString("pt-BR", { timeZone: "America/Bahia" })})`
                  : "Plano Pro Ativo"}
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Você pode estender ou renovar sua assinatura a qualquer momento; os novos dias serão somados à sua vigência atual.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Trial Status Banner */}
      {trial && !trial.isActive && (
        <div
          className={cn(
            "mt-5 rounded-xl p-4 text-sm border",
            trial.isExpired
              ? "bg-destructive/10 border-destructive/25 text-destructive dark:text-red-300"
              : isWarning
              ? "bg-amber-500/10 border-amber-500/25 text-amber-900 dark:text-amber-200"
              : "bg-emerald-500/10 border-emerald-500/25 text-emerald-900 dark:text-emerald-200",
          )}
        >
          <div className="flex items-start gap-3">
            {trial.isExpired ? (
              <AlertTriangle className="size-5 shrink-0 mt-0.5 text-destructive" />
            ) : (
              <Clock
                className={cn(
                  "size-5 shrink-0 mt-0.5",
                  isWarning ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400",
                )}
              />
            )}
            <div>
              <p className="font-semibold">
                {trial.isExpired
                  ? "Seu período de teste gratuito de 30 dias encerrou."
                  : `Você tem ${trial.daysRemaining} ${
                      trial.daysRemaining === 1 ? "dia restante" : "dias restantes"
                    } de teste gratuito.`}
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                {trial.isExpired
                  ? "Para continuar cadastrando novos plantões e acompanhando repasses sem interrupções, ative seu plano Pro."
                  : "Durante a avaliação, você pode cadastrar plantões e acompanhar seus repasses. A importação de escalas com IA está disponível no Pro."}
              </p>
              {trial.scheduledPro && (
                <p className="mt-2 font-medium">
                  Depois do teste, você tem {trial.scheduledPro.days === 1 ? "1 dia de Pro" : `${trial.scheduledPro.days} dias de Pro`},
                  {" "}até {new Date(trial.scheduledPro.endsAt).toLocaleDateString("pt-BR", { timeZone: "America/Bahia" })}.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pricing & Plan Details Box */}
      <div className="mt-6 rounded-2xl border border-border/80 bg-muted/20 p-5 sm:p-6 transition-all hover:border-border">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-primary">
              Plano Individual Clínico
            </span>
            <h3 className="text-2xl font-extrabold tracking-tight text-foreground">
              MeuPlantão Pro
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Organização financeira completa projetada exclusivamente para médicos plantonistas.
            </p>
          </div>

          <div className="flex items-baseline gap-1 bg-background/80 px-4 py-2.5 rounded-xl border border-border/60 shadow-2xs">
            <span className="text-xs font-semibold text-muted-foreground">R$</span>
            <span data-default-price={getSubscriptionPeriod(1, catalogVersion)!.price.toFixed(2).replace(".", ",")} className="text-3xl font-extrabold text-foreground font-mono tracking-tight">
              {selectedPeriod.price.toFixed(2).replace(".", ",")}
            </span>
            <span className="text-xs font-medium text-muted-foreground">/ {selectedPeriod.label.toLowerCase()}</span>
          </div>
        </div>

        {/* Benefits checklist */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Controle ilimitado</strong> de plantões, locais e contatos
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Alertas automáticos</strong> de atrasos e conciliação
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Extratos detalhados</strong> e exportação em CSV (RFC 4180)
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="size-4.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <span className="text-xs sm:text-sm text-foreground">
              <strong>Compra pré-paga:</strong> acesso por período fixo, sem renovação automática
            </span>
          </div>
        </div>

        <PlanPeriodSelector value={selectedMonths} onChange={setSelectedMonths} catalogVersion={catalogVersion} disabled={isProcessing || isSyncing} />

        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Compra avulsa pré-paga: você paga apenas pelo período selecionado. Sem renovação automática e
          sem cobranças recorrentes.
        </p>

        {/* Action Button & Feedback */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:flex-wrap">
          <Button
            onClick={handleSubscribe}
            disabled={isProcessing || isSyncing}
            size="lg"
            className="w-full sm:w-auto min-h-[44px] bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold shadow-md shadow-emerald-700/20 text-sm gap-2 active:scale-[0.99] transition-all touch-manipulation cursor-pointer"
          >
            {isProcessing ? (
              <span className="flex items-center gap-2">
                <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                Processando...
              </span>
            ) : trial?.isActive ? (
              <span className="flex items-center gap-2">
                <Zap className="size-4 fill-white" />
                Estender Plano Pro — {selectedPeriod.label}, R$ {selectedPeriod.price.toFixed(2).replace(".", ",")}
                <ArrowRight className="size-4" />
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Zap className="size-4 fill-white" />
                Assinar MeuPlantão Pro — plano {selectedPeriod.label}, R$ {selectedPeriod.price.toFixed(2).replace(".", ",")}
                <ArrowRight className="size-4" />
              </span>
            )}
          </Button>

          {/* Sincronizar pagamentos */}
          <Button
            type="button"
            variant="outline"
            onClick={handleSync}
            disabled={isSyncing || isProcessing}
            size="lg"
            className="w-full sm:w-auto min-h-[44px] border-border/80 hover:bg-muted/50 text-foreground font-semibold text-xs sm:text-sm gap-2 active:scale-[0.99] transition-all touch-manipulation cursor-pointer"
          >
            {isSyncing ? (
              <span className="flex items-center gap-2">
                <RefreshCw className="size-4 animate-spin text-primary" />
                Sincronizando...
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <RefreshCw className="size-4 text-muted-foreground" />
                {trial?.isActive ? "Sincronizar pagamentos" : "Já fez o pagamento? Sincronizar assinatura"}
              </span>
            )}
          </Button>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CreditCard className="size-4 text-muted-foreground shrink-0" />
            <span>PIX ou Cartão • Pagamento seguro via Mercado Pago</span>
          </div>
        </div>

        {feedbackMessage && (
          <div
            className={cn(
              "mt-4 rounded-xl border p-3 text-xs font-medium animate-in fade-in duration-200",
              feedbackType === "success"
                ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-300"
                : feedbackType === "error"
                ? "bg-destructive/10 border-destructive/20 text-destructive dark:text-red-300"
                : "bg-primary/10 border-primary/20 text-primary",
            )}
          >
            {feedbackMessage}
          </div>
        )}
      </div>

      {/* Trust guarantees footer */}
      <div className="mt-5 flex items-center justify-between text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
          Acesso por período fixo. Sem renovação automática.
        </span>
        <span>Sem cobranças recorrentes no cartão</span>
      </div>
    </Card>
  );
}
