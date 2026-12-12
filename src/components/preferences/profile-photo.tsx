"use client";

import { useRef, useState } from "react";
import { Camera, UserRound } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { isAcceptedPhoto, resizePhoto, saveProfilePhoto } from "@/lib/preferences/photo";
import { useProfilePhoto } from "@/lib/preferences/use-preferences";

/** Foto do perfil (ou o ícone de pessoa quando não há foto). */
export function ProfileAvatar({ className, photo }: { className?: string; photo?: string | null }) {
  const stored = useProfilePhoto();
  const src = photo === undefined ? stored : photo;
  const [failed, setFailed] = useState<string | null>(null);
  return src && failed !== src ? (
    // eslint-disable-next-line @next/next/no-img-element -- imagem local (data URL) do aparelho, sem otimização do Next
    <img src={src} onError={() => setFailed(src)} alt="" className={cn("rounded-full object-cover", className)} />
  ) : (
    <span className={cn("grid place-items-center rounded-full bg-primary/10 text-primary", className)}>
      <UserRound className="size-1/2" aria-hidden="true" />
    </span>
  );
}

/**
 * Escolher, trocar ou tirar a foto do perfil. A foto fica só neste aparelho
 * (reduzida a 192x192); não vai para o servidor.
 */
export function ProfilePhotoPicker() {
  const photo = useProfilePhoto();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (!isAcceptedPhoto(file)) {
      setError("Escolha uma foto (JPG, PNG ou WEBP) de até 8 MB.");
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await resizePhoto(file);
      if (!saveProfilePhoto(dataUrl)) setError("Não deu para guardar a foto neste aparelho.");
    } catch {
      setError("Não foi possível usar essa foto. Tente outra.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex items-center gap-4">
      <ProfileAvatar className="size-16 shrink-0 ring-2 ring-border" />
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => inputRef.current?.click()}>
            <Camera className="mr-1.5 size-4" aria-hidden="true" />
            {photo ? "Trocar foto" : "Escolher foto"}
          </Button>
          {photo && (
            <Button type="button" variant="ghost" className="min-h-[44px] text-muted-foreground" onClick={() => saveProfilePhoto(null)}>
              Remover foto
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">A foto fica só neste aparelho.</p>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
      </div>
    </div>
  );
}
