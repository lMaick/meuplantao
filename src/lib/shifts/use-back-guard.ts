import { useEffect, useRef } from "react";

const GUARD_KEY = "__meuplantaoBackGuard";

type GuardState = Record<string, unknown> | null;

function hasGuard(state: GuardState): boolean {
  return Boolean(state && state[GUARD_KEY]);
}

type DraftWindow = {
  CloseWatcher?: new () => EventTarget & { destroy(): void };
};

/** Com um rascunho, o primeiro Voltar abre a confirmação nativa sem mexer
 * no histórico. O próximo é tratado pelo próprio <dialog>. */
export function watchDraftClose(host: Window & DraftWindow, requestDiscard: () => void) {
  if (!host.CloseWatcher) return;
  const watcher = new host.CloseWatcher();
  watcher.addEventListener("close", requestDiscard, { once: true });
  return () => {
    watcher.removeEventListener("close", requestDiscard);
    watcher.destroy();
  };
}

type OnBack = () => "keep-open" | void;

/** O Voltar já consumiu a entrada. Só a repõe se a janela continuar aberta
 * (confirmação de descarte ou operação em curso). Repor e logo voltar de novo
 * pode fazer o Chrome do Android pular a página no próximo gesto. */
export function bindBackGuard(window: Window, onBack: OnBack) {
  const push = () => {
    const current = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...current, [GUARD_KEY]: true }, "");
  };

  const onPopState = (event: PopStateEvent) => {
    if (hasGuard(event.state as GuardState)) return;
    if (onBack() === "keep-open") push();
    else window.removeEventListener("popstate", onPopState);
  };

  push();
  window.addEventListener("popstate", onPopState);
  return () => {
    window.removeEventListener("popstate", onPopState);
    // Ao fechar pelo X, a entrada ainda está no topo. Pelo Voltar, já saiu.
    if (hasGuard(window.history.state as GuardState)) window.history.back();
  };
}

export function useBackGuard(active: boolean, onBack: OnBack) {
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (!active) return;
    return bindBackGuard(window, () => onBackRef.current());
  }, [active]);
}
