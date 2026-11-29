"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageTour } from "@/components/tour/page-tour";
import { WelcomeFlow } from "@/components/tour/welcome-flow";
import { browserStorage, isTourDone, markTourDone, WELCOME_ID } from "@/lib/tour/storage";
import { TOURS } from "@/lib/tour/steps";

/**
 * Primeiro uso da tela Início: boas-vindas (só para conta sem nada cadastrado)
 * e, em seguida, as dicas da tela. Quem já usa o app vê só as dicas, uma vez.
 */
export function DashboardGuide({ ready, isNewUser }: { ready: boolean; isNewUser: boolean }) {
  const [phase, setPhase] = useState<"idle" | "welcome" | "tour">("idle");
  const [forceTour, setForceTour] = useState(false);
  const decided = useRef(false);

  useEffect(() => {
    if (!ready || decided.current) return;
    // A marca só é gravada quando o timer roda: se o efeito for desfeito antes
    // (React em modo estrito monta duas vezes), a decisão é refeita.
    const timer = window.setTimeout(() => {
      decided.current = true;
      const showWelcome = isNewUser && !isTourDone(browserStorage(), WELCOME_ID);
      setPhase(showWelcome ? "welcome" : "tour");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [ready, isNewUser]);

  const handleWelcomeDone = useCallback((showTips: boolean) => {
    const storage = browserStorage();
    markTourDone(storage, WELCOME_ID);
    if (showTips) {
      setForceTour(true);
      setPhase("tour");
    } else {
      markTourDone(storage, "inicio");
      setPhase("idle");
    }
  }, []);

  if (phase === "welcome") return <WelcomeFlow onDone={handleWelcomeDone} />;
  if (phase === "tour") return <PageTour id="inicio" steps={TOURS.inicio} force={forceTour} />;
  return null;
}
