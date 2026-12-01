/**
 * Leitor unificado de planilhas no navegador e no Node:
 * - `.xlsx` (Excel moderno OOXML) via `read-excel-file/universal`
 * - `.xls` binário (Excel 97-2003 BIFF8) via `cfb` + `biff8-reader`
 * - `.xls` em XML (SpreadsheetML 2003) ou tabela HTML (muito comum em MV/Tasy)
 * - `.csv` / `.tsv` (UTF-8 e Windows-1252, separador `;`, `,` ou Tab)
 *
 * Tudo roda localmente sem envio de dados para terceiros e com limites rígidos
 * de tamanho para proteger memória no celular.
 */

import readXlsxFile from "read-excel-file/universal";
import * as CFB from "cfb";

export type SpreadsheetFormat = "xlsx" | "xls-biff8" | "xls-xml" | "xls-html" | "csv";

export type SpreadsheetWorkbook = {
  fileName: string;
  format: SpreadsheetFormat;
  sheets: RawSheet[];
};

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ROWS = 2000;
const MAX_COLS = 200;

export type RawCellValue = string | number | boolean | Date | null;
export type RawSheet = { name: string; rows: RawCellValue[][] };


// IDs de formato embutidos do Excel que representam data ou data/hora.
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function looksLikeDateFormatCode(formatCode: string): boolean {
  const stripped = formatCode.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").toLowerCase();
  return /[dy]/.test(stripped) && !/#/.test(stripped);
}

function excelSerialToUtcDate(serial: number, date1904: boolean): Date | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  // Excel 1900 tem o bug histórico de 29/02/1900 (serial 60).
  const baseUtc = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const adjusted = !date1904 && serial < 60 ? serial + 1 : serial;
  const wholeDays = Math.floor(adjusted);
  const frac = adjusted - wholeDays;
  const ms = baseUtc + wholeDays * 86_400_000 + Math.round(frac * 86_400_000);
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

function decodeRk(rk: number): number {
  const isDiv100 = (rk & 1) !== 0;
  const isInt = (rk & 2) !== 0;
  let value: number;
  if (isInt) {
    value = rk >> 2;
  } else {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setUint32(0, 0, true);
    view.setUint32(4, rk & 0xfffffffc, true);
    value = view.getFloat64(0, true);
  }
  return isDiv100 ? value / 100 : value;
}

type BiffRecord = { id: number; data: Uint8Array; offset: number };

function readShortUnicodeString(data: Uint8Array, offset: number, lenBytes: 1 | 2): { text: string; next: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (offset + lenBytes >= data.length) return { text: "", next: data.length };
  const charCount = lenBytes === 1 ? data[offset] : view.getUint16(offset, true);
  let pos = offset + lenBytes;
  if (pos >= data.length) return { text: "", next: data.length };
  const flags = data[pos++];
  const isUtf16 = (flags & 0x01) !== 0;
  const hasExtended = (flags & 0x04) !== 0;
  const hasRich = (flags & 0x08) !== 0;

  let richRuns = 0;
  let extSize = 0;
  if (hasRich && pos + 2 <= data.length) {
    richRuns = view.getUint16(pos, true);
    pos += 2;
  }
  if (hasExtended && pos + 4 <= data.length) {
    extSize = view.getUint32(pos, true);
    pos += 4;
  }

  let text = "";
  if (isUtf16) {
    const maxChars = Math.min(charCount, Math.floor((data.length - pos) / 2));
    for (let i = 0; i < maxChars; i++) {
      text += String.fromCharCode(view.getUint16(pos + i * 2, true));
    }
    pos += maxChars * 2;
  } else {
    const maxChars = Math.min(charCount, data.length - pos);
    for (let i = 0; i < maxChars; i++) {
      text += String.fromCharCode(data[pos + i]);
    }
    pos += maxChars;
  }

  pos += richRuns * 4 + extSize;
  return { text, next: Math.min(pos, data.length) };
}

/**
 * Lê a tabela SST (Shared String Table) acompanhando registros CONTINUE (0x003C),
 * onde cada CONTINUE inicia com 1 byte de flag de codificação quando divide uma string.
 */
function parseSst(records: BiffRecord[], startIndex: number): string[] {
  const chunks: Uint8Array[] = [records[startIndex].data];
  for (let i = startIndex + 1; i < records.length && records[i].id === 0x003c; i++) {
    chunks.push(records[i].data);
  }
  if (chunks[0].length < 8) return [];
  const headerView = new DataView(chunks[0].buffer, chunks[0].byteOffset, chunks[0].byteLength);
  const uniqueCount = Math.min(headerView.getUint32(4, true), 200_000);

  let chunkIdx = 0;
  let pos = 8;

  const ensureBytes = (needed: number): boolean => {
    while (chunkIdx < chunks.length && pos >= chunks[chunkIdx].length) {
      chunkIdx++;
      pos = 0;
    }
    return chunkIdx < chunks.length && pos + needed <= chunks[chunkIdx].length;
  };

  const readByte = (): number => {
    ensureBytes(1);
    return chunks[chunkIdx][pos++];
  };

  const readU16 = (): number => {
    const lo = readByte();
    const hi = readByte();
    return lo | (hi << 8);
  };

  const readU32 = (): number => {
    const b0 = readByte();
    const b1 = readByte();
    const b2 = readByte();
    const b3 = readByte();
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
  };

  const skipBytes = (count: number) => {
    let left = count;
    while (left > 0 && chunkIdx < chunks.length) {
      const avail = chunks[chunkIdx].length - pos;
      if (avail <= 0) {
        chunkIdx++;
        pos = 0;
        continue;
      }
      const take = Math.min(left, avail);
      pos += take;
      left -= take;
    }
  };

  const strings: string[] = [];
  for (let s = 0; s < uniqueCount; s++) {
    if (!ensureBytes(3)) break;
    const charCount = readU16();
    const flags = readByte();
    let isUtf16 = (flags & 0x01) !== 0;
    const hasExtended = (flags & 0x04) !== 0;
    const hasRich = (flags & 0x08) !== 0;
    const richRuns = hasRich ? readU16() : 0;
    const extSize = hasExtended ? readU32() : 0;

    let text = "";
    let remaining = charCount;
    while (remaining > 0 && chunkIdx < chunks.length) {
      if (pos >= chunks[chunkIdx].length) {
        chunkIdx++;
        pos = 0;
        if (chunkIdx >= chunks.length) break;
        // Em CONTINUE no meio de uma string, o primeiro byte informa o novo encoding.
        const contFlags = chunks[chunkIdx][pos++];
        isUtf16 = (contFlags & 0x01) !== 0;
      }
      const availBytes = chunks[chunkIdx].length - pos;
      const charSize = isUtf16 ? 2 : 1;
      const takeChars = Math.min(remaining, Math.floor(availBytes / charSize));
      if (takeChars <= 0) {
        pos = chunks[chunkIdx].length;
        continue;
      }
      const chunk = chunks[chunkIdx];
      if (isUtf16) {
        for (let k = 0; k < takeChars; k++) {
          text += String.fromCharCode(chunk[pos + k * 2] | (chunk[pos + k * 2 + 1] << 8));
        }
      } else {
        for (let k = 0; k < takeChars; k++) {
          text += String.fromCharCode(chunk[pos + k]);
        }
      }
      pos += takeChars * charSize;
      remaining -= takeChars;
    }

    if (richRuns > 0) skipBytes(richRuns * 4);
    if (extSize > 0) skipBytes(extSize);
    strings.push(text);
  }
  return strings;
}

/** Lê todos os registros BIFF8 do stream `Workbook` / `Book`. */
export function parseBiff8Workbook(workbookStream: Uint8Array): RawSheet[] {
  const view = new DataView(workbookStream.buffer, workbookStream.byteOffset, workbookStream.byteLength);
  const records: BiffRecord[] = [];
  let offset = 0;

  while (offset + 4 <= workbookStream.length) {
    const id = view.getUint16(offset, true);
    const len = view.getUint16(offset + 2, true);
    if (offset + 4 + len > workbookStream.length) break;
    records.push({
      id,
      data: workbookStream.subarray(offset + 4, offset + 4 + len),
      offset,
    });
    offset += 4 + len;
  }

  let date1904 = false;
  let sst: string[] = [];
  const customFormats = new Map<number, string>();
  const xfDateFlags: boolean[] = [];
  const boundSheets: { name: string; bofOffset: number; hidden: boolean }[] = [];

  // 1. Varre o bloco global do Workbook (até o primeiro EOF 0x000A)
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.id === 0x000a) break; // EOF global
    if (rec.id === 0x0022 && rec.data.length >= 2) {
      date1904 = (rec.data[0] | (rec.data[1] << 8)) === 1;
    } else if (rec.id === 0x041e && rec.data.length >= 5) {
      // FORMAT
      const fmtView = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      const fmtId = fmtView.getUint16(0, true);
      const { text } = readShortUnicodeString(rec.data, 2, 2);
      customFormats.set(fmtId, text);
    } else if (rec.id === 0x00e0 && rec.data.length >= 4) {
      // XF
      const xfView = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      const fmtId = xfView.getUint16(2, true);
      const custom = customFormats.get(fmtId);
      const isDate = BUILTIN_DATE_FORMATS.has(fmtId) || (custom ? looksLikeDateFormatCode(custom) : false);
      xfDateFlags.push(isDate);
    } else if (rec.id === 0x00fc) {
      // SST
      sst = parseSst(records, i);
    } else if (rec.id === 0x0085 && rec.data.length >= 8) {
      // BoundSheet8
      const bsView = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      const bofOffset = bsView.getUint32(0, true);
      const visibility = rec.data[4] & 0x03;
      const sheetType = rec.data[5];
      if (sheetType === 0x00) {
        const { text } = readShortUnicodeString(rec.data, 6, 1);
        boundSheets.push({ name: text || `Aba ${boundSheets.length + 1}`, bofOffset, hidden: visibility !== 0 });
      }
    }
  }

  // Mapeia offset -> índice de registro para saltar direto para cada aba.
  const indexByOffset = new Map<number, number>();
  records.forEach((rec, idx) => indexByOffset.set(rec.offset, idx));

  const sheets: RawSheet[] = [];
  for (const sheetMeta of boundSheets) {
    if (sheetMeta.hidden) continue;
    const startIdx = indexByOffset.get(sheetMeta.bofOffset);
    if (startIdx === undefined) continue;

    const cells = new Map<number, Map<number, RawCellValue>>();
    let maxRow = -1;
    let maxCol = -1;

    const setCell = (r: number, c: number, val: RawCellValue) => {
      if (r < 0 || r >= MAX_ROWS || c < 0 || c >= MAX_COLS) return;
      let rowMap = cells.get(r);
      if (!rowMap) {
        rowMap = new Map();
        cells.set(r, rowMap);
      }
      rowMap.set(c, val);
      if (r > maxRow) maxRow = r;
      if (c > maxCol) maxCol = c;
    };

    const numOrDate = (num: number, xfIdx: number): RawCellValue => {
      if (xfDateFlags[xfIdx]) {
        const dt = excelSerialToUtcDate(num, date1904);
        if (dt) return dt;
      }
      return num;
    };

    let pendingFormulaCell: { r: number; c: number } | null = null;

    for (let i = startIdx + 1; i < records.length; i++) {
      const rec = records[i];
      if (rec.id === 0x000a) break; // EOF da aba
      if (rec.id === 0x0809) break; // Novo BOF inesperado

      const rv = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);

      if (rec.id === 0x0207 && pendingFormulaCell) {
        // STRING (resultado texto da FORMULA anterior)
        const { text } = readShortUnicodeString(rec.data, 0, 2);
        setCell(pendingFormulaCell.r, pendingFormulaCell.c, text);
        pendingFormulaCell = null;
        continue;
      }
      pendingFormulaCell = null;

      if (rec.id === 0x00fd && rec.data.length >= 10) {
        // LABELSST
        const r = rv.getUint16(0, true);
        const c = rv.getUint16(2, true);
        const sstIdx = rv.getUint32(6, true);
        setCell(r, c, sst[sstIdx] ?? "");
      } else if (rec.id === 0x0204 && rec.data.length >= 9) {
        // LABEL
        const r = rv.getUint16(0, true);
        const c = rv.getUint16(2, true);
        const { text } = readShortUnicodeString(rec.data, 6, 2);
        setCell(r, c, text);
      } else if (rec.id === 0x027e && rec.data.length >= 10) {
        // RK
        const r = rv.getUint16(0, true);
        const c = rv.getUint16(2, true);
        const xf = rv.getUint16(4, true);
        const rk = rv.getInt32(6, true);
        setCell(r, c, numOrDate(decodeRk(rk), xf));
      } else if (rec.id === 0x00bd && rec.data.length >= 12) {
        // MULRK
        const r = rv.getUint16(0, true);
        const firstCol = rv.getUint16(2, true);
        const lastCol = rv.getUint16(rec.data.length - 2, true);
        const count = lastCol - firstCol + 1;
        for (let k = 0; k < count; k++) {
          const base = 4 + k * 6;
          if (base + 6 > rec.data.length - 2) break;
          const xf = rv.getUint16(base, true);
          const rk = rv.getInt32(base + 2, true);
          setCell(r, firstCol + k, numOrDate(decodeRk(rk), xf));
        }
      } else if (rec.id === 0x0203 && rec.data.length >= 14) {
        // NUMBER
        const r = rv.getUint16(0, true);
        const c = rv.getUint16(2, true);
        const xf = rv.getUint16(4, true);
        const num = rv.getFloat64(6, true);
        setCell(r, c, numOrDate(num, xf));
      } else if (rec.id === 0x0006 && rec.data.length >= 14) {
        // FORMULA (valor em cache)
        const r = rv.getUint16(0, true);
        const c = rv.getUint16(2, true);
        const xf = rv.getUint16(4, true);
        const b6 = rec.data[12];
        const b7 = rec.data[13];
        if (b6 === 0xff && b7 === 0xff) {
          const kind = rec.data[6];
          if (kind === 0x00) {
            pendingFormulaCell = { r, c };
          } else if (kind === 0x01) {
            setCell(r, c, rec.data[8] !== 0);
          }
        } else {
          const num = rv.getFloat64(6, true);
          setCell(r, c, numOrDate(num, xf));
        }
      } else if (rec.id === 0x0205 && rec.data.length >= 8) {
        // BOOLERR
        const r = rv.getUint16(0, true);
        const c = rv.getUint16(2, true);
        const isErr = rec.data[7] !== 0;
        if (!isErr) setCell(r, c, rec.data[6] !== 0);
      }
    }

    const rows: RawCellValue[][] = [];
    for (let r = 0; r <= maxRow; r++) {
      const rowMap = cells.get(r);
      const row: RawCellValue[] = new Array(maxCol + 1).fill(null);
      if (rowMap) {
        for (const [c, val] of rowMap.entries()) row[c] = val;
      }
      rows.push(row);
    }
    sheets.push({ name: sheetMeta.name, rows });
  }

  return sheets;
}


function hasMagic(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic[i]) return false;
  }
  return true;
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

function decodeTextSmart(bytes: Uint8Array): string {
  // Remove UTF-8 BOM se existir
  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const slice = start > 0 ? bytes.subarray(start) : bytes;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(slice);
  } catch {
    // Planilhas antigas brasileiras exportadas do Excel costumam vir em Windows-1252.
    try {
      return new TextDecoder("windows-1252").decode(slice);
    } catch {
      return new TextDecoder("latin1").decode(slice);
    }
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function parseSpreadsheetMlXml(xml: string): RawSheet[] {
  const sheets: RawSheet[] = [];
  const wsRegex = /<(?:\w+:)?Worksheet\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?Worksheet>/gi;
  let wsMatch: RegExpExecArray | null;
  let idx = 0;

  while ((wsMatch = wsRegex.exec(xml)) !== null) {
    idx++;
    const attrs = wsMatch[1];
    const body = wsMatch[2];
    const nameMatch = /ss:Name=["']([^"']+)["']/i.exec(attrs);
    const name = nameMatch ? decodeHtmlEntities(nameMatch[1]) : `Aba ${idx}`;

    const rows: RawCellValue[][] = [];
    const rowRegex = /<(?:\w+:)?Row\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?Row>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRegex.exec(body)) !== null && rows.length < MAX_ROWS) {
      const rowAttrs = rowMatch[1];
      const rowIndexMatch = /ss:Index=["'](\d+)["']/i.exec(rowAttrs);
      if (rowIndexMatch) {
        const targetRow = Math.min(Number(rowIndexMatch[1]) - 1, MAX_ROWS - 1);
        while (rows.length < targetRow) rows.push([]);
      }
      const row: RawCellValue[] = [];
      const cellRegex = /<(?:\w+:)?Cell\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?Cell>)/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(rowMatch[2])) !== null && row.length < MAX_COLS) {
        const cellAttrs = cellMatch[1];
        const cellBody = cellMatch[2] ?? "";
        const colIndexMatch = /ss:Index=["'](\d+)["']/i.exec(cellAttrs);
        if (colIndexMatch) {
          const targetCol = Math.min(Number(colIndexMatch[1]) - 1, MAX_COLS - 1);
          while (row.length < targetCol) row.push(null);
        }
        const dataMatch = /<(?:\w+:)?Data\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Data>/i.exec(cellBody);
        const value = dataMatch ? decodeHtmlEntities(dataMatch[1]).trim() : null;
        row.push(value === "" ? null : value);
      }
      rows.push(row);
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

function parseHtmlTableXls(html: string): RawSheet[] {
  const rows: RawCellValue[][] = [];
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null && rows.length < MAX_ROWS) {
    const row: RawCellValue[] = [];
    const cellRegex = /<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(trMatch[1])) !== null && row.length < MAX_COLS) {
      const attrs = cellMatch[1];
      const rawText = decodeHtmlEntities(cellMatch[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim();
      const colspanMatch = /colspan=["']?(\d+)/i.exec(attrs);
      const span = colspanMatch ? Math.min(Math.max(1, Number(colspanMatch[1])), 32) : 1;
      row.push(rawText === "" ? null : rawText);
      for (let k = 1; k < span && row.length < MAX_COLS; k++) row.push(null);
    }
    if (row.length > 0) rows.push(row);
  }
  return [{ name: "Escala", rows }];
}

function detectCsvDelimiter(text: string): string {
  const sampleLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 10);
  const candidates = [";", ",", "\t"];
  let best = ";";
  let bestScore = -1;
  for (const sep of candidates) {
    let score = 0;
    for (const line of sampleLines) {
      let inQuote = false;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') inQuote = !inQuote;
        else if (!inQuote && line[i] === sep) score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = sep;
    }
  }
  return best;
}

export function parseCsvText(text: string): RawCellValue[][] {
  const delimiter = detectCsvDelimiter(text);
  const rows: RawCellValue[][] = [];
  let row: RawCellValue[] = [];
  let field = "";
  let inQuotes = false;

  const pushField = () => {
    if (row.length < MAX_COLS) {
      const trimmed = field.trim();
      row.push(trimmed === "" ? null : trimmed);
    }
    field = "";
  };

  const pushRow = () => {
    pushField();
    if (rows.length < MAX_ROWS) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      pushRow();
    } else if (ch === "\n") {
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows;
}

function capRows(rows: readonly (readonly RawCellValue[])[]): RawCellValue[][] {
  return rows.slice(0, MAX_ROWS).map((row) =>
    row.slice(0, MAX_COLS).map((cell) => {
      if (cell === undefined || cell === null) return null;
      if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? null : cell;
      if (typeof cell === "string") {
        const trimmed = cell.trim();
        return trimmed === "" ? null : trimmed;
      }
      if (typeof cell === "number" || typeof cell === "boolean") return cell;
      return String(cell).trim() || null;
    }),
  );
}

/**
 * Lê um arquivo de planilha (`.xlsx`, `.xls` ou `.csv`) a partir dos bytes brutos.
 * Lança erro com mensagem simples em português quando o arquivo não é legível.
 */
export async function readSpreadsheetBytes(
  bytes: Uint8Array,
  fileName: string,
): Promise<SpreadsheetWorkbook> {
  if (bytes.byteLength === 0) {
    throw new Error("O arquivo escolhido está vazio.");
  }
  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new Error("A planilha passa de 5 MB. Salve só a aba da escala ou divida o arquivo.");
  }

  // 1. Excel moderno (.xlsx — arquivo ZIP)
  if (hasMagic(bytes, ZIP_MAGIC)) {
    try {
      const sheets = await readXlsxFile(bytes);
      const parsed: RawSheet[] = sheets.map((sheet) => ({
        name: sheet.sheet || "Escala",
        rows: capRows(sheet.data as RawCellValue[][]),
      }));
      if (parsed.length === 0) {
        throw new Error("Nenhuma aba com dados foi encontrada nessa planilha.");
      }
      return { fileName, format: "xlsx", sheets: parsed };
    } catch (error) {
      if (error instanceof Error && error.message.includes("Nenhuma aba")) throw error;
      throw new Error(
        "Não foi possível abrir esse arquivo .xlsx. Se ele tiver senha, tire a proteção no Excel e tente novamente.",
      );
    }
  }

  // 2. Excel 97-2003 binário (.xls — OLE2 Compound File Binary)
  if (hasMagic(bytes, OLE2_MAGIC)) {
    try {
      const container = CFB.read(bytes, { type: "array" });
      const entry = CFB.find(container, "/Workbook") ?? CFB.find(container, "/Book");
      if (!entry || !entry.content) {
        throw new Error("Esse arquivo não contém uma planilha Excel válida (pode estar protegido por senha).");
      }
      const stream = entry.content instanceof Uint8Array ? entry.content : Uint8Array.from(entry.content);
      const sheets = parseBiff8Workbook(stream);
      if (sheets.length === 0) {
        throw new Error("Nenhuma aba visível foi encontrada nesse arquivo .xls.");
      }
      return { fileName, format: "xls-biff8", sheets };
    } catch (error) {
      if (error instanceof Error && /planilha Excel|Nenhuma aba/.test(error.message)) throw error;
      throw new Error(
        "Não foi possível ler esse arquivo .xls antigo. Tente abrir no Excel ou Google Planilhas e salvar como .xlsx.",
      );
    }
  }

  // 3. Texto: SpreadsheetML 2003 (.xls XML), HTML (.xls exportado de ERP hospitalar) ou CSV
  const text = decodeTextSmart(bytes);
  const head = text.slice(0, 2000).toLowerCase();

  if (head.includes("<workbook") && head.includes("<worksheet")) {
    const sheets = parseSpreadsheetMlXml(text);
    if (sheets.length === 0) throw new Error("Nenhuma aba foi encontrada nesse arquivo XML.");
    return { fileName, format: "xls-xml", sheets };
  }

  if (head.includes("<table") && head.includes("<tr")) {
    const sheets = parseHtmlTableXls(text);
    if (sheets[0].rows.length === 0) throw new Error("A tabela do arquivo está vazia.");
    return { fileName, format: "xls-html", sheets };
  }

  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".csv") || lowerName.endsWith(".tsv") || lowerName.endsWith(".txt")) {
    const rows = parseCsvText(text);
    if (rows.length === 0) throw new Error("O arquivo CSV está vazio.");
    return { fileName, format: "csv", sheets: [{ name: "Escala", rows }] };
  }

  throw new Error("Formato não suportado. Escolha uma planilha Excel (.xlsx ou .xls) ou arquivo .csv.");
}

export async function readSpreadsheetFile(file: File): Promise<SpreadsheetWorkbook> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error("A planilha passa de 5 MB. Salve só a aba da escala ou divida o arquivo.");
  }
  const buffer = await file.arrayBuffer();
  return readSpreadsheetBytes(new Uint8Array(buffer), file.name);
}
