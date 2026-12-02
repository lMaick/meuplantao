import { getCatalogPlans, PRICING_V2_CATALOG_VERSION } from "@/lib/mercadopago/payments";

/**
 * Visitantes veem os preços para novos cadastros. A tela autenticada usa
 * o catálogo da conta, definido pelo servidor.
 */
export function getLandingPlans() {
  return getCatalogPlans(PRICING_V2_CATALOG_VERSION);
}

export function getLandingMonthlyPriceLabel(): string {
  const plan = getLandingPlans().find((item) => item.months === 1);
  return `R$ ${plan!.price.toFixed(2).replace(".", ",")}`;
}
