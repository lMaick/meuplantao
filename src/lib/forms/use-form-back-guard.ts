"use client";

import { useCallback, useEffect, useState } from "react";
import { useBackGuard, watchDraftClose } from "@/lib/shifts/use-back-guard";

/**
 * Voltar com o formulário de plantão, local ou contato aberto:
 * - sem alterações: só fecha o formulário e continua na tela;
 * - com alterações: pede confirmação ("Continuar editando" / "Descartar").
 * - com aviso aberto: volta à edição, preservando os campos.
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

  // No Android compatível, o Voltar do sistema chega antes do popstate.
  // A entrada normal de histórico continua disponível para os demais navegadores.
  useEffect(() => {
    if (!open || !dirty || busy || confirmDiscard) return;
    return watchDraftClose(window, () => setConfirmDiscard(true));
  }, [open, dirty, busy, confirmDiscard]);

  function requestClose(): "keep-open" | void {
    if (confirmDiscard) {
      setConfirmDiscard(false);
      return "keep-open";
    }
    if (busy) return "keep-open";
    if (dirty) {
      setConfirmDiscard(true);
      return "keep-open";
    }
    onClose();
  }

  useBackGuard(open, requestClose);

  const keepEditing = useCallback(() => setConfirmDiscard(false), []);
  const discard = useCallback(() => {
    setConfirmDiscard(false);
    onClose();
  }, [onClose]);

  return { confirmDiscard: open && confirmDiscard, keepEditing, discard, requestClose };
}

export { isFormDirty } from "./form-dirty";
