"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellOff, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const PUSH_API = "/api/notifications/push";
const OWNER_KEY = "meuplantao.push.owner";
const REQUEST_TIMEOUT_MS = 10_000;
const SW_TIMEOUT_MS = 8_000;

type ServerConfig = { publicKey: string; userId: string };

type View =
  | { kind: "loading" }
  | { kind: "unsupported-browser" }
  | { kind: "unsupported-server" }
  | { kind: "denied" }
  | { kind: "off" }
  | { kind: "on" }
  | { kind: "stale"; reason: "owner" | "key" }
  | { kind: "error"; message: string };

class PushError extends Error {
  constructor(
    message: string,
    readonly code: "server-unsupported" | "other" = "other",
  ) {
    super(message);
  }
}

function browserSupportsPush(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function readOwner(): string | null {
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function writeOwner(userId: string) {
  try {
    window.localStorage.setItem(OWNER_KEY, userId);
  } catch {
    /* Sem armazenamento: a ativação continua, mas o aparelho vai pedir reativação. */
  }
}

function clearOwner() {
  try {
    window.localStorage.removeItem(OWNER_KEY);
  } catch {
    /* Nada a limpar. */
  }
}

function decodeVapidKey(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = window.atob((base64Url + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null, expected: Uint8Array): boolean {
  // Sem a chave exposta pelo navegador não dá para afirmar que está obsoleta.
  if (!current) return true;
  const a = new Uint8Array(current);
  if (a.length !== expected.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== expected[i]) return false;
  return true;
}

async function apiRequest(method: "GET" | "POST" | "DELETE", body?: unknown): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(PUSH_API, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new PushError("Sem conexão com o servidor. Verifique a internet e tente de novo.");
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchServerConfig(): Promise<ServerConfig> {
  const response = await apiRequest("GET");
  if (response.status === 503) {
    throw new PushError("Avisos no aparelho indisponíveis no servidor.", "server-unsupported");
  }
  if (response.status === 401 || response.status === 403) {
    throw new PushError("Sua sessão expirou. Entre de novo para ativar os avisos.");
  }
  if (!response.ok) {
    throw new PushError("Não consegui consultar os avisos agora. Tente de novo.");
  }
  const data = (await response.json().catch(() => null)) as Partial<ServerConfig> | null;
  if (!data || typeof data.publicKey !== "string" || !data.publicKey || typeof data.userId !== "string" || !data.userId) {
    throw new PushError("Resposta inesperada do servidor. Tente de novo mais tarde.");
  }
  return { publicKey: data.publicKey, userId: data.userId };
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
  if (existing?.active) return existing;
  let timer = 0;
  const timeout = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), SW_TIMEOUT_MS);
  });
  const registration = await Promise.race([navigator.serviceWorker.ready, timeout]);
  window.clearTimeout(timer);
  if (!registration) {
    throw new PushError("O app ainda não terminou de preparar os avisos. Recarregue a página e tente de novo.");
  }
  return registration;
}

function messageOf(error: unknown): string {
  return error instanceof PushError ? error.message : "Não deu para concluir agora. Tente de novo.";
}

export function PushAlertsToggle() {
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const runRef = useRef(0);

  const refresh = useCallback(async () => {
    const run = ++runRef.current;
    const apply = (next: View) => {
      if (mountedRef.current && run === runRef.current) setView(next);
    };
    if (!browserSupportsPush()) return apply({ kind: "unsupported-browser" });
    try {
      const config = await fetchServerConfig();
      const permission = Notification.permission;
      if (permission === "denied") return apply({ kind: "denied" });
      const registration = await getReadyRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription || permission !== "granted") return apply({ kind: "off" });
      if (!sameKey(subscription.options?.applicationServerKey ?? null, decodeVapidKey(config.publicKey))) {
        return apply({ kind: "stale", reason: "key" });
      }
      if (readOwner() !== config.userId) return apply({ kind: "stale", reason: "owner" });
      const status = await apiRequest("POST", { inspectEndpoint: subscription.endpoint });
      if (!status.ok) throw new PushError("Não foi possível conferir se os avisos estão ativos.");
      const { enabled } = await status.json();
      return apply({ kind: enabled === true ? "on" : "off" });
    } catch (error) {
      if (error instanceof PushError && error.code === "server-unsupported") {
        return apply({ kind: "unsupported-server" });
      }
      return apply({ kind: "error", message: messageOf(error) });
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible" && !busyRef.current) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  async function activate() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    let created: PushSubscription | null = null;
    try {
      if (!browserSupportsPush()) throw new PushError("Este navegador não permite avisos.");

      // O pedido de permissão só acontece aqui, por toque, e antes de qualquer espera longa.
      if (Notification.permission === "default") {
        const result = await Notification.requestPermission();
        if (result === "denied") {
          runRef.current += 1;
          setView({ kind: "denied" });
          return;
        }
        if (result !== "granted") {
          setMessage("A permissão não foi concedida. Toque em ativar de novo quando quiser.");
          return;
        }
      } else if (Notification.permission === "denied") {
        runRef.current += 1;
        setView({ kind: "denied" });
        return;
      }

      const config = await fetchServerConfig();
      const registration = await getReadyRegistration();
      const expectedKey = decodeVapidKey(config.publicKey);
      let subscription = await registration.pushManager.getSubscription();

      const reusable =
        subscription !== null &&
        readOwner() === config.userId &&
        sameKey(subscription.options?.applicationServerKey ?? null, expectedKey);

      if (subscription && !reusable) {
        // Assinatura de outra conta ou de chave antiga: solta no servidor (se der) e localmente.
        const staleEndpoint = subscription.endpoint;
        await apiRequest("DELETE", { endpoint: staleEndpoint }).catch(() => undefined);
        await subscription.unsubscribe().catch(() => undefined);
        clearOwner();
        subscription = null;
      }

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey,
        });
        created = subscription;
      }

      const response = await apiRequest("POST", { subscription: subscription.toJSON() });
      if (!response.ok) {
        throw new PushError("Não consegui ativar os avisos no servidor. Tente de novo.");
      }

      // A marca de dono só vale depois da confirmação do servidor.
      writeOwner(config.userId);
      created = null;
      runRef.current += 1;
      setView({ kind: "on" });
      setMessage("Avisos ativados neste aparelho.");
    } catch (error) {
      if (created) await created.unsubscribe().catch(() => undefined);
      setMessage(
        error instanceof PushError
          ? error.message
          : "Não deu para ativar os avisos. Confira a permissão do navegador e tente de novo.",
      );
      if (error instanceof PushError && error.code === "server-unsupported") {
        runRef.current += 1;
        setView({ kind: "unsupported-server" });
      } else {
        void refresh();
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  async function deactivate() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const registration = await getReadyRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const response = await apiRequest("DELETE", { endpoint: subscription.endpoint });
        if (!response.ok && response.status !== 404) {
          throw new PushError("Não consegui desativar no servidor agora. Tente de novo.");
        }
        await subscription.unsubscribe().catch(() => undefined);
      }
      clearOwner();
      runRef.current += 1;
      setView({ kind: "off" });
      setMessage("Avisos desativados neste aparelho.");
    } catch (error) {
      setMessage(messageOf(error));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  const canActivate = view.kind === "off" || view.kind === "stale";
  const failed = view.kind === "error" || (message !== null && view.kind !== "on" && view.kind !== "off");

  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <p id="push-alerts-label" className="text-sm font-semibold text-foreground">
          Avisos no aparelho
        </p>
        <p id="push-alerts-hint" className="text-xs text-muted-foreground">
          Receba um aviso cerca de 2 horas antes de cada plantão e, a partir das 8h, no dia seguinte ao vencimento de um repasse com saldo em
          aberto. Vale só para este aparelho e este navegador.
        </p>
      </div>

      {view.kind === "loading" ? (
        <div className="space-y-2" aria-busy="true" aria-label="Verificando avisos no aparelho">
          <Skeleton className="h-11 w-48 rounded-lg" />
          <Skeleton className="h-3 w-3/4 rounded" />
        </div>
      ) : null}

      {view.kind === "unsupported-browser" ? (
        <p className="text-xs text-muted-foreground">
          Este navegador não oferece avisos no aparelho. No iPhone, instale o MeuPlantão na tela de início e abra por
          lá. Em outros aparelhos, use uma versão recente do Chrome, Edge, Firefox ou Safari.
        </p>
      ) : null}

      {view.kind === "unsupported-server" ? (
        <p className="text-xs text-muted-foreground">
          Os avisos no aparelho estão indisponíveis no momento.
        </p>
      ) : null}

      {view.kind === "denied" ? (
        <div className="space-y-2 text-xs text-muted-foreground">
          <p className="flex items-start gap-2 font-medium text-foreground">
            <BellOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            As notificações estão bloqueadas neste navegador.
          </p>
          <p>
            Para ativar, libere as notificações do MeuPlantão nas configurações do site (toque no cadeado ao lado do
            endereço) ou nas configurações do aplicativo no aparelho. Depois, volte aqui e atualize esta tela.
          </p>
        </div>
      ) : null}

      {view.kind === "stale" ? (
        <p className="text-xs text-muted-foreground">
          {view.reason === "owner"
            ? "Este aparelho estava ligado a outra conta ou sem confirmação. Reative para receber os avisos da sua conta."
            : "Os avisos deste aparelho ficaram desatualizados. Reative para continuar recebendo."}
        </p>
      ) : null}

      {view.kind === "on" ? (
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <BellRing className="size-4 shrink-0 text-primary" aria-hidden="true" />
          Ativados neste aparelho.
        </p>
      ) : null}

      {canActivate ? (
        <Button
          type="button"
          onClick={activate}
          disabled={busy}
          aria-describedby="push-alerts-hint"
          className="w-full sm:w-auto"
        >
          {busy ? "Ativando…" : view.kind === "stale" ? "Reativar neste aparelho" : "Ativar avisos neste aparelho"}
        </Button>
      ) : null}

      {view.kind === "on" ? (
        <Button
          type="button"
          variant="outline"
          onClick={deactivate}
          disabled={busy}
          aria-describedby="push-alerts-hint"
          className="w-full sm:w-auto"
        >
          {busy ? "Desativando…" : "Desativar neste aparelho"}
        </Button>
      ) : null}

      {view.kind === "error" || view.kind === "unsupported-server" ? (
        <Button type="button" variant="outline" onClick={() => void refresh()} disabled={busy} className="w-full sm:w-auto">
          Tentar de novo
        </Button>
      ) : null}

      <p
        className={failed ? "min-h-4 text-xs text-destructive" : "min-h-4 text-xs text-muted-foreground"}
        role={failed ? "alert" : "status"}
        aria-live={failed ? "assertive" : "polite"}
      >
        {view.kind === "error" ? view.message : message}
      </p>
    </div>
  );
}
