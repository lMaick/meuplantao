"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Gem, RefreshCw, X } from "lucide-react";
import { cn } from "cn";
import { useSubscription } from "@/lib/subscription";
import type { TrialInfo } from "@/lib/subscription";
import { useIsTwa } from "@/lib/twa/use-is-twa";
import { browserStorage, isTourDone, markTourDone, PRO_PROMO_ID, TOUR_INICIO_DONE_EVENT } from "@/lib/tour/storage";

type DiamondState =
  | { kind: "checking" }
  | { kind: "pro"; until: string | null; days: number }
  | { kind: "trial"; days: number }
  | { kind: "expired" };

function formatDate(value: string | null): string | null {
  if (!value) return null;
  try {
    return new Date(value).toLocaleDateString("pt-BR", { timeZone: "America/Bahia" });
  } catch {
    return null;
  }
}

export function getDiamondState(trial: TrialInfo | null, isLoading: boolean, isUnconfirmed: boolean): DiamondState {
  if (!trial || isLoading || isUnconfirmed) return { kind: "checking" };
  if (trial.isActive) {
    return {
      kind: "pro",
      until: formatDate(trial.proEndsAt ?? trial.currentPeriodEnd ?? trial.trialEndsAt),
      days: trial.proDaysRemaining,
    };
  }
  if (trial.isExpired) return { kind: "expired" };
  return { kind: "trial", days: trial.daysRemaining };
}

function daysLabel(days: number): string {
  return days === 1 ? "1 dia" : `${days} dias`;
}

/**
 * Botão do topo (celular) com a situação da assinatura. Toque abre um balão
 * curto com o estado e o próximo passo.
 *
 * No app Android (TWA, Fase 1 da Play Store) o balão nunca mostra preço,
 * botão de compra ou caminho para pagamento externo: só a situação e um link
 * para Configurações.
 */
export function SubscriptionDiamond({ className }: { className?: string }) {
  const isTwa = useIsTwa();
  const { trial, isLoading, isUnconfirmed, refresh } = useSubscription();
  const [open, setOpen] = useState(false);
  // Balão do Pro aberto sozinho no fim das dicas do Início (só no site, uma vez).
  const [promo, setPromo] = useState(false);
  const panelId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const firstActionRef = useRef<HTMLAnchorElement & HTMLButtonElement>(null);
  const state = getDiamondState(trial, isLoading, isUnconfirmed);
  const promoEligible = !isTwa && (state.kind === "trial" || state.kind === "expired");
  const showPromo = promo && state.kind === "trial";

  useEffect(() => {
    if (!promoEligible) return;
    const onToursDone = () => {
      const storage = browserStorage();
      if (isTourDone(storage, PRO_PROMO_ID)) return;
      markTourDone(storage, PRO_PROMO_ID);
      setPromo(true);
      setOpen(true);
    };
    window.addEventListener(TOUR_INICIO_DONE_EVENT, onToursDone);
    return () => window.removeEventListener(TOUR_INICIO_DONE_EVENT, onToursDone);
  }, [promoEligible]);

  useEffect(() => {
    if (!open) return;
    firstActionRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const buttonLabel =
    state.kind === "checking"
      ? "Verificando assinatura"
      : state.kind === "pro"
      ? `Plano Pro ativo${state.until ? ` até ${state.until}` : ""}`
      : state.kind === "trial"
      ? isTwa
        ? `Período de avaliação: ${daysLabel(state.days)} restantes`
        : `Teste grátis: ${daysLabel(state.days)} restantes`
      : isTwa
      ? "Conta em modo leitura"
      : "Teste encerrado";

  const warn = state.kind === "trial" && state.days <= 3;
  const filled = state.kind === "pro" || state.kind === "trial";

  return (
    <div ref={wrapperRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-label={buttonLabel}
        aria-expanded={open}
        aria-controls={panelId}
        data-tour="assinatura"
        onClick={() => {
          setPromo(false);
          setOpen((v) => !v);
        }}
        className={cn(
          "relative grid size-11 min-h-[44px] min-w-[44px] place-items-center rounded-xl transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          state.kind === "checking" && "border border-border bg-background text-muted-foreground",
          filled && "bg-gradient-to-br from-emerald-600 to-teal-500 text-white shadow-md shadow-emerald-700/25",
          state.kind === "expired" &&
            (isTwa
              ? "border border-border bg-muted text-muted-foreground"
              : "bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-700/25")
        )}
      >
        <Gem className={cn("size-5", state.kind === "checking" && "animate-pulse motion-reduce:animate-none")} aria-hidden="true" />
        {state.kind === "trial" && (
          <span
            aria-hidden="true"
            className={cn(
              "absolute -right-1.5 -top-1.5 min-w-5 rounded-full px-1 text-center text-[0.625rem] font-bold leading-5 ring-2 ring-background",
              warn ? "bg-amber-500 text-white" : "bg-background text-emerald-700 dark:text-emerald-300"
            )}
          >
            {state.days}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Sua assinatura"
          className="motion-tour-in fixed right-3 top-[calc(4.25rem+env(safe-area-inset-top,0px)+0.375rem)] z-40 w-[min(20.5rem,calc(100vw-1.5rem))] rounded-2xl border border-emerald-600/20 bg-background p-4 shadow-xl"
        >
          <span
            aria-hidden="true"
            className="absolute -top-1.5 right-[4.25rem] size-3 [transform:rotate(45deg)] border-l border-t border-emerald-600/20 bg-background"
          />
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white">
              <Gem className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug text-foreground">
                {state.kind === "checking" && "Verificando sua assinatura"}
                {state.kind === "pro" && "MeuPlantão Pro ativo"}
                {state.kind === "trial" && (showPromo ? "Gostou do MeuPlantão?" : isTwa ? "Período de avaliação" : "Teste grátis")}
                {state.kind === "expired" && (isTwa ? "Modo leitura" : "Seu teste terminou")}
              </p>
              <p className="mt-0.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                {state.kind === "checking" && "Só um instante…"}
                {state.kind === "pro" && (state.until ? `Válido até ${state.until}` : "Acesso completo")}
                {state.kind === "trial" && `${daysLabel(state.days)} restantes${showPromo ? " de teste grátis" : ""}`}
                {state.kind === "expired" && (isTwa ? "Seus dados continuam aqui" : "Assine para continuar lançando")}
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar"
              onClick={() => setOpen(false)}
              className="-mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {state.kind === "checking" && "Não conseguimos confirmar agora. Tentamos de novo sozinhos em alguns segundos."}
            {state.kind === "pro" && "Lançamentos, cobranças e histórico sem limite."}
            {state.kind === "trial" &&
              (showPromo
                ? "Com o Pro você continua lançando plantões, cobrando e acompanhando tudo depois do teste."
                : isTwa
                ? "Você tem acesso completo durante a avaliação."
                : "Você tem acesso completo. Assine antes do fim para não perder o ritmo.")}
            {state.kind === "expired" &&
              (isTwa
                ? "Você pode consultar plantões, valores e histórico."
                : "Seus plantões e valores continuam salvos.")}
          </p>

          <div className="mt-4">
            {state.kind === "checking" ? (
              <button
                ref={firstActionRef}
                type="button"
                onClick={() => void refresh()}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted"
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Tentar de novo
              </button>
            ) : !isTwa && state.kind !== "pro" ? (
              <Link
                ref={firstActionRef}
                href="/assinatura"
                data-twa-hide="true"
                onClick={() => setOpen(false)}
                className="flex min-h-11 w-full items-center justify-center rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 text-sm font-semibold text-white shadow-md shadow-emerald-700/20"
              >
                Conhecer o Pro
              </Link>
            ) : (
              <Link
                ref={firstActionRef}
                href={isTwa ? "/configuracoes" : "/assinatura"}
                onClick={() => setOpen(false)}
                className="flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted"
              >
                Ver detalhes
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
