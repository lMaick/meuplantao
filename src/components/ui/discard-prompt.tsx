"use client";

import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

export function DiscardPrompt({ onKeepEditing, onDiscard }: { onKeepEditing: () => void; onDiscard: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    keepRef.current?.focus();
    return () => dialog.close?.();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby="discard-prompt-title"
      aria-describedby="discard-prompt-description"
      onCancel={onKeepEditing}
      onClose={(event) => {
        // Ignora um fechamento anterior se a janela já foi reaberta.
        if (!event.currentTarget.open) onKeepEditing();
      }}
      onKeyDown={(event) => {
        // Escape pertence à confirmação, não ao formulário atrás dela.
        if (event.key === "Escape") {
          event.preventDefault();
          onKeepEditing();
        }
        event.stopPropagation();
      }}
      className="fixed inset-0 m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/60"
    >
      <p id="discard-prompt-title" className="text-base font-semibold">
        Descartar alterações?
      </p>
      <p id="discard-prompt-description" className="mt-1 text-sm text-muted-foreground">
        O que você preencheu neste formulário será perdido.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Button ref={keepRef} type="button" className="min-h-[44px] flex-1" onClick={onKeepEditing}>
          Continuar editando
        </Button>
        <Button type="button" variant="destructive" className="min-h-[44px] flex-1" onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </dialog>
  );
}
