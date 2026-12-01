"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Download, Printer, Share2, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/empty-state";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { useBackGuard } from "@/lib/shifts/use-back-guard";
import { useNickname } from "@/lib/profile/use-nickname";
import {
  buildMonthlyScheduleData,
  formatScheduleShareText,
  scheduleFileName,
  type MonthlyScheduleData,
  type SchedulePlaceInput,
  type ScheduleShiftInput,
  type ScheduleTemplateInput,
} from "@/lib/exports/escala-mensal";
import { renderSchedulePngBlob } from "@/lib/exports/escala-canvas";

/** Classe no <html>: enquanto a janela está aberta, imprimir mostra só a folha da escala. */
const PRINT_CLASS = "imprimindo-escala";

function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // O Android lê o arquivo depois do clique: liberar na hora cancela o download.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ShareScheduleModal({
  year,
  monthIndex,
  shifts,
  places,
  templates,
  onClose,
}: {
  year: number;
  monthIndex: number;
  shifts: readonly ScheduleShiftInput[];
  places: readonly SchedulePlaceInput[];
  templates: readonly ScheduleTemplateInput[];
  onClose: () => void;
}) {
  const nickname = useNickname();
  const data = useMemo(
    () => buildMonthlyScheduleData({ year, monthIndex, shifts, places, templates, displayName: nickname }),
    [year, monthIndex, shifts, places, templates, nickname],
  );
  const empty = data.entries.length === 0;
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreTitleRef = useRef<(() => void) | null>(null);
  useFocusTrap(true, dialogRef);

  // O "voltar" do Android fecha a janela. Liga depois de montar para o modo
  // estrito do React (que monta duas vezes) não consumir a entrada do histórico.
  const [guardBack, setGuardBack] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setGuardBack(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useBackGuard(guardBack, onClose);

  useEffect(() => {
    const root = document.documentElement;
    const previousOverflow = document.body.style.overflow;
    root.classList.add(PRINT_CLASS);
    document.body.style.overflow = "hidden";
    return () => {
      restoreTitleRef.current?.();
      root.classList.remove(PRINT_CLASS);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  async function createImage(): Promise<File> {
    const blob = await renderSchedulePngBlob(data);
    return new File([blob], scheduleFileName(year, monthIndex, "png"), { type: "image/png" });
  }

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setFeedback("");
    try {
      await operation();
    } catch {
      setFeedback("Não foi possível gerar a imagem. Tente de novo ou use Salvar em PDF.");
    } finally {
      setBusy(false);
    }
  }

  function shareImage() {
    return run(async () => {
      const file = await createImage();
      if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `Escala de Plantões — ${data.monthLabel}`,
            text: formatScheduleShareText(data),
          });
          return;
        } catch (error) {
          // A pessoa fechou o menu de compartilhar: não é erro.
          if ((error as { name?: string } | null)?.name === "AbortError") return;
        }
      }
      downloadFile(file);
      setFeedback("Não deu para abrir o compartilhamento aqui. A imagem foi baixada: envie pela galeria ou pelos downloads.");
    });
  }

  function downloadImage() {
    return run(async () => {
      downloadFile(await createImage());
      setFeedback("Imagem baixada. Veja nos downloads do aparelho.");
    });
  }

  function printSchedule() {
    setFeedback("");
    restoreTitleRef.current?.();
    // O título da página vira o nome sugerido do PDF.
    const previousTitle = document.title;
    const restore = () => {
      window.removeEventListener("afterprint", restore);
      document.title = previousTitle;
      restoreTitleRef.current = null;
    };
    restoreTitleRef.current = restore;
    document.title = scheduleFileName(year, monthIndex, "pdf").replace(/\.pdf$/, "");
    window.addEventListener("afterprint", restore);
    try {
      window.print();
    } catch {
      restore();
      setFeedback("Este aparelho não abriu a impressão. Use Baixar PNG.");
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs motion-overlay-in sm:items-center"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-schedule-title"
          aria-describedby="share-schedule-privacy"
          aria-busy={busy}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              onClose();
            }
          }}
          className="motion-success max-h-folha flex w-full max-w-md flex-col overflow-y-auto rounded-t-2xl border border-border bg-card p-5 text-card-foreground shadow-xl sm:rounded-2xl sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="share-schedule-title" className="text-lg font-bold tracking-tight text-foreground">
                Compartilhar escala
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {data.monthLabel} · {data.summaryLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="inline-flex size-11 min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-5" />
            </button>
          </div>

          <p
            id="share-schedule-privacy"
            className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-muted px-3 py-2.5 text-xs font-semibold leading-relaxed text-foreground"
          >
            <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
            Nenhum valor financeiro aparece na escala compartilhada.
          </p>

          {empty ? (
            <EmptyState
              icon={CalendarDays}
              title="Nenhum plantão neste mês"
              description="Plantões cancelados não entram na escala. Escolha outro mês na Agenda."
              compact
              className="mt-4"
            />
          ) : (
            <ul
              aria-label="Prévia da escala"
              tabIndex={0}
              className="mt-4 max-h-64 shrink-0 divide-y divide-border overflow-y-auto overscroll-contain rounded-xl border border-border"
            >
              {data.entries.map((entry) => (
                <li key={entry.id} className="grid gap-1 px-3 py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground">{entry.dateLabel}</span>
                    <Badge tone={entry.status === "realizado" ? "success" : "warning"}>{entry.statusLabel}</Badge>
                  </div>
                  <span className="text-foreground">{entry.timeLabel}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    {entry.shiftName && (
                      <>
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: entry.shiftColor ?? undefined }}
                        />
                        <span className="max-w-[45%] truncate font-semibold text-foreground">{entry.shiftName}</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="truncate">{entry.placeName}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}

          <p role="status" className="mt-3 text-xs leading-relaxed text-muted-foreground empty:mt-0">
            {feedback}
          </p>

          <div className="mt-4 grid gap-2.5">
            <Button className="min-h-[44px] w-full" disabled={empty || busy} onClick={() => void shareImage()}>
              <Share2 className="size-4" /> {busy ? "Gerando imagem…" : "Compartilhar imagem"}
            </Button>
            <Button
              variant="outline"
              className="min-h-[44px] w-full"
              disabled={empty || busy}
              onClick={() => void downloadImage()}
            >
              <Download className="size-4" /> Baixar PNG
            </Button>
            <Button variant="outline" className="min-h-[44px] w-full" disabled={empty || busy} onClick={printSchedule}>
              <Printer className="size-4" /> Salvar em PDF / Imprimir
            </Button>
          </div>
        </div>
      </div>

      {createPortal(<PrintSheet data={data} />, document.body)}
    </>
  );
}

/** Folha que só existe na impressão (ver `.folha-escala-impressao` em globals.css). */
function PrintSheet({ data }: { data: MonthlyScheduleData }) {
  return (
    <div className="folha-escala-impressao">
      <h1>Escala de Plantões</h1>
      <p className="folha-escala-mes">{data.monthLabel}</p>
      {data.displayName && <p className="folha-escala-nome">{data.displayName}</p>}
      <p>{data.summaryLabel}</p>
      {data.entries.length === 0 ? (
        <p>Nenhum plantão neste mês.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Horário</th>
              <th>Local</th>
              <th>Turno</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {data.entries.map((entry) => (
              <tr key={entry.id}>
                <td>{entry.dateLabel}</td>
                <td>{entry.timeLabel}</td>
                <td>{entry.placeName}</td>
                <td>{entry.shiftName ?? "—"}</td>
                <td>{entry.statusLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="folha-escala-rodape">Gerado no MeuPlantão · meuplantao.pro</p>
    </div>
  );
}
