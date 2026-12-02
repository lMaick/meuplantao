import { NextRequest, NextResponse } from "next/server";
import { createAdminClient, createAuthenticatedClient } from "@/lib/supabase/server";
import { isPushEndpoint, parsePushSubscription, pushVapidKeys } from "@/lib/notifications/push-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  const cookies = NextResponse.next();
  function reply(body: object, status = 200) {
    const result = NextResponse.json(body, { status, headers });
    for (const cookie of cookies.cookies.getAll()) result.cookies.set(cookie);
    return result;
  }
  try {
    if (request.method !== "GET") {
      const origin = request.headers.get("origin");
      if ((origin && origin !== request.nextUrl.origin) ||
          (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") {
        return reply({ error: "Origem não permitida." }, 403);
      }
      if (!request.headers.get("content-type")?.startsWith("application/json")) return reply({ error: "Formato inválido." }, 415);
    }
    const { data, error } = await createAuthenticatedClient(request, cookies).auth.getUser();
    if (error || !data.user) return reply({ error: "Entre novamente." }, 401);
    if (request.method === "GET") {
      // Only a signed-in client receives readiness codes. Never return key material on failure.
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
        return reply({ code: "push_service_unconfigured", error: "Os avisos no celular estão indisponíveis no momento." }, 503);
      }
      try {
        return reply({ publicKey: pushVapidKeys().publicKey, userId: data.user.id });
      } catch {
        return reply({ code: "push_signing_unavailable", error: "Os avisos no celular estão indisponíveis no momento." }, 503);
      }
    }

    const raw = await request.text();
    if (raw.length > 4096) return reply({ error: "Pedido muito grande." }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Pedido inválido." }, 400); }
    const admin = createAdminClient();
    if (request.method === "POST" && isPushEndpoint(body?.inspectEndpoint)) {
      const { data: registered, error } = await admin.from("push_devices").select("id")
        .eq("user_id", data.user.id).eq("endpoint", body.inspectEndpoint)
        .eq("production", process.env.VERCEL_ENV === "production").maybeSingle();
      if (error) throw new Error("push_status");
      return reply({ enabled: Boolean(registered) });
    }
    if (request.method === "DELETE") {
      if (!isPushEndpoint(body?.endpoint)) return reply({ error: "Aparelho inválido." }, 400);
      const { error } = await admin.from("push_devices").delete().eq("user_id", data.user.id).eq("endpoint", body.endpoint);
      if (error) throw new Error("push_remove");
    } else {
      const subscription = parsePushSubscription(body?.subscription);
      if (!subscription) return reply({ error: "Assinatura do aparelho inválida." }, 400);
      const { data: saved, error } = await admin.rpc("register_push_device", {
        p_user: data.user.id, p_endpoint: subscription.endpoint, p_key: subscription.keys.p256dh,
        p_auth: subscription.keys.auth, p_production: process.env.VERCEL_ENV === "production",
      });
      if (error) throw new Error("push_register");
      if (!saved) return reply({ error: "Não foi possível vincular este aparelho à conta." }, 409);
    }
    return reply({ ok: true });
  } catch {
    return reply({ error: "Os avisos no celular estão indisponíveis no momento." }, 503);
  }
}

export { handle as GET, handle as POST, handle as DELETE };
