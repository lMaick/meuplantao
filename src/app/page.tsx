import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/landing-header";
import { HeroSection } from "@/components/landing/hero-section";
import { InteractivePreview } from "@/components/landing/interactive-preview";
import { PainVsSolution } from "@/components/landing/pain-vs-solution";
import { RoiCalculator } from "@/components/landing/roi-calculator";
import { FeaturesGrid } from "@/components/landing/features-grid";
import { FaqSection } from "@/components/landing/faq-section";
import { LandingFooter } from "@/components/landing/landing-footer";
import { PricingSection } from "@/components/landing/pricing-section";
import { HowItWorks } from "@/components/landing/how-it-works";
import { TwaHomeRedirect } from "@/components/landing/twa-home-redirect";

const socialTitle = "MeuPlantão: você sabe quanto tem para receber dos seus plantões?";
const socialDescription = "Repasse atrasado em vermelho, saldo de pagamento parcial e cobrança pronta para o WhatsApp. 30 dias grátis, sem cartão.";
const socialImage = "/marketing/meuplantao-a-receber.png";

export const metadata: Metadata = {
  title: "MeuPlantão | Controle financeiro para profissionais de saúde",
  description:
    "Organize seus plantões médicos e de saúde, identifique repasses atrasados e controle pagamentos parciais em múltiplos hospitais sem planilhas confusas.",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "/",
    siteName: "MeuPlantão",
    title: socialTitle,
    description: socialDescription,
    images: [{ url: socialImage, width: 1200, height: 630, alt: "Marca MeuPlantão e exemplo da tela A Receber com repasse em atraso e saldo parcial" }],
  },
  twitter: { card: "summary_large_image", title: socialTitle, description: socialDescription, images: [socialImage] },
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return (
    // `data-twa-hide`: no app Android a página de vendas não chega a aparecer
    // enquanto TwaHomeRedirect leva ao painel.
    <div data-twa-hide="true" className="flex min-h-screen flex-col bg-white text-slate-900">
      <TwaHomeRedirect />
      <LandingHeader />
      <main className="flex-1">
        <HeroSection />
        <InteractivePreview />
        <PainVsSolution />
        <RoiCalculator />
        <HowItWorks />
        <PricingSection />
        <FeaturesGrid />
        <FaqSection />
      </main>
      <LandingFooter />
    </div>
  );
}
