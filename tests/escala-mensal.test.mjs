import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  buildMonthlyScheduleData,
  formatScheduleShareText,
  scheduleFileName,
  UNKNOWN_PLACE_NAME,
} from "../src/lib/exports/escala-mensal.ts";
import { renderSchedulePngBlob, scheduleCanvasSize } from "../src/lib/exports/escala-canvas.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

const places = [{ id: "p1", nome: "Hospital Central" }, { id: "p2", nome: "UPA Norte" }];
const templates = [{ id: "t1", nome: "Noturno", cor: "roxo", valor_previsto: 987654 }];

let seq = 0;
const shift = (data, hora_inicio, hora_fim, extra = {}) => ({
  id: `s${++seq}`,
  data,
  hora_inicio,
  hora_fim,
  status: "agendado",
  place_id: "p1",
  template_id: null,
  valor_previsto: 987654,
  ...extra,
});

const build = (shifts, extra = {}) =>
  buildMonthlyScheduleData({ year: 2026, monthIndex: 11, shifts, places, templates, ...extra });

const MONEY = /R\$|valor|saldo|pagamento|987\.?654/i;

test("filtra pelo mês exibido e tira os cancelados", () => {
  const data = build([
    shift("2026-11-30", "07:00", "19:00"),
    shift("2026-12-01", "07:00", "19:00"),
    shift("2026-12-02", "07:00", "19:00", { status: "realizado" }),
    shift("2026-12-03", "07:00", "19:00", { status: "cancelado" }),
    shift("2027-01-01", "07:00", "19:00"),
    shift("2025-12-10", "07:00", "19:00"),
  ]);
  assert.deepEqual(data.entries.map((entry) => entry.data), ["2026-12-01", "2026-12-02"]);
  assert.deepEqual(data.entries.map((entry) => entry.statusLabel), ["Agendado", "Realizado"]);
  assert.equal(data.monthLabel, "Dezembro/2026");
  assert.equal(data.summaryLabel, "2 plantões · 24h no mês");
});

test("ordena por data, início e fim", () => {
  const data = build([
    shift("2026-12-10", "19:00", "07:00"),
    shift("2026-12-02", "13:00", "19:00"),
    shift("2026-12-10", "07:00", "19:00"),
    shift("2026-12-10", "07:00", "13:00"),
  ]);
  assert.deepEqual(
    data.entries.map((entry) => `${entry.data} ${entry.startTime}-${entry.endTime}`),
    ["2026-12-02 13:00-19:00", "2026-12-10 07:00-13:00", "2026-12-10 07:00-19:00", "2026-12-10 19:00-07:00"],
  );
});

test("calcula horas com virada da noite, 24h e minutos", () => {
  const data = build([
    shift("2026-12-05", "19:00:00", "07:00:00"),
    shift("2026-12-06", "07:00", "07:00"),
    shift("2026-12-08", "07:00", "13:30"),
    shift("2026-12-31", "19:00", "07:00"),
  ]);
  const [night, full, half, lastDay] = data.entries;
  assert.equal(night.durationMinutes, 12 * 60);
  assert.equal(night.crossesMidnight, true);
  assert.equal(night.dateLabel, "05/12 · Sáb");
  assert.equal(night.timeLabel, "19:00 – 07:00 (+1d)");
  assert.equal(full.durationMinutes, 24 * 60);
  assert.equal(full.crossesMidnight, true);
  assert.equal(half.durationMinutes, 390);
  assert.equal(half.crossesMidnight, false);
  assert.equal(half.timeLabel, "07:00 – 13:30");
  // o plantão que começa no último dia pertence ao mês em que começa
  assert.equal(lastDay.data, "2026-12-31");
  assert.equal(data.totalMinutes, 12 * 60 + 24 * 60 + 390 + 12 * 60);
  assert.equal(data.totalHoursLabel, "54h30");
});

test("resolve local, turno, cor e nome do usuário", () => {
  const data = build(
    [
      shift("2026-12-01", "19:00", "07:00", { template_id: "t1" }),
      shift("2026-12-02", "07:00", "19:00", { place_id: "sumiu", template_id: "outro" }),
    ],
    { displayName: "  Ana  " },
  );
  assert.equal(data.entries[0].placeName, "Hospital Central");
  assert.equal(data.entries[0].shiftName, "Noturno");
  assert.equal(data.entries[0].shiftColor, "#7c3aed");
  assert.equal(data.entries[1].placeName, UNKNOWN_PLACE_NAME);
  assert.equal(data.entries[1].shiftName, null);
  assert.equal(data.entries[1].shiftColor, null);
  assert.equal(data.displayName, "Ana");
  assert.equal(build([], { displayName: "   " }).displayName, null);
});

test("nenhum dado financeiro sai, mesmo com valor preenchido ou escrito no nome", () => {
  const data = buildMonthlyScheduleData({
    year: 2026,
    monthIndex: 11,
    shifts: [
      shift("2026-12-01", "07:00", "19:00", { template_id: "t2", saldo: 987654, payment_status: "pago" }),
    ],
    places: [{ id: "p1", nome: "Clínica Sul - R$ 1.200,00", valor_padrao: 987654 }],
    templates: [{ id: "t2", nome: "Diurno (R$1500)", cor: "azul", valor_previsto: 987654 }],
    displayName: "R$ 900",
  });
  assert.equal(data.entries[0].placeName, "Clínica Sul");
  assert.equal(data.entries[0].shiftName, "Diurno");
  assert.equal(data.displayName, null);
  assert.doesNotMatch(JSON.stringify(data), MONEY);
  assert.doesNotMatch(formatScheduleShareText(data), MONEY);
});

test("nome do arquivo e texto de compartilhamento", () => {
  assert.equal(scheduleFileName(2026, 11, "png"), "escala-meuplantao-2026-12.png");
  assert.equal(scheduleFileName(2027, 0, "pdf"), "escala-meuplantao-2027-01.pdf");
  const eight = build(Array.from({ length: 8 }, (_, i) => shift(`2026-12-0${i + 1}`, "07:00", "19:00")));
  assert.equal(formatScheduleShareText(eight), "Escala de Dezembro/2026 — 8 plantões (96h)");
  assert.equal(
    formatScheduleShareText(build([shift("2026-12-01", "07:00", "19:00")])),
    "Escala de Dezembro/2026 — 1 plantão (12h)",
  );
  assert.equal(build([]).summaryLabel, "0 plantões · 0h no mês");
});

/** Canvas de mentira: guarda os textos e as cores que o desenho usa. */
async function renderWithFakeCanvas(data) {
  const texts = [];
  const colors = [];
  const ctx = new Proxy(
    {
      fillText: (text) => texts.push(text),
      measureText: (text) => ({ width: text.length * 7 }),
    },
    {
      get: (target, key) => target[key] ?? (() => {}),
      set: (target, key, value) => {
        if (key === "fillStyle" || key === "strokeStyle") colors.push(value);
        return true;
      },
    },
  );
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (done, type) => done(new Blob(["png"], { type })),
  };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => canvas };
  try {
    const blob = await renderSchedulePngBlob(data);
    return { blob, canvas, texts, colors };
  } finally {
    globalThis.document = previous;
  }
}

test("imagem: 1080 px de largura, só cores HEX e nenhum valor", async () => {
  const data = build(
    [
      shift("2026-12-05", "19:00", "07:00", { template_id: "t1" }),
      shift("2026-12-06", "07:00", "19:00", { status: "realizado", place_id: "p2" }),
    ],
    { displayName: "Ana" },
  );
  const { blob, canvas, texts, colors } = await renderWithFakeCanvas(data);
  assert.equal(blob.type, "image/png");
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, scheduleCanvasSize(data).height * 2);
  for (const expected of [
    "Escala de Plantões", "Dezembro/2026", "Ana", "2 plantões · 24h no mês", "05/12 · Sáb",
    "19:00 – 07:00 (+1d)", "Hospital Central", "UPA Norte", "Noturno", "Agendado", "Realizado",
    "Gerado no MeuPlantão · meuplantao.pro",
  ]) {
    assert.ok(texts.includes(expected), `faltou "${expected}" na imagem`);
  }
  assert.doesNotMatch(texts.join("\n"), MONEY);
  assert.ok(colors.length > 0);
  for (const color of colors) assert.match(color, /^#[0-9a-f]{6}$/i);
});

test("imagem: altura cresce com a lista e mês muito cheio reduz a escala", () => {
  const month = (count) =>
    build(Array.from({ length: count }, (_, i) => shift(`2026-12-${String((i % 28) + 1).padStart(2, "0")}`, "07:00", "19:00")));
  assert.ok(scheduleCanvasSize(month(10)).height > scheduleCanvasSize(month(2)).height);
  assert.equal(scheduleCanvasSize(month(31)).scale, 2);
  const huge = scheduleCanvasSize(month(120));
  assert.ok(huge.scale < 2);
  assert.ok(huge.height * huge.scale <= 12000);
});

test("contrato: a exportação não lê nem escreve dinheiro", () => {
  for (const file of [
    "src/lib/exports/escala-mensal.ts",
    "src/lib/exports/escala-canvas.ts",
    "src/components/shifts/share-schedule-modal.tsx",
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /valor_previsto|valor_padrao|valor_devido|saldo:|\.saldo|R\$|BRL.*format|currency/, file);
    assert.doesNotMatch(source, /listObligations|Obligation|@\/lib\/payments/, file);
  }
  assert.doesNotMatch(read("src/lib/exports/escala-canvas.ts"), /oklch|var\(--/);
  assert.doesNotMatch(read("src/lib/exports/escala-mensal.ts"), /from "(@\/|react)/);
});

test("contrato: botões com 44px, aviso, compartilhamento e impressão limpa", () => {
  const modal = read("src/components/shifts/share-schedule-modal.tsx");
  assert.match(modal, /Nenhum valor financeiro aparece na escala compartilhada\./);
  assert.match(modal, /useNickname\(\)/);
  const buttons = modal.match(/<Button[\s\S]*?>/g) ?? [];
  assert.equal(buttons.length, 3);
  for (const label of ["Compartilhar imagem", "Baixar PNG", "Salvar em PDF / Imprimir"]) {
    assert.match(modal, new RegExp(label));
  }
  assert.equal((modal.match(/className="min-h-\[44px\] w-full"/g) ?? []).length, 3);
  assert.match(modal, /navigator\.canShare\?\.\(\{ files: \[file\] \}\)/);
  assert.match(modal, /AbortError/);
  assert.match(modal, /window\.print\(\)/);
  assert.match(modal, /afterprint/);

  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /<Button variant="outline" onClick=\{\(\) => setSharing\(true\)\} className="min-h-\[44px\][^"]*">\s*<Share2[^>]*\/> Compartilhar escala/);
  assert.match(calendar, /year=\{cursor\.getFullYear\(\)\}/);
  assert.match(calendar, /dynamic\(/);
  for (const tour of ["agenda-mes", "agenda-grade", "agenda-dia", "agenda-novo"]) {
    assert.match(calendar, new RegExp(`data-tour="${tour}"`));
  }

  const css = read("src/app/globals.css");
  assert.match(css, /\.folha-escala-impressao \{\s*display: none;/);
  assert.match(css, /@media print/);
  assert.match(css, /html\.imprimindo-escala body > :not\(\.folha-escala-impressao\) \{\s*display: none !important;/);
});
