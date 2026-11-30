import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const page = fs.readFileSync(new URL("../src/app/calendario/plantao/[id]/page.tsx", import.meta.url), "utf8");

test("ficha do plantão agendado tem o botão Confirmar plantão realizado, com 44px", () => {
  assert.match(page, /shift\.status === "agendado" && \(/);
  assert.match(page, /Confirmar plantão realizado/);
  const button = page.slice(page.indexOf("onClick={() => void confirmShiftAction()}"));
  assert.match(button.slice(0, 300), /min-h-\[44px\]/);
});

test("confirmação segue as regras do Início: assinatura, TWA, padrões do local e RPC", () => {
  assert.match(page, /canCreateShift\(trial\)/);
  assert.match(page, /useIsTwa\(\)/);
  assert.match(page, /setPaywallOpen\(true\)/);
  assert.match(page, /router\.push\("\/assinatura"\)/);
  assert.match(page, /resolveRealizedDefaults\(current, placeData\)/);
  assert.match(page, /!defaults\.completo/);
  assert.match(page, /valor <= 0/);
  assert.match(page, /router\.push\(editUrl\)/);
  assert.match(page, /\/calendario\?editar=\$\{current\.id\}/);
  assert.match(page, /status: "realizado"/);
  assert.match(page, /saveShiftWithObligation\(current\.id/);
  assert.match(page, /<PaywallModal open=\{paywallOpen\}/);
});

test("proteção contra clique duplo e recarga da ficha após confirmar", () => {
  assert.match(page, /confirmingRef\.current/);
  assert.match(page, /disabled=\{busy !== ""\}/);
  const action = page.slice(page.indexOf("async function confirmShiftAction"), page.indexOf("async function cancelShiftAction"));
  assert.ok(action.indexOf("await saveShiftWithObligation") < action.indexOf("await load(id)"), "recarrega depois de salvar");
  assert.match(action, /finally \{[\s\S]*confirmingRef\.current = false/);
});

test("mensagem de confirmação não mostra valor em reais (modo ocultar valores)", () => {
  const action = page.slice(page.indexOf("async function confirmShiftAction"), page.indexOf("async function cancelShiftAction"));
  const notice = action.slice(action.indexOf("setNotice(\"Plantão"), action.indexOf("} catch"));
  assert.doesNotMatch(notice, /brl\.format|R\$|valor\}/);
  // valores já exibidos na ficha continuam marcados
  assert.match(page, /valor-sensivel mt-1 text-lg font-bold/);
});
