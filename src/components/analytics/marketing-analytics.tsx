"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useIsTwa } from "@/lib/twa/use-is-twa";
import { getMeasurementId, isMeasuredPage } from "@/lib/analytics/campaign";
import {
  consumeGoogleSignupReceipt,
  readConsent,
  rememberFirstVisit,
  reportAnalyticsEvent,
  setConsent,
  subscribeConsent,
} from "@/lib/analytics/browser";

const readServerConsent = () => null;
const measurementId = getMeasurementId();

function ConsentButtons({ settings = false }: { settings?: boolean }) {
  const consent = useSyncExternalStore(subscribeConsent, readConsent, readServerConsent);
  const isTwa = useIsTwa();
  if (!measurementId || isTwa) return null;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted motion-safe:transition-colors" onClick={() => setConsent("denied")}>
          {settings && consent === "granted" ? "Desativar medição" : "Recusar"}
        </button>
        <button type="button" className="min-h-11 rounded-lg border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted motion-safe:transition-colors" onClick={() => setConsent("granted")}>
          Aceitar medição
        </button>
      </div>
      {settings && (
        <p role="status" className="text-sm text-muted-foreground">
          {consent === "granted" ? "Medição autorizada neste navegador." : "Medição desativada neste navegador."}
        </p>
      )}
    </>
  );
}

export function AnalyticsPreferences() {
  return <ConsentButtons settings />;
}

export function MarketingAnalytics() {
  const path = usePathname();
  const isTwa = useIsTwa();
  const consent = useSyncExternalStore(subscribeConsent, readConsent, readServerConsent);
  const lastPage = useRef<string | null>(null);

  useEffect(() => {
    if (!measurementId || isTwa) return;

    if (consumeGoogleSignupReceipt()) {
      reportAnalyticsEvent({ name: "cadastro_concluido", page: "/cadastro", method: "google" });
    }
    if (!isMeasuredPage(path)) {
      lastPage.current = null;
      return;
    }

    rememberFirstVisit(window.location.search);
    if (consent !== "granted") {
      lastPage.current = null;
      return;
    }

    if (lastPage.current !== path) {
      reportAnalyticsEvent({ name: "page_view", page: path });
      lastPage.current = path;
    }

    function reportSignupClick(event: MouseEvent) {
      if (event.type === "auxclick" && event.button !== 1) return;
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || !isMeasuredPage(path)) return;
      const destination = new URL(link.href);
      if (destination.origin === window.location.origin && destination.pathname === "/cadastro") {
        reportAnalyticsEvent({ name: "clique_teste_gratis", page: path });
      }
    }

    document.addEventListener("click", reportSignupClick, true);
    document.addEventListener("auxclick", reportSignupClick, true);
    return () => {
      document.removeEventListener("click", reportSignupClick, true);
      document.removeEventListener("auxclick", reportSignupClick, true);
    };
  }, [consent, isTwa, path]);

  if (!measurementId || !isMeasuredPage(path) || isTwa || consent !== null) return null;

  return (
    <aside aria-label="Medição opcional de visitas" className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-lg sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-md text-sm leading-relaxed">
        Você pode aceitar cookies para medir visitas e cadastros com o Google Analytics. A escolha pode ser alterada na{" "}
        <Link href="/privacidade#medicao" className="font-medium underline underline-offset-4">Política de Privacidade</Link>.
      </p>
      <ConsentButtons />
    </aside>
  );
}
