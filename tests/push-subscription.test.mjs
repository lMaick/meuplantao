import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { isPushEndpoint, parsePushSubscription } from "../src/lib/notifications/push-server.ts";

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
