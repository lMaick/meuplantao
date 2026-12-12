import Link from "next/link";
import { ArrowRight, ShieldCheck, TrendingUp } from "lucide-react";
import { InstallAppButton } from "@/components/pwa/install-app-button";

export function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-background pt-12 pb-16 md:pt-20 md:pb-24">
      {/* Subtle architectural background accents (not AI purple blobs!) */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `radial-gradient(var(--foreground) 1px, transparent 1px)`,
          backgroundSize: "24px 24px",
        }}
        aria-hidden="true"
      />

      <div className="relative mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
        {/* Pill Badge */}
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50/90 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 shadow-xs mb-8">
          <span className="flex size-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>Feito por quem entende a rotina pesada de plantões</span>
        </div>

        {/* Main Title */}
        <h1 className="text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl md:text-6xl lg:leading-[1.1]">
          Você sabe quanto tem para receber dos seus <span className="text-emerald-700 dark:text-emerald-400">plantões</span>?
        </h1>

        {/* Lead description */}
        <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground sm:text-xl leading-relaxed">
          Registre cada plantão em segundos. O MeuPlantão avisa quando o repasse atrasa, mostra o que falta quando pagam só uma parte e deixa a mensagem de cobrança pronta para o WhatsApp.
        </p>

        {/* Actions */}
        <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row sm:items-start">
          <div className="w-full space-y-2 sm:w-auto">
            <Link
              href="/cadastro"
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-base font-bold text-white shadow-md hover:bg-emerald-800 motion-safe:transition-colors sm:px-7"
            >
              Começar meu teste grátis
              <ArrowRight className="size-5 shrink-0" aria-hidden="true" />
            </Link>
            <p className="text-xs leading-relaxed text-muted-foreground" data-twa-hide="true">
              30 dias grátis · Sem cartão · Funciona no navegador do celular
            </p>
          </div>
          <Link
            href="#demonstracao"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-7 text-base font-semibold text-muted-foreground shadow-xs transition-all hover:bg-muted hover:text-foreground sm:w-auto"
          >
            Ver Demonstração Interativa
          </Link>
        </div>
        <InstallAppButton />

        {/* Trust Badges */}
        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs font-medium text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="size-4 text-emerald-600" />
            <span>Seus dados isolados e seguros</span>
          </div>
          <div className="flex items-center gap-1.5">
            <TrendingUp className="size-4 text-emerald-600" />
            <span>Status calculado automaticamente</span>
          </div>
        </div>
      </div>
    </section>
  );
}
