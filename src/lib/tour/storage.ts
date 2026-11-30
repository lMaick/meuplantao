/**
 * Guarda no aparelho quais guias de dicas a pessoa já viu.
 *
 * Fica só no `localStorage`: não é dado financeiro nem pessoal, e perder a marca
 * (outro aparelho, limpeza do navegador) só faz as dicas aparecerem de novo.
 * O app Android (TWA) divide este armazenamento com o Chrome do aparelho; para
 * dicas isso é aceitável (quem já viu no Chrome não vê de novo no app).
 */

export const TOUR_PREFIX = "meuplantao:tour:";

/** Boas-vindas em passos, mostradas uma vez para quem ainda não tem nada cadastrado. */
export const WELCOME_ID = "boas-vindas";

/** Marca de uma aba (sessionStorage): "Rever as boas-vindas" pedido em Configurações. */
export const REPLAY_WELCOME_KEY = "meuplantao:rever-boas-vindas";

/** Avisado quando as dicas do Início acabam (o diamante pode mostrar o balão do Pro no site). */
export const TOUR_INICIO_DONE_EVENT = "meuplantao:dicas-inicio-concluidas";

/** Balão do Pro depois das dicas: mostrado uma vez, só no site, para quem está em teste. */
export const PRO_PROMO_ID = "balao-pro";

/** Versão das dicas: subir este número faz todo mundo ver as dicas de novo. */
const VERSION = "v1";

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export function tourKey(id: string): string {
  return `${TOUR_PREFIX}${id}:${VERSION}`;
}

export function isTourDone(storage: KeyValueStorage | null | undefined, id: string): boolean {
  if (!storage) return true; // sem armazenamento (modo privado bloqueado): não insiste
  try {
    return storage.getItem(tourKey(id)) === "done";
  } catch {
    return true;
  }
}

export function markTourDone(storage: KeyValueStorage | null | undefined, id: string): void {
  if (!storage) return;
  try {
    storage.setItem(tourKey(id), "done");
  } catch {
    // armazenamento cheio ou bloqueado: as dicas só voltam a aparecer
  }
}

/** Apaga todas as marcas: as boas-vindas e as dicas de cada tela voltam a aparecer. */
export function resetAllTours(storage: KeyValueStorage | null | undefined): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key?.startsWith(TOUR_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    // sem acesso ao armazenamento: nada a apagar
  }
}

/** `window.localStorage` com proteção para servidor e navegadores que bloqueiam o acesso. */
export function browserStorage(): KeyValueStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
