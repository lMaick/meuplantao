import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { captureError } from "@/lib/observability";
import { buildIcsCalendar, parseCalendarFeedTokenParam } from "@/lib/exports/calendario-ics";
import { allowCalendarFeedRequest } from "@/lib/calendar/feed-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/calendar/[token]";
const LOOKBACK_DAYS = 90;
const MAX_SHIFTS = 500;

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function lookbackDateIso(): string {
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(cutoff);
}

const NOT_FOUND_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

const ICS_HEADERS = {
  "Content-Type": "text/calendar; charset=utf-8",
  "Content-Disposition": 'inline; filename="meuplantao.ics"',
  "Cache-Control": "private, no-cache, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};

async function resolveCalendarUser(
  request: NextRequest,
  rawToken: string,
): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  const ip = clientIp(request);
  if (!allowCalendarFeedRequest(`ip:${ip}`)) {
    return {
      ok: false,
      response: new NextResponse("Muitas requisições. Tente novamente em alguns minutos.", {
        status: 429,
        headers: { ...NOT_FOUND_HEADERS, "Retry-After": "900" },
      }),
    };
  }

  const token = parseCalendarFeedTokenParam(rawToken);
  if (!token) {
    return {
      ok: false,
      response: new NextResponse("Agenda não encontrada.", { status: 404, headers: NOT_FOUND_HEADERS }),
    };
  }

  if (!allowCalendarFeedRequest(`tok:${token.slice(0, 16)}`)) {
    return {
      ok: false,
      response: new NextResponse("Muitas requisições. Tente novamente em alguns minutos.", {
        status: 429,
        headers: { ...NOT_FOUND_HEADERS, "Retry-After": "900" },
      }),
    };
  }

  const admin = createAdminClient();
  const { data: row, error: tokenError } = await admin
    .from("calendar_feed_tokens")
    .select("user_id")
    .eq("token", token)
    .maybeSingle();

  if (tokenError) throw tokenError;
  if (!row?.user_id) {
    return {
      ok: false,
      response: new NextResponse("Agenda não encontrada.", { status: 404, headers: NOT_FOUND_HEADERS }),
    };
  }

  return { ok: true, userId: row.user_id };
}

export async function HEAD(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const resolved = await resolveCalendarUser(request, token);
    if (!resolved.ok) return resolved.response;
    return new NextResponse(null, { status: 200, headers: ICS_HEADERS });
  } catch (error) {
    captureError(error, { route: ROUTE, level: "error", httpStatus: 500 });
    return new NextResponse(null, { status: 500, headers: NOT_FOUND_HEADERS });
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const resolved = await resolveCalendarUser(request, token);
    if (!resolved.ok) return resolved.response;

    const admin = createAdminClient();
    const userId = resolved.userId;
    const cutoff = lookbackDateIso();

    // Seleciona apenas colunas de agenda — nunca campos financeiros.
    const [shiftsRes, placesRes, templatesRes] = await Promise.all([
      admin
        .from("shifts")
        .select("id,place_id,template_id,data,hora_inicio,hora_fim,status,updated_at")
        .eq("user_id", userId)
        .neq("status", "cancelado")
        .gte("data", cutoff)
        .order("data", { ascending: true })
        .limit(MAX_SHIFTS),
      admin.from("places").select("id,nome").eq("user_id", userId),
      admin.from("shift_templates").select("id,nome").eq("user_id", userId),
    ]);

    if (shiftsRes.error) throw shiftsRes.error;
    if (placesRes.error) throw placesRes.error;
    if (templatesRes.error) throw templatesRes.error;

    const ics = buildIcsCalendar({
      shifts: shiftsRes.data ?? [],
      places: placesRes.data ?? [],
      templates: templatesRes.data ?? [],
    });

    return new NextResponse(ics, { status: 200, headers: ICS_HEADERS });
  } catch (error) {
    captureError(error, { route: ROUTE, level: "error", httpStatus: 500 });
    return new NextResponse("Não foi possível carregar a agenda agora.", {
      status: 500,
      headers: NOT_FOUND_HEADERS,
    });
  }
}
