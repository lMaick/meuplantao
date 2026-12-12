"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { CalendarPlus, CircleCheckBig, WalletCards, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/primitives";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { HolidayPrefsFields } from "@/components/preferences/holiday-prefs-fields";
import { ProfilePhotoPicker } from "@/components/preferences/profile-photo";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { NICKNAME_MAX, normalizeNickname } from "@/lib/profile/nickname";
import { useSaveNickname } from "@/lib/profile/use-nickname";

const HOW_IT_WORKS: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: CalendarPlus,
    title: "Lance o plantão",
    body: "Local, data, horário e valor. Dá para repetir em vários dias de uma vez.",
  },
  {
    icon: CircleCheckBig,
    title: "Confirme depois de trabalhar",
    body: "O plantão realizado vira valor a receber, com a data em que você espera o pagamento.",
  },
  {
    icon: WalletCards,
    title: "Registre cada pagamento",
    body: "O app calcula quanto falta e avisa quando um pagamento atrasa.",
  },
];

/** Etapas: início direto (cadastrar ou ver como funciona) e personalização opcional depois. */
type WelcomeStep = "intro" | "how" | "personal" | "holidays" | "theme" | "done";

const PERSONAL_STEPS: readonly WelcomeStep[] = ["personal", "holidays", "theme", "done"];

/**
 * Boas-vindas para quem acabou de criar a conta: leva direto para o primeiro
 * plantão ou para "Como funciona", mantendo dicas e personalização opcionais
 * (nome, foto, feriados e tema também ficam disponíveis em Perfil e Configurações).
 * `onDone(true)` = a pessoa quer ver as dicas da tela; `onDone(false)` = pulou.
 */
export function WelcomeFlow({
  onDone,
  onCreateFirstShift,
}: {
  onDone: (showTips: boolean) => void;
  onCreateFirstShift?: () => void;
}) {
  const [step, setStep] = useState<WelcomeStep>("intro");
  const [nickname, setNickname] = useState("");
  const saveNickname = useSaveNickname();
  const nicknameId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useFocusTrap(true, panelRef);
  // O foco começa no painel (não no "Pular"), para o leitor de tela anunciar o título.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDone(false);
      }
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onDone]);

  function startFirstShift() {
    if (onCreateFirstShift) {
      onCreateFirstShift();
      return;
    }
    onDone(false);
  }

  function nextPersonal() {
    // O nome vai para a conta em segundo plano; se falhar, dá para pôr depois em Perfil.
    if (step === "personal" && normalizeNickname(nickname)) void saveNickname(nickname);
    const currentIdx = PERSONAL_STEPS.indexOf(step);
    if (currentIdx >= 0 && currentIdx < PERSONAL_STEPS.length - 1) {
      setStep(PERSONAL_STEPS[currentIdx + 1]);
    }
  }

  function backPersonal() {
    const currentIdx = PERSONAL_STEPS.indexOf(step);
    if (currentIdx <= 0) setStep("intro");
    else setStep(PERSONAL_STEPS[currentIdx - 1]);
  }

  const isPersonalization = PERSONAL_STEPS.includes(step);
  const dotSteps: readonly WelcomeStep[] = isPersonalization ? PERSONAL_STEPS : ["intro", "how"];
  const dotIndex = dotSteps.indexOf(step);

  return createPortal(
    <div className="motion-overlay-in fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="motion-success max-h-folha-92 w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-card p-6 text-card-foreground shadow-2xl outline-none sm:rounded-3xl pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center justify-between">
          <div className="flex gap-1.5" aria-hidden="true">
            {dotSteps.map((dotStep, idx) => (
              <span
                key={dotStep}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-200",
                  idx === dotIndex ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30"
                )}
              />
            ))}
          </div>
          <span className="sr-only">
            Passo {dotIndex + 1} de {dotSteps.length}
          </span>
          {step !== "done" && (
            <Button type="button" variant="ghost" className="min-h-[44px] px-3 text-muted-foreground" onClick={() => onDone(false)}>
              Pular
            </Button>
          )}
        </div>

        <div key={step} className="motion-tour-in mt-4" aria-live="polite">
          {step === "intro" && (
            <div className="text-center">
              <span className="mx-auto grid size-20 place-items-center overflow-hidden rounded-3xl bg-white shadow-lg shadow-emerald-500/20 ring-1 ring-border/60">
                <Image src="/brand/meuplantao-simbolo-oficial.png" alt="" width={64} height={64} className="size-16 object-contain" />
              </span>
              <h2 id={titleId} className="mt-5 text-2xl font-extrabold tracking-tight text-foreground">
                Bem-vindo ao MeuPlantão
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Aqui você organiza seus plantões, vê quanto tem a receber e descobre quem está atrasado no pagamento.
              </p>
            </div>
          )}

          {step === "how" && (
            <div>
              <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-foreground">
                Como funciona
              </h2>
              <ol className="mt-4 grid gap-3">
                {HOW_IT_WORKS.map(({ icon: Icon, title, body }, item) => (
                  <li key={title} className="flex gap-3 rounded-2xl border border-border/80 bg-muted/30 p-3.5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">
                        {item + 1}. {title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {step === "personal" && (
            <div>
              <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-foreground">
                Como podemos te chamar?
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Seu nome aparece na saudação do topo. Se preferir, pode pular.
              </p>
              <label htmlFor={nicknameId} className="sr-only">
                Seu nome
              </label>
              <Input
                id={nicknameId}
                value={nickname}
                maxLength={NICKNAME_MAX}
                autoComplete="given-name"
                placeholder="Seu nome"
                className="mt-4 h-12 min-h-[44px] w-full text-base"
                onChange={(event) => setNickname(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    nextPersonal();
                  }
                }}
              />
              <p className="mt-5 text-sm font-semibold text-foreground">Sua foto (opcional)</p>
              <div className="mt-2">
                <ProfilePhotoPicker />
              </div>
            </div>
          )}

          {step === "holidays" && (
            <div>
              <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-foreground">
                Feriados na sua agenda
              </h2>
              <p className="mt-1.5 mb-4 text-sm leading-relaxed text-muted-foreground">
                Plantão em feriado costuma valer mais. Escolha quais feriados marcar no calendário.
              </p>
              <HolidayPrefsFields />
            </div>
          )}

          {step === "theme" && (
            <div>
              <h2 id={titleId} className="text-xl font-extrabold tracking-tight text-foreground">
                Escolha o tema
              </h2>
              <p className="mt-1.5 mb-4 text-sm leading-relaxed text-muted-foreground">
                Toque para experimentar: a tela muda na hora. Dá para trocar quando quiser em Configurações.
              </p>
              <ThemeToggle />
            </div>
          )}

          {step === "done" && (
            <div className="text-center">
              <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20">
                <CircleCheckBig className="size-8" aria-hidden="true" />
              </span>
              <h2 id={titleId} className="mt-4 text-xl font-extrabold tracking-tight text-foreground">
                Tudo pronto
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Você já pode cadastrar seu primeiro plantão ou ver onde fica cada coisa em menos de um minuto.
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 grid gap-2">
          {step === "intro" && (
            <>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" className="min-h-[48px] flex-1" onClick={startFirstShift}>
                  <CalendarPlus className="mr-2 size-4" aria-hidden="true" />
                  Cadastrar primeiro plantão
                </Button>
                <Button type="button" variant="outline" className="min-h-[48px] flex-1" onClick={() => setStep("how")}>
                  Ver como funciona
                </Button>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-[44px] px-3 text-xs font-medium text-muted-foreground"
                  onClick={() => setStep("personal")}
                >
                  Personalizar nome, feriados e tema
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-[44px] px-3 text-xs font-medium text-muted-foreground"
                  onClick={() => onDone(true)}
                >
                  Ver as dicas da tela
                </Button>
              </div>
            </>
          )}

          {step === "how" && (
            <>
              <Button type="button" className="min-h-[48px]" onClick={startFirstShift}>
                <CalendarPlus className="mr-2 size-4" aria-hidden="true" />
                Cadastrar primeiro plantão
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="min-h-[44px] flex-1" onClick={() => setStep("intro")}>
                  Voltar
                </Button>
                <Button type="button" variant="outline" className="min-h-[44px] flex-1" onClick={() => onDone(true)}>
                  Ver as dicas
                </Button>
              </div>
              <Button
                type="button"
                variant="ghost"
                className="min-h-[44px] text-xs font-medium text-muted-foreground"
                onClick={() => setStep("personal")}
              >
                Personalizar nome, feriados e tema (opcional)
              </Button>
            </>
          )}

          {isPersonalization && step !== "done" && (
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="min-h-[48px] flex-1" onClick={backPersonal}>
                Voltar
              </Button>
              <Button type="button" className="min-h-[48px] flex-[2]" onClick={nextPersonal}>
                Continuar
              </Button>
            </div>
          )}

          {step === "done" && (
            <>
              <Button type="button" className="min-h-[48px]" onClick={startFirstShift}>
                <CalendarPlus className="mr-2 size-4" aria-hidden="true" />
                Cadastrar primeiro plantão
              </Button>
              <Button type="button" variant="outline" className="min-h-[44px]" onClick={() => onDone(true)}>
                Ver as dicas
              </Button>
              <Button type="button" variant="ghost" className="min-h-[44px] text-muted-foreground" onClick={() => onDone(false)}>
                Prefiro explorar sozinho
              </Button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
