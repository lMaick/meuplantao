import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { isReferralProgramEnabled } from "@/lib/referrals/config";
import { referralDate } from "@/lib/referrals/copy";
import { getReferralReport } from "@/lib/referrals/server";
import { AdjustmentForm } from "./adjustment-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Relatório de indicações" };

const reviewLabels = { kept: "Bônus mantido", removed: "Decisão de retirar o bônus" };

export default async function ReferralAdminPage() {
  if (!isReferralProgramEnabled()) notFound();
  const report = await getReferralReport();
  if (!report) notFound();
  const metrics = [
    { label: "Cadastros por indicação", value: report.signups },
    { label: "Primeiros pagamentos", value: report.paid },
    { label: "Bônus concedidos", value: report.bonuses },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-5 py-6">
      <PageHeader title="Relatório de indicações" />
      <dl className="grid gap-3 sm:grid-cols-3">
        {metrics.map(({ label, value }) => (
          <div className="rounded-xl border bg-card p-4" key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Bônus de estornos para revisão ({report.pendingCount})</h2>
        {report.pending.length === 0 && <p className="text-sm text-muted-foreground">Nenhum bônus aguardando revisão.</p>}
        <ul className="space-y-4">
          {report.pending.map((bonus) => (
            <li className="space-y-2 border-t pt-4" key={bonus.id}>
              <p className="break-all text-sm font-medium">{bonus.email ?? "Conta sem e-mail"}</p>
              <p className="text-sm text-muted-foreground">
                {bonus.kind === "referrer" ? "Quem indicou" : "Quem recebeu o convite"} · Estorno em {referralDate(bonus.flaggedAt)}
              </p>
              <AdjustmentForm requestId={randomUUID()} bonusId={bonus.id} />
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
        <div className="space-y-1">
          <h2 className="font-semibold">Ajustar dias de Pro</h2>
          <p className="text-sm text-muted-foreground">A remoção preserva o teste grátis e o tempo coberto pelos pagamentos aprovados.</p>
        </div>
        <AdjustmentForm requestId={randomUUID()} />
      </section>
      <section className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Ajustes recentes</h2>
        {report.adjustments.length === 0 && <p className="text-sm text-muted-foreground">Nenhum ajuste registrado.</p>}
        <ul className="space-y-3">
          {report.adjustments.map((entry) => (
            <li className="space-y-1 border-t pt-3 text-sm" key={entry.id}>
              <p className="break-words font-medium">{entry.email ?? "Conta sem e-mail"}</p>
              <p className="text-muted-foreground">{entry.resolution ? reviewLabels[entry.resolution] : "Ajuste manual"}</p>
              <p className="break-words">{entry.reason}</p>
              <p className="text-muted-foreground">{referralDate(entry.createdAt)} · {referralDate(entry.previousEnd)} → {referralDate(entry.newEnd)}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
