"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lightbulb } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { browserStorage, isTourDone, markTourDone } from "@/lib/tour/storage";
import type { TourStep } from "@/lib/tour/steps";

/** Espera a tela assentar (skeleton → conteúdo) antes de abrir a primeira dica. */
const START_DELAY_MS = 700;
const GAP = 12;
const SPOT_PADDING = 6;
const ESTIMATED_CARD_HEIGHT = 230;

type Rect = { top: number; left: number; width: number; height: number };

/** Primeiro elemento visível com `data-tour="<target>"` (há versões só do celular ou só do computador). */
export function findTourTarget(target: string): HTMLElement | null {
  const nodes = document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`);
  for (const node of Array.from(nodes)) {
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return node;
  }
  return null;
}

/** Faixas de cima, baixo, esquerda e direita que escurecem tudo menos o elemento destacado. */
function spotlightBands(rect: Rect, vw: number, vh: number): Rect[] {
  const top = Math.max(0, rect.top - SPOT_PADDING);
  const left = Math.max(0, rect.left - SPOT_PADDING);
  const bottom = Math.min(vh, rect.top + rect.height + SPOT_PADDING);
  const right = Math.min(vw, rect.left + rect.width + SPOT_PADDING);
  return [
    { top: 0, left: 0, width: vw, height: top },
    { top: bottom, left: 0, width: vw, height: Math.max(0, vh - bottom) },
    { top, left: 0, width: left, height: Math.max(0, bottom - top) },
    { top, left: right, width: Math.max(0, vw - right), height: Math.max(0, bottom - top) },
  ];
}

type PageTourProps = {
  /** Identificador salvo no aparelho quando a pessoa termina ou pula. */
  id: string;
  steps: TourStep[];
  /** Só começa quando a tela já carregou os dados. */
  ready?: boolean;
  /** Abre mesmo se já foi visto (usado logo depois das boas-vindas). */
  force?: boolean;
  onFinish?: () => void;
};

/**
 * Guia de dicas com holofote: escurece a tela, destaca um elemento e explica
 * para que ele serve. Aparece uma vez por tela; "Pular" ou Esc encerram e
 * também contam como visto. Passos cujo elemento não está na tela são pulados.
 */
export function PageTour({ id, steps, ready = true, force = false, onFinish }: PageTourProps) {
  const [active, setActive] = useState<TourStep[] | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardHeight, setCardHeight] = useState(ESTIMATED_CARD_HEIGHT);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();

  // Decide se a guia abre nesta visita.
  useEffect(() => {
    if (!ready) return;
    if (!force && isTourDone(browserStorage(), id)) return;
    const timer = window.setTimeout(() => {
      const available = steps.filter((step) => findTourTarget(step.target));
      if (available.length === 0) return;
      setIndex(0);
      setActive(available);
    }, START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ready, force, id, steps]);

  const finish = useCallback(() => {
    markTourDone(browserStorage(), id);
    setActive(null);
    setRect(null);
    onFinish?.();
  }, [id, onFinish]);

  const next = useCallback(() => {
    if (!active) return;
    if (index >= active.length - 1) finish();
    else setIndex(index + 1);
  }, [active, index, finish]);

  const back = useCallback(() => {
    setIndex((current) => Math.max(0, current - 1));
  }, []);

  // Leva o elemento da dica para o centro da tela e acompanha rolagem e redimensionamento.
  useEffect(() => {
    if (!active) return;
    const step = active[index];
    const element = step ? findTourTarget(step.target) : null;
    if (!element) {
      // O elemento sumiu (ex.: lista recarregou): segue para a próxima dica.
      const timer = window.setTimeout(next, 0);
      return () => window.clearTimeout(timer);
    }

    // Rolagem instantânea: a suave não funciona aqui (html e body com overflow-x: hidden
    // no globals.css) e deixava o elemento fora da tela. O holofote já desliza sozinho.
    element.scrollIntoView({ block: "center", behavior: "auto" });

    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = element.getBoundingClientRect();
        setRect({ top: box.top, left: box.left, width: box.width, height: box.height });
        setViewport({ width: window.innerWidth, height: window.innerHeight });
      });
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { capture: true, passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, { capture: true });
      observer?.disconnect();
    };
  }, [active, index, next]);

  // Teclado: Esc pula, setas avançam e voltam.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish();
      } else if (event.key === "ArrowRight") {
        next();
      } else if (event.key === "ArrowLeft") {
        back();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, finish, next, back]);

  // Altura real do cartão, para decidir se ele cabe abaixo ou acima do destaque.
  useLayoutEffect(() => {
    if (!active || !cardRef.current) return;
    const height = cardRef.current.offsetHeight;
    if (height > 0 && Math.abs(height - cardHeight) > 1) setCardHeight(height);
  }, [active, index, rect, cardHeight]);

  useFocusTrap(Boolean(active), cardRef);
  // O foco vai para o cartão a cada dica (não para o "Pular"), e o leitor de tela lê a dica nova.
  useEffect(() => {
    if (active) cardRef.current?.focus();
  }, [active, index]);

  if (!active || typeof document === "undefined") return null;
  const step = active[index];
  if (!step) return null;

  const vw = viewport.width || window.innerWidth;
  const vh = viewport.height || window.innerHeight;
  const cardWidth = Math.min(380, vw - GAP * 2);

  let cardTop = vh - cardHeight - GAP;
  let cardLeft = (vw - cardWidth) / 2;
  if (rect) {
    const spaceBelow = vh - (rect.top + rect.height);
    const spaceAbove = rect.top;
    const fitsBelow = spaceBelow >= cardHeight + GAP * 2;
    const fitsAbove = spaceAbove >= cardHeight + GAP * 2;
    if (fitsBelow || (!fitsAbove && spaceBelow >= spaceAbove)) {
      cardTop = Math.min(rect.top + rect.height + GAP, vh - cardHeight - GAP);
    } else {
      cardTop = Math.max(GAP, rect.top - GAP - cardHeight);
    }
    const centered = rect.left + rect.width / 2 - cardWidth / 2;
    cardLeft = Math.min(Math.max(centered, GAP), vw - cardWidth - GAP);
  }
  cardTop = Math.max(GAP, cardTop);

  const isLast = index === active.length - 1;

  return createPortal(
    <div className="fixed inset-0 z-[60]" data-tour-overlay="true">
      {/* Bloqueia toques na tela (inclusive no elemento destacado) enquanto a dica está aberta. */}
      <div className="absolute inset-0" aria-hidden="true" />
      {/* Quatro faixas escuras em volta do recorte: funciona em qualquer navegador (máscara SVG e sombra gigante falham em alguns). */}
      {(rect ? spotlightBands(rect, vw, vh) : [{ top: 0, left: 0, width: vw, height: vh }]).map((band, i) => (
        <div key={i} aria-hidden="true" className="absolute" style={{ ...band, backgroundColor: "rgba(0, 0, 0, 0.6)" }} />
      ))}

      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-2xl ring-2 ring-primary transition-[top,left,width,height] duration-200 ease-out"
          style={{
            top: rect.top - SPOT_PADDING,
            left: rect.left - SPOT_PADDING,
            width: rect.width + SPOT_PADDING * 2,
            height: rect.height + SPOT_PADDING * 2,
          }}
        />
      )}

      <div
        ref={cardRef}
        key={index}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        className="motion-tour-in absolute rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl outline-none"
        style={{ top: cardTop, left: cardLeft, width: cardWidth }}
      >
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
            <Lightbulb className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0" aria-live="polite">
            <h2 id={titleId} className="text-base font-bold leading-snug tracking-tight text-foreground">
              {step.title}
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
              Dica {index + 1} de {active.length}
            </p>
          </div>
        </div>
        <p id={bodyId} className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {step.body}
        </p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" className="min-h-[44px] px-3 text-muted-foreground" onClick={finish}>
            Pular
          </Button>
          <div className="flex items-center gap-2">
            {index > 0 && (
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={back}>
                Voltar
              </Button>
            )}
            <Button type="button" className="min-h-[44px] px-5" onClick={next}>
              {isLast ? "Entendi" : "Próximo"}
            </Button>
          </div>
        </div>

        <div className="mt-3 flex justify-center gap-1.5" aria-hidden="true">
          {active.map((item, dot) => (
            <span
              key={item.target}
              className={cn(
                "h-1.5 rounded-full transition-all duration-200",
                dot === index ? "w-5 bg-primary" : "w-1.5 bg-muted-foreground/30"
              )}
            />
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}
