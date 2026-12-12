import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { getMeasurementId, normalizeCampaign } from "../src/lib/analytics/campaign.ts";
import { isNewSignup } from "../src/lib/analytics/registration.ts";
import { buildCspValue } from "../src/lib/security/csp.ts";
import { processAuthSubmit } from "../src/lib/auth/password-policy.ts";

const start = Date.parse("2026-12-09T12:00:00Z");
const user = (method, created = start + 100) => ({
  created_at: new Date(created).toISOString(),
  app_metadata: { provider: method },
  identities: [{ provider: method }],
});

test("maiores níveis de acesso ou URLs não fazem parte dos dados de campanha", () => {
  const search = new URLSearchParams("utm_source=instagram&utm_medium=paid_social&utm_campaign=teste-30dias&utm_term=teste%40example.test&utm_content=5571999999999&code=segredo-ficticio");
  assert.deepEqual(normalizeCampaign((key) => search.get(key)), {
    utm_source: "instagram", utm_medium: "paid_social", utm_campaign: "teste-30dias",
  });
  assert.equal(getMeasurementId(" g-inválido "), null);
  assert.equal(getMeasurementId(" G-UNITTEST00 "), "G-UNITTEST00");
});

test("distingue a conta recém-criada de login, reenvio e resposta ofuscada", () => {
  const now = start + 200;
  assert.equal(isNewSignup(user("google"), "google", start, now), true);
  assert.equal(isNewSignup(user("email"), "email", start, now), true);
  assert.equal(isNewSignup(user("google", start - 1), "google", start, now), false);
  assert.equal(isNewSignup(user("email", start - 20000), "email", start, now), false);
  assert.equal(isNewSignup({ ...user("email"), identities: [] }, "email", start, now), false);
  assert.equal(isNewSignup({ ...user("email"), identities: [{ provider: "email" }, { provider: "google" }] }, "google", start, now), false);
  assert.equal(isNewSignup(user("google"), "google", start, start + 601000), false);
  assert.equal(isNewSignup(user("google"), "google", NaN, now), false);
});

test("sucesso do cadastro por e-mail preserva a confirmação; login, erro e falta de usuário ficam fora", async () => {
  const account = user("email");
  const seen = [];
  const options = { mode: "signup", email: "teste@example.test", password: "senha-fixture", onSignup: (value) => seen.push(value) };
  const auth = {
    signInWithPassword: async () => ({ data: { user: account, session: {} }, error: null }),
    signUp: async () => ({ data: { user: account, session: null }, error: null }),
  };
  const signup = await processAuthSubmit({ ...options, client: auth });
  assert.equal(signup.status, "confirmation_required");
  assert.deepEqual(seen, [account]);
  assert.equal((await processAuthSubmit({ ...options, mode: "login", client: auth })).status, "success");
  const wrong = { ...auth, signUp: async () => ({ data: { user: account }, error: { status: 429 } }) };
  assert.equal((await processAuthSubmit({ ...options, client: wrong })).status, "auth_error");
  assert.deepEqual(seen, [account]);
});

test("documento de medição aceita só eventos previstos, com autorização e origem local", () => {
  const html = readFileSync(new URL("../public/medicao-cadastro.html", import.meta.url), "utf8");
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const parent = {};
  const origin = "https://preview.example.test";
  const document = { cookie: "", createElement: () => ({}), head: { appendChild: (node) => loaded.push(node) } };
  const loaded = [];
  let listener;
  const window = { parent, location: { origin }, addEventListener: (event, fn) => { assert.equal(event, "message"); listener = fn; } };
  runInNewContext(code, { window, document, URL });
  const data = {
    type: "mp-marketing-event", measurementId: "G-UNITTEST00", name: "clique_teste_gratis", page: "/",
    campaign: { utm_source: "instagram", utm_campaign: "teste-gratis", utm_content: "nome@example.test" },
    email: "nome@example.test",
  };
  listener({ source: parent, origin, data });
  document.cookie = "mp_analytics_consent=granted";
  listener({ source: parent, origin: "https://outro.example.test", data });
  listener({ source: parent, origin, data: { ...data, page: "/dashboard" } });
  assert.equal(loaded.length, 0);

  listener({ source: parent, origin, data });
  listener({ source: parent, origin, data: { ...data, name: "cadastro_concluido", page: "/cadastro", method: "email" } });
  assert.equal(loaded.length, 1);
  const commands = window.dataLayer.map((entry) => Array.from(entry));
  const events = commands.filter((command) => command[0] === "event");
  assert.equal(commands[0][2].analytics_storage, "denied");
  assert.equal(commands[1][2].analytics_storage, "granted");
  assert.equal(commands[3][2].allow_google_signals, false);
  assert.equal(events.length, 2);
  assert.equal(events[0][1], "clique_teste_gratis");
  assert.equal(events[1][1], "cadastro_concluido");
  assert.equal(events[1][2].method, "email");
  assert.equal(events[1][2].page_location, "https://preview.example.test/cadastro");
  assert.equal(events[1][2].utm_source, "instagram");
  assert.doesNotMatch(JSON.stringify(events), /nome@example\.test|dashboard/);

  document.cookie = "mp_analytics_consent=denied";
  listener({ source: parent, origin, data });
  assert.equal(window.dataLayer.length, commands.length);
});

test("CSP permite a tag do GA4 só no documento dedicado e quando há um identificador", () => {
  const env = { NODE_ENV: "production", NEXT_PUBLIC_GA_MEASUREMENT_ID: "G-UNITTEST00" };
  assert.doesNotMatch(buildCspValue(env), /googletagmanager|google-analytics/);
  assert.doesNotMatch(buildCspValue({ NODE_ENV: "production" }, true), /googletagmanager|google-analytics/);
  assert.match(buildCspValue(env, true), /script-src [^;]*www\.googletagmanager\.com/);
  assert.doesNotMatch(buildCspValue(env, true), /doubleclick|unsafe-eval/);
});
