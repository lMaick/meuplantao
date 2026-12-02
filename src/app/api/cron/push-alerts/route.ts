import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { sendNotification } from "web-push";
import { createAdminClient } from "@/lib/supabase/server";
import { parsePushSubscription, pushVapidKeys } from "@/lib/notifications/push-server";

export const runtime = "nodejs";
export const maxDuration = 60;

type Admin = ReturnType<typeof createAdminClient>;
type Reminder = {
  device_id: string; kind: "shift" | "overdue"; event_key: string; claim_id: string;
  endpoint: string; p256dh: string; auth_key: string;
};

async function deliver(admin: Admin, item: Reminder, keys: ReturnType<typeof pushVapidKeys>) {
  const subscription = parsePushSubscription({ endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth_key } });
  if (!subscription) return false;
  const tag = createHash("sha256").update(item.device_id + ":" + item.event_key).digest("hex").slice(0, 24);
  try {
    await sendNotification(subscription, JSON.stringify({ kind: item.kind, tag }), {
      vapidDetails: { subject: "mailto:contato@meuplantao.pro", ...keys },
      TTL: item.kind === "shift" ? 1200 : 3600, urgency: "normal", topic: tag, timeout: 5500,
    });
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      const { error } = await admin.from("push_devices").delete().eq("id", item.device_id);
      if (error) throw new Error("push_expiry");
    }
    // Other failures become eligible again after the claim expires.
    return false;
  }
  const { error } = await admin.from("push_deliveries").update({ sent: true })
    .eq("device_id", item.device_id).eq("event_key", item.event_key).eq("claim_id", item.claim_id);
  if (error) throw new Error("push_ack");
  return true;
}

export async function POST(request: Request) {
  const token = /^Bearer ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
    .exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || process.env.VERCEL_ENV !== "production") return new Response(null, { status: 403 });
  try {
    const admin = createAdminClient();
    const { data: wake, error: wakeError } = await admin.from("push_wakeups").delete()
      .eq("token", token).gt("expires_at", new Date().toISOString()).select("expires_at").maybeSingle();
    if (wakeError) throw new Error("push_wakeup");
    if (!wake) return new Response(null, { status: 403 });
    const keys = pushVapidKeys();
    const { data, error } = await admin.rpc("claim_push_reminders");
    if (error) throw new Error("push_claim");
    const items: Reminder[] = data ?? [];
    let accepted = 0;
    for (let start = 0; start < items.length; start += 12) {
      const results = await Promise.all(items.slice(start, start + 12).map(item => deliver(admin, item, keys)));
      accepted += results.filter(Boolean).length;
    }
    return NextResponse.json({ attempted: items.length, accepted });
  } catch {
    return NextResponse.json({ error: "Falha ao processar os avisos." }, { status: 503 });
  }
}
