"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { getLandingMonthlyPriceLabel } from "@/lib/subscription/landing-price";
import { TRIAL_DURATION_DAYS } from "@/lib/subscription/trial";
import { useIsTwa } from "@/lib/twa/use-is-twa";

const landingMonthlyPrice = getLandingMonthlyPriceLabel();

interface FaqItem {
  question: string;
  answer: string;
  hideInTwa?: boolean;
}

const faqs: FaqItem[] = [
  {
    question: "Posso conhecer o MeuPlantão antes de assinar?",
    answer:
      `Você pode experimentar o MeuPlantão por ${TRIAL_DURATION_DAYS} dias sem cartão. Depois, seus registros ficam disponíveis para consulta. Para novos cadastros, o Pro mensal custa ${landingMonthlyPrice} por 30 dias.`,
    hideInTwa: true,
  },
  {
    question: "Serve apenas para médicos ou outros profissionais de saúde?",
    answer:
      "O MeuPlantão atende médicos, enfermeiros, fisioterapeutas, biomédicos, dentistas e qualquer profissional autônomo que trabalhe com escalas e repasses em instituições de saúde.",
  },
  {
    question: "Como funciona o controle de pagamentos parciais e atrasos?",
    answer:
      "Ao cadastrar um plantão, você informa o valor e a data prevista de recebimento. Se o hospital repassar apenas uma parte, você registra o valor recebido e o saldo restante continua visível e contabilizado. Se a data prevista expirar e ainda houver saldo pendente, o app emite um alerta de atraso com o valor exato a ser cobrado.",
  },
  {
    question: "Já uso planilha (ou outro app). Por que trocar?",
    answer:
      "Em uma planilha, você precisa configurar os alertas e o saldo. No MeuPlantão, o atraso e o valor que falta aparecem automaticamente, e a mensagem de cobrança já sai pronta. Teste 30 dias sem cartão e compare.",
    hideInTwa: true,
  },
  {
    question: "Preciso baixar da App Store ou Google Play?",
    answer:
      "O MeuPlantão é um web app moderno (PWA) de alta velocidade. Basta abrir no navegador do seu smartphone e selecionar 'Adicionar à tela de início' para usá-lo com ícone direto no celular, ocupando pouco espaço no aparelho.",
    hideInTwa: true,
  },
  {
    question: "Como funciona a cobrança do plano Pro?",
    answer:
      "O plano Pro é uma compra avulsa pré-paga do período de acesso: você paga apenas pelo período selecionado. Acesso por período fixo. Sem renovação automática. Sem cobranças recorrentes no cartão.",
    hideInTwa: true,
  },
  {
    question: "Meus dados financeiros e de plantões estão seguros?",
    answer:
      "Seus registros ficam associados apenas à sua conta e protegidos por controles de acesso. Os Termos e a Política de Privacidade detalham responsabilidades, limitações e como exercer seus direitos.",
  },
];

export function FaqSection() {
  const isTwa = useIsTwa();
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const visibleFaqs = isTwa ? faqs.filter((item) => !item.hideInTwa) : faqs;

  const toggleFaq = (index: number) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  return (
    <section id="perguntas" className="py-16 md:py-24 bg-slate-50 border-b border-slate-200/80">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Tire Suas Dúvidas
          </span>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Perguntas Frequentes
          </h2>
          <p className="mt-3 text-slate-600 text-base">
            Tudo o que você precisa saber antes de organizar sua escala.
          </p>
        </div>

        <div className="flex flex-col gap-3">
          {visibleFaqs.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <div
                key={faq.question}
                data-twa-hide={faq.hideInTwa ? "true" : undefined}
                className="rounded-2xl border border-border bg-card overflow-hidden transition-all shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(index)}
                  className="flex w-full items-center justify-between p-5 text-left font-bold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                  aria-expanded={isOpen}
                >
                  <span className="text-base sm:text-lg">{faq.question}</span>
                  <ChevronDown
                      className={`size-5 shrink-0 text-muted-foreground transition-transform duration-200 ${
                       isOpen ? "rotate-180 text-foreground" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 pt-1 text-sm sm:text-base text-muted-foreground leading-relaxed border-t border-border">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
