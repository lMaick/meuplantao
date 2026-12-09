import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { getSiteUrl } from "../lib/seo/site-url";
import { AppShell } from "@/components/ui/app-shell";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { MarketingAnalytics } from "@/components/analytics/marketing-analytics";
import { getMeasurementId } from "@/lib/analytics/campaign";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { buildTwaBootstrapScript } from "@/lib/twa";

const twaBootstrapScript = buildTwaBootstrapScript();

const themeScript = `(() => {
  try {
    const stored = localStorage.getItem("meuplantao:theme");
    const theme = stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
    const resolved = theme === "system"
      ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : theme;
    document.documentElement.classList.toggle("dark", resolved === "dark");
    document.documentElement.style.colorScheme = resolved;
  } catch {}
})();`;

// Preferência (não a marca do app): esconde valores em dinheiro antes da primeira
// pintura, para o número real nunca aparecer por um instante. Ver `.valor-sensivel`.
const hideValuesScript = `(() => {
  try {
    if (localStorage.getItem("mp_ocultar_valores") === "1") {
      document.documentElement.setAttribute("data-ocultar-valores", "true");
    }
  } catch {}
})();`;

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  applicationName: "MeuPlantao",
  title: { default: "MeuPlantão | Gestão de plantões", template: "%s" },
  description: "Organize seus plantões, locais de trabalho e pagamentos. Acompanhe valores a receber, saldo e atrasos em um só lugar.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7faf9",
  colorScheme: "light dark",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: twaBootstrapScript }} />
        <script dangerouslySetInnerHTML={{ __html: hideValuesScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <ServiceWorkerRegister />
        <ThemeProvider>
          <AppShell>{children}</AppShell>
          {getMeasurementId() && <MarketingAnalytics />}
        </ThemeProvider>
      </body>
    </html>
  );
}
