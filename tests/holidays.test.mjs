import assert from "node:assert/strict";
import test from "node:test";
import { getEasterDate, getHolidayForDate, getHolidayMap, getHolidays } from "../src/lib/holidays/index.ts";

test("calcula a Páscoa pelo algoritmo de Meeus/Butcher para 2025, 2026 e 2027", () => {
  assert.equal(getEasterDate(2025), "2025-04-20");
  assert.equal(getEasterDate(2026), "2026-04-05");
  assert.equal(getEasterDate(2027), "2027-03-28");
});

test("calcula feriados móveis derivados da Páscoa em 2026", () => {
  const map = getHolidayMap(2026);

  assert.deepEqual(map.get("2026-02-16"), {
    date: "2026-02-16",
    name: "Carnaval",
    kind: "facultativo",
  });
  assert.deepEqual(map.get("2026-02-17"), {
    date: "2026-02-17",
    name: "Carnaval",
    kind: "facultativo",
  });
  assert.deepEqual(map.get("2026-04-03"), {
    date: "2026-04-03",
    name: "Sexta-feira Santa",
    kind: "nacional",
  });
  assert.deepEqual(map.get("2026-06-04"), {
    date: "2026-06-04",
    name: "Corpus Christi",
    kind: "facultativo",
  });
  assert.equal(map.get("2026-04-05"), undefined);
});

test("inclui os 9 feriados nacionais fixos, incluindo 20/11", () => {
  const map = getHolidayMap(2026);
  const expectedFixed = [
    ["2026-01-01", "Confraternização Universal"],
    ["2026-04-21", "Tiradentes"],
    ["2026-05-01", "Dia do Trabalho"],
    ["2026-09-07", "Independência"],
    ["2026-10-12", "Nossa Senhora Aparecida"],
    ["2026-11-02", "Finados"],
    ["2026-11-15", "Proclamação da República"],
    ["2026-11-20", "Dia Nacional de Zumbi e da Consciência Negra"],
    ["2026-12-25", "Natal"],
  ];

  for (const [date, name] of expectedFixed) {
    assert.deepEqual(map.get(date), { date, name, kind: "nacional" });
  }
  assert.equal(map.size, 13);
});

test("getHolidays devolve lista ordenada cronologicamente e getHolidayForDate consulta por AAAA-MM-DD", () => {
  const list = getHolidays(2026);
  assert.equal(list.length, 13);
  const dates = list.map((item) => item.date);
  assert.deepEqual(dates, [...dates].sort());

  assert.equal(getHolidayForDate("2026-11-20")?.name, "Dia Nacional de Zumbi e da Consciência Negra");
  assert.equal(getHolidayForDate("2026-06-05"), undefined);
  assert.equal(getHolidayForDate("data-invalida"), undefined);
});

test("preserva ambos os nomes quando Sexta-feira Santa coincide com Tiradentes (2000)", () => {
  const map = getHolidayMap(2000);
  const april21 = map.get("2000-04-21");
  assert.ok(april21);
  assert.equal(april21.kind, "nacional");
  assert.match(april21.name, /Tiradentes/);
  assert.match(april21.name, /Sexta-feira Santa/);
});

test("rejeita ano inválido", () => {
  assert.throws(() => getHolidays(1500), RangeError);
  assert.throws(() => getHolidays(2026.5), RangeError);
});

test("calendário: leitor de tela diferencia feriado de ponto facultativo e mantém os plantões no computador", async () => {
  const fs = await import("node:fs");
  const calendar = fs.readFileSync("src/components/shifts/shift-calendar.tsx", "utf8");
  assert.match(calendar, /\$\{holidayKindLabel\[holiday\.kind\]\.toLowerCase\(\)\}: \$\{holiday\.name\}/);
  assert.match(calendar, /nacional: "Feriado nacional",\s*estadual: "Feriado estadual",\s*facultativo: "Ponto facultativo"/);
  // A célula do computador não usa aria-label: o nome vem do conteúdo visível (dia, feriado e plantões).
  const desktop = calendar.slice(calendar.indexOf("DESKTOP EXPANDED VIEW"), calendar.indexOf("Legenda de feriados"));
  assert.doesNotMatch(desktop, /aria-label=\{day \? dayAriaLabel/);
});
