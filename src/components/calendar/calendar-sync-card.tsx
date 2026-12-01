"use client";

import { useEffect, useState } from "react";
import { CalendarSync, Check, Copy, Download, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getMyCalendarFeedToken,
  revokeMyCalendarFeedToken,
  rotateMyCalendarFeedToken,
} from "@/lib/calendar/sync";
import {
  buildIcsCalendar,
  calendarFeedUrl,
  calendarIcsFileName,
} from "@/lib/exports/calendario-ics";
import { listShifts } from "@/lib/shifts";
import { listPlaces } from "@/lib/places";
import { listShiftTemplates } from "@/lib/shifts/templates";

type SyncState =
  | { status: "loading" }
  | { status: "ready"; token: string | null }
  | { status: "error" };

function downloadIcsFile(icsContent: string, filename: string) {
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function CalendarSyncCard() {
  const [state, setState] = useState<SyncState>({ status: "loading" });
  const [busy, setBusy] = useState<"" | "rotate" | "revoke" | "download">("");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getMyCalendarFeedToken()
      .then((token) => active && setState({ status: "ready", token }))
      .catch(() => active && setState({ status: "error" }));
    return () => {
      active = false;
    };
  }, []);

  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://meuplantao.pro";
  const feedUrl = state.status === "ready" && state.token ? calendarFeedUrl(origin, state.token) : null;

  async function handleGenerateOrRotate(isRotate: boolean) {
    if (busy) return;
    if (
      isRotate &&
      !confirm("Gerar um novo link faz o link anterior parar de atualizar no Google Agenda. Deseja continuar?")
    ) {
      return;
    }
    setBusy("rotate");
    setErrorMessage(null);
    setFeedback(null);
    try {
      const nextToken = await rotateMyCalendarFeedToken();
      setState({ status: "ready", token: nextToken });
      setCopied(false);
      setFeedback(
        isRotate
          ? "Novo link gerado. O link anterior foi desativado."
          : "Link da agenda ativado. Copie e cole no Google Agenda ou no Apple Calendário.",
      );
    } catch {
      setErrorMessage("Não foi possível gerar o link agora. Tente novamente.");
    } finally {
      setBusy("");
    }
  }

  async function handleRevoke() {
    if (busy) return;
    if (!confirm("Desativar o link? Seu calendário externo vai parar de receber atualizações.")) return;
    setBusy("revoke");
    setErrorMessage(null);
    setFeedback(null);
    try {
      await revokeMyCalendarFeedToken();
      setState({ status: "ready", token: null });
      setCopied(false);
      setFeedback("Link desativado com sucesso.");
    } catch {
      setErrorMessage("Não foi possível desativar o link agora. Tente novamente.");
    } finally {
      setBusy("");
    }
  }

  async function handleCopy() {
    if (!feedUrl) return;
    setErrorMessage(null);
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopied(true);
      setFeedback("Link copiado para a área de transferência.");
      window.setTimeout(() => setCopied(false), 3000);
    } catch {
      setErrorMessage("Não foi possível copiar automaticamente. Selecione e copie o link manualmente.");
    }
  }

  async function handleDownloadIcs() {
    if (busy) return;
    setBusy("download");
    setErrorMessage(null);
    setFeedback(null);
    try {
      const [shifts, places, templates] = await Promise.all([
        listShifts(),
        listPlaces(),
        listShiftTemplates(),
      ]);
      const activeShifts = shifts.filter((s) => s.status !== "cancelado");
      if (activeShifts.length === 0) {
        setFeedback("Você ainda não tem plantões ativos para exportar.");
        return;
      }
      const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());
      const ics = buildIcsCalendar({ shifts: activeShifts, places, templates });
      downloadIcsFile(ics, calendarIcsFileName(todayIso));
      setFeedback("Arquivo .ics baixado. Abra o arquivo para importar no seu calendário.");
    } catch {
      setErrorMessage("Não foi possível gerar o arquivo .ics agora. Tente novamente.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-xl border border-border bg-muted px-3 py-2.5 text-xs font-medium leading-relaxed text-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <span>
          Apenas datas, horários e locais são sincronizados — nenhum valor financeiro (R$) é enviado ao calendário.
        </span>
      </p>

      {state.status === "loading" ? (
        <div className="space-y-3" aria-label="Carregando sincronização de agenda">
          <Skeleton className="h-11 w-full rounded-xl" />
          <Skeleton className="h-11 w-48 rounded-xl" />
        </div>
      ) : state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar o status do link da agenda agora.
        </p>
      ) : feedUrl ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="calendar-feed-url" className="block text-xs font-semibold text-foreground">
              Seu link pessoal (.ics)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="calendar-feed-url"
                type="text"
                readOnly
                value={feedUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="min-h-[44px] w-full min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 py-2 font-mono text-xs text-foreground"
              />
              <Button
                type="button"
                onClick={() => void handleCopy()}
                className="min-h-[44px] shrink-0 rounded-xl"
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "Copiado" : "Copiar link"}
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Guarde como um link pessoal: quem tiver esse endereço consegue ver seus horários de plantão. Você pode gerar outro ou desativar a qualquer momento.
            </p>
          </div>

          <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground space-y-1.5">
            <p className="font-semibold text-foreground">Como adicionar no Google Agenda:</p>
            <ol className="list-decimal space-y-1 pl-4">
              <li>Abra o Google Agenda pelo navegador (computador ou modo computador no celular).</li>
              <li>Em <strong>Outros calendários</strong>, toque no botão <strong>+</strong> e escolha <strong>Do URL</strong>.</li>
              <li>Cole o link acima e confirme. Novos plantões e mudanças atualizam sozinhos.</li>
            </ol>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy !== ""}
              onClick={() => void handleGenerateOrRotate(true)}
              className="min-h-[44px] rounded-xl"
            >
              <RefreshCw className="size-4" />
              {busy === "rotate" ? "Gerando…" : "Gerar novo link"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy !== ""}
              onClick={() => void handleRevoke()}
              className="min-h-[44px] rounded-xl text-destructive hover:text-destructive"
            >
              <Trash2 className="size-4" />
              {busy === "revoke" ? "Desativando…" : "Desativar link"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Ative um link pessoal para acompanhar seus plantões automaticamente no Google Agenda, Apple Calendário ou Outlook.
          </p>
          <Button
            type="button"
            disabled={busy !== ""}
            onClick={() => void handleGenerateOrRotate(false)}
            className="min-h-[44px] rounded-xl"
          >
            <CalendarSync className="size-4" />
            {busy === "rotate" ? "Ativando…" : "Ativar link para Google Agenda"}
          </Button>
        </div>
      )}

      <div className="border-t border-border/80 pt-4">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Importação rápida (arquivo .ics)</p>
            <p className="text-xs text-muted-foreground">
              Prefere não manter link ativo? Baixe um arquivo com seus plantões atuais para importar de uma vez.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== ""}
            onClick={() => void handleDownloadIcs()}
            className="min-h-[44px] shrink-0 rounded-xl"
          >
            <Download className="size-4" />
            {busy === "download" ? "Baixando…" : "Baixar arquivo .ics"}
          </Button>
        </div>
      </div>

      {feedback && (
        <p role="status" aria-live="polite" className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
