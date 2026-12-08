export function referralMessage(link: string, hasBonusAvailable: boolean): string {
  const benefit = hasBonusAvailable ? " ganha 15 dias a mais e eu também." : " ganha 15 dias a mais.";
  return "Oi! Estou usando o MeuPlantão para acompanhar os repasses dos plantões: ele mostra o que ainda não caiu e o que atrasou. Dá para testar 30 dias sem cartão por este link: "
    + link + "\nSe depois você assinar," + benefit;
}

export function referralDate(value: string | null): string {
  return value ? new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short", timeStyle: "short", timeZone: "America/Bahia",
  }).format(new Date(value)) : "Sem vigência Pro";
}
