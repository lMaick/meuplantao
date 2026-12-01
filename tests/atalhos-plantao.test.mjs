import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { buildRecentPresets, matchesPreset, presetKey } from "../src/lib/shifts/recent-presets.ts";

const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const s = (place_id, data, hora_inicio, hora_fim, valor_previsto, status = "agendado", created_at = "") => ({
  place_id, data, hora_inicio, hora_fim, valor_previsto, status, created_at,
});
const places = new Set(["uti", "upa"]);

test("junta repetidos e devolve do mais recente para o mais antigo, no máximo 3", () => {
  const list = [
    s("uti", "2026-11-01", "19:00:00", "07:00:00", 1200),
    s("uti", "2026-11-20", "19:00:00", "07:00:00", 1200),
    s("upa", "2026-11-18", "07:00:00", "19:00:00", 900),
    s("uti", "2026-11-10", "07:00:00", "13:00:00", 600),
    s("upa", "2026-11-05", "13:00:00", "19:00:00", 500),
  ];
  const presets = buildRecentPresets(list, places);
  assert.equal(presets.length, 3);
  assert.deepEqual(presets.map((p) => `${p.place_id} ${p.hora_inicio}-${p.hora_fim}`), [
    "uti 19:00-07:00",
    "upa 07:00-19:00",
    "uti 07:00-13:00",
  ]);
});

test("ignora cancelados e locais apagados", () => {
  const list = [
    s("uti", "2026-11-20", "19:00", "07:00", 1200, "cancelado"),
    s("antigo", "2026-11-19", "07:00", "19:00", 900),
    s("upa", "2026-11-18", "07:00", "19:00", 900, "realizado"),
  ];
  assert.deepEqual(buildRecentPresets(list, places).map((p) => p.place_id), ["upa"]);
});

test("valor diferente é outro atalho; sem valor também conta", () => {
  const list = [
    s("uti", "2026-11-20", "19:00", "07:00", 1200),
    s("uti", "2026-11-19", "19:00", "07:00", 1500),
    s("uti", "2026-11-18", "19:00", "07:00", null),
  ];
  const presets = buildRecentPresets(list, places);
  assert.deepEqual(presets.map((p) => p.valor_previsto), [1200, 1500, null]);
});

test("mesmo dia: o lançado por último vem primeiro", () => {
  const list = [
    s("uti", "2026-11-20", "07:00", "19:00", 900, "agendado", "2026-11-01T10:00:00Z"),
    s("upa", "2026-11-20", "07:00", "19:00", 900, "agendado", "2026-11-02T10:00:00Z"),
  ];
  assert.equal(buildRecentPresets(list, places)[0].place_id, "upa");
});

test("sem histórico, sem atalhos", () => {
  assert.deepEqual(buildRecentPresets([], places), []);
});

test("reconhece quando o formulário já está com o atalho", () => {
  const [preset] = buildRecentPresets([s("uti", "2026-11-20", "19:00:00", "07:00:00", 1200)], places);
  assert.equal(matchesPreset(preset, { placeId: "uti", horaInicio: "19:00", horaFim: "07:00", valor: "1200" }), true);
  assert.equal(matchesPreset(preset, { placeId: "uti", horaInicio: "19:00", horaFim: "07:00", valor: "1200.00" }), true);
  assert.equal(matchesPreset(preset, { placeId: "uti", horaInicio: "19:00", horaFim: "07:00", valor: "" }), false);
  assert.equal(presetKey("uti", "19:00:00", "07:00:00", null), "uti|19:00|07:00|");
});

test("o formulário mostra os atalhos só em plantão novo, sem cópia nem reenvio em andamento", () => {
  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /const showPresets = isNewShift && !draft && !locked && presets\.length > 0;/);
  assert.match(calendar, /Repetir um plantão recente/);
  assert.match(calendar, /aria-pressed=\{pressed\}/);
  assert.match(calendar, /min-h-\[44px\] max-w-full/);
  // O atalho não mexe na data escolhida.
  const apply = calendar.slice(calendar.indexOf("function applyPreset"), calendar.indexOf("const showPresets"));
  assert.doesNotMatch(apply, /setDataValue/);
});

test("Agenda limpa: sem barra de acesso rápido redundante, turnos em 1 toque e sem rotate-90", () => {
  const page = read("src/app/calendario/page.tsx");
  assert.doesNotMatch(page, /aria-label="Acesso rápido"/);

  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /href="\/configuracoes#agenda"/);
  assert.match(calendar, /aria-labelledby="shift-templates-label"/);
  assert.doesNotMatch(calendar, /rotate-90/);
  assert.match(calendar, /window\.visualViewport/);
  assert.match(calendar, /paddingBottom:/);
});
