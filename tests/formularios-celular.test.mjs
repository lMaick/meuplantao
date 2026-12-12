import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { isFormDirty } from "../src/lib/forms/form-dirty.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("rascunho: só conta como alterado o que mudou de verdade (espaços não contam)", () => {
  const empty = { nome: "", endereco: "", valorPadrao: "" };
  assert.equal(isFormDirty(empty, { ...empty }), false);
  assert.equal(isFormDirty(empty, { ...empty, nome: "   " }), false);
  assert.equal(isFormDirty(empty, { ...empty, nome: "Hospital Teste" }), true);
  const editing = { nome: "UPA Norte", telefone: "71999990000", tipo: "instituicao" };
  assert.equal(isFormDirty(editing, { ...editing }), false);
  assert.equal(isFormDirty(editing, { ...editing, tipo: "pessoa" }), true);
});

test("voltar do Android protege Novo local e Novo contato (fecha ou pede confirmação)", () => {
  const guard = read("src/lib/forms/use-form-back-guard.ts");
  assert.match(guard, /useBackGuard\(open, requestClose\)/);
  assert.match(guard, /if \(!open \|\| !dirty \|\| busy \|\| confirmDiscard\) return;/);
  assert.match(guard, /watchDraftClose\(window, \(\) => setConfirmDiscard\(true\)\)/);
  assert.match(guard, /if \(confirmDiscard\) \{\s*setConfirmDiscard\(false\);\s*return "keep-open";/);
  assert.match(guard, /if \(dirty\) \{\s*setConfirmDiscard\(true\);\s*return "keep-open";\s*\}\s*onClose\(\);/);
  for (const file of ["src/lib/places/places-page.tsx", "src/components/contacts/contacts-page.tsx"]) {
    const src = read(file);
    assert.equal(src.match(/onClick=\{backGuard\.requestClose\}/g)?.length, 2);
    assert.match(src, /useFormBackGuard\(\{/, `${file} usa a proteção`);
    assert.match(src, /dirty: isFormDirty\(initialForm, form\)/, `${file} compara com o formulário inicial`);
    assert.match(src, /<DiscardPrompt onKeepEditing=\{backGuard\.keepEditing\} onDiscard=\{backGuard\.discard\} \/>/);
  }
  const prompt = read("src/components/ui/discard-prompt.tsx");
  assert.match(prompt, /<dialog\b/);
  assert.match(prompt, /dialog\.showModal\(\)/);
  assert.match(prompt, /onCancel=\{onKeepEditing\}/);
  assert.match(prompt, /role="alertdialog"/);
  assert.match(prompt, /if \(!event\.currentTarget\.open\) onKeepEditing\(\);/);
  assert.match(prompt, /Continuar editando/);
  assert.match(prompt, /keepRef\.current\?\.focus\(\)/, "foco na escolha segura");
});

test("janelas não ficam mais altas que a tela no Chrome antigo nem recarregam ao puxar", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /\.max-h-folha \{\s*max-height: 90vh;\s*overscroll-behavior: contain;/);
  assert.match(css, /@supports \(height: 1dvh\) \{\s*\.max-h-folha \{ max-height: 90dvh; \}/);
  for (const file of [
    "src/components/shifts/shift-calendar.tsx",
    "src/components/subscription/paywall-modal.tsx",
    "src/lib/places/places-page.tsx",
    "src/components/contacts/contacts-page.tsx",
  ]) {
    const src = read(file);
    assert.match(src, /max-h-folha /, `${file} usa a altura com reserva`);
    assert.doesNotMatch(src, /max-h-\[9\ddvh\]/, `${file} sem dvh puro`);
  }
  assert.match(read("src/components/tour/welcome-flow.tsx"), /max-h-folha-92 /);
});
