/**
 * Regras puras de troca e repasse de plantão com colega.
 * Módulo puro (zero React/DOM/aliases `@/`) para rodar direto no `node --test`.
 */

export type HandoffKind = "repassado" | "assumido" | "troca";

export type ShiftHandoff = {
  id: string;
  user_id: string;
  shift_id: string;
  kind: HandoffKind;
  contact_id: string | null;
  colleague_name: string;
  return_date: string | null;
  resolved: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type ShiftHandoffInput = {
  shift_id: string;
  kind: HandoffKind;
  contact_id: string | null;
  colleague_name: string;
  return_date: string | null;
  resolved?: boolean;
  notes: string | null;
};

export const HANDOFF_KIND_LABELS: Record<HandoffKind, string> = {
  repassado: "Repassado a colega",
  assumido: "Cobertura de colega",
  troca: "Troca com colega",
};

export const HANDOFF_KIND_SHORT: Record<HandoffKind, string> = {
  repassado: "Repassado",
  assumido: "Cobertura",
  troca: "Troca",
};

export const HANDOFF_KIND_DESCRIPTIONS: Record<HandoffKind, string> = {
  repassado: "Você passou este plantão para um colega cobrir. Ele ficará cancelado na sua Agenda.",
  assumido: "Você assumiu o plantão de um colega. Ele segue ativo na sua Agenda e no seu financeiro.",
  troca: "Vocês combinaram trocar datas de plantão. Você pode anotar a data prevista de devolução.",
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function fmtBrDate(isoDate: string): string {
  const m = ISO_DATE.exec(isoDate);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}`;
}

function normalizePhoneBr(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

/** Valida e normaliza os campos antes de salvar no banco. */
export function validateHandoffInput(
  input: ShiftHandoffInput,
): { ok: true; data: ShiftHandoffInput } | { ok: false; error: string } {
  if (!["repassado", "assumido", "troca"].includes(input.kind)) {
    return { ok: false, error: "Escolha o tipo de movimentação (repasse, cobertura ou troca)." };
  }

  const colleagueName = (input.colleague_name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!colleagueName) {
    return { ok: false, error: "Informe o nome do colega ou escolha nos Contatos." };
  }
  if (colleagueName.length > 80) {
    return { ok: false, error: "O nome do colega deve ter no máximo 80 caracteres." };
  }

  const returnDate = input.return_date?.trim() || null;
  if (returnDate && !isRealDate(returnDate)) {
    return { ok: false, error: "Informe uma data de devolução válida." };
  }

  const cleanNotes = (input.notes ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() || null;
  if (cleanNotes && cleanNotes.length > 240) {
    return { ok: false, error: "A observação deve ter no máximo 240 caracteres." };
  }

  return {
    ok: true,
    data: {
      shift_id: input.shift_id,
      kind: input.kind,
      contact_id: input.contact_id?.trim() || null,
      colleague_name: colleagueName,
      return_date: returnDate,
      resolved: Boolean(input.resolved),
      notes: cleanNotes,
    },
  };
}

/**
 * Trava de integridade financeira: repassar um plantão o cancela na Agenda,
 * portanto o histórico de pagamentos bloqueia a ação mesmo após estornos.
 */
export function canRepassShift(
  hasPaymentHistory: boolean,
): { ok: true } | { ok: false; error: string } {
  if (hasPaymentHistory) {
    return {
      ok: false,
      error: "Não é possível repassar um plantão que já teve pagamento registrado, mesmo após o estorno.",
    };
  }
  return { ok: true };
}

/** Verdadeiro quando o registro representa uma troca/devolução ainda em aberto entre colegas. */
export function isPendingHandoff(handoff: Pick<ShiftHandoff, "kind" | "return_date" | "resolved">): boolean {
  if (handoff.resolved) return false;
  return handoff.kind === "troca" || handoff.return_date !== null;
}

/** Monta a mensagem educada e sem valores em R$ para confirmar a troca/repasse no WhatsApp. */
export function buildHandoffWhatsAppMessage(params: {
  kind: HandoffKind;
  colleagueName: string;
  placeName: string;
  shiftDate: string;
  horaInicio: string;
  horaFim: string;
  returnDate?: string | null;
  notes?: string | null;
}): string {
  const name = params.colleagueName.trim();
  const dateStr = fmtBrDate(params.shiftDate);
  const timeStr = `${params.horaInicio.slice(0, 5)}–${params.horaFim.slice(0, 5)}`;
  const returnPart = params.returnDate
    ? ` Combinamos a devolução para ${fmtBrDate(params.returnDate)}.`
    : "";
  const notePart = params.notes?.trim() ? ` Obs.: ${params.notes.trim()}.` : "";

  if (params.kind === "repassado") {
    return `Olá, ${name}! Tudo bem? Só confirmando o repasse do plantão de ${dateStr} (${timeStr}) em ${params.placeName} para você.${returnPart}${notePart} Obrigado!`;
  }
  if (params.kind === "assumido") {
    return `Olá, ${name}! Tudo bem? Só confirmando que vou cobrir o seu plantão de ${dateStr} (${timeStr}) em ${params.placeName}.${returnPart}${notePart} Qualquer ajuste, me avise!`;
  }
  return `Olá, ${name}! Tudo bem? Só confirmando nossa troca do plantão de ${dateStr} (${timeStr}) em ${params.placeName}.${returnPart}${notePart} Qualquer ajuste, me avise!`;
}

export function buildHandoffWhatsAppUrl(phone: string | null | undefined, message: string): string | null {
  const normalized = normalizePhoneBr(phone);
  if (!normalized || !message.trim()) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}
