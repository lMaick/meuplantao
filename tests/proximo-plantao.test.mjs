import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  addDaysIso,
  daysBetween,
  findNextShift,
  formatHours,
  hasShiftEnded,
  isShiftInProgress,
  relativeDayLabel,
  selectUpcomingShifts,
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

test("plantão de ontem que vira a noite segue em andamento após meia-noite e sai ao terminar", () => {
  const virada = shift("virada", "2026-12-31", "19:00", "07:00");
  const proximo = shift("depois", "2027-01-01", "19:00", "07:00");
  const vinteQuatro = shift("24h", "2026-12-31", "07:00", "07:00");

  assert.equal(findNextShift([virada, proximo], "2026-12-31", "18:45")?.id, "virada");
  assert.equal(isShiftInProgress(virada, "2026-12-31", "18:45"), false);

  assert.equal(findNextShift([virada, proximo], "2027-01-01", "00:10")?.id, "virada");
  assert.equal(isShiftInProgress(virada, "2027-01-01", "00:10"), true);

  assert.equal(findNextShift([virada, proximo], "2027-01-01", "06:59")?.id, "virada");
  assert.equal(isShiftInProgress(virada, "2027-01-01", "06:59"), true);

  assert.equal(findNextShift([virada, proximo], "2027-01-01", "07:00")?.id, "depois");
  assert.equal(isShiftInProgress(virada, "2027-01-01", "07:00"), false);
  assert.equal(hasShiftEnded(virada, "2027-01-01", "07:00"), true);

  assert.equal(findNextShift([vinteQuatro], "2027-01-01", "06:59")?.id, "24h");
  assert.equal(isShiftInProgress(vinteQuatro, "2027-01-01", "06:59"), true);
  assert.equal(findNextShift([vinteQuatro], "2027-01-01", "07:00"), null);
});

test("próximos 7 dias: hoje + 6 dias sem passados, conta total antes de limitar 5 e evita repetir o destaque", () => {
  assert.equal(addDaysIso("2026-12-12", 6), "2026-12-18");
  const today = "2026-12-12";
  const shifts = [
    shift("passado-hoje", "2026-12-12", "07:00", "13:00"),
    shift("s1", "2026-12-12", "19:00", "07:00"),
    shift("s2", "2026-12-13", "07:00", "19:00"),
    shift("s3", "2026-12-14", "07:00", "19:00"),
    shift("s4", "2026-12-15", "07:00", "19:00"),
    shift("s5", "2026-12-16", "07:00", "19:00"),
    shift("s6", "2026-12-17", "07:00", "19:00"),
    shift("s7", "2026-12-18", "07:00", "19:00"),
    shift("dia-7-fora", "2026-12-19", "07:00", "19:00"),
    shift("cancelado", "2026-12-14", "19:00", "07:00", "cancelado"),
  ];

  const next = findNextShift(shifts, today, "15:00");
  assert.equal(next?.id, "s1");

  const summary = selectUpcomingShifts(shifts, today, "15:00", {
    excludeShiftId: next?.id ?? null,
    days: 6,
    limit: 5,
  });
  assert.equal(summary.startIso, "2026-12-12");
  assert.equal(summary.endIso, "2026-12-18");
  assert.equal(summary.total, 7, "conta todos os 7 do intervalo, sem o passado de hoje nem o dia +7");
  assert.equal(summary.excludedShown, true);
  assert.deepEqual(
    summary.items.map((s) => s.id),
    ["s2", "s3", "s4", "s5", "s6"]
  );
  assert.equal(summary.remainingHidden, 1);
});

test("rótulo do dia: ontem, hoje, amanhã e em N dias, inclusive virando o mês e o ano", () => {
  assert.equal(relativeDayLabel("2026-11-28", "2026-11-29"), "Ontem");
  assert.equal(relativeDayLabel("2026-11-29", "2026-11-29"), "Hoje");
  assert.equal(relativeDayLabel("2026-11-30", "2026-11-29"), "Amanhã");
  assert.equal(relativeDayLabel("2026-12-02", "2026-11-29"), "Em 3 dias");
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
});

test("a tela Início mostra o cartão só quando há próximo plantão, atualiza ao reabrir e respeita o filtro de local", () => {
  const dashboard = read("src/components/dashboard/dashboard.tsx");
  assert.match(dashboard, /\{data\.next && \(\s*<NextShiftCard/);
  assert.match(dashboard, /findNextShift\(\s*shifts\.filter\(\(shift\) => matchesPlace\(shift\.place_id, placeId\)\)/);
  assert.match(dashboard, /selectUpcomingShifts\(/);
  assert.match(dashboard, /data\.upcomingSummary\.total/);
  assert.match(dashboard, /paymentsHref\("recebidos"\)/);
  assert.match(dashboard, /receivedInPeriod\(/);
  assert.match(dashboard, /visibilitychange/);
  assert.match(dashboard, /setInterval/);
  assert.match(dashboard, /timeZone: "America\/Bahia", hour: "2-digit"/);
});

test("o cartão é um link para a ficha, mostra Em andamento quando ativo, com área de toque e contraste adequados", () => {
  const card = read("src/components/dashboard/next-shift-card.tsx");
  assert.match(card, /href=\{`\/calendario\/plantao\/\$\{shift\.id\}`\}/);
  assert.match(card, /aria-label=\{ariaLabel\}/);
  assert.match(card, /Em andamento/);
  assert.match(card, /Termina /);
  assert.match(card, /min-h-\[44px\]/);
  assert.match(card, /from-emerald-700 to-teal-800/);
});
