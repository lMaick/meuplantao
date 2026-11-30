"use client";

import { useRouter } from "next/navigation";
import { Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { browserStorage, markTourDone, REPLAY_WELCOME_KEY, resetAllTours, WELCOME_ID } from "@/lib/tour/storage";

/** Configurações → "Rever as dicas": apaga as marcas e volta para o Início com o guia aberto. */
export function RestartToursButton() {
  const router = useRouter();

  function restart() {
    const storage = browserStorage();
    resetAllTours(storage);
    // As boas-vindas são para conta nova; ao rever, abre direto nas dicas.
    markTourDone(storage, WELCOME_ID);
    router.push("/dashboard");
  }

  /** Abre de novo as boas-vindas (nome, foto, feriados e tema) e depois as dicas. */
  function replayWelcome() {
    const storage = browserStorage();
    resetAllTours(storage);
    try {
      window.sessionStorage.setItem(REPLAY_WELCOME_KEY, "1");
    } catch {
      // sem armazenamento da aba: abre só as dicas
    }
    router.push("/dashboard");
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-semibold text-foreground">Dicas de uso</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Mostra de novo, em cada tela, para que serve cada parte do app.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-[44px]" onClick={restart}>
          <Lightbulb className="size-4" />
          Rever as dicas
        </Button>
        <Button type="button" variant="ghost" className="min-h-[44px]" onClick={replayWelcome}>
          Rever as boas-vindas
        </Button>
      </div>
    </div>
  );
}
