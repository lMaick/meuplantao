import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { shiftCountByDay, weekDays } from "../src/lib/dashboard/week.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("semana vai de domingo a sábado, inclusive virando o mês e o ano", () => {
  assert.deepEqual(weekDays("2026-11-29"), [
    "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05",
  ]);
  assert.deepEqual(weekDays("2026-12-31"), [
    "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
  ]);
  assert.equal(weekDays("2026-12-05")[0], "2026-11-29", "sábado fica na semana que começou no domingo");
});

test("ponto do dia ignora plantão cancelado", () => {
  const counts = shiftCountByDay([
    { data: "2026-12-01", status: "agendado" },
    { data: "2026-12-01", status: "realizado" },
    { data: "2026-12-02", status: "cancelado" },
  ]);
  assert.equal(counts.get("2026-12-01"), 2);
  assert.equal(counts.has("2026-12-02"), false);
});

test("Início com cara de app: sem títulos de site, quadradinhos 2x2 e faixa da semana", () => {
  const dashboard = read("src/components/dashboard/dashboard.tsx");
  assert.doesNotMatch(dashboard, /Painel de Conciliação|Resumo financeiro<\/h1>|Calendário e novo plantão/);
  assert.match(dashboard, /<h1 className="sr-only lg:not-sr-only/);
  assert.match(dashboard, /data-tour="inicio-resumo"[^>]*grid-cols-2/);
  assert.match(dashboard, /<WeekStrip/);
  assert.match(dashboard, /Nenhum plantão agendado/);
  // valores em reais podem ser escondidos pelo botão de olho
  assert.match(dashboard, /isMoney && "valor-sensivel"/);
  assert.match(read("src/components/dashboard/next-shift-card.tsx"), /valor-sensivel/);
});

test("faixa da semana abre o dia na Agenda e a Agenda aceita ?dia=", () => {
  const strip = read("src/components/dashboard/week-strip.tsx");
  assert.match(strip, /href=\{`\/calendario\?dia=\$\{iso\}`\}/);
  assert.match(strip, /aria-current=\{isToday \? "date" : undefined\}/);
  assert.match(strip, /min-h-\[4\.25rem\]/);
  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /query\.get\("dia"\)/);
  assert.ok(calendar.includes(".test(diaParam)"), "valida o formato da data antes de usar");
});
