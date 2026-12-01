import { getAuthenticatedUserId, throwOnError } from "@/lib/dal";
import { createClient } from "@/lib/supabase/client";

const MIME_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
const MAX_BYTES = 2 * 1024 * 1024;
const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

export async function getPaymentReceiptInfo(paymentId: string): Promise<{ mime: string } | null> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("payment_receipts").select("mime")
    .eq("payment_id", paymentId).eq("user_id", userId).maybeSingle();
  if (error?.code === "PGRST205") return null;
  await throwOnError(error);
  return data;
}

export async function loadPaymentReceipt(paymentId: string): Promise<Blob> {
  const userId = await getAuthenticatedUserId();
  const { data, error } = await createClient().from("payment_receipts").select("mime, content")
    .eq("payment_id", paymentId).eq("user_id", userId).single();
  await throwOnError(error);
  if (!data || !MIME_TYPES.some(type => type === data.mime) ||
      typeof data.content !== "string" || !data.content.startsWith("\\x")) {
    throw new Error("Comprovante indisponível.");
  }
  const hex = data.content;
  const bytes = new Uint8Array((hex.length - 2) / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2 + 2, i * 2 + 4), 16);
  }
  return new Blob([bytes], { type: data.mime });
}

export async function savePaymentReceipt(paymentId: string, file: File): Promise<void> {
  if (!MIME_TYPES.some(type => type === file.type) || file.size < 1 || file.size > MAX_BYTES) {
    throw new Error("Escolha um PDF, JPEG, PNG ou WebP de até 2 MB.");
  }
  const userId = await getAuthenticatedUserId();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(Array.from(bytes.subarray(offset, offset + 8192), byte => HEX[byte]).join(""));
  }
  const { error } = await createClient().from("payment_receipts").upsert({
    payment_id: paymentId, user_id: userId, mime: file.type, content: "\\x" + chunks.join(""),
  }, { onConflict: "payment_id" });
  await throwOnError(error);
}

export async function removePaymentReceipt(paymentId: string): Promise<void> {
  const userId = await getAuthenticatedUserId();
  const { error } = await createClient().from("payment_receipts").delete()
    .eq("payment_id", paymentId).eq("user_id", userId).select("payment_id").single();
  await throwOnError(error);
}
