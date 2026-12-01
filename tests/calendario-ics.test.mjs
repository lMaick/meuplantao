import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const {
  buildIcsCalendar,
  calendarFeedUrl,
  calendarIcsFileName,
  escapeIcsText,
  foldIcsLine,
  parseCalendarFeedTokenParam,
} = await import("../src/lib/exports/calendario-ics.ts");

const {
  allowCalendarFeedRequest,
  resetCalendarFeedRateLimitForTesting,
} = await import("../src/lib/calendar/feed-rate-limit.ts");

const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

test("parseCalendarFeedTokenParam valida 64 hex com ou sem sufixo .ics", () => {
  const valid = "a".repeat(64);
  const upper = "ABCDEF0123456789".repeat(4);
  assert.equal(parseCalendarFeedTokenParam(valid), valid);
  assert.equal(parseCalendarFeedTokenParam(`${valid}.ics`), valid);
  assert.equal(parseCalendarFeedTokenParam(`${upper}.ICS`), upper.toLowerCase());
  assert.equal(parseCalendarFeedTokenParam("curto.ics"), null);
  assert.equal(parseCalendarFeedTokenParam(`${"g".repeat(64)}.ics`), null);
  assert.equal(parseCalendarFeedTokenParam("../etc/passwd"), null);
  assert.equal(parseCalendarFeedTokenParam(""), null);
  assert.equal(calendarFeedUrl("https://meuplantao.pro/", upper), `https://meuplantao.pro/api/calendar/${upper.toLowerCase()}.ics`);
  assert.equal(calendarIcsFileName("2026-12-05"), "escala-meuplantao-2026-12.ics");
  assert.equal(calendarIcsFileName(), "escala-meuplantao.ics");
});

test("buildIcsCalendar gera VCALENDAR RFC 5545 com fuso America/Bahia, virada de noite e sem cancelados", () => {
  const ics = buildIcsCalendar({
    generatedAt: new Date("2026-12-01T12:00:00Z"),
    places: [
      { id: "p1", nome: "Hospital Central; Ala Norte, R$ 1.500" },
      { id: "p2", nome: "UPA Sul" },
    ],
    templates: [{ id: "t1", nome: "Noturno 12h (R$ 1350)" }],
    shifts: [
      {
        id: "s-day",
        place_id: "p2",
        data: "2026-12-10",
        hora_inicio: "07:00",
        hora_fim: "19:00",
        status: "agendado",
        valor_previsto: 1800,
      },
      {
        id: "s-night",
        place_id: "p1",
        template_id: "t1",
        data: "2026-12-31",
        hora_inicio: "19:00",
        hora_fim: "07:00",
        status: "realizado",
        valor_previsto: 2400,
      },
      {
        id: "s-24h",
        place_id: "p2",
        data: "2026-12-15",
        hora_inicio: "07:00",
        hora_fim: "07:00",
        status: "agendado",
      },
      {
        id: "s-cancelado",
        place_id: "p2",
        data: "2026-12-12",
        hora_inicio: "07:00",
        hora_fim: "19:00",
        status: "cancelado",
      },
    ],
  });

  // CRLF obrigatorio na RFC 5545
  assert.ok(ics.includes("\r\n"));
  assert.doesNotMatch(ics, /(?<!\r)\n/);

  assert.match(ics, /BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:America\/Bahia/);
  assert.match(ics, /END:VCALENDAR\r\n$/);

  // Plantao diurno
  assert.match(ics, /UID:shift-s-day@meuplantao\.pro/);
  assert.match(ics, /DTSTART;TZID=America\/Bahia:20261210T070000/);
  assert.match(ics, /DTEND;TZID=America\/Bahia:20261210T190000/);

  // Plantao noturno na virada de ano: termina em 01/01/2027
  assert.match(ics, /UID:shift-s-night@meuplantao\.pro/);
  assert.match(ics, /DTSTART;TZID=America\/Bahia:20261231T190000/);
  assert.match(ics, /DTEND;TZID=America\/Bahia:20270101T070000/);

  // Plantao 24h: termina no dia seguinte na mesma hora
  assert.match(ics, /DTSTART;TZID=America\/Bahia:20261215T070000/);
  assert.match(ics, /DTEND;TZID=America\/Bahia:20261216T070000/);

  // Cancelado fica de fora
  assert.doesNotMatch(ics, /s-cancelado/);

  // Nenhum valor financeiro no ICS
  assert.doesNotMatch(ics, /R\$|BRL|1800|2400|1\.500|1350/);

  // Escape RFC 5545 de ponto-e-virgula
  assert.match(ics, /Hospital Central\\; Ala Norte/);
});

test("foldIcsLine dobra linhas longas em <= 75 octetos UTF-8", () => {
  const longLine = "SUMMARY:" + "Plantão Hospital São José ".repeat(6);
  const folded = foldIcsLine(longLine);
  const parts = folded.split("\r\n");
  assert.ok(parts.length > 1);
  const enc = new TextEncoder();
  for (const part of parts) {
    assert.ok(enc.encode(part).length <= 75, `Linha excedeu 75 bytes: ${enc.encode(part).length}`);
  }
  assert.equal(escapeIcsText("A, B; C\\D\nE"), "A\\, B\\; C\\\\D\\nE");
});

test("rate limit do feed de calendário bloqueia abuso após o teto na janela", () => {
  resetCalendarFeedRateLimitForTesting();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 60; i++) {
    assert.equal(allowCalendarFeedRequest("ip:1.2.3.4", t0 + i), true);
  }
  assert.equal(allowCalendarFeedRequest("ip:1.2.3.4", t0 + 100), false);
  assert.equal(allowCalendarFeedRequest("ip:1.2.3.4", t0 + 16 * 60 * 1000), true);
  resetCalendarFeedRateLimitForTesting();
});

test("contratos de segurança da migration, rota .ics e componente", () => {
  const migration = read("supabase/migrations/20261201120000_calendar_feed_tokens.sql");
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.calendar_feed_tokens from anon, authenticated, public/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /on delete cascade/i);
  assert.match(migration, /contract_version = '1\.4\.0'/);

  const route = read("src/app/api/calendar/[token]/route.ts");
  assert.doesNotMatch(route, /valor_previsto|obligations|payments/i);
  assert.match(route, /text\/calendar; charset=utf-8/);
  assert.match(route, /X-Robots-Tag/);
  assert.match(route, /allowCalendarFeedRequest/);

  const card = read("src/components/calendar/calendar-sync-card.tsx");
  assert.doesNotMatch(card, /valor_previsto|oklch\(/i);
  assert.match(card, /min-h-\[44px\]/);
  assert.match(card, /Desativar link/);
  assert.match(card, /Baixar arquivo \.ics/);
});
