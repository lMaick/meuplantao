"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/**
 * Aviso dentro do formulário quando o "voltar" do Android tentaria descartar
 * o que foi digitado. O foco vai para "Continuar editando" (escolha segura).
 */
export function DiscardPrompt({ onKeepEditing, onDiscard }: { onKeepEditing: () => void; onDiscard: () => void }) {
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keepRef.current?.focus();
  }, []);

  return (
    <div
      role="alertdialog"
      aria-labelledby="discard-prompt-title"
      className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-4"
    >
      <p id="discard-prompt-title" className="text-sm font-semibold text-foreground">
        Descartar o que você digitou?
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Button ref={keepRef} type="button" className="min-h-[44px] flex-1" onClick={onKeepEditing}>
          Continuar editando
        </Button>
        <Button type="button" variant="outline" className="min-h-[44px] flex-1" onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </div>
  );
}
