import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  daysBetween,
  findNextShift,
  formatHours,
  relativeDayLabel,
  shiftDurationHours,
} from "../src/lib/dashboard/next-shift.ts";

const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const shift = (id, data, hora_inicio, hora_fim, status = "agendado") => ({
  id,
  data,
  hora_inicio,
  hora_fim,
  status,
  place_id: "p1",
});

test("escolhe o agendado mais próximo, ignorando realizados, cancelados e passados", () => {
  const list = [
    shift("passado", "2026-11-28", "07:00", "19:00"),
    shift("realizado", "2026-11-30", "07:00", "19:00", "realizado"),
    shift("cancelado", "2026-11-30", "06:00", "12:00", "cancelado"),
    shift("depois", "2026-12-03", "07:00", "19:00"),
    shift("proximo", "2026-12-01", "19:00", "07:00"),
  ];
  assert.equal(findNextShift(list, "2026-11-29", "10:00")?.id, "proximo");
});

test("no mesmo dia, desempata pelo horário de início", () => {
  const list = [shift("noite", "2026-12-01", "19:00", "07:00"), shift("manha", "2026-12-01", "07:00", "13:00")];
  assert.equal(findNextShift(list, "2026-11-29", "10:00")?.id, "manha");
});

test("plantão de hoje some quando termina, mas o noturno que vira o dia continua", () => {
  const dia = shift("dia", "2026-11-29", "07:00", "13:00");
  const noite = shift("noite", "2026-11-29", "19:00", "07:00");
  assert.equal(findNextShift([dia], "2026-11-29", "12:59")?.id, "dia");
  assert.equal(findNextShift([dia], "2026-11-29", "13:00"), null);
  assert.equal(findNextShift([noite], "2026-11-29", "23:30")?.id, "noite");
});

test("sem plantão agendado, não mostra nada", () => {
  assert.equal(findNextShift([], "2026-11-29", "10:00"), null);
});

test("duração aceita plantão que passa da meia-noite", () => {
  assert.equal(shiftDurationHours("07:00", "19:00"), 12);
  assert.equal(shiftDurationHours("19:00:00", "07:00:00"), 12);
  assert.equal(shiftDurationHours("07:00", "07:00"), 24);
  assert.equal(shiftDurationHours("13:00", "19:30"), 6.5);
  assert.equal(formatHours(6.5), "6,5h");
  assert.equal(formatHours(12), "12h");
});

test("rótulo do dia: hoje, amanhã e em N dias, inclusive virando o mês e o ano", () => {
  assert.equal(relativeDayLabel("2026-11-29", "2026-11-29"), "Hoje");
  assert.equal(relativeDayLabel("2026-11-30", "2026-11-29"), "Amanhã");
  assert.equal(relativeDayLabel("2026-12-02", "2026-11-29"), "Em 3 dias");
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
});

test("a tela Início mostra o cartão só quando há próximo plantão e respeita o filtro de local", () => {
  const dashboard = read("src/components/dashboard/dashboard.tsx");
  assert.match(dashboard, /\{data\.next && \(\s*<NextShiftCard/);
  assert.match(dashboard, /findNextShift\(\s*shifts\.filter\(\(shift\) => matchesPlace\(shift\.place_id, placeId\)\)/);
  assert.match(dashboard, /timeZone: "America\/Bahia", hour: "2-digit"/);
});

test("o cartão é um link para a ficha, com área de toque e contraste adequados", () => {
  const card = read("src/components/dashboard/next-shift-card.tsx");
  assert.match(card, /href=\{`\/calendario\/plantao\/\$\{shift\.id\}`\}/);
  assert.match(card, /aria-label=\{`Próximo plantão:/);
  assert.match(card, /min-h-\[44px\]/);
  assert.match(card, /from-emerald-700 to-teal-800/);
});
