import { test } from "node:test";
import assert from "node:assert/strict";
import {
  initialFormValue,
  isBlindSuggestion,
  isValueMasked,
  offeredPlaceDefault,
  valueAfterPlaceChange,
} from "../src/lib/shifts/value-suggestion.ts";

const fresh = { isNewShift: true, saved: undefined, copied: undefined, placeDefault: 1200 };

test("origem do valor ao abrir o formulário", () => {
  assert.deepEqual(initialFormValue(fresh), { valor: "1200", source: "local" });
  assert.deepEqual(initialFormValue({ ...fresh, copied: 900 }), { valor: "900", source: "atalho" });
  assert.deepEqual(initialFormValue({ ...fresh, isNewShift: false, saved: 800 }), { valor: "800", source: "salvo" });
  assert.deepEqual(initialFormValue({ ...fresh, isNewShift: false, saved: null }), { valor: "", source: "salvo" });
});

test("troca do local muda ou limpa somente o valor automático", () => {
  const auto = { valor: "1200", source: "local" };
  assert.deepEqual(valueAfterPlaceChange(auto, 1500, true), { valor: "1500", source: "local" });
  assert.deepEqual(valueAfterPlaceChange(auto, null, true), { valor: "", source: "local" });
  assert.deepEqual(valueAfterPlaceChange({ valor: "", source: "local" }, 700, false), { valor: "700", source: "local" });
});

test("valor digitado, de atalho ou salvo é preservado", () => {
  for (const source of ["digitado", "atalho", "salvo"]) {
    const current = { valor: "950", source };
    assert.equal(valueAfterPlaceChange(current, 1500, true), current);
    assert.equal(valueAfterPlaceChange(current, null, false), current);
  }
});

test("campo vazio só é preenchido sozinho em plantão novo", () => {
  const empty = { valor: "", source: "salvo" };
  assert.equal(valueAfterPlaceChange(empty, 1500, false), empty);
  assert.deepEqual(valueAfterPlaceChange(empty, 1500, true), { valor: "1500", source: "local" });
});

test("oferece o padrão do novo local apenas quando é diferente", () => {
  const typed = { valor: "950", source: "digitado" };
  assert.equal(offeredPlaceDefault(typed, 1500), 1500);
  assert.equal(offeredPlaceDefault(typed, 950), null);
  assert.equal(offeredPlaceDefault(typed, null), null);
  assert.equal(offeredPlaceDefault({ valor: "", source: "salvo" }, 0), 0);
});

test("olho fechado oculta o preenchido e barra só sugestão não revelada", () => {
  const closed = { hidden: true, revealed: false };
  assert.equal(isValueMasked({ valor: "950", source: "salvo" }, closed), true);
  assert.equal(isValueMasked({ valor: "", source: "local" }, closed), false);
  assert.equal(isBlindSuggestion({ valor: "1200", source: "local" }, closed), true);
  assert.equal(isBlindSuggestion({ valor: "900", source: "atalho" }, closed), true);
  assert.equal(isBlindSuggestion({ valor: "950", source: "salvo" }, closed), false);
  assert.equal(isBlindSuggestion({ valor: "950", source: "digitado" }, closed), false);
  assert.equal(isBlindSuggestion({ valor: "1200", source: "local" }, { hidden: true, revealed: true }), false);
  assert.equal(isBlindSuggestion({ valor: "1200", source: "local" }, { hidden: false, revealed: false }), false);
});
