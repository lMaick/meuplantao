"use client";

import { Copy, Gift } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { referralMessage } from "@/lib/referrals/copy";
import { useIsTwa } from "@/lib/twa/use-is-twa";

export function ReferralCard({ link, bonusesGranted, bonusLimit, canAdminister }: {
  link: string;
  bonusesGranted: number;
  bonusLimit: number;
  canAdminister: boolean;
}) {
  const isTwa = useIsTwa();
  const [feedback, setFeedback] = useState<"copied" | "manual" | null>(null);
  const eligible = bonusesGranted < bonusLimit;
  const message = referralMessage(link, eligible);

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message);
      setFeedback("copied");
    } catch {
      setFeedback("manual");
    }
  }

  if (isTwa) {
    return <p className="text-sm text-muted-foreground">A indicação está disponível na versão web.</p>;
  }

  return (
    <section
      className="space-y-5 rounded-2xl border bg-card p-5 text-card-foreground sm:p-6 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
      aria-labelledby="referral-benefit"
      data-twa-hide="true"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-primary">
          <Gift className="size-5" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h2 id="referral-benefit" className="font-semibold">
            {eligible ? "Os dois ganham 15 dias de Pro" : "Seu colega ainda ganha 15 dias de Pro"}
          </h2>
          <p className="text-sm text-muted-foreground">O bônus entra depois do primeiro pagamento aprovado do seu colega.</p>
        </div>
      </div>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>Copie o seu link e envie.</li>
        <li>Seu colega testa 30 dias grátis, sem cartão.</li>
        <li>Se ele assinar, ganha 15 dias extras{eligible ? " e você ganha 15 dias de Pro" : ""}.</li>
      </ol>
      <div className="space-y-2">
        <label className="text-sm font-medium" htmlFor="referral-link">Seu link pessoal</label>
        <input
          id="referral-link"
          className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm"
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          className="h-11 w-full bg-[#006b37] text-white hover:bg-[#00592f] sm:w-auto dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90"
          onClick={copyMessage}
        >
          <Copy aria-hidden="true" />
          Copiar mensagem
        </Button>
        {feedback === "copied" && <p role="status" className="text-sm text-muted-foreground">Mensagem copiada.</p>}
        {feedback === "manual" && (
          <div className="space-y-2">
            <label htmlFor="referral-message" className="text-sm font-medium">Selecione a mensagem para copiar</label>
            <textarea
              id="referral-message"
              readOnly
              rows={5}
              value={message}
              className="w-full rounded-md border border-input bg-background p-3 text-sm"
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        )}
      </div>
      <p className="border-t pt-4 text-sm text-muted-foreground">
        Você já recebeu {bonusesGranted} de até {bonusLimit} bônus. Bônus retirados após revisão também contam para esse limite. Sem cobrança automática.
      </p>
      {canAdminister && (
        <Link href="/admin/indicacoes" className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
          Relatório e ajustes
        </Link>
      )}
    </section>
  );
}
