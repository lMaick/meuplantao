import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  buildHandoffWhatsAppMessage,
  buildHandoffWhatsAppUrl,
  canRepassShift,
  isPendingHandoff,
  validateHandoffInput,
} from "../src/lib/shifts/handoff.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("validateHandoffInput normaliza campos válidos e rejeita entradas inválidas", () => {
  const valid = validateHandoffInput({
    shift_id: "shift-1",
    kind: "troca",
    contact_id: "contact-1",
    colleague_name: "  Dr.   Carlos Silva  ",
    return_date: "2026-12-19",
    resolved: false,
    notes: "  Hospital paga direto  ",
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.data.colleague_name, "Dr. Carlos Silva");
  assert.equal(valid.data.notes, "Hospital paga direto");

  const emptyName = validateHandoffInput({
    shift_id: "shift-1",
    kind: "repassado",
    contact_id: null,
    colleague_name: "   ",
    return_date: null,
    notes: null,
  });
  assert.equal(emptyName.ok, false);

  const badDate = validateHandoffInput({
    shift_id: "shift-1",
    kind: "troca",
    contact_id: null,
    colleague_name: "Dra. Ana",
    return_date: "2026-02-31",
    notes: null,
  });
  assert.equal(badDate.ok, false);

  const longNotes = validateHandoffInput({
    shift_id: "shift-1",
    kind: "assumido",
    contact_id: null,
    colleague_name: "Dra. Ana",
    return_date: null,
    notes: "x".repeat(245),
  });
  assert.equal(longNotes.ok, false);
});

test("canRepassShift bloqueia repasse com pagamento registrado e isPendingHandoff detecta pendências", () => {
  assert.equal(canRepassShift(false).ok, true);
  const blocked = canRepassShift(true);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /pagamento registrado/);

  assert.equal(isPendingHandoff({ kind: "troca", return_date: null, resolved: false }), true);
  assert.equal(isPendingHandoff({ kind: "troca", return_date: "2026-12-20", resolved: true }), false);
  assert.equal(isPendingHandoff({ kind: "repassado", return_date: "2026-12-20", resolved: false }), true);
  assert.equal(isPendingHandoff({ kind: "assumido", return_date: null, resolved: false }), false);
});

test("mensagens de WhatsApp da troca/repasse são claras, sem R$ e normalizam telefones brasileiros", () => {
  const trocaMsg = buildHandoffWhatsAppMessage({
    kind: "troca",
    colleagueName: "Dr. Carlos",
    placeName: "Hospital Central",
    shiftDate: "2026-12-12",
    horaInicio: "19:00:00",
    horaFim: "07:00:00",
    returnDate: "2026-12-19",
    notes: "UTI Adulto",
  });
  assert.match(trocaMsg, /Dr\. Carlos/);
  assert.match(trocaMsg, /12\/12 \(19:00–07:00\)/);
  assert.match(trocaMsg, /Hospital Central/);
  assert.match(trocaMsg, /19\/12/);
  assert.match(trocaMsg, /UTI Adulto/);
  assert.doesNotMatch(trocaMsg, /R\$/);

  const repasseMsg = buildHandoffWhatsAppMessage({
    kind: "repassado",
    colleagueName: "Dra. Ana",
    placeName: "UPA Norte",
    shiftDate: "2026-12-15",
    horaInicio: "07:00",
    horaFim: "19:00",
  });
  assert.match(repasseMsg, /repasse/);

  const url = buildHandoffWhatsAppUrl("(71) 99999-8888", trocaMsg);
  assert.ok(url?.startsWith("https://wa.me/5571999998888?text="));
  assert.equal(buildHandoffWhatsAppUrl("123", trocaMsg), null);
});

test("migration 1.5.0 da tabela shift_handoffs cumpre RLS, FKs seguras e versionamento de contrato", () => {
  const sql = read("supabase/migrations/20261201180000_shift_handoffs.sql");
  assert.match(sql, /create table if not exists public\.shift_handoffs/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.shift_handoffs from public, anon, authenticated/);
  assert.match(sql, /foreign key \(shift_id, user_id\) references public\.shifts \(id, user_id\) on delete cascade/);
  assert.match(sql, /foreign key \(contact_id, user_id\) references public\.contacts \(id, user_id\) on delete set null \(contact_id\)/);
  assert.match(sql, /shift_handoffs_select_own/);
  assert.match(sql, /shift_handoffs_insert_own[\s\S]*has_active_entitlement/);
  assert.match(sql, /shift_handoffs_update_own[\s\S]*has_active_entitlement/);
  assert.match(sql, /shift_handoffs_delete_own[\s\S]*has_active_entitlement/);
  assert.match(sql, /contract_version = '1\.5\.0'/);
});

test("contrato de UI, ergonomia móvel e integridade financeira na ficha do plantão e Agenda", () => {
  const card = read("src/components/shifts/shift-handoff-card.tsx");
  assert.match(card, /useBackGuard/);
  assert.match(card, /useFocusTrap/);
  assert.match(card, /visualViewport/);
  assert.match(card, /max-h-folha/);
  assert.match(card, /InlineContactForm/);
  assert.match(card, /canRepassShift/);
  assert.doesNotMatch(card, /\.from\(/, "UI não consulta Supabase direto");

  const detail = read("src/app/calendario/plantao/[id]/page.tsx");
  assert.match(detail, /<ShiftHandoffCard/);
  assert.match(detail, /saveShiftWithObligation/);
  assert.match(detail, /upsertShiftHandoff/);

  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /listShiftHandoffs/);
  assert.match(calendar, /HANDOFF_KIND_SHORT/);
});
