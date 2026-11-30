"use client";

import { useId } from "react";
import { Select } from "@/components/ui/primitives";
import { isUf, UFS } from "@/lib/preferences/holiday-prefs";
import { saveHolidayPrefs } from "@/lib/preferences/holiday-prefs-storage";
import { useHolidayPrefs } from "@/lib/preferences/use-preferences";

/**
 * Escolha dos feriados que aparecem na agenda: estado (feriados estaduais) e
 * pontos facultativos. Salva na hora, neste aparelho.
 */
export function HolidayPrefsFields() {
  const prefs = useHolidayPrefs();
  const ufId = useId();
  const optionalId = useId();

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5 text-sm font-medium text-foreground">
        <label htmlFor={ufId}>Seu estado</label>
        <Select
          id={ufId}
          className="h-11 min-h-[44px] w-full rounded-lg border border-input bg-background px-3.5 text-base font-normal md:text-sm"
          value={prefs.uf ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            saveHolidayPrefs({ ...prefs, uf: isUf(value) ? value : null });
          }}
        >
          <option value="">Só feriados nacionais</option>
          {UFS.map(([uf, name]) => (
            <option key={uf} value={uf}>
              {name}
            </option>
          ))}
        </Select>
        <p className="text-xs font-normal text-muted-foreground">
          Os feriados nacionais aparecem sempre. Com o estado, a agenda mostra também os feriados estaduais.
        </p>
      </div>

      <label htmlFor={optionalId} className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/30 px-3.5 py-2.5">
        <span className="text-sm">
          <span className="block font-medium text-foreground">Pontos facultativos</span>
          <span className="block text-xs text-muted-foreground">Carnaval e Corpus Christi</span>
        </span>
        <input
          id={optionalId}
          type="checkbox"
          className="size-5 shrink-0 accent-[var(--primary)]"
          checked={prefs.facultativos}
          onChange={(event) => saveHolidayPrefs({ ...prefs, facultativos: event.target.checked })}
        />
      </label>
    </div>
  );
}
