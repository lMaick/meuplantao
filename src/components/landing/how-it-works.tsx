import { CalendarDays, ChartNoAxesCombined, MessageCircle, UserRoundPlus } from "lucide-react";

const steps = [
  { icon: UserRoundPlus, title: "Crie sua conta", description: "Entre com Google ou e-mail. Sem cartão." },
  { icon: CalendarDays, title: "Registre o plantão", description: "Informe hospital, valor e data prevista do repasse." },
  { icon: ChartNoAxesCombined, title: "Acompanhe", description: "Veja o que caiu, o que falta e o que atrasou." },
  { icon: MessageCircle, title: "Cobre em um toque", description: "No repasse atrasado, abra o WhatsApp com a mensagem pronta para o responsável." },
];

export function HowItWorks() {
  return (
    <section id="como-funciona" aria-labelledby="como-funciona-titulo" className="scroll-mt-24 border-t border-border bg-background px-4 py-16 sm:px-6 md:py-20">
      <div className="mx-auto max-w-6xl">
        <h2 id="como-funciona-titulo" className="text-center text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
          Como funciona
        </h2>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ icon: Icon, title, description }) => (
            <li key={title} className="rounded-2xl border border-border bg-card p-5">
              <Icon className="size-6 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <h3 className="mt-3 font-bold text-foreground">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
