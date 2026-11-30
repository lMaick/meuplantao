/**
 * Nome para a saudação ("Bom dia, Ana"). Fica na conta (metadados do usuário
 * no Supabase Auth), então aparece em qualquer aparelho. É curto: os
 * metadados viajam no token de login.
 */
export const NICKNAME_MAX = 30;
export const NICKNAME_METADATA_KEY = "apelido";

/** Tira espaços extras e limita o tamanho; vazio vira `null`. */
export function normalizeNickname(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return Array.from(clean).slice(0, NICKNAME_MAX).join("").trim();
}

/** Primeiro nome para a saudação do topo ("Ana Paula Souza" → "Ana"). */
export function greetingName(nickname: string | null): string | null {
  if (!nickname) return null;
  return nickname.split(" ")[0] || null;
}

export function nicknameFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  return normalizeNickname((metadata as Record<string, unknown>)[NICKNAME_METADATA_KEY]);
}
