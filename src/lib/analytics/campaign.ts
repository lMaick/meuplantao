const UTM_FIELDS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type Campaign = Partial<Record<(typeof UTM_FIELDS)[number], string>>;

export function getMeasurementId(value = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID): string | null {
  const id = value?.trim();
  return id && /^G-[A-Z0-9]{4,20}$/.test(id) ? id : null;
}

export function normalizeCampaign(read: (field: string) => unknown): Campaign {
  const campaign: Campaign = {};
  for (const field of UTM_FIELDS) {
    const value = read(field);
    if (typeof value === "string" && /^[0-9a-z_-]{1,64}$/i.test(value) && !/\d{8}/.test(value)) {
      campaign[field] = value;
    }
  }
  return campaign;
}

export function isMeasuredPage(path: string): path is "/" | "/cadastro" {
  return path === "/" || path === "/cadastro";
}
