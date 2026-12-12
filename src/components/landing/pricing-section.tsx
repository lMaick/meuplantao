"use client";

import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { getLandingPlans } from "@/lib/subscription/landing-price";
import { TRIAL_DURATION_DAYS } from "@/lib/subscription/trial";
import { useIsTwa } from "@/lib/twa/use-is-twa";

const trialBenefits = [
  "Agenda, turnos e trocas com colegas",
  "Controle de repasses e pagamentos parciais",
  "Importação de escalas em Excel e CSV",
  "Lembretes de plantão e de repasse no celular",
];

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function PricingSection() {
  const isTwa = useIsTwa();

  if (isTwa) return null;

  return (
    <section
      id="preco"
      tabIndex={-1}
      aria-labelledby="titulo-planos"
      data-twa-hide="true"
      className="scroll-mt-16 bg-slate-950 py-16 text-white md:py-24"
    >
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <h2 id="titulo-planos" className="mb-8 text-3xl font-extrabold tracking-tight sm:mb-10 sm:text-4xl">
          Planos do MeuPlantão
        </h2>
        <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-6">
          <article className="flex min-w-0 flex-col gap-6 rounded-2xl border border-emerald-400/30 bg-emerald-950 p-5 sm:p-7">
            <div>
              <h3 className="text-lg font-semibold text-emerald-100">Teste grátis</h3>
              <p className="mt-2 text-4xl font-extrabold tracking-tight tabular-nums">{TRIAL_DURATION_DAYS} dias</p>
              <p className="mt-2 text-sm text-emerald-100">Crie sua conta sem cartão.</p>
            </div>

            <ul className="grid gap-3 text-sm leading-relaxed text-slate-100">
              {trialBenefits.map((benefit) => (
                <li key={benefit} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-emerald-300" aria-hidden="true" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>

            <div className="mt-auto space-y-4">
              <p className="border-t border-emerald-400/25 pt-4 text-sm leading-relaxed text-emerald-100">
                Após o teste, seus registros continuam disponíveis para consulta.
              </p>
              <Link
                href="/cadastro"
                className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-2 text-center text-sm font-bold text-emerald-950 hover:bg-emerald-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-300 motion-safe:transition-colors motion-safe:duration-200"
              >
                Começar meu teste grátis
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </article>

          <article className="flex min-w-0 flex-col gap-5 rounded-2xl bg-white p-5 text-slate-900 sm:p-7">
            <div>
              <h3 className="text-2xl font-extrabold tracking-tight">MeuPlantão Pro</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                Continue cadastrando plantões e repasses. Importe escalas com IA a partir de PDFs, fotos e textos do WhatsApp.
              </p>
            </div>

            <div>
              <p id="precos-novas-contas" className="text-sm font-semibold text-slate-700">
                Preço total por período para novas contas
              </p>
              <dl aria-labelledby="precos-novas-contas" className="mt-2 divide-y divide-slate-200 rounded-xl border border-slate-200">
                {getLandingPlans().map((plan) => (
                  <div key={plan.months} className="flex min-h-12 items-baseline justify-between gap-x-3 px-3 py-3 sm:px-4">
                    <dt className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                      {plan.label}
                      <span className="text-xs font-normal text-slate-600">{plan.validityDays} dias</span>
                    </dt>
                    <dd className="shrink-0 whitespace-nowrap text-sm font-bold tabular-nums sm:text-base">
                      {currency.format(plan.price)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <p className="text-sm leading-relaxed text-slate-600">
              Compra avulsa pré-paga por período fixo. Pague por Pix ou cartão via Mercado Pago. Sem renovação automática e sem cobranças recorrentes.
            </p>
            <Link
              href="/assinatura"
              prefetch={false}
              className="mt-auto flex min-h-12 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-center text-sm font-bold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-900 motion-safe:transition-colors motion-safe:duration-200"
            >
              Ver preços da minha conta
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Link>
          </article>
        </div>
      </div>
    </section>
  );
}
