import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as CFB from "cfb";
import { zipSync, strToU8 } from "fflate";
import {
  annotateImportedShifts,
  ImportBatchSession,
  MAX_IMPORT_SHIFTS,
  normalizeSiglaKey,
  parseCurrencyCell,
  parseDateCell,
  parseExplicitTimeRange,
  parseScheduleSheet,
  parseSiglaMemory,
  removeSiglaRule,
  resolveCellToShifts,
  serializeSiglaMemory,
  suggestProfessional,
  upsertSiglaRule,
} from "../src/lib/imports/schedule-parser.ts";
import { findShiftConflicts } from "../src/lib/shifts/conflict.ts";
import {
  MAX_IMPORT_FILE_BYTES,
  readSpreadsheetBytes,
} from "../src/lib/imports/spreadsheet-reader.ts";

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/** Constrói um .xlsx mínimo válido (OOXML ZIP) em memória para teste real end-to-end. */
function buildMinimalXlsx(sheetName, rows) {
  const xmlEsc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const colLetter = (c) => {
    let n = c + 1;
    let out = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };
  const rowXml = rows
    .map((row, rIdx) => {
      const cells = row
        .map((val, cIdx) => {
          if (val === null || val === undefined || val === "") return "";
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          if (typeof val === "number") {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    })
    .join("");

  const files = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `</Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
        `</workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `</Relationships>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`,
    ),
  };
  return zipSync(files);
}

/** Constrói um .xls binário BIFF8 mínimo dentro de container OLE2/CFB para teste real. */
function buildMinimalBiff8Xls(sheetName, stringCells) {
  const rec = (id, payload) => {
    const out = new Uint8Array(4 + payload.length);
    const view = new DataView(out.buffer);
    view.setUint16(0, id, true);
    view.setUint16(2, payload.length, true);
    out.set(payload, 4);
    return out;
  };
  const bof = (substreamType) => {
    const p = new Uint8Array(16);
    const v = new DataView(p.buffer);
    v.setUint16(0, 0x0600, true); // BIFF8
    v.setUint16(2, substreamType, true);
    return rec(0x0809, p);
  };
  const eof = () => rec(0x000a, new Uint8Array(0));

  // SST com todas as strings únicas
  const strings = stringCells.map((c) => c.value);
  const sstParts = [new Uint8Array(8)];
  const sstHead = new DataView(sstParts[0].buffer);
  sstHead.setUint32(0, strings.length, true);
  sstHead.setUint32(4, strings.length, true);
  for (const s of strings) {
    const entry = new Uint8Array(3 + s.length);
    const v = new DataView(entry.buffer);
    v.setUint16(0, s.length, true);
    entry[2] = 0x00; // uncompressed latin1
    for (let i = 0; i < s.length; i++) entry[3 + i] = s.charCodeAt(i) & 0xff;
    sstParts.push(entry);
  }
  const sstLen = sstParts.reduce((sum, p) => sum + p.length, 0);
  const sstPayload = new Uint8Array(sstLen);
  let sstOff = 0;
  for (const p of sstParts) {
    sstPayload.set(p, sstOff);
    sstOff += p.length;
  }
  const sstRec = rec(0x00fc, sstPayload);

  // BoundSheet8 com placeholder de bofOffset (preenchido depois)
  const bsPayload = new Uint8Array(8 + sheetName.length);
  bsPayload[4] = 0x00; // visible
  bsPayload[5] = 0x00; // worksheet
  bsPayload[6] = sheetName.length;
  bsPayload[7] = 0x00; // latin1
  for (let i = 0; i < sheetName.length; i++) bsPayload[8 + i] = sheetName.charCodeAt(i) & 0xff;
  const bsRec = rec(0x0085, bsPayload);

  const wbGlobal = [bof(0x0005), bsRec, sstRec, eof()];
  const sheetBofOffset = wbGlobal.reduce((sum, r) => sum + r.length, 0);
  new DataView(bsRec.buffer).setUint32(4, sheetBofOffset, true);

  const sheetRecs = [bof(0x0010)];
  stringCells.forEach((cell, idx) => {
    const p = new Uint8Array(10);
    const v = new DataView(p.buffer);
    v.setUint16(0, cell.r, true);
    v.setUint16(2, cell.c, true);
    v.setUint16(4, 0, true);
    v.setUint32(6, idx, true);
    sheetRecs.push(rec(0x00fd, p)); // LABELSST
  });
  sheetRecs.push(eof());

  const all = [...wbGlobal, ...sheetRecs];
  const totalLen = all.reduce((sum, r) => sum + r.length, 0);
  const stream = new Uint8Array(totalLen);
  let off = 0;
  for (const r of all) {
    stream.set(r, off);
    off += r.length;
  }

  const container = CFB.utils.cfb_new();
  CFB.utils.cfb_add(container, "Workbook", stream);
  return new Uint8Array(CFB.write(container, { type: "array" }));
}

test("siglas padrão, horários explícitos e turnos combinados são resolvidos corretamente", () => {
  const sd = resolveCellToShifts("SD");
  assert.equal(sd.kind, "shifts");
  assert.deepEqual(
    sd.shifts.map((s) => [s.hora_inicio, s.hora_fim]),
    [["07:00", "19:00"]],
  );

  const sn = resolveCellToShifts("sn");
  assert.equal(sn.kind, "shifts");
  assert.deepEqual(
    sn.shifts.map((s) => [s.hora_inicio, s.hora_fim]),
    [["19:00", "07:00"]],
  );

  const folga = resolveCellToShifts("DSR");
  assert.equal(folga.kind, "ignored");

  const combo = resolveCellToShifts("M + N");
  assert.equal(combo.kind, "shifts");
  assert.deepEqual(
    combo.shifts.map((s) => [s.hora_inicio, s.hora_fim]),
    [
      ["07:00", "13:00"],
      ["19:00", "07:00"],
    ],
  );

  assert.deepEqual(parseExplicitTimeRange("7h às 19h"), { hora_inicio: "07:00", hora_fim: "19:00" });
  assert.deepEqual(parseExplicitTimeRange("19:00-07:00"), { hora_inicio: "19:00", hora_fim: "07:00" });
  // Data curta "01/12" não pode ser confundida com horário
  assert.equal(parseExplicitTimeRange("01/12"), null);
});

test("memória de siglas sobrescreve padrões, casa turnos salvos e serializa com segurança", () => {
  let memory = {};
  memory = upsertSiglaRule(memory, {
    code: "sd",
    label: "Diurno Hospital X",
    hora_inicio: "08:00",
    hora_fim: "20:00",
  });
  memory = upsertSiglaRule(memory, {
    code: "REC",
    label: "Recesso",
    hora_inicio: "",
    hora_fim: "",
    ignore: true,
  });

  const roundtrip = parseSiglaMemory(serializeSiglaMemory(memory));
  assert.equal(roundtrip[normalizeSiglaKey("SD")].hora_inicio, "08:00");
  assert.equal(roundtrip.REC.ignore, true);

  const overridden = resolveCellToShifts("SD", roundtrip);
  assert.equal(overridden.kind, "shifts");
  assert.equal(overridden.shifts[0].hora_inicio, "08:00");
  assert.equal(overridden.shifts[0].hora_fim, "20:00");

  const ignored = resolveCellToShifts("REC", roundtrip);
  assert.equal(ignored.kind, "ignored");

  // Turno salvo na conta casa automaticamente quando não há regra de memória
  const byTemplate = resolveCellToShifts("UTI-D", {}, [
    {
      id: "tpl-1",
      nome: "UTI-D",
      place_id: "place-1",
      hora_inicio: "07:30:00",
      hora_fim: "19:30:00",
      valor_previsto: 1400,
    },
  ]);
  assert.equal(byTemplate.kind, "shifts");
  assert.equal(byTemplate.shifts[0].template_id, "tpl-1");
  assert.equal(byTemplate.shifts[0].place_id, "place-1");
  assert.equal(byTemplate.shifts[0].valor_previsto, 1400);

  // Dados corrompidos nunca quebram o parser
  assert.deepEqual(parseSiglaMemory("{invalido"), {});
  assert.deepEqual(removeSiglaRule(roundtrip, "SD").SD, undefined);
});

test("parser de escala em LISTA lê datas, horários, valor em R$ e filtra profissional", () => {
  assert.equal(parseDateCell("05/12/2026", 2026), "2026-12-05");
  assert.equal(parseCurrencyCell("R$ 1.250,50"), 1250.5);

  const rows = [
    ["Data", "Início", "Fim", "Local", "Valor", "Profissional"],
    ["05/12/2026", "07:00", "19:00", "Hospital Central", "R$ 1.300,00", "Dr. Maick"],
    ["06/12/2026", "19:00", "07:00", "UPA Norte", "1100", "Dra. Ana"],
    ["08/12/2026", "19:00", "07:00", "Hospital Central", "1.400,00", "Dr. Maick"],
  ];

  const parsed = parseScheduleSheet(rows, {
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
    professionalFilter: "Maick",
  });

  assert.equal(parsed.layout, "list");
  assert.deepEqual(parsed.professionals, ["Dr. Maick", "Dra. Ana"]);
  assert.equal(parsed.shifts.length, 2);
  assert.equal(parsed.shifts[0].data, "2026-12-05");
  assert.equal(parsed.shifts[0].valor_previsto, 1300);
  assert.equal(parsed.shifts[1].data, "2026-12-08");
  assert.equal(parsed.shifts[1].hora_inicio, "19:00");
});

test("parser de GRADE MENSAL de hospital detecta mês, sugere profissional e coleta siglas novas", () => {
  const rows = [
    ["ESCALA MÉDICA - DEZEMBRO 2026"],
    ["Profissional", 1, 2, 3, 4, 5, 6],
    ["Dra. Camila Souza", "SN", "F", "SD", "F", "SN", "DSR"],
    ["Dr. Maick Campos", "SD", "F", "UTI-X", "SN", "DSR", "24H"],
    ["TOTAL", 2, 0, 2, 1, 1, 1],
  ];

  const base = parseScheduleSheet(rows, {
    sheetName: "Escala",
    fallbackYear: 2026,
    fallbackMonthIndex: 0,
  });
  assert.equal(base.layout, "grid_rows");
  assert.equal(base.detectedYear, 2026);
  assert.equal(base.detectedMonthIndex, 11);
  assert.equal(base.monthSource, "sheet");
  assert.equal(suggestProfessional(base.professionals, "Maick"), "Dr. Maick Campos");

  const filtered = parseScheduleSheet(rows, {
    sheetName: "Escala",
    fallbackYear: 2026,
    fallbackMonthIndex: 0,
    professionalFilter: "Dr. Maick Campos",
  });

  assert.equal(filtered.shifts.length, 3); // dia 1 (SD), dia 4 (SN), dia 6 (24H)
  assert.equal(filtered.ignoredCount, 2); // F e DSR
  assert.equal(filtered.unknownSiglas.length, 1);
  assert.equal(filtered.unknownSiglas[0].code, "UTI-X");
  assert.deepEqual(filtered.unknownSiglas[0].sampleDates, ["2026-12-03"]);
});

test("parser de GRADE POR DATA extrai plantões quando nomes estão dentro das células", () => {
  const rows = [
    ["Data", "UTI Diurno (07:00-19:00)", "UTI Noturno (19:00-07:00)"],
    ["10/12/2026", "Dr. Maick / Dra. Paula", "Dr. Carlos"],
    ["11/12/2026", "Dra. Paula", "Dr. Maick"],
  ];

  const parsed = parseScheduleSheet(rows, {
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
    professionalFilter: "Maick",
  });

  assert.equal(parsed.layout, "grid_columns");
  assert.equal(parsed.shifts.length, 2);
  assert.deepEqual(
    parsed.shifts.map((s) => [s.data, s.hora_inicio, s.hora_fim]),
    [
      ["2026-12-10", "07:00", "19:00"],
      ["2026-12-11", "19:00", "07:00"],
    ],
  );
});

test("anotação detecta duplicados exatos, conflitos de horário e vincula local pelo nome", () => {
  const candidates = [
    {
      id: "c1",
      data: "2026-12-05",
      hora_inicio: "07:00",
      hora_fim: "19:00",
      placeName: "Hospital Central",
      placeId: null,
      valor_previsto: null,
      sourceCode: "SD",
      templateId: null,
      sourceRow: 2,
      note: null,
    },
    {
      id: "c2",
      data: "2026-12-06",
      hora_inicio: "13:00",
      hora_fim: "19:00",
      placeName: "UPA Norte",
      placeId: null,
      valor_previsto: null,
      sourceCode: "T",
      templateId: null,
      sourceRow: 3,
      note: null,
    },
  ];

  const existing = [
    { id: "s1", data: "2026-12-05", hora_inicio: "07:00:00", hora_fim: "19:00:00", status: "agendado" },
    { id: "s2", data: "2026-12-06", hora_inicio: "07:00:00", hora_fim: "19:00:00", status: "agendado" },
  ];

  const places = [
    { id: "p1", nome: "Hospital Central", valor_padrao: 1200 },
    { id: "p2", nome: "UPA Norte", valor_padrao: 900 },
  ];

  const annotated = annotateImportedShifts(candidates, existing, places, findShiftConflicts);
  assert.equal(annotated[0].isDuplicate, true);
  assert.equal(annotated[0].placeId, "p1");
  assert.equal(annotated[0].valor_previsto, 1200);

  assert.equal(annotated[1].isDuplicate, false);
  assert.equal(annotated[1].conflicts.length, 1);
  assert.equal(annotated[1].conflicts[0].shift.id, "s2");
});

test("ImportBatchSession salva em sequência com chave de idempotência estável no reenvio", async () => {
  let seq = 0;
  const session = new ImportBatchSession(() => `k-${++seq}`);
  const items = [
    { id: "i1", data: "2026-12-01", hora_inicio: "07:00", hora_fim: "19:00", place_id: "p1", valor_previsto: 1000 },
    { id: "i2", data: "2026-12-02", hora_inicio: "19:00", hora_fim: "07:00", place_id: "p1", valor_previsto: 1100 },
  ];

  const attempts = [];
  let failSecondOnce = true;
  const first = await session.run(async (item, key) => {
    attempts.push({ id: item.id, key });
    if (item.id === "i2" && failSecondOnce) {
      failSecondOnce = false;
      throw new Error("Sem conexão");
    }
    return { ok: true, id: item.id };
  }, items);

  assert.equal(first.complete, false);
  assert.equal(first.saved.length, 1);
  assert.equal(first.failed.length, 1);

  const retry = await session.run(async (item, key) => {
    attempts.push({ id: item.id, key });
    return { ok: true, id: item.id };
  });

  assert.equal(retry.complete, true);
  assert.equal(retry.saved.length, 1);
  // i1 nunca é reenviado; i2 mantém exatamente a mesma chave k-2 no reenvio
  assert.deepEqual(attempts, [
    { id: "i1", key: "k-1" },
    { id: "i2", key: "k-2" },
    { id: "i2", key: "k-2" },
  ]);

  // Limite máximo protegido
  const tooMany = Array.from({ length: MAX_IMPORT_SHIFTS + 1 }, (_, idx) => ({
    ...items[0],
    id: `m-${idx}`,
  }));
  const capped = new ImportBatchSession(() => `c-${++seq}`);
  await assert.rejects(() => capped.run(async () => ({}), tooMany), /máximo/);
});

test("readSpreadsheetBytes lê .xlsx real, .xls BIFF8 binário, .xls HTML, .xls XML e .csv", async () => {
  // 1. .xlsx real
  const xlsxBytes = buildMinimalXlsx("Dezembro 2026", [
    ["Data", "Turno", "Local"],
    ["05/12/2026", "SD", "Hospital A"],
    ["07/12/2026", "SN", "Hospital A"],
  ]);
  const wbXlsx = await readSpreadsheetBytes(xlsxBytes, "escala.xlsx");
  assert.equal(wbXlsx.format, "xlsx");
  assert.equal(wbXlsx.sheets[0].name, "Dezembro 2026");
  const parsedXlsx = parseScheduleSheet(wbXlsx.sheets[0].rows, {
    sheetName: wbXlsx.sheets[0].name,
    fallbackYear: 2026,
    fallbackMonthIndex: 11,
  });
  assert.equal(parsedXlsx.shifts.length, 2);

  // 2. .xls binário BIFF8 real
  const xlsBytes = buildMinimalBiff8Xls("Escala", [
    { r: 0, c: 0, value: "Data" },
    { r: 0, c: 1, value: "Turno" },
    { r: 1, c: 0, value: "10/12/2026" },
    { r: 1, c: 1, value: "SD" },
  ]);
  const wbXls = await readSpreadsheetBytes(xlsBytes, "escala.xls");
  assert.equal(wbXls.format, "xls-biff8");
  assert.equal(wbXls.sheets[0].rows[1][0], "10/12/2026");
  assert.equal(wbXls.sheets[0].rows[1][1], "SD");

  // 3. .xls HTML (exportação comum de sistemas hospitalares)
  const htmlBytes = strToU8(
    "<html><body><table><tr><th>Data</th><th>Turno</th></tr><tr><td>12/12/2026</td><td>SN</td></tr></table></body></html>",
  );
  const wbHtml = await readSpreadsheetBytes(htmlBytes, "mv-escala.xls");
  assert.equal(wbHtml.format, "xls-html");
  assert.equal(wbHtml.sheets[0].rows[1][1], "SN");

  // 4. .xls XML (SpreadsheetML 2003)
  const xmlBytes = strToU8(
    `<?xml version="1.0"?><Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Dez"><Table><Row><Cell><Data>Data</Data></Cell><Cell><Data>Turno</Data></Cell></Row><Row><Cell><Data>15/12/2026</Data></Cell><Cell><Data>24H</Data></Cell></Row></Table></Worksheet></Workbook>`,
  );
  const wbXml = await readSpreadsheetBytes(xmlBytes, "tasy.xls");
  assert.equal(wbXml.format, "xls-xml");
  assert.equal(wbXml.sheets[0].name, "Dez");
  assert.equal(wbXml.sheets[0].rows[1][1], "24H");

  // 5. .csv brasileiro com ponto-e-vírgula
  const csvBytes = strToU8("Data;Início;Fim;Valor\r\n20/12/2026;07:00;19:00;R$ 1.500,00\r\n");
  const wbCsv = await readSpreadsheetBytes(csvBytes, "escala.csv");
  assert.equal(wbCsv.format, "csv");
  assert.equal(wbCsv.sheets[0].rows[1][3], "R$ 1.500,00");

  // 6. Validações de segurança
  await assert.rejects(() => readSpreadsheetBytes(new Uint8Array(0), "vazio.xlsx"), /vazio/);
  await assert.rejects(
    () => readSpreadsheetBytes(new Uint8Array(MAX_IMPORT_FILE_BYTES + 1), "gigante.xlsx"),
    /5 MB/,
  );
});

test("contrato de UI, segurança, lazy-loading e ergonomia móvel da importação", () => {
  const calendar = read("src/components/shifts/shift-calendar.tsx");
  assert.match(calendar, /const ImportScheduleModal = dynamic\(/);
  assert.match(calendar, /Importar escala/);
  assert.match(calendar, /ready=\{editing === false && !sharing && !importing\}/);

  const modal = read("src/components/shifts/import-schedule-modal.tsx");
  assert.match(modal, /saveShiftWithObligation/);
  assert.doesNotMatch(modal, /\bcreateShift\b|\bupdateShift\b/);
  assert.match(modal, /newIdempotencyKey/);
  assert.match(modal, /useBackGuard/);
  assert.match(modal, /useFocusTrap/);
  assert.match(modal, /visualViewport/);
  assert.match(modal, /max-h-folha/);
  assert.match(modal, /valor-sensivel/);
  assert.match(modal, /useValuesHidden/);
  assert.match(modal, /InlinePlaceForm/);
});
