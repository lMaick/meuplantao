import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { listPendingConfirmations } from "../src/lib/shifts/pending-confirmation.ts";

const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const today = "2026-11-09";
const shift = (id, data, status = "agendado", hora_inicio = "07:00", hora_fim = undefined) => ({
  id,
  data,
  status,
  hora_inicio,
  ...(hora_fim ? { hora_fim } : {}),
});

test("inclui plantão agendado de ontem", () => {
  const result = listPendingConfirmations([shift("a", "2026-11-08")], today);
  assert.deepEqual(result.map((s) => s.id), ["a"]);
});

test("exclui hoje e futuro", () => {
  const result = listPendingConfirmations([shift("hoje", today), shift("amanha", "2026-11-10")], today);
  assert.deepEqual(result, []);
});

test("exclui realizado e cancelado", () => {
  const result = listPendingConfirmations(
    [shift("r", "2026-11-01", "realizado"), shift("c", "2026-11-02", "cancelado")],
    today
  );
  assert.deepEqual(result, []);
});

test("ordena do mais antigo para o mais novo, com horário como desempate", () => {
  const result = listPendingConfirmations(
    [
      shift("c", "2026-11-08"),
      shift("b2", "2026-11-03", "agendado", "19:00"),
      shift("b1", "2026-11-03", "agendado", "07:00"),
      shift("a", "2026-10-20"),
    ],
    today
  );
  assert.deepEqual(result.map((s) => s.id), ["a", "b1", "b2", "c"]);
});

test("não muta a lista original", () => {
  const input = [shift("b", "2026-11-05"), shift("a", "2026-11-01")];
  listPendingConfirmations(input, today);
  assert.deepEqual(input.map((s) => s.id), ["b", "a"]);
});

test("virada noturna de ontem só entra após o horário real de término", () => {
  const noturno = shift("n1", "2026-12-31", "agendado", "19:00", "07:00");
  assert.deepEqual(listPendingConfirmations([noturno], "2027-01-01", "00:10"), []);
  assert.deepEqual(listPendingConfirmations([noturno], "2027-01-01", "06:59"), []);
  assert.deepEqual(
    listPendingConfirmations([noturno], "2027-01-01", "07:00").map((s) => s.id),
    ["n1"]
  );
  assert.deepEqual(
    listPendingConfirmations([noturno], "2027-01-01", "07:01").map((s) => s.id),
    ["n1"]
  );
});

test("plantão de 24h e plantão diurno de hoje entram somente após o término", () => {
  const vinteQuatro = shift("s24", "2026-12-31", "agendado", "07:00", "07:00");
  const diurnoHoje = shift("dia", "2027-01-01", "agendado", "07:00", "13:00");
  const ateMeiaNoite = shift("meia", "2026-12-31", "agendado", "19:00", "00:00");

  assert.deepEqual(listPendingConfirmations([vinteQuatro], "2027-01-01", "06:59"), []);
  assert.deepEqual(
    listPendingConfirmations([vinteQuatro], "2027-01-01", "07:00").map((s) => s.id),
    ["s24"]
  );

  assert.deepEqual(listPendingConfirmations([diurnoHoje], "2027-01-01", "12:59"), []);
  assert.deepEqual(
    listPendingConfirmations([diurnoHoje], "2027-01-01", "13:01").map((s) => s.id),
    ["dia"]
  );

  assert.deepEqual(listPendingConfirmations([ateMeiaNoite], "2026-12-31", "23:59"), []);
  assert.deepEqual(
    listPendingConfirmations([ateMeiaNoite], "2027-01-01", "00:00").map((s) => s.id),
    ["meia"]
  );
});

test("componente PendingConfirmation usa nowHHMM e tokens compatíveis com Chrome antigo", () => {
  const component = read("src/components/dashboard/pending-confirmation.tsx");
  assert.match(component, /listPendingConfirmations\(shifts, todayIso, nowHHMM\)/);
  assert.match(component, /border-warning\/40 bg-warning\/10/);
});
