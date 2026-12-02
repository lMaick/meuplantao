"use client";

import { Download } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

type BrowserInstallPrompt = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function InstallAppButton() {
  const promptRef = useRef<BrowserInstallPrompt | null>(null);
  const guideId = useId();
  const [showGuide, setShowGuide] = useState(false);
  const [prompting, setPrompting] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    function rememberPrompt(event: Event) {
      event.preventDefault();
      promptRef.current = event as BrowserInstallPrompt;
    }

    function handleInstalled() {
      promptRef.current = null;
      setInstalled(true);
    }

    window.addEventListener("beforeinstallprompt", rememberPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", rememberPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  async function handleInstall() {
    const installPrompt = promptRef.current;
    if (showGuide || !installPrompt) {
      setShowGuide(!showGuide);
      return;
    }

    // O navegador permite usar esse evento apenas uma vez.
    promptRef.current = null;
    setPrompting(true);
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === "accepted") setInstalled(true);
    } catch {
      setShowGuide(true);
    } finally {
      setPrompting(false);
    }
  }

  if (installed) return null;

  return (
    <div className="mt-3 [@media(display-mode:standalone)]:hidden">
      <button
        type="button"
        aria-controls={guideId}
        aria-expanded={showGuide}
        disabled={prompting}
        onClick={handleInstall}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60 motion-safe:transition-colors"
      >
        <Download className="size-4" aria-hidden="true" />
        Instalar MeuPlantão
      </button>

      <div
        id={guideId}
        hidden={!showGuide}
        className="mx-auto mt-2 max-w-lg rounded-xl border border-border bg-card p-4 text-left text-sm leading-relaxed text-foreground"
      >
        <dl className="space-y-3">
          <div>
            <dt className="font-semibold">Android (Chrome)</dt>
            <dd>
              No menu de três pontos, escolha <strong>Instalar e criar atalho</strong> ou{" "}
              <strong>Adicionar à tela inicial</strong>. Toque em <strong>Instalar</strong>.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">iPhone (Safari)</dt>
            <dd>
              Toque em <strong>Compartilhar</strong> e em <strong>Adicionar à Tela de Início</strong>.
              Se aparecer <strong>Abrir como App da Web</strong>, deixe a opção ligada.
              Toque em <strong>Adicionar</strong>.
            </dd>
          </div>
        </dl>
        <p className="mt-3 border-t border-border pt-3 text-muted-foreground">
          Se abriu o link pelo Instagram ou WhatsApp, abra esta página no Chrome ou no Safari.
        </p>
      </div>
    </div>
  );
}
