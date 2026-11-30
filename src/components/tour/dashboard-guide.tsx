"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageTour } from "@/components/tour/page-tour";
import { WelcomeFlow } from "@/components/tour/welcome-flow";
import { browserStorage, isTourDone, markTourDone, REPLAY_WELCOME_KEY, TOUR_INICIO_DONE_EVENT, WELCOME_ID } from "@/lib/tour/storage";

function takeReplayWelcome(): boolean {
  try {
    const asked = window.sessionStorage.getItem(REPLAY_WELCOME_KEY) === "1";
    if (asked) window.sessionStorage.removeItem(REPLAY_WELCOME_KEY);
    return asked;
  } catch {
    return false;
  }
}

function announceTourDone() {
  window.dispatchEvent(new CustomEvent(TOUR_INICIO_DONE_EVENT));
}
import { TOURS } from "@/lib/tour/steps";

/**
 * Primeiro uso da tela Início: boas-vindas (só para conta sem nada cadastrado)
 * e, em seguida, as dicas da tela. Quem já usa o app vê só as dicas, uma vez.
 */
export function DashboardGuide({ ready, isNewUser }: { ready: boolean; isNewUser: boolean }) {
  const [phase, setPhase] = useState<"idle" | "welcome" | "tour" | "novidades">("idle");
  const [forceTour, setForceTour] = useState(false);
  const decided = useRef(false);

  useEffect(() => {
    if (!ready || decided.current) return;
    // A marca só é gravada quando o timer roda: se o efeito for desfeito antes
    // (React em modo estrito monta duas vezes), a decisão é refeita.
    const timer = window.setTimeout(() => {
      decided.current = true;
      const storage = browserStorage();
      // Conta nova, ou "Rever as boas-vindas" em Configurações.
      const showWelcome = (isNewUser || takeReplayWelcome()) && !isTourDone(storage, WELCOME_ID);
      // Quem já viu as dicas do Início vê só as novidades (olho e diamante), uma vez.
      const showNews = !showWelcome && isTourDone(storage, "inicio") && !isTourDone(storage, "novidades");
      setPhase(showWelcome ? "welcome" : showNews ? "novidades" : "tour");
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
      markTourDone(storage, "novidades");
      setPhase("idle");
    }
  }, []);

  // As dicas do Início já incluem o olho e o diamante: as novidades não repetem.
  const handleTourDone = useCallback(() => {
    markTourDone(browserStorage(), "novidades");
    announceTourDone();
  }, []);

  if (phase === "welcome") return <WelcomeFlow onDone={handleWelcomeDone} />;
  if (phase === "tour") return <PageTour id="inicio" steps={TOURS.inicio} force={forceTour} onFinish={handleTourDone} />;
  if (phase === "novidades") return <PageTour id="novidades" steps={TOURS.novidades} onFinish={announceTourDone} />;
  return null;
}
