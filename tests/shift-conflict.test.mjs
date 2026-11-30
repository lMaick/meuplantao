import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  crossesMidnight,
  findShiftConflicts,
  intervalsOverlap,
  shiftInterval,
} from "../src/lib/shifts/conflict.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

let seq = 0;
const shift = (data, hora_inicio, hora_fim, status = "agendado", id = `s${++seq}`) => ({
  id,
  data,
  hora_inicio,
  hora_fim,
  status,
  place_id: "p1",
});

const find = (dates, inicio, fim, existing, options) =>
  findShiftConflicts(Array.isArray(dates) ? dates : [dates], inicio, fim, existing, options);

test("mesmo dia com sobreposição conflita", () => {
  const existing = [shift("2026-12-10", "07:00", "13:00")];
  const result = find("2026-12-10", "12:00", "18:00", existing);
  assert.equal(result.length, 1);
  assert.equal(result[0].data, "2026-12-10");
  assert.equal(result[0].shift.id, existing[0].id);
  // um plantão dentro do outro também conflita, nos dois sentidos
  assert.equal(find("2026-12-10", "08:00", "09:00", existing).length, 1);
  assert.equal(find("2026-12-10", "06:00", "20:00", existing).length, 1);
});

test("mesmo dia sem sobreposição não conflita", () => {
  const existing = [shift("2026-12-10", "07:00", "13:00")];
  assert.deepEqual(find("2026-12-10", "14:00", "18:00", existing), []);
  assert.deepEqual(find("2026-12-11", "07:00", "13:00", existing), []);
});

test("horários encostados na troca não conflitam (07–19 + 19–07)", () => {
  const day = [shift("2026-12-10", "07:00", "19:00")];
  assert.deepEqual(find("2026-12-10", "19:00", "07:00", day), [], "noite logo depois do dia");
  const night = [shift("2026-12-10", "19:00", "07:00")];
  assert.deepEqual(find("2026-12-11", "07:00", "19:00", night), [], "dia logo depois da noite, 07:00 == 07:00");
  assert.deepEqual(find("2026-12-10", "07:00", "19:00", night), [], "dia antes da noite do mesmo dia");
  // aceita HH:MM:SS do banco
  assert.deepEqual(find("2026-12-11", "07:00:00", "19:00:00", [shift("2026-12-10", "19:00:00", "07:00:00")]), []);
  // um minuto a mais já conflita
  assert.equal(find("2026-12-11", "06:59", "19:00", night).length, 1);
});

test("plantão noturno que vira a noite conflita com a manhã do dia seguinte", () => {
  const night = [shift("2026-12-10", "19:00", "07:00")];
  assert.equal(find("2026-12-11", "06:00", "12:00", night).length, 1);
  // e na direção inversa: candidato noturno contra plantão da manhã seguinte
  const morning = [shift("2026-12-11", "06:00", "12:00")];
  const result = find("2026-12-10", "19:00", "07:00", morning);
  assert.equal(result.length, 1);
  assert.equal(result[0].shift.id, morning[0].id);
  // dois plantões noturnos no mesmo dia
  assert.equal(find("2026-12-10", "22:00", "04:00", night).length, 1);
  // noite do dia seguinte não bate
  assert.deepEqual(find("2026-12-11", "19:00", "07:00", night), []);
});

test("vira o mês e o ano sem errar o dia seguinte", () => {
  const newYear = [shift("2026-12-31", "19:00", "07:00")];
  assert.equal(find("2027-01-01", "06:00", "10:00", newYear).length, 1);
  assert.deepEqual(find("2027-01-01", "07:00", "10:00", newYear), []);
  const endOfMonth = [shift("2026-11-30", "19:00", "07:00")];
  assert.equal(find("2026-12-01", "05:00", "08:00", endOfMonth).length, 1);
  // 29/02 em ano bissexto
  assert.equal(find("2028-03-01", "01:00", "03:00", [shift("2028-02-29", "20:00", "08:00")]).length, 1);
});

test("fim igual ao início dura 24h", () => {
  const full = [shift("2026-12-10", "07:00", "07:00")];
  assert.equal(find("2026-12-10", "18:00", "20:00", full).length, 1);
  assert.equal(find("2026-12-11", "06:00", "08:00", full).length, 1);
  assert.deepEqual(find("2026-12-11", "07:00", "19:00", full), []);
});

test("plantão cancelado é ignorado", () => {
  const existing = [shift("2026-12-10", "07:00", "19:00", "cancelado")];
  assert.deepEqual(find("2026-12-10", "08:00", "12:00", existing), []);
  // cancelado que vira a noite também não ocupa a manhã seguinte
  assert.deepEqual(find("2026-12-11", "01:00", "05:00", [shift("2026-12-10", "19:00", "07:00", "cancelado")]), []);
  // realizado e agendado contam
  assert.equal(find("2026-12-10", "08:00", "12:00", [shift("2026-12-10", "07:00", "19:00", "realizado")]).length, 1);
  assert.equal(find("2026-12-10", "08:00", "12:00", [shift("2026-12-10", "07:00", "19:00", "agendado")]).length, 1);
});

test("na edição o próprio plantão é ignorado, mas os outros não", () => {
  const own = shift("2026-12-10", "07:00", "19:00", "agendado", "own");
  const other = shift("2026-12-10", "18:00", "22:00", "agendado", "other");
  assert.deepEqual(find("2026-12-10", "07:00", "19:00", [own], { excludeShiftId: "own" }), []);
  const result = find("2026-12-10", "07:00", "19:00", [own, other], { excludeShiftId: "own" });
  assert.deepEqual(result.map((item) => item.shift.id), ["other"]);
  // sem excludeShiftId (criação) o plantão existente conflita
  assert.equal(find("2026-12-10", "07:00", "19:00", [own]).length, 1);
  assert.equal(find("2026-12-10", "07:00", "19:00", [own], { excludeShiftId: null }).length, 1);
});

test("várias datas: acusa só as datas que batem, ordenado e sem repetir", () => {
  const existing = [
    shift("2026-12-12", "08:00", "20:00", "agendado", "b"),
    shift("2026-12-10", "19:00", "07:00", "agendado", "a"),
    shift("2026-12-14", "08:00", "20:00", "cancelado", "c"),
  ];
  const result = find(["2026-12-14", "2026-12-12", "2026-12-11", "2026-12-12", "2026-12-13"], "06:00", "10:00", existing);
  assert.deepEqual(
    result.map((item) => [item.data, item.shift.id]),
    [
      ["2026-12-11", "a"], // manhã seguinte à noite do dia 10
      ["2026-12-12", "b"],
    ],
  );
  assert.deepEqual(find([], "06:00", "10:00", existing), []);
});

test("um plantão novo pode bater com mais de um existente", () => {
  const existing = [shift("2026-12-10", "07:00", "13:00", "agendado", "x"), shift("2026-12-10", "12:00", "19:00", "agendado", "y")];
  const result = find("2026-12-10", "11:00", "14:00", existing);
  assert.deepEqual(result.map((item) => item.shift.id), ["x", "y"]);
});

test("dados inválidos ou incompletos não geram conflito nem erro", () => {
  const existing = [shift("2026-12-10", "07:00", "19:00")];
  assert.deepEqual(find("2026-12-10", "", "19:00", existing), []);
  assert.deepEqual(find("2026-12-10", "07:00", "", existing), []);
  assert.deepEqual(find("", "07:00", "19:00", existing), []);
  assert.deepEqual(find("2026-02-31", "07:00", "19:00", existing), []);
  assert.deepEqual(find("2026-12-10", "25:00", "19:00", existing), []);
  assert.deepEqual(find("2026-12-10", "07:00", "19:00", [shift("lixo", "07:00", "19:00")]), []);
  assert.deepEqual(find("2026-12-10", "07:00", "19:00", []), []);
});

test("auxiliares de intervalo", () => {
  assert.equal(crossesMidnight("19:00", "07:00"), true);
  assert.equal(crossesMidnight("07:00", "19:00"), false);
  assert.equal(crossesMidnight("07:00", "07:00"), true);
  assert.equal(crossesMidnight("", "07:00"), false);
  const a = shiftInterval("2026-12-10", "19:00", "07:00");
  const b = shiftInterval("2026-12-11", "07:00", "19:00");
  assert.equal(a.end, b.start);
  assert.equal(intervalsOverlap(a, b), false);
  assert.equal(shiftInterval("2026-12-10", "xx", "07:00"), null);
});

test("o módulo é puro: sem React nem imports com alias", () => {
  const source = read("src/lib/shifts/conflict.ts");
  assert.doesNotMatch(source, /^\s*import\s/m);
});

test("formulário de plantão mostra aviso âmbar não bloqueante antes de salvar", () => {
  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /findShiftConflicts\(/);
  assert.match(calendar, /excludeShiftId: shift\?\.id/);
  assert.match(calendar, /role="status"[^>]*data-testid="shift-conflict-warning"|data-testid="shift-conflict-warning"[^>]*role="status"/);
  assert.match(calendar, /Horário em conflito/);
  const warning = calendar.indexOf('data-testid="shift-conflict-warning"');
  const buttons = calendar.indexOf("<span>Excluir plantão</span>");
  assert.ok(warning > -1 && buttons > warning, "aviso fica acima dos botões de salvar");
  // aviso não desabilita o botão de salvar
  assert.doesNotMatch(calendar, /disabled=\{[^}]*conflict/i);
  // cores por token (com reserva para Chrome antigo), sem palette oklch crua
  const block = calendar.slice(warning - 200, warning + 1500);
  assert.match(block, /border-warning\/\d+ bg-warning\/\d+/);
});
