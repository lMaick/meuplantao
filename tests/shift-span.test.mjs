import { test } from "node:test";
import assert from "node:assert/strict";
import { describeShiftSpan, formatDayMonth } from "../src/lib/shifts/shift-span.ts";

test("mostra duração e saída no mesmo dia", () => {
  assert.equal(describeShiftSpan("2026-12-25", "07:00", "19:00"), "12 horas · termina em 25/12, às 19h");
});

test("noturno termina no dia seguinte, inclusive na virada do ano", () => {
  assert.equal(
    describeShiftSpan("2026-12-31", "19:00", "07:00"),
    "12 horas · termina em 01/01 (dia seguinte), às 7h",
  );
});

test("entrada igual à saída conta 24 horas", () => {
  assert.equal(describeShiftSpan("2028-02-28", "07:00", "07:00"), "24 horas · termina em 29/02 (dia seguinte), às 7h");
});

test("minutos, segundos vindos do banco e data ainda vazia", () => {
  assert.equal(describeShiftSpan("", "07:00:00", "19:30:00"), "12 h 30 min · termina no mesmo dia, às 19h30");
  assert.equal(describeShiftSpan("", "23:30", "00:00"), "30 minutos · termina no dia seguinte, às 0h");
  assert.equal(describeShiftSpan("2026-12-25", "07:00", "08:00"), "1 hora · termina em 25/12, às 8h");
});

test("sem entrada ou saída não há texto", () => {
  assert.equal(describeShiftSpan("2026-12-25", "07:00", ""), null);
  assert.equal(describeShiftSpan("2026-12-25", "", "19:00"), null);
});

test("data curta para o botão do dia selecionado", () => {
  assert.equal(formatDayMonth("2026-12-05"), "05/12");
});
