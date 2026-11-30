"use client";
/* eslint-disable react-hooks/set-state-in-effect -- initial data load is asynchronous */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { calculateTrial } from "./trial";
import {
  createSubscriptionChannel,
  fetchMySubscription,
  isSessionExpiredError,
  isSubscriptionAuthFailure,
  removeSubscriptionChannel,
} from "./queries";
import { getCatalogVersionForAccount } from "@/lib/mercadopago/payments";
import type { TrialInfo } from "./types";

export interface SubscriptionContextValue {
  trial: TrialInfo | null;
  isLoading: boolean;
  error: Error | null;
  /**
   * `true` quando `trial` veio de uma falha de leitura (rede ou sessão ainda não
   * pronta) e não da conta real. A tela deve mostrar "verificando", nunca
   * "teste grátis": o fallback anônimo calcula 30 dias a partir de agora.
   */
  isUnconfirmed: boolean;
  refresh: () => Promise<void>;
}

/** Novas tentativas automáticas após falha de leitura (ms). */
export const SUBSCRIPTION_RETRY_DELAYS_MS = [1500, 4000, 10000, 20000] as const;

const SubscriptionContext = createContext<SubscriptionContextValue | null>(null);

/**
 * SubscriptionProvider (MAI-126, DAL MAI-143): instância única de busca + Realtime no AppShell.
 * TrialBadge (desktop), TrialBadgeMobile e SubscriptionCard consomem o mesmo
 * contexto e atualizam no mesmo milissegundo após sync/webhook, sem F5.
 *
 * Leitura via DAL (`fetchMySubscription` / `createSubscriptionChannel` em `./queries`).
 * Nenhuma query Supabase inline aqui — fronteira de camadas (AGENTS.md).
 */
export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const [trial, setTrial] = useState<TrialInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [isUnconfirmed, setIsUnconfirmed] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const retryAttempt = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchSubscription = useCallback(async () => {
    setIsLoading(true);
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    try {
      setError(null);
      const { userId: currentUserId, createdAt: userCreatedAt, subscription } =
        await fetchMySubscription();
      setUserId(currentUserId);
      setTrial({
        ...calculateTrial(
          userCreatedAt,
          subscription?.status,
          new Date(),
          subscription?.current_period_end,
        ),
        catalogVersion: getCatalogVersionForAccount(userCreatedAt),
      });
      setIsUnconfirmed(false);
      retryAttempt.current = 0;
    } catch (err) {
      const normalized = err instanceof Error ? err : new Error("Erro ao carregar dados de assinatura");
      // MAI-143 (auditoria): perda/expiração de sessão invalida o estado anterior.
      // Nunca preservar `prev` Pro aqui — limpar userId/trial para que o
      // Pro do usuário anterior não sobreviva e o canal Realtime antigo seja removido.
      // Sessão ausente: trial anônimo silencioso. JWT expirado: trial anônimo + erro
      // visível (pede re-login). Rede/RLS: preserva para retry sem flicker no paywall.
      if (isSubscriptionAuthFailure(normalized)) {
        setUserId(null);
        setTrial(calculateTrial(new Date().toISOString(), null));
        setError(isSessionExpiredError(normalized) ? normalized : null);
      } else {
        setError(normalized);
        setTrial((prev) => prev ?? calculateTrial(new Date().toISOString(), null));
      }
      // O estado acima é só um fallback seguro (nunca Pro): a tela mostra
      // "verificando" e o provider tenta de novo sozinho, sem esperar F5.
      setIsUnconfirmed(true);
      const delay = SUBSCRIPTION_RETRY_DELAYS_MS[retryAttempt.current];
      if (delay !== undefined) {
        retryAttempt.current += 1;
        retryTimer.current = setTimeout(() => setRetryNonce((n) => n + 1), delay);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSubscription();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carga inicial única; refresh manual via contexto
  }, []);

  // Nova tentativa agendada (falha de leitura) ou pedida por evento abaixo.
  useEffect(() => {
    if (retryNonce === 0) return;
    void fetchSubscription();
  }, [retryNonce, fetchSubscription]);

  // Sessão que fica pronta depois do primeiro carregamento (logo após o login):
  // relê a assinatura em vez de manter o fallback anônimo até a próxima navegação.
  useEffect(() => {
    const supabase = createClient();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        retryAttempt.current = 0;
        setRetryNonce((n) => n + 1);
      }
    });
    return () => {
      data.subscription.unsubscribe();
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, []);

  // App que volta do segundo plano ainda sem confirmação: tenta de novo na hora.
  useEffect(() => {
    if (!isUnconfirmed) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      retryAttempt.current = 0;
      setRetryNonce((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isUnconfirmed]);

  // Canal Realtime único por provider: qualquer UPDATE/INSERT na linha do
  // usuário recarrega o estado e propaga para todos os consumidores.
  useEffect(() => {
    if (!userId) return;
    const supabase = createClient();
    try {
      const channel = createSubscriptionChannel(supabase, userId, () => void fetchSubscription());
      return () => {
        void removeSubscriptionChannel(supabase, channel, console, "[SubscriptionProvider]");
      };
    } catch (realtimeError) {
      console.warn("[SubscriptionProvider] Realtime indisponível (degradação graciosa):", realtimeError);
      return;
    }
  }, [fetchSubscription, userId]);

  const value = useMemo<SubscriptionContextValue>(
    () => ({ trial, isLoading, error, isUnconfirmed, refresh: fetchSubscription }),
    [trial, isLoading, error, isUnconfirmed, fetchSubscription],
  );

  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}

/** Acesso ao estado global. Fora do provider retorna null (hook legado assume). */
export function useSubscriptionContext(): SubscriptionContextValue | null {
  return useContext(SubscriptionContext);
}
