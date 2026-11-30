"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/primitives";
import { NICKNAME_MAX } from "@/lib/profile/nickname";
import { useNickname, useSaveNickname } from "@/lib/profile/use-nickname";

/** Editar o nome da saudação (Perfil). Fica na conta, vale em todos os aparelhos. */
export function NicknameForm() {
  const current = useNickname();
  const save = useSaveNickname();
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");
  const value = draft ?? current ?? "";

  return (
    <form
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        setStatus("saving");
        void save(value).then((error) => {
          setStatus(error ? "error" : "saved");
          setMessage(error ?? "Nome salvo.");
          if (!error) setDraft(null);
        });
      }}
    >
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        Como podemos te chamar?
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          maxLength={NICKNAME_MAX}
          autoComplete="given-name"
          placeholder="Seu nome"
          className="h-11 min-h-[44px] flex-1 text-base md:text-sm"
          onChange={(event) => {
            setDraft(event.target.value);
            setStatus("idle");
          }}
        />
        <Button type="submit" className="min-h-[44px]" disabled={status === "saving" || draft === null}>
          Salvar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Aparece na saudação do topo. Deixe vazio para não mostrar.</p>
      {status !== "idle" && status !== "saving" && (
        <p role={status === "error" ? "alert" : "status"} className={status === "error" ? "text-xs text-destructive" : "text-xs text-emerald-700 dark:text-emerald-400"}>
          {message}
        </p>
      )}
    </form>
  );
}
