import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { isPushEndpoint, parsePushSubscription, pushVapidKeys } from "../src/lib/notifications/push-server.ts";

test("a chave pública do aparelho é estável por ambiente e corresponde à chave de envio", () => {
  const names = ["VERCEL_ENV", "SUPABASE_SERVICE_ROLE_KEY", "PUSH_VAPID_PRIVATE_KEY"];
  const original = new Map(names.map(name => [name, process.env[name]]));
  try {
    delete process.env.PUSH_VAPID_PRIVATE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.throws(pushVapidKeys, /push_config/);
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
    process.env.VERCEL_ENV = "preview";
    const preview = pushVapidKeys();
    assert.deepEqual(pushVapidKeys(), preview);
    const curve = createECDH("prime256v1");
    curve.setPrivateKey(Buffer.from(preview.privateKey, "base64url"));
    assert.equal(preview.publicKey, curve.getPublicKey().toString("base64url"));
    process.env.VERCEL_ENV = "production";
    assert.notEqual(pushVapidKeys().publicKey, preview.publicKey);
    process.env.PUSH_VAPID_PRIVATE_KEY = "invalid-test-key";
    assert.throws(pushVapidKeys, /push_config/);
  } finally {
    for (const [name, value] of original) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("a inscrição exige o serviço do navegador e as chaves do aparelho", () => {
  const curve = createECDH("prime256v1");
  const keys = { p256dh: curve.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") };
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/example", keys };
  assert.deepEqual(parsePushSubscription(sub), sub);
  assert.equal(parsePushSubscription({ ...sub, keys: { ...keys, auth: "" } }), null);
  assert.equal(parsePushSubscription({ ...sub, keys: { ...keys, p256dh: Buffer.alloc(65).toString("base64url") } }), null);
  for (const endpoint of ["http://fcm.googleapis.com/wp/example", "https://example.test/send", "https://fcm.googleapis.com:9000/wp/example"]) {
    assert.equal(isPushEndpoint(endpoint), false);
  }
});
