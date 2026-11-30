import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { isDayFree, overnightSpillDays, shiftCountByDay, weekDays } from "../src/lib/dashboard/week.ts";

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

test("plantão que vira a noite ocupa também a manhã do dia seguinte", () => {
  const shifts = [
    { data: "2026-12-01", status: "agendado", hora_inicio: "19:00:00", hora_fim: "07:00:00" },
    { data: "2026-12-03", status: "agendado", hora_inicio: "07:00:00", hora_fim: "19:00:00" },
    { data: "2026-12-04", status: "cancelado", hora_inicio: "19:00:00", hora_fim: "07:00:00" },
  ];
  assert.deepEqual([...overnightSpillDays(shifts)], ["2026-12-02"]);
  assert.equal(isDayFree(shifts, "2026-12-01"), false, "dia em que o plantão começa");
  assert.equal(isDayFree(shifts, "2026-12-02"), false, "manhã em que o plantão da noite anterior termina");
  assert.equal(isDayFree(shifts, "2026-12-03"), false, "plantão diurno comum");
  assert.equal(isDayFree(shifts, "2026-12-04"), true, "cancelado não ocupa o dia");
  assert.equal(isDayFree(shifts, "2026-12-05"), true, "cancelado que vira a noite não ocupa o dia seguinte");
  assert.equal(isDayFree([], "2026-12-01"), true);
  assert.equal(isDayFree([{ data: "2026-12-01", status: "agendado", hora_inicio: "18:00", hora_fim: "00:00" }], "2026-12-02"), true);
  // virada de mês e de ano
  const newYear = [{ data: "2026-12-31", status: "agendado", hora_inicio: "19:00", hora_fim: "07:00" }];
  assert.deepEqual([...overnightSpillDays(newYear)], ["2027-01-01"]);
  // fim igual ao início conta como virada (24h), como no cartão do próximo plantão
  assert.equal(isDayFree([{ data: "2026-12-01", status: "agendado", hora_inicio: "07:00", hora_fim: "07:00" }], "2026-12-02"), false);
});

test("Início: semana logo abaixo do próximo plantão, antes dos indicadores, com aviso de dia livre", () => {
  const dashboard = read("src/components/dashboard/dashboard.tsx");
  const next = dashboard.indexOf("<NextShiftCard");
  const empty = dashboard.indexOf("Nenhum plantão agendado");
  const strip = dashboard.indexOf("<WeekStrip");
  const kpis = dashboard.indexOf('data-tour="inicio-resumo"');
  assert.ok(next > -1 && empty > next && strip > empty && kpis > strip, "ordem: próximo plantão, semana, indicadores");
  // respeita o filtro de local e avisa quando o aviso vale só para o local escolhido
  assert.match(dashboard, /shifts=\{shifts\.filter\(\(shift\) => matchesPlace\(shift\.place_id, placeId\)\)\}/);
  assert.match(dashboard, /placeFiltered=\{placeId !== ALL_PLACES\}/);
  const strip_ = read("src/components/dashboard/week-strip.tsx");
  assert.match(strip_, /Sem plantão agendado hoje/);
  assert.match(strip_, /placeFiltered \? " neste local" : ""/);
  assert.match(strip_, /overnightSpillDays/);
});

test("skeleton do Início segue a nova ordem: próximo plantão, 7 dias da semana e indicadores 2x2", () => {
  const skeleton = read("src/components/ui/skeletons.tsx");
  const body = skeleton.slice(skeleton.indexOf("export function DashboardSkeleton"), skeleton.indexOf("export function CalendarSkeleton"));
  const nextCard = body.indexOf("Próximo plantão");
  const week = body.indexOf("grid grid-cols-7");
  const kpis = body.indexOf("grid min-w-0 grid-cols-2");
  assert.ok(nextCard > -1 && week > nextCard && kpis > week, "ordem do skeleton igual à da tela");
  assert.match(body, /min-h-\[4\.25rem\]/, "mesma altura da célula da semana, sem salto");
  assert.match(body, /length: 7/);
});
