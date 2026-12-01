/**
 * Imagem PNG da escala do mês, desenhada em <canvas> no aparelho.
 * Só cores HEX: o Chrome 103 não entende as cores novas do tema no canvas.
 */
import type { MonthlyScheduleData, ScheduleEntry } from "./escala-mensal";

/** Largura lógica; com escala 2 a imagem sai com 1080 px. */
const WIDTH = 540;
const SCALE = 2;
/** Teto de altura em pixels reais: meses muito cheios reduzem a escala para caber na memória. */
const MAX_PIXEL_HEIGHT = 12000;

const PAD = 24;
const HEADER_HEIGHT = 136;
const NAME_HEIGHT = 24;
const CARD_HEIGHT = 84;
const CARD_GAP = 10;
const FOOTER_HEIGHT = 56;

const COLORS = {
  background: "#ffffff",
  accent: "#059669",
  text: "#0f172a",
  muted: "#475569",
  card: "#f8fafc",
  border: "#e2e8f0",
  scheduledBg: "#fef3c7",
  scheduledText: "#92400e",
  doneBg: "#d1fae5",
  doneText: "#065f46",
};

const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (weight: number, size: number) => `${weight} ${size}px ${FONT_FAMILY}`;

export function scheduleCanvasSize(data: MonthlyScheduleData) {
  const rows = Math.max(1, data.entries.length);
  const height =
    HEADER_HEIGHT +
    (data.displayName ? NAME_HEIGHT : 0) +
    rows * CARD_HEIGHT +
    (rows - 1) * CARD_GAP +
    FOOTER_HEIGHT;
  const scale = Math.min(SCALE, MAX_PIXEL_HEIGHT / height);
  return { width: WIDTH, height, scale };
}

/** Corta com reticências o que não cabe na largura. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 0 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Selo alinhado à direita em `right`. */
function pill(
  ctx: CanvasRenderingContext2D,
  label: string,
  right: number,
  y: number,
  background: string,
  color: string,
  dot?: string,
) {
  ctx.font = font(600, 11);
  const dotSpace = dot ? 13 : 0;
  const text = fitText(ctx, label, 190);
  const w = Math.ceil(ctx.measureText(text).width) + 18 + dotSpace;
  const x = right - w;
  roundedRect(ctx, x, y, w, 20, 10);
  ctx.fillStyle = background;
  ctx.fill();
  if (dot) {
    ctx.beginPath();
    ctx.arc(x + 13, y + 10, 4, 0, Math.PI * 2);
    ctx.fillStyle = dot;
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x + 9 + dotSpace, y + 14);
}

function drawCard(ctx: CanvasRenderingContext2D, entry: ScheduleEntry, y: number) {
  const w = WIDTH - PAD * 2;
  const right = PAD + w - 12;
  const left = PAD + 16;

  roundedRect(ctx, PAD, y, w, CARD_HEIGHT, 12);
  ctx.fillStyle = COLORS.card;
  ctx.fill();
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = font(700, 15);
  ctx.fillStyle = COLORS.text;
  ctx.fillText(entry.dateLabel, left, y + 25);

  ctx.font = font(600, 15);
  ctx.fillStyle = COLORS.accent;
  ctx.fillText(entry.timeLabel, left, y + 48);

  ctx.font = font(500, 13);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(fitText(ctx, entry.placeName, w - 32), left, y + 70);

  const done = entry.status === "realizado";
  pill(
    ctx,
    entry.statusLabel,
    right,
    y + 10,
    done ? COLORS.doneBg : COLORS.scheduledBg,
    done ? COLORS.doneText : COLORS.scheduledText,
  );
  if (entry.shiftName) {
    pill(ctx, entry.shiftName, right, y + 34, COLORS.border, COLORS.text, entry.shiftColor ?? undefined);
  }
}

export function drawSchedule(ctx: CanvasRenderingContext2D, data: MonthlyScheduleData) {
  const { height } = scheduleCanvasSize(data);
  const contentWidth = WIDTH - PAD * 2;

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(0, 0, WIDTH, 8);

  ctx.fillStyle = COLORS.text;
  ctx.font = font(700, 26);
  ctx.fillText("Escala de Plantões", PAD, 48);
  ctx.fillStyle = COLORS.accent;
  ctx.font = font(700, 18);
  ctx.fillText(data.monthLabel, PAD, 76);

  let y = 76;
  if (data.displayName) {
    y += NAME_HEIGHT;
    ctx.fillStyle = COLORS.text;
    ctx.font = font(600, 15);
    ctx.fillText(fitText(ctx, data.displayName, contentWidth), PAD, y);
  }
  y += 24;
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(500, 14);
  ctx.fillText(data.summaryLabel, PAD, y);

  let cardY = HEADER_HEIGHT + (data.displayName ? NAME_HEIGHT : 0);
  if (data.entries.length === 0) {
    roundedRect(ctx, PAD, cardY, contentWidth, CARD_HEIGHT, 12);
    ctx.fillStyle = COLORS.card;
    ctx.fill();
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(500, 14);
    ctx.fillText("Nenhum plantão neste mês.", PAD + 16, cardY + 47);
  }
  for (const entry of data.entries) {
    drawCard(ctx, entry, cardY);
    cardY += CARD_HEIGHT + CARD_GAP;
  }

  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(500, 12);
  ctx.fillText("Gerado no MeuPlantão · meuplantao.pro", WIDTH / 2, height - 22);
  ctx.textAlign = "left";
}

export async function renderSchedulePngBlob(data: MonthlyScheduleData): Promise<Blob> {
  const { width, height, scale } = scheduleCanvasSize(data);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Este aparelho não conseguiu gerar a imagem.");
  ctx.scale(scale, scale);
  drawSchedule(ctx, data);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Este aparelho não conseguiu gerar a imagem."));
    }, "image/png");
  });
}
