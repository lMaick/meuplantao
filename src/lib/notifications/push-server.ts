import { createECDH, ECDH, hkdfSync } from "node:crypto";
import type { PushSubscription } from "web-push";

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
    // Only browser-operated push services may receive an outbound request.
    return (url.hostname === "fcm.googleapis.com" && /^\/(?:fcm\/send|wp)\/.+/.test(url.pathname))
      || (url.hostname === "updates.push.services.mozilla.com" && url.pathname.startsWith("/wpush/"))
      || (url.hostname === "web.push.apple.com" && url.pathname.length > 1)
      || (url.hostname.endsWith(".notify.windows.com") && url.pathname.length > 1);
  } catch {
    return false;
  }
}

function isEncoded(value: unknown, bytes: number): value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const buffer = Buffer.from(value, "base64url");
  return buffer.length === bytes && buffer.toString("base64url") === value;
}

export function parsePushSubscription(value: unknown): PushSubscription | null {
  if (!value || typeof value !== "object") return null;
  const sub = value as Partial<PushSubscription>;
  if (!isPushEndpoint(sub.endpoint) || !isEncoded(sub.keys?.p256dh, 65) || !isEncoded(sub.keys?.auth, 16)) return null;
  const point = Buffer.from(sub.keys.p256dh, "base64url");
  if (point[0] !== 4) return null;
  try {
    ECDH.convertKey(point, "prime256v1");
  } catch {
    return null;
  }
  return { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
}

// Domain-separated application key, stable across deployments in the same database.
// Operators may pin an independent VAPID private key before rotating the service credential.
export function pushVapidKeys() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) throw new Error("push_config");
  const configured = process.env.PUSH_VAPID_PRIVATE_KEY?.trim();
  if (configured && !isEncoded(configured, 32)) throw new Error("push_config");
  const scalar = configured ? Buffer.from(configured, "base64url") : Buffer.from(hkdfSync(
    "sha256", serviceKey, "meuplantao/web-push/v1", process.env.VERCEL_ENV === "production" ? "production" : "preview", 32,
  ));
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(scalar);
  return { privateKey: scalar.toString("base64url"), publicKey: curve.getPublicKey().toString("base64url") };
}
