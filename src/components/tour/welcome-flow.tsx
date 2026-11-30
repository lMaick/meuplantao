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

/** Passos: 0 boas-vindas, 1 nome e foto, 2 feriados, 3 tema, 4 como funciona, 5 tudo pronto. */
const TOTAL = 6;
const STEP_PERSONAL = 1;
const STEP_HOLIDAYS = 2;
const STEP_THEME = 3;
const STEP_HOW = 4;
const STEP_DONE = 5;

/**
 * Boas-vindas para quem acabou de criar a conta, com personalização opcional
 * (nome, foto, feriados e tema), tudo dá para mudar depois em Perfil e
 * Configurações.
 * `onDone(true)` = a pessoa quer ver as dicas da tela; `onDone(false)` = pulou.
 */
export function WelcomeFlow({ onDone }: { onDone: (showTips: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [nickname, setNickname] = useState("");
  const saveNickname = useSaveNickname();
  const nicknameId = useId();

  function next() {
    // O nome vai para a conta em segundo plano; se falhar, dá para pôr depois em Perfil.
    if (step === STEP_PERSONAL && normalizeNickname(nickname)) void saveNickname(nickname);
    setStep(step + 1);
  }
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
            {Array.from({ length: TOTAL }, (_, dot) => (
              <span
                key={dot}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-200",
                  dot === step ? "w-6 bg-primary" : "w-1.5 bg-muted-foreground/30"
                )}
              />
            ))}
          </div>
          <span className="sr-only">
            Passo {step + 1} de {TOTAL}
          </span>
          {step < TOTAL - 1 && (
            <Button type="button" variant="ghost" className="min-h-[44px] px-3 text-muted-foreground" onClick={() => onDone(false)}>
              Pular
            </Button>
          )}
        </div>

        <div key={step} className="motion-tour-in mt-4" aria-live="polite">
          {step === 0 && (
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

          {step === STEP_PERSONAL && (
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
                    next();
                  }
                }}
              />
              <p className="mt-5 text-sm font-semibold text-foreground">Sua foto (opcional)</p>
              <div className="mt-2">
                <ProfilePhotoPicker />
              </div>
            </div>
          )}

          {step === STEP_HOLIDAYS && (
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

          {step === STEP_THEME && (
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

          {step === STEP_HOW && (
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

          {step === STEP_DONE && (
            <div className="text-center">
              <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary ring-1 ring-primary/20">
                <CircleCheckBig className="size-8" aria-hidden="true" />
              </span>
              <h2 id={titleId} className="mt-4 text-xl font-extrabold tracking-tight text-foreground">
                Tudo pronto
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Quer ver onde fica cada coisa? Leva menos de um minuto, e dá para rever depois em Configurações.
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 grid gap-2">
          {step < TOTAL - 1 ? (
            <div className="flex gap-2">
              {step > 0 && (
                <Button type="button" variant="outline" className="min-h-[48px] flex-1" onClick={() => setStep(step - 1)}>
                  Voltar
                </Button>
              )}
              <Button type="button" className="min-h-[48px] flex-[2]" onClick={next}>
                Continuar
              </Button>
            </div>
          ) : (
            <>
              <Button type="button" className="min-h-[48px]" onClick={() => onDone(true)}>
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
