import { NextResponse, type NextRequest } from "next/server";
import {
  AI_BURST_USER_LIMIT,
  AI_BURST_WINDOW_MS,
  AI_DAILY_USER_LIMIT,
  AI_DAILY_WINDOW_MS,
  AI_IP_BURST_LIMIT,
  callAiScheduleExtractor,
  resolveAiProviderConfig,
  validateAiImportPayload,
} from "@/lib/imports/ai-schedule";
import {
  billingLimitKey,
  checkBillingLimit,
  getClientIp,
  hashIpForLog,
  isBillingRateLimitEnabled,
} from "@/lib/billing/rate-limit";
import { captureError, captureRateLimitHit } from "@/lib/observability";
import { calculateTrial } from "@/lib/subscription/trial";
import { createAuthenticatedClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/imports/ai";
const NO_STORE = { "Cache-Control": "no-store" };

function fail(status: number, error: string, extraHeaders?: Record<string, string>) {
  return NextResponse.json(
    { error },
    { status, headers: { ...NO_STORE, ...extraHeaders } },
  );
}

/**
 * Leitura de escala com IA (PDF, foto ou texto do WhatsApp).
 * - Exige usuário autenticado + assinatura Pro ativa (verificada no servidor via RLS).
 * - Aplica limite distribuído por IP, rajada e cota diária por usuário (fail-closed em produção).
 * - Nunca grava no banco: apenas devolve candidatos estruturados para a tela de conferência.
 */
export async function POST(request: NextRequest) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return fail(403, "Pedido não permitido.");
  }
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return fail(415, "Formato de pedido inválido.");
  }

  const providerConfig = resolveAiProviderConfig();
  const limiterOn = isBillingRateLimitEnabled();
  const ipHash = limiterOn ? hashIpForLog(getClientIp(request)) : "unknown";

  // Só aplica o teto distribuído por IP antes da autenticação quando há provedor de IA ativo
  // (em prévias sem chave de IA ou sem service_role, o retorno amigável 503 abaixo responde direto).
  if (providerConfig && limiterOn) {
    const ipDecision = await checkBillingLimit(
      billingLimitKey("ai_import", "ip", ipHash),
      AI_IP_BURST_LIMIT,
      AI_BURST_WINDOW_MS,
    );
    if (!ipDecision.allowed) {
      if (ipDecision.collapsed) {
        return fail(503, "Serviço temporariamente indisponível. Tente novamente em instantes.", {
          "Retry-After": String(ipDecision.retryAfterSeconds),
        });
      }
      captureRateLimitHit({
        route: ROUTE,
        limitKind: "ip",
        limit: AI_IP_BURST_LIMIT,
        windowMs: AI_BURST_WINDOW_MS,
        retryAfterSeconds: ipDecision.retryAfterSeconds,
        storeName: ipDecision.storeName,
        distributed: ipDecision.distributed,
        storeFallback: ipDecision.fallback,
        ipHash,
      });
      return fail(429, "Muitas tentativas em sequência. Aguarde um minuto e tente novamente.", {
        "Retry-After": String(ipDecision.retryAfterSeconds),
      });
    }
  }

  let userId: string | undefined;
  try {
    const supabase = createAuthenticatedClient(request, NextResponse.next());
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return fail(401, "Sua sessão expirou. Entre novamente para usar a leitura com IA.");
    }
    userId = authData.user.id;

    // 1. Confirma plano Pro ativo no servidor via RLS da própria sessão (nunca confia no cliente).
    const { data: sub, error: subError } = await supabase
      .from("subscriptions")
      .select("status, current_period_end")
      .eq("user_id", userId)
      .maybeSingle();

    if (subError) {
      captureError(subError, {
        route: ROUTE,
        userId,
        level: "error",
        httpStatus: 500,
      });
      return fail(500, "Não foi possível confirmar sua assinatura agora. Tente novamente.");
    }

    const trial = calculateTrial(
      authData.user.created_at,
      sub?.status,
      new Date(),
      sub?.current_period_end,
    );
    if (!trial.isActive) {
      return fail(
        403,
        "A leitura de PDF, foto e texto do WhatsApp com IA é exclusiva do plano Pro. Você pode importar planilhas Excel gratuitamente.",
      );
    }

    // 2. Confirma se o provedor de IA está configurado antes de consumir cota do usuário.
    if (!providerConfig) {
      return fail(
        503,
        "A leitura com IA ainda está sendo ativada no servidor. Enquanto isso, use a importação de Excel (grátis).",
      );
    }

    // 3. Valida payload antes de consumir cota diária.
    const rawBody = await request.json().catch(() => null);
    const validated = validateAiImportPayload(rawBody);
    if (!validated.ok) {
      return fail(validated.status, validated.error);
    }

    // 4. Aplica limite de rajada (1 min) e cota diária (24h) por usuário.
    let remainingToday: number | null = null;
    if (limiterOn) {
      const burstDecision = await checkBillingLimit(
        billingLimitKey("ai_import", "user_burst", userId),
        AI_BURST_USER_LIMIT,
        AI_BURST_WINDOW_MS,
      );
      if (!burstDecision.allowed) {
        if (burstDecision.collapsed) {
          return fail(503, "Serviço temporariamente indisponível. Tente novamente em instantes.", {
            "Retry-After": String(burstDecision.retryAfterSeconds),
          });
        }
        return fail(429, "Aguarde alguns segundos antes de enviar outra escala.", {
          "Retry-After": String(burstDecision.retryAfterSeconds),
        });
      }

      const dailyDecision = await checkBillingLimit(
        billingLimitKey("ai_import", "user_daily", userId),
        AI_DAILY_USER_LIMIT,
        AI_DAILY_WINDOW_MS,
      );
      if (!dailyDecision.allowed) {
        if (dailyDecision.collapsed) {
          return fail(503, "Serviço temporariamente indisponível. Tente novamente em instantes.", {
            "Retry-After": String(dailyDecision.retryAfterSeconds),
          });
        }
        captureRateLimitHit({
          route: ROUTE,
          limitKind: "user",
          limit: AI_DAILY_USER_LIMIT,
          windowMs: AI_DAILY_WINDOW_MS,
          retryAfterSeconds: dailyDecision.retryAfterSeconds,
          userId,
          storeName: dailyDecision.storeName,
          distributed: dailyDecision.distributed,
          storeFallback: dailyDecision.fallback,
          ipHash,
        });
        return fail(
          429,
          `Você atingiu o limite diário de ${AI_DAILY_USER_LIMIT} leituras com IA. Tente novamente amanhã ou importe em Excel (ilimitado).`,
          { "Retry-After": String(dailyDecision.retryAfterSeconds) },
        );
      }
      remainingToday = Math.max(0, AI_DAILY_USER_LIMIT - dailyDecision.count);
    }

    // 5. Extrai os plantões via IA e devolve apenas JSON sanitizado para conferência.
    const extraction = await callAiScheduleExtractor(validated.data, providerConfig);
    return NextResponse.json(
      {
        ...extraction,
        remainingToday,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    captureError(error, {
      route: ROUTE,
      userId,
      level: "error",
      httpStatus: 502,
    });
    const message =
      error instanceof Error &&
      /IA|escala|legível|ocupado|instantes|formato/i.test(error.message)
        ? error.message
        : "Não foi possível ler a escala com IA agora. Tente novamente em instantes.";
    return fail(502, message);
  }
}
