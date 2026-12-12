/** Regras do campo "Valor do plantão". Módulo puro: sem rede e sem alias. */

/**
 * De onde veio o valor do campo:
 * - "local": preenchido sozinho com o padrão do local;
 * - "atalho": veio de um turno salvo, plantão recente ou cópia;
 * - "digitado": a pessoa escreveu;
 * - "salvo": já estava gravado no plantão em edição.
 */
export type ValueSource = "local" | "atalho" | "digitado" | "salvo";

export type FormValue = { valor: string; source: ValueSource };

type Amount = number | null | undefined;

const asText = (amount: Amount) => (amount === null || amount === undefined ? "" : String(amount));

export function initialFormValue({
  isNewShift,
  saved,
  copied,
  placeDefault,
}: {
  isNewShift: boolean;
  saved: Amount;
  copied: Amount;
  placeDefault: Amount;
}): FormValue {
  if (!isNewShift) return { valor: asText(saved), source: "salvo" };
  if (copied !== null && copied !== undefined) return { valor: String(copied), source: "atalho" };
  return { valor: asText(placeDefault), source: "local" };
}

/**
 * Troca do local: só o valor automático acompanha (muda, ou limpa quando o novo
 * local não tem padrão). Valor digitado, de atalho ou já salvo fica como está.
 * Em plantão novo, um campo vazio também recebe a sugestão.
 */
export function valueAfterPlaceChange(current: FormValue, placeDefault: Amount, isNewShift: boolean): FormValue {
  const follows = current.source === "local" || (isNewShift && current.valor.trim() === "");
  return follows ? { valor: asText(placeDefault), source: "local" } : current;
}

/** Padrão do local que vale oferecer: existe e é diferente do que está no campo. */
export function offeredPlaceDefault(current: FormValue, placeDefault: Amount): number | null {
  if (placeDefault === null || placeDefault === undefined) return null;
  if (current.valor.trim() !== "" && Number(current.valor) === Number(placeDefault)) return null;
  return Number(placeDefault);
}

type Privacy = { hidden: boolean; revealed: boolean };

/** Com o olho fechado, valor preenchido só aparece depois de um toque explícito. */
export function isValueMasked(current: FormValue, { hidden, revealed }: Privacy): boolean {
  return hidden && !revealed && current.valor.trim() !== "";
}

/** Sugestão que a pessoa ainda não viu: não pode ser salva às cegas. */
export function isBlindSuggestion(current: FormValue, privacy: Privacy): boolean {
  return isValueMasked(current, privacy) && (current.source === "local" || current.source === "atalho");
}
