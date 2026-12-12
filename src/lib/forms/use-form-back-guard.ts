"use client";

import { useCallback, useState } from "react";
import { useBackGuard } from "@/lib/shifts/use-back-guard";

/**
 * Botão/gesto "voltar" do Android com um formulário aberto (modal de local,
 * contato, pagamento): em vez de sair da tela e perder o que foi digitado,
 * - sem alterações: só fecha o formulário e continua na tela;
 * - com alterações: pede confirmação ("Continuar editando" / "Descartar").
 *
 * Mesmo comportamento do cadastro de plantão (`useBackGuard`).
 */
export function useFormBackGuard({
  open,
  dirty,
  busy = false,
  onClose,
}: {
  open: boolean;
  dirty: boolean;
  busy?: boolean;
  onClose: () => void;
}) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Formulário fechado por outro caminho (X, Cancelar, salvar) com o aviso
  // aberto: ao reabrir, começa sem aviso.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (confirmDiscard) setConfirmDiscard(false);
  }

  useBackGuard(open, () => {
    if (busy) return "keep-open";
    if (dirty) {
      setConfirmDiscard(true);
      return "keep-open";
    }
    onClose();
  });

  const keepEditing = useCallback(() => setConfirmDiscard(false), []);
  const discard = useCallback(() => {
    setConfirmDiscard(false);
    onClose();
  }, [onClose]);

  return { confirmDiscard: open && confirmDiscard, keepEditing, discard };
}

export { isFormDirty } from "./form-dirty";
