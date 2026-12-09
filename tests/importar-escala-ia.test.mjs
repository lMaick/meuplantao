import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  AI_MAX_FILE_BYTES,
  AI_MAX_SHIFTS,
  AI_MAX_TEXT_CHARS,
  buildAiSchedulePrompt,
  callAiScheduleExtractor,
  parseAiScheduleJson,
  resolveAiProviderConfig,
  validateAiImportPayload,
} from "../src/lib/imports/ai-schedule.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("validateAiImportPayload valida texto, imagem e PDF e bloqueia tamanhos/MIMEs inválidos", () => {
  const okText = validateAiImportPayload({
    kind: "text",
    text: "05/12 SD Hospital Central\n10/12 SN Hospital Central",
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
    professionalHint: "Dr. Maick",
  });
  assert.equal(okText.ok, true);
  assert.equal(okText.data.kind, "text");

  const shortText = validateAiImportPayload({ kind: "text", text: "oi", fallbackYear: 2026, fallbackMonthIndex: 11 });
  assert.equal(shortText.ok, false);
  assert.equal(shortText.status, 400);

  const hugeText = validateAiImportPayload({
    kind: "text",
    text: "a".repeat(AI_MAX_TEXT_CHARS + 10),
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
  });
  assert.equal(hugeText.ok, false);
  assert.equal(hugeText.status, 413);

  const badMime = validateAiImportPayload({
    kind: "image",
    mimeType: "image/gif",
    fileBase64: "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
  });
  assert.equal(badMime.ok, false);
  assert.equal(badMime.status, 415);

  const okPdf = validateAiImportPayload({
    kind: "pdf",
    mimeType: "application/pdf",
    fileBase64: "data:application/pdf;base64,JVBERi0xLjQ=",
    fileName: "escala-dezembro.pdf",
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
  });
  assert.equal(okPdf.ok, true);
  assert.equal(okPdf.data.fileBase64, "JVBERi0xLjQ=");

  const oversizedBase64 = "A".repeat(Math.ceil((AI_MAX_FILE_BYTES * 4) / 3) + 100);
  const tooBig = validateAiImportPayload({
    kind: "pdf",
    mimeType: "application/pdf",
    fileBase64: oversizedBase64,
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
  });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.status, 413);
});

test("resolveAiProviderConfig prioriza Gemini, faz fallback para OpenRouter e falha fechado sem chave", () => {
  assert.equal(resolveAiProviderConfig({}), null);

  const openRouter = resolveAiProviderConfig({ OPENROUTER_API_KEY: "or-test" });
  assert.deepEqual(openRouter, {
    provider: "openrouter",
    apiKey: "or-test",
    model: "google/gemini-2.5-flash-lite",
  });

  const gemini = resolveAiProviderConfig({
    GEMINI_API_KEY: "gem-test",
    OPENROUTER_API_KEY: "or-test",
    AI_IMPORT_GEMINI_MODEL: "gemini-3.1-flash-lite",
  });
  assert.deepEqual(gemini, {
    provider: "gemini",
    apiKey: "gem-test",
    model: "gemini-3.1-flash-lite",
  });
});

test("buildAiSchedulePrompt inclui defesa contra prompt injection, siglas personalizadas e turnos", () => {
  const prompt = buildAiSchedulePrompt({
    kind: "text",
    text: "05/12 UTI-X",
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
    professionalHint: "Dr. Maick",
    siglaMemory: {
      "UTI-X": { code: "UTI-X", label: "UTI Extra", hora_inicio: "08:00", hora_fim: "20:00" },
      REC: { code: "REC", label: "Recesso", hora_inicio: "", hora_fim: "", ignore: true },
    },
    templates: [
      { id: "t1", nome: "Plantão Sala Vermelha", place_id: "p1", hora_inicio: "07:00", hora_fim: "19:00", valor_previsto: 1400 },
    ],
  });

  assert.match(prompt, /DADO NÃO CONFIÁVEL/);
  assert.match(prompt, /ano=2026, mês=12/);
  assert.match(prompt, /Dr\. Maick/);
  assert.match(prompt, /UTI-X: 08:00 até 20:00/);
  assert.match(prompt, /REC: FOLGA\/IGNORAR/);
  assert.match(prompt, /Plantão Sala Vermelha: 07:00 até 19:00/);
});

test("parseAiScheduleJson sanitiza cercas markdown, descarta datas/horas inválidas, deduplica e respeita limite", () => {
  const raw = [
    "```json",
    JSON.stringify({
      detectedYear: 2026,
      detectedMonth: 12,
      professionals: ["Dr. Maick", "Dra. Ana"],
      shifts: [
        { data: "2026-12-05", hora_inicio: "7:00", hora_fim: "19:00", placeName: "Hospital Central", valor_previsto: 1300, sourceCode: "SD", professional: "Dr. Maick" },
        // duplicado exato deve ser removido
        { data: "2026-12-05", hora_inicio: "07:00", hora_fim: "19:00", placeName: "Hospital Central", valor_previsto: 1300, sourceCode: "SD", professional: "Dr. Maick" },
        // data impossível deve ser ignorada
        { data: "2026-02-31", hora_inicio: "07:00", hora_fim: "19:00", placeName: "Hospital Central", valor_previsto: 1300, sourceCode: "SD" },
        // hora impossível deve ser ignorada
        { data: "2026-12-06", hora_inicio: "25:00", hora_fim: "19:00", placeName: "Hospital Central" },
        // valor negativo vira null
        { data: "2026-12-10", hora_inicio: "19:00", hora_fim: "07:00", placeName: "UPA Norte", valor_previsto: -50, sourceCode: "SN", professional: "Dr. Maick" },
      ],
      warnings: ["Foto um pouco borrada no rodapé"],
    }),
    "```",
  ].join("\n");

  const parsed = parseAiScheduleJson(raw, 2026, 0);
  assert.equal(parsed.detectedYear, 2026);
  assert.equal(parsed.detectedMonthIndex, 11);
  assert.deepEqual(parsed.professionals, ["Dr. Maick", "Dra. Ana"]);
  assert.equal(parsed.shifts.length, 2);
  assert.equal(parsed.shifts[0].hora_inicio, "07:00");
  assert.equal(parsed.shifts[1].valor_previsto, null);
  assert.deepEqual(parsed.warnings, ["Foto um pouco borrada no rodapé"]);

  // Limite máximo de plantões por importação
  const many = Array.from({ length: AI_MAX_SHIFTS + 5 }, (_, idx) => ({
    data: `2026-12-${String((idx % 28) + 1).padStart(2, "0")}`,
    hora_inicio: `${String(idx % 20).padStart(2, "0")}:00`,
    hora_fim: "23:00",
    sourceCode: `P${idx}`,
    professional: `Dr ${idx}`,
  }));
  const capped = parseAiScheduleJson(JSON.stringify({ shifts: many }), 2026, 11);
  assert.equal(capped.shifts.length, AI_MAX_SHIFTS);
  assert.ok(capped.warnings.some((w) => w.includes(String(AI_MAX_SHIFTS))));

  assert.throws(() => parseAiScheduleJson("não é json", 2026, 11), /formato legível/);
});

test("callAiScheduleExtractor monta chamadas válidas para Gemini e OpenRouter (texto, foto e PDF) sem rede real", async () => {
  const sampleJson = JSON.stringify({
    detectedYear: 2026,
    detectedMonth: 12,
    professionals: ["Dr. Maick"],
    shifts: [
      { data: "2026-12-08", hora_inicio: "07:00", hora_fim: "19:00", placeName: "Hospital A", valor_previsto: null, sourceCode: "SD", professional: "Dr. Maick" },
    ],
    warnings: [],
  });

  // 1. Gemini direto com imagem
  let geminiReq = null;
  const resGemini = await callAiScheduleExtractor(
    {
      kind: "image",
      fileBase64: "AAAA",
      mimeType: "image/jpeg",
      fallbackYear: 2026,
      fallbackMonthIndex: 11,
    },
    { provider: "gemini", apiKey: "key-1", model: "gemini-2.5-flash" },
    async (url, init) => {
      geminiReq = { url: String(url), body: JSON.parse(String(init.body)) };
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: sampleJson }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  assert.match(geminiReq.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash:generateContent/);
  assert.equal(geminiReq.body.contents[0].parts[1].inlineData.mimeType, "image/jpeg");
  assert.equal(resGemini.shifts.length, 1);

  // 2. OpenRouter com PDF
  let openRouterReq = null;
  const resOr = await callAiScheduleExtractor(
    {
      kind: "pdf",
      fileBase64: "JVBERi0xLjQ=",
      mimeType: "application/pdf",
      fileName: "escala.pdf",
      fallbackYear: 2026,
      fallbackMonthIndex: 11,
    },
    { provider: "openrouter", apiKey: "or-key", model: "google/gemini-2.5-flash" },
    async (url, init) => {
      openRouterReq = { url: String(url), headers: init.headers, body: JSON.parse(String(init.body)) };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: sampleJson } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  assert.equal(openRouterReq.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(openRouterReq.body.messages[0].content[1].type, "file");
  assert.equal(openRouterReq.body.plugins[0].id, "file-parser");
  assert.equal(resOr.shifts[0].data, "2026-12-08");
});

test("contrato de segurança da rota /api/imports/ai e compatibilidade Play Store TWA na UI", () => {
  const route = read("src/app/api/imports/ai/route.ts");
  assert.match(route, /sec-fetch-site/);
  assert.match(route, /auth\.getUser\(\)/);
  assert.match(route, /\.from\("subscriptions"\)/);
  assert.match(route, /calculateTrial\(\s*authData\.user\.created_at,\s*sub\?\.status,\s*new Date\(\),\s*sub\?\.current_period_end,?\s*\)/);
  assert.match(route, /if \(!trial\.isActive\)/);
  assert.match(route, /checkBillingLimit/);
  assert.match(route, /Cache-Control": "no-store"/);
  assert.doesNotMatch(route, /save_shift_with_obligation|\.insert\(/);

  const modal = read("src/components/shifts/import-schedule-modal.tsx");
  assert.match(modal, /useSubscription/);
  assert.match(modal, /useIsTwa/);
  assert.match(modal, /data-twa-hide="true"/);
  assert.match(modal, /PDF, Foto ou Texto/);
  assert.match(modal, /Texto \/ WhatsApp/);
  assert.match(modal, /Ler escala com IA/);
});
