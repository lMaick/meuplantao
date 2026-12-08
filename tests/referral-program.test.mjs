import assert from "node:assert/strict";
import test from "node:test";
import { isReferralProgramEnabled } from "../src/lib/referrals/feature.mjs";
import { referralMessage } from "../src/lib/referrals/copy.ts";
import { calculateTrial } from "../src/lib/subscription/trial.ts";

test("preview de código só habilita as indicações com configuração explícita", (t) => {
  const keys = ["REFERRALS_ENABLED", "VERCEL", "VERCEL_ENV", "VERCEL_GIT_COMMIT_REF"];
  const previous = keys.map((key) => process.env[key]);
  t.after(() => keys.forEach((key, i) => {
    if (previous[i] === undefined) delete process.env[key];
    else process.env[key] = previous[i];
  }));
  delete process.env.REFERRALS_ENABLED;
  process.env.VERCEL = "1";
  process.env.VERCEL_ENV = "preview";
  process.env.VERCEL_GIT_COMMIT_REF = "feat/mai-189-indicacoes";
  assert.equal(isReferralProgramEnabled(), false);
  process.env.REFERRALS_ENABLED = "true";
  assert.equal(isReferralProgramEnabled(), true);
  delete process.env.REFERRALS_ENABLED;
  process.env.VERCEL_ENV = "production";
  assert.equal(isReferralProgramEnabled(), true);
});

test("bônus de quem está no teste só vira Pro quando termina o teste", () => {
  const created = "2026-12-08T15:00:00Z";
  const end = "2027-01-22T15:00:00Z";
  const during = calculateTrial(created, "trialing", new Date("2027-01-07T14:59:59Z"), end);
  const after = calculateTrial(created, "trialing", new Date("2027-01-07T15:00:00Z"), end);
  assert.equal(during.isTrialing, true);
  assert.equal(during.isActive, false);
  assert.equal(after.isActive, true);
  assert.equal(after.proDaysRemaining, 15);
});

test("a mensagem pessoal conserva o benefício do colega depois do limite", () => {
  const link = "https://test.example.test/?ref=abc";
  assert.ok(referralMessage(link, true).includes(link + "\nSe depois você assinar, ganha 15 dias a mais e eu também."));
  assert.ok(referralMessage(link, false).endsWith("Se depois você assinar, ganha 15 dias a mais."));
});
