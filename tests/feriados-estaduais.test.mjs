import assert from "node:assert/strict";
import test from "node:test";
import { getHolidayMap, getHolidays, STATE_HOLIDAYS } from "../src/lib/holidays/index.ts";
import { UFS } from "../src/lib/preferences/holiday-prefs.ts";

test("tem uma lista para cada uma das 27 UFs, e nenhuma sigla a mais", () => {
  assert.deepEqual(Object.keys(STATE_HOLIDAYS).sort(), UFS.map(([uf]) => uf).sort());
});

test("nenhum feriado estadual repete o 20 de novembro (nacional desde 2024) e todos citam a lei", () => {
  for (const [uf, list] of Object.entries(STATE_HOLIDAYS)) {
    for (const spec of list) {
      assert.ok(!(spec.type !== "pascoa" && spec.month === 11 && spec.day === 20), `${uf}: ${spec.name}`);
      assert.ok(spec.lei.length > 0, `${uf}: ${spec.name} sem lei`);
    }
  }
});

test("sem estado escolhido, a agenda não mostra feriado estadual", () => {
  assert.ok(getHolidays(2026).every((h) => h.kind !== "estadual"));
  assert.ok(getHolidays(2026, { uf: "XX" }).every((h) => h.kind !== "estadual"));
});

test("Bahia: 2 de julho aparece só para quem escolheu a Bahia", () => {
  assert.deepEqual(getHolidayMap(2026, { uf: "BA" }).get("2026-07-02"), {
    date: "2026-07-02",
    name: "Independência da Bahia",
    kind: "estadual",
  });
  assert.equal(getHolidayMap(2026, { uf: "SP" }).get("2026-07-02"), undefined);
  assert.equal(getHolidayMap(2026, { uf: "SP" }).get("2026-07-09")?.name, "Revolução Constitucionalista");
});

test("feriados ligados à Páscoa (ES, RJ e DF) em 2026", () => {
  assert.equal(getHolidayMap(2026, { uf: "ES" }).get("2026-04-13")?.name, "Nossa Senhora da Penha");
  // RJ: Carnaval e Corpus Christi viram feriado estadual (mais forte que ponto facultativo).
  assert.equal(getHolidayMap(2026, { uf: "RJ" }).get("2026-02-17")?.kind, "estadual");
  assert.equal(getHolidayMap(2026, { uf: "RJ" }).get("2026-06-04")?.kind, "estadual");
  assert.equal(getHolidayMap(2026, { uf: "DF" }).get("2026-06-04")?.kind, "estadual");
  // Mesmo sem pontos facultativos, o feriado estadual do RJ continua.
  assert.equal(getHolidayMap(2026, { uf: "RJ", facultativos: false }).get("2026-06-04")?.name, "Corpus Christi");
  assert.equal(getHolidayMap(2026, { uf: "BA", facultativos: false }).get("2026-06-04"), undefined);
});

test("data igual a feriado nacional junta os nomes e fica como nacional (DF em 21/4)", () => {
  assert.deepEqual(getHolidayMap(2026, { uf: "DF" }).get("2026-04-21"), {
    date: "2026-04-21",
    name: "Tiradentes / Aniversário de Brasília",
    kind: "nacional",
  });
});

test("Santa Catarina: 11 de agosto passa para o domingo seguinte", () => {
  // 11/08/2026 é terça: vai para domingo 16/08.
  assert.equal(getHolidayMap(2026, { uf: "SC" }).get("2026-08-16")?.name, "Dia de Santa Catarina");
  assert.equal(getHolidayMap(2026, { uf: "SC" }).get("2026-08-11"), undefined);
  // 11/08/2024 caiu num domingo: fica.
  assert.equal(getHolidayMap(2024, { uf: "SC" }).get("2024-08-11")?.name, "Dia de Santa Catarina");
});

test("Mato Grosso e Paraná não têm feriado estadual", () => {
  assert.equal(STATE_HOLIDAYS.MT.length, 0);
  assert.equal(STATE_HOLIDAYS.PR.length, 0);
});
