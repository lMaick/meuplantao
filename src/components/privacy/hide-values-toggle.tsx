"use client";

import { useSyncExternalStore } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "cn";

const STORAGE_KEY = "mp_ocultar_valores";
const ATTRIBUTE = "data-ocultar-valores";

// A fonte da verdade é o atributo no <html>, posto antes da primeira pintura
// pelo script do layout. Observar o atributo mantém vários botões em sincronia.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [ATTRIBUTE] });
  return () => observer.disconnect();
}

function getSnapshot() {
  return document.documentElement.getAttribute(ATTRIBUTE) === "true";
}

function getServerSnapshot() {
  return false;
}

export function useValuesHidden(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function HideValuesToggle({ className }: { className?: string }) {
  const hidden = useValuesHidden();
  const label = hidden ? "Mostrar valores" : "Ocultar valores";

  function toggle() {
    const next = !hidden;
    if (next) {
      document.documentElement.setAttribute(ATTRIBUTE, "true");
    } else {
      document.documentElement.removeAttribute(ATTRIBUTE);
    }
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {}
  }

  const Icon = hidden ? EyeOff : Eye;

  return (
    <button
      type="button"
      aria-pressed={hidden}
      aria-label={label}
      title={label}
      onClick={toggle}
      className={cn(
        "inline-flex size-11 min-h-[44px] min-w-[44px] shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        className
      )}
    >
      <Icon className="size-5" aria-hidden="true" />
    </button>
  );
}
