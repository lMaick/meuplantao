"use client";

import {
  AI_MAX_FILE_BYTES,
  ALLOWED_AI_IMAGE_MIMES,
  ALLOWED_AI_PDF_MIME,
  type AiImportRequestPayload,
  type AiScheduleExtraction,
} from "@/lib/imports/ai-schedule";

const MAX_IMAGE_EDGE_PX = 1600;
const JPEG_QUALITY = 0.85;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Redimensiona fotos grandes de câmera no aparelho via `<canvas>` antes do upload,
 * garantindo leitura rápida e sem estourar o limite de 4 MB.
 */
async function compressImageIfNeeded(
  file: File,
): Promise<{ base64: string; mimeType: string }> {
  const originalMime = (file.type || "image/jpeg").toLowerCase();
  const safeMime = ALLOWED_AI_IMAGE_MIMES.has(originalMime) ? originalMime : "image/jpeg";

  if (typeof window === "undefined" || typeof document === "undefined") {
    return { base64: arrayBufferToBase64(await file.arrayBuffer()), mimeType: safeMime };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Falha ao abrir a imagem."));
        el.src = objectUrl;
      });

      const { naturalWidth: w, naturalHeight: h } = img;
      const maxEdge = Math.max(w, h);
      if (maxEdge <= MAX_IMAGE_EDGE_PX && file.size <= 1.5 * 1024 * 1024) {
        return { base64: arrayBufferToBase64(await file.arrayBuffer()), mimeType: safeMime };
      }

      const scale = maxEdge > MAX_IMAGE_EDGE_PX ? MAX_IMAGE_EDGE_PX / maxEdge : 1;
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return { base64: arrayBufferToBase64(await file.arrayBuffer()), mimeType: safeMime };
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
      const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/i, "");
      return { base64, mimeType: "image/jpeg" };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return { base64: arrayBufferToBase64(await file.arrayBuffer()), mimeType: safeMime };
  }
}

export async function prepareAiFilePayload(
  file: File,
): Promise<{ kind: "image" | "pdf"; fileBase64: string; mimeType: string; fileName: string }> {
  const lower = file.name.toLowerCase();
  const isPdf = file.type === ALLOWED_AI_PDF_MIME || lower.endsWith(".pdf");

  if (isPdf) {
    if (file.size > AI_MAX_FILE_BYTES) {
      throw new Error("O PDF passa de 4 MB. Envie apenas as páginas da sua escala.");
    }
    const base64 = arrayBufferToBase64(await file.arrayBuffer());
    return {
      kind: "pdf",
      fileBase64: base64,
      mimeType: ALLOWED_AI_PDF_MIME,
      fileName: file.name,
    };
  }

  const isImage =
    ALLOWED_AI_IMAGE_MIMES.has(file.type.toLowerCase()) ||
    /\.(jpe?g|png|webp)$/i.test(lower);
  if (!isImage) {
    throw new Error("Escolha um PDF ou uma foto em JPG, PNG ou WebP.");
  }

  const { base64, mimeType } = await compressImageIfNeeded(file);
  const estimatedBytes = Math.floor((base64.length * 3) / 4);
  if (estimatedBytes > AI_MAX_FILE_BYTES) {
    throw new Error("A imagem ficou maior que 4 MB. Tire um print mais próximo da tabela.");
  }

  return {
    kind: "image",
    fileBase64: base64,
    mimeType,
    fileName: file.name,
  };
}

export type AiScheduleApiResponse = AiScheduleExtraction & {
  remainingToday: number | null;
};

export async function requestAiScheduleExtraction(
  payload: AiImportRequestPayload,
): Promise<AiScheduleApiResponse> {
  const response = await fetch("/api/imports/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | (AiScheduleApiResponse & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok) {
    throw new Error(
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : "Não foi possível ler a escala com IA agora. Tente novamente em instantes.",
    );
  }

  return data as AiScheduleApiResponse;
}
