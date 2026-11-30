// Funções puras para a cobrança de repasses pelo WhatsApp.
// Sem imports: o módulo precisa rodar direto no runner de testes (node --experimental-strip-types).

const BRAZIL_COUNTRY_CODE = "55";
const brlFormatter = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Normaliza um telefone brasileiro para o formato internacional só com dígitos (ex.: 5571999998888).
 * Aceita 10/11 dígitos locais (DDD + número) ou 12/13 dígitos já iniciados em 55.
 * Qualquer outro formato retorna null.
 */
export function normalizeBrazilianPhone(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `${BRAZIL_COUNTRY_CODE}${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith(BRAZIL_COUNTRY_CODE)) return digits;
  return null;
}

export type OverdueChargeItem = {
  shiftDate: string;
  placeName: string;
  balance: number;
  daysOverdue: number;
};

export type OverduePhoneEntry = OverdueChargeItem & {
  phone: string | null;
  responsibleName?: string | null;
};

export type OverduePhoneGroup = {
  phone: string;
  responsibleName: string;
  items: OverdueChargeItem[];
  totalBalance: number;
  message: string;
  whatsappUrl: string;
};

function formatBrl(value: number): string {
  // Intl usa espaço não separável (U+00A0) após "R$"; trocamos por espaço comum para o texto ficar limpo.
  return brlFormatter.format(value).replace(/\u00A0/g, " ");
}

function formatDaysOverdue(daysOverdue: number): string {
  return daysOverdue === 1 ? "1 dia" : `${daysOverdue} dias`;
}

function compareIsoDatesAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function sortByShiftDateAsc(items: readonly OverdueChargeItem[]): OverdueChargeItem[] {
  return [...items].sort((a, b) => compareIsoDatesAsc(a.shiftDate, b.shiftDate));
}

function sumBalances(items: readonly OverdueChargeItem[]): number {
  const totalCents = items.reduce((sum, item) => sum + Math.round(item.balance * 100), 0);
  return totalCents / 100;
}

function formatShiftDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}`;
}

export function buildChargeMessage({
  placeName,
  shiftDate,
  balance,
  daysOverdue,
}: OverdueChargeItem): string {
  const amount = formatBrl(balance);
  const days = formatDaysOverdue(daysOverdue);
  return `Olá! Tudo bem? Estou conferindo meus repasses e o plantão de ${formatShiftDate(shiftDate)} em ${placeName}, no valor de ${amount}, consta em aberto há ${days}. Consegue me dar uma previsão de pagamento? Obrigado!`;
}

export function buildGroupedChargeMessage({
  responsibleName,
  items,
}: {
  responsibleName?: string | null;
  items: readonly OverdueChargeItem[];
}): string {
  if (items.length === 0) return "";
  if (items.length === 1) return buildChargeMessage(items[0]);

  const sorted = sortByShiftDateAsc(items);
  const trimmedName = responsibleName?.trim();
  const header = trimmedName
    ? `Olá, ${trimmedName}! Tudo bem? Estou conferindo meus repasses e os seguintes plantões constam em aberto:`
    : "Olá! Tudo bem? Estou conferindo meus repasses e os seguintes plantões constam em aberto:";
  const lines = sorted.map(
    (item) =>
      `- ${formatShiftDate(item.shiftDate)} · ${item.placeName}: ${formatBrl(item.balance)} (${formatDaysOverdue(item.daysOverdue)} de atraso)`,
  );
  const total = formatBrl(sumBalances(sorted));
  return `${header}\n${lines.join("\n")}\nTotal em aberto: ${total}. Consegue me dar uma previsão de pagamento? Obrigado!`;
}

export function groupOverdueByPhone(
  entries: readonly OverduePhoneEntry[],
  { minCount = 2 }: { minCount?: number } = {},
): OverduePhoneGroup[] {
  const buckets = new Map<
    string,
    {
      phone: string;
      responsibleName: string;
      items: OverdueChargeItem[];
    }
  >();

  for (const entry of entries) {
    const phone = normalizeBrazilianPhone(entry.phone);
    if (!phone || !Number.isFinite(entry.balance) || entry.balance <= 0) continue;

    const candidateName = entry.responsibleName?.trim() || entry.placeName.trim();
    const item: OverdueChargeItem = {
      shiftDate: entry.shiftDate,
      placeName: entry.placeName,
      balance: entry.balance,
      daysOverdue: entry.daysOverdue,
    };

    const existing = buckets.get(phone);
    if (existing) {
      if (!existing.responsibleName && candidateName) {
        existing.responsibleName = candidateName;
      }
      existing.items.push(item);
    } else {
      buckets.set(phone, {
        phone,
        responsibleName: candidateName,
        items: [item],
      });
    }
  }

  const groups: OverduePhoneGroup[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.items.length < minCount) continue;
    const items = sortByShiftDateAsc(bucket.items);
    const totalBalance = sumBalances(items);
    const message = buildGroupedChargeMessage({
      responsibleName: bucket.responsibleName,
      items,
    });
    groups.push({
      phone: bucket.phone,
      responsibleName: bucket.responsibleName,
      items,
      totalBalance,
      message,
      whatsappUrl: buildWhatsAppUrl(bucket.phone, message),
    });
  }

  return groups.sort((a, b) => compareIsoDatesAsc(a.items[0]?.shiftDate ?? "", b.items[0]?.shiftDate ?? ""));
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
