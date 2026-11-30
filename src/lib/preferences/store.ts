/**
 * Preferências guardadas só neste aparelho (`localStorage`): foto do perfil e
 * feriados da agenda. Não são dados financeiros; perder (outro aparelho,
 * limpeza do navegador) só volta ao padrão.
 *
 * Telas que usam a mesma preferência ficam em sincronia pelo evento abaixo
 * (mesma aba) e pelo evento `storage` (outras abas).
 */

export const PREFERENCES_EVENT = "meuplantao:preferencias";

export function readPreference(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Grava (ou apaga, com `null`). Devolve `false` se o aparelho recusar (ex.: armazenamento cheio). */
export function writePreference(key: string, value: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    return false;
  }
  window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT, { detail: key }));
  return true;
}

export function subscribePreferences(onChange: () => void): () => void {
  window.addEventListener(PREFERENCES_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PREFERENCES_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
