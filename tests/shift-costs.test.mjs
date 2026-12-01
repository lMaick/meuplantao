import assert from "node:assert/strict";
import test from "node:test";
import { calculateShiftCosts, EMPTY_SHIFT_COSTS } from "../src/lib/shifts/costs.ts";

test("plantão que vira o dia usa só as horas noturnas e de feriado do contrato", () => {
  const result = calculateShiftCosts(1200, "19:00", "07:00", {
    transport: 35, meals: 15.50, deductions: 10, nightPercent: 20, holidayPercent: 50, holidayMinutes: 120,
  });
  assert.deepEqual(result, {
    durationMinutes: 720, nightMinutes: 420, nightBonus: 140, holidayBonus: 100, totalCosts: 60.50, net: 1379.50,
  });
});

test("janelas parciais, limites diurnos e 24 horas", () => {
  for (const [start, end, expected] of [
    ["04:30", "05:30", 30], ["05:00", "22:00", 0], ["21:45", "22:15", 15],
    ["23:00", "23:00", 420], ["22:00", "05:00", 420], ["00:00", "00:00", 420],
  ]) {
    const result = calculateShiftCosts(100, start, end, EMPTY_SHIFT_COSTS);
    assert.equal(result.nightMinutes, expected);
    assert.equal(result.net, 100);
  }
});

test("um custo pode superar o valor base e produzir líquido negativo", () => {
  const result = calculateShiftCosts(0.1, "12:00", "13:00", { ...EMPTY_SHIFT_COSTS, meals: 0.3 });
  assert.equal(result.net, -0.2);
});

test("recalcular após encurtar o plantão limita o adicional às horas restantes", () => {
  const result = calculateShiftCosts(200, "07:00", "08:00", { ...EMPTY_SHIFT_COSTS, holidayPercent: 50, holidayMinutes: 120 });
  assert.equal(result.holidayBonus, 100);
});
