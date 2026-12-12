"use client";

import { useMemo, useRef, useState, useEffect, type ComponentProps } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  FileSpreadsheet,
  Moon,
  Pencil,
  Plus,
  Share2,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Badge } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "cn";
import { removeShift, saveShiftWithObligation, type Shift, type ShiftStatus } from "@/lib/shifts";
import { ShiftCreationIntent, keyForShiftSave, newIdempotencyKey } from "@/lib/shifts/idempotency";
import { BulkCreateSession, MAX_BULK_DATES, type BulkFailure } from "@/lib/shifts/bulk-create";
import { applyPendingPlace, isAvailablePlace } from "@/lib/shifts/pending-place";
import { crossesMidnight, findShiftConflicts } from "@/lib/shifts/conflict";
import { formPaymentTerms, type ShiftPayer } from "@/lib/shifts/place-defaults";
import { hasPaymentForObligation } from "@/lib/payments";
import { getShiftObligation, listObligations, type Obligation } from "@/lib/obligations";
import type { Place } from "@/lib/places";
import { InlinePlaceForm } from "@/components/shifts/inline-place-form";
import { InlineContactForm } from "@/components/shifts/inline-contact-form";
import { listContacts, type Contact } from "@/lib/contacts";
import { isShiftFormDirty, type ShiftFormSnapshot } from "@/lib/shifts/form-dirty";
import { describeShiftSpan, formatDayMonth } from "@/lib/shifts/shift-span";
import {
  initialFormValue,
  isBlindSuggestion,
  isValueMasked,
  offeredPlaceDefault,
  valueAfterPlaceChange,
  type FormValue,
} from "@/lib/shifts/value-suggestion";
import { useValuesHidden } from "@/components/privacy/hide-values-toggle";
import { useBackGuard } from "@/lib/shifts/use-back-guard";
import { getHolidayMap, type Holiday, type HolidayKind } from "@/lib/holidays";
import { useHolidayPrefs } from "@/lib/preferences/use-preferences";
import { UFS } from "@/lib/preferences/holiday-prefs";
import { buildRecentPresets, matchesPreset, type ShiftPreset } from "@/lib/shifts/recent-presets";
import { createShiftTemplate, listShiftTemplates, templateColors, type TemplateColor, type ShiftTemplate } from "@/lib/shifts/templates";
import { HANDOFF_KIND_SHORT, isPendingHandoff } from "@/lib/shifts/handoff";
import { listShiftHandoffs, type ShiftHandoff } from "@/lib/shifts/handoffs-dal";
import { getCachedResource } from "@/lib/cache/data-cache";
import { PageTour } from "@/components/tour/page-tour";
import { TOURS } from "@/lib/tour/steps";

// Janela de compartilhar (canvas + folha de impressão) só baixa quando é aberta.
const ShareScheduleModal = dynamic(
  () => import("@/components/shifts/share-schedule-modal").then((module) => module.ShareScheduleModal),
  {
    ssr: false,
    loading: () => (
      <div role="status" className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center">
        <div className="w-full max-w-md animate-pulse space-y-3 rounded-t-2xl border border-border bg-card p-5 sm:rounded-2xl">
          <span className="sr-only">Abrindo a escala…</span>
          <div className="h-6 w-1/2 rounded-lg bg-muted" />
          <div className="h-40 rounded-xl bg-muted" />
          <div className="h-11 rounded-lg bg-muted" />
        </div>
      </div>
    ),
  },
);

// Janela de importação Excel só baixa o leitor de planilhas quando a pessoa abre.
const ImportScheduleModal = dynamic(
  () => import("@/components/shifts/import-schedule-modal").then((module) => module.ImportScheduleModal),
  {
    ssr: false,
    loading: () => (
      <div role="status" className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 sm:items-center">
        <div className="w-full max-w-2xl animate-pulse space-y-3 rounded-t-2xl border border-border bg-card p-5 sm:rounded-2xl">
          <span className="sr-only">Abrindo a importação de escala…</span>
          <div className="h-6 w-1/2 rounded-lg bg-muted" />
          <div className="h-36 rounded-2xl bg-muted" />
          <div className="h-11 rounded-xl bg-muted" />
        </div>
      </div>
    ),
  },
);

const months = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
const week = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const weekShort = ["D", "S", "T", "Q", "Q", "S", "S"];

const labels: Record<ShiftStatus, string> = {
  agendado: "Agendado",
  realizado: "Realizado",
  cancelado: "Cancelado",
};

const colors: Record<ShiftStatus, string> = {
  agendado: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/20",
  realizado: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20",
  cancelado: "bg-muted text-muted-foreground border border-border/50",
};

type ShiftSaveInput = Parameters<typeof saveShiftWithObligation>[1];

/** Valores copiados de um plantão existente para abrir um NOVO plantão. */
type ShiftDraft = Pick<Shift, "place_id" | "hora_inicio" | "hora_fim" | "valor_previsto" | "template_id">;

/** Estado de um lote que salvou só parte das datas. */
type BulkRetry = { input: ShiftSaveInput; failed: BulkFailure[] };

const formatDate = (isoDate: string) => isoDate.split("-").reverse().join("/");

const iso = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const holidayTextColors: Record<HolidayKind, string> = {
  nacional: "text-red-700 dark:text-red-300",
  estadual: "text-violet-700 dark:text-violet-300",
  facultativo: "text-amber-800 dark:text-amber-300",
};

const holidayBadgeColors: Record<HolidayKind, string> = {
  nacional: "border-red-500/25 bg-red-500/15 text-red-700 dark:text-red-300",
  estadual: "border-violet-500/25 bg-violet-500/15 text-violet-700 dark:text-violet-300",
  facultativo: "border-amber-500/25 bg-amber-500/15 text-amber-800 dark:text-amber-300",
};

const holidayKindLabel: Record<HolidayKind, string> = {
  nacional: "Feriado nacional",
  estadual: "Feriado estadual",
  facultativo: "Ponto facultativo",
};

function dayAriaLabel(day: Date, shiftCount: number, holiday?: Holiday): string {
  const shiftPart =
    shiftCount > 0 ? `, ${shiftCount} ${shiftCount === 1 ? "plantão" : "plantões"}` : "";
  const holidayPart = holiday
    ? `, ${holidayKindLabel[holiday.kind].toLowerCase()}: ${holiday.name}`
    : "";
  return `${day.getDate()} de ${months[day.getMonth()]}${shiftPart}${holidayPart}`;
}

function HolidayMarker({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 8 8" aria-hidden="true" className={cn("size-2 shrink-0", className)}>
      <polygon points="0,0 8,0 8,8" fill="currentColor" />
    </svg>
  );
}

export function ShiftCalendar({
  initialShifts,
  places: initialPlaces,
  initialOpen = false,
}: {
  initialShifts: Shift[];
  places: Place[];
  initialOpen?: boolean;
}) {
  const today = new Date();
  const query = useSearchParams();
  // `?dia=AAAA-MM-DD` (faixa "Esta semana" do Início) abre a Agenda naquele dia.
  const diaParam = query.get("dia");
  const initialDay = diaParam && /^\d{4}-\d{2}-\d{2}$/.test(diaParam) && !Number.isNaN(new Date(`${diaParam}T12:00:00`).getTime())
    ? new Date(`${diaParam}T12:00:00`)
    : today;
  const [cursor, setCursor] = useState(new Date(initialDay.getFullYear(), initialDay.getMonth(), 1));
  const [selected, setSelected] = useState(iso(initialDay));
  const [shifts, setShifts] = useState(initialShifts);
  // Locais criados dentro do formulário entram aqui sem recarregar a página.
  const [places, setPlaces] = useState(initialPlaces);
  const syncedPropsRef = useRef(false);
  useEffect(() => {
    if (!syncedPropsRef.current) {
      syncedPropsRef.current = true;
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setShifts(initialShifts);
      setPlaces(initialPlaces);
    });
    return () => {
      active = false;
    };
  }, [initialShifts, initialPlaces]);

  const [initialTemplates] = useState(() => getCachedResource<ShiftTemplate[]>("shift_templates"));
  const [templates, setTemplates] = useState<ShiftTemplate[]>(initialTemplates ?? []);
  const [templateState, setTemplateState] = useState<"loading" | "ready" | "error">(
    initialTemplates !== null ? "ready" : "loading"
  );
  useEffect(() => {
    let active = true;
    void listShiftTemplates().then((items) => {
      if (active) {
        setTemplates(items);
        setTemplateState("ready");
      }
    }).catch(() => {
      if (active && initialTemplates === null) setTemplateState("error");
    });
    return () => { active = false; };
  }, [initialTemplates]);
  const templateById = useMemo(() => new Map(templates.map((item) => [item.id, item])), [templates]);
  const [contacts, setContacts] = useState<Contact[]>(() => getCachedResource<Contact[]>("contacts") ?? []);
  const [obligations, setObligations] = useState<Obligation[]>(() => getCachedResource<Obligation[]>("obligations") ?? []);
  const [handoffs, setHandoffs] = useState<ShiftHandoff[]>(() => getCachedResource<ShiftHandoff[]>("shift_handoffs") ?? []);
  const handoffByShiftId = useMemo(() => new Map(handoffs.map((h) => [h.shift_id, h])), [handoffs]);
  const [filter, setFilter] = useState<ShiftStatus | "todos">("todos");
  const [editing, setEditing] = useState<Shift | null | false>(
    initialOpen || query.get("novo") === "1" ? null : false
  );
  const [intent, setIntent] = useState<ShiftCreationIntent | null>(() =>
    initialOpen || query.get("novo") === "1" ? ShiftCreationIntent.begin() : null
  );

  const [draft, setDraft] = useState<ShiftDraft | null>(null);
  const [sharing, setSharing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [bulkRetry, setBulkRetry] = useState<BulkRetry | null>(null);
  const bulkRef = useRef<BulkCreateSession<Shift> | null>(null);

  function resetBulk() {
    bulkRef.current?.discard();
    bulkRef.current = null;
    setBulkRetry(null);
  }

  function openNew() {
    resetBulk();
    setDraft(null);
    setIntent(ShiftCreationIntent.begin());
    setEditing(null);
  }

  function openDuplicate(source: Shift) {
    resetBulk();
    setDraft({
      template_id: source.template_id,
      place_id: source.place_id,
      hora_inicio: source.hora_inicio,
      hora_fim: source.hora_fim,
      valor_previsto: source.valor_previsto,
    });
    setIntent(ShiftCreationIntent.begin());
    setEditing(null);
  }

  function closeForm() {
    intent?.markCancelled();
    resetBulk();
    setDraft(null);
    setIntent(null);
    setEditing(false);
  }

  // O "+" central abre `?novo=1` mesmo com a Agenda já montada.
  const wantsNew = query.get("novo") === "1";
  const [handledNew, setHandledNew] = useState(wantsNew);
  if (wantsNew !== handledNew) {
    setHandledNew(wantsNew);
    if (wantsNew && editing === false) {
      setDraft(null);
      setIntent(ShiftCreationIntent.begin());
      setEditing(null);
    }
  }

  // Ao fechar o formulário, tira `novo`/`editar` da URL para o próximo toque funcionar.
  const editorOpen = editing !== false;
  const wasEditorOpenRef = useRef(false);
  useEffect(() => {
    if (editorOpen) {
      wasEditorOpenRef.current = true;
      return;
    }
    if (!wasEditorOpenRef.current) return;
    wasEditorOpenRef.current = false;
    const strip = () => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("novo") && !url.searchParams.has("editar")) return;
      url.searchParams.delete("novo");
      url.searchParams.delete("editar");
      window.history.replaceState(null, "", url);
    };
    // A proteção do botão voltar ainda vai executar history.back(): espera terminar.
    if (!window.history.state?.__meuplantaoBackGuard) {
      strip();
      return;
    }
    let timer = 0;
    const onPop = () => {
      timer = window.setTimeout(strip, 0);
    };
    window.addEventListener("popstate", onPop, { once: true });
    return () => {
      window.removeEventListener("popstate", onPop);
      window.clearTimeout(timer);
    };
  }, [editorOpen]);

  useEffect(() => {
    void Promise.all([listContacts(), listObligations(), listShiftHandoffs()]).then(
      ([nextContacts, nextObligations, nextHandoffs]) => {
        setContacts(nextContacts);
        setObligations(nextObligations);
        setHandoffs(nextHandoffs);
        const editId = query.get("editar");
        const editShift = editId ? initialShifts.find((shift) => shift.id === editId) : undefined;
        if (editShift) setEditing(editShift);
      },
    );
  }, [initialShifts, query]);

  const days = useMemo(() => {
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay();
    const count = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    return Array.from({ length: Math.ceil((start + count) / 7) * 7 }, (_, i) =>
      i < start || i >= start + count
        ? null
        : new Date(cursor.getFullYear(), cursor.getMonth(), i - start + 1)
    );
  }, [cursor]);

  const recentPresets = useMemo(
    () => buildRecentPresets(shifts, new Set(places.map((p) => p.id))),
    [shifts, places]
  );

  const visible = shifts.filter((s) => filter === "todos" || s.status === filter);
  const selectedShifts = visible
    .filter((s) => s.data === selected)
    .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));

  const cursorYear = cursor.getFullYear();
  const selectedYear = Number(selected.slice(0, 4));
  // Feriados escolhidos pela pessoa (estado e pontos facultativos), guardados no aparelho.
  const holidayPrefs = useHolidayPrefs();
  const holidayMap = useMemo(() => getHolidayMap(cursorYear, holidayPrefs), [cursorYear, holidayPrefs]);
  const selectedHolidayMap = useMemo(() => {
    if (!Number.isInteger(selectedYear) || selectedYear < 1583) return undefined;
    return selectedYear === cursorYear ? holidayMap : getHolidayMap(selectedYear, holidayPrefs);
  }, [cursorYear, holidayMap, selectedYear, holidayPrefs]);
  const selectedHoliday = selectedHolidayMap?.get(selected);

  function addPlace(place: Place) {
    setPlaces((list) => (list.some((p) => p.id === place.id) ? list : [...list, place].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))));
  }

  function addContact(contact: Contact) {
    setContacts((list) => (list.some((c) => c.id === contact.id) ? list : [...list, contact]));
  }

  const name = (id: string) => places.find((p) => p.id === id)?.nome ?? "Local não encontrado";

  async function runBulk(session: BulkCreateSession<Shift>, input: ShiftSaveInput, dates?: string[]) {
    const result = await session.run(
      ({ data: shiftDate, key }) =>
        saveShiftWithObligation(null, {
          ...input,
          data: shiftDate,
          status: "agendado",
          data_prevista: null,
          responsavel_place_id: null,
          responsavel_contact_id: null,
          idempotency_key: key,
        }),
      dates
    );
    if (result.saved.length > 0) {
      const created = result.saved.map((item) => item.result);
      setShifts((list) => [...created.reverse(), ...list]);
      setSelected(result.saved.find((item) => item.data === input.data)?.data ?? result.saved[0].data);
    }
    if (!result.complete) {
      setBulkRetry({ input, failed: result.failed });
      const missing = result.failed.map((item) => formatDate(item.data)).join(", ");
      throw new Error(
        `${result.saved.length} plantão(ões) salvo(s). Faltam: ${missing}. ${result.failed[0].message} ` +
          "Toque em reenviar para tentar só as datas pendentes."
      );
    }
    intent?.markSucceeded();
    resetBulk();
    setDraft(null);
    setIntent(null);
    setEditing(false);
  }

  async function save(data: FormData, extraDates: string[] = [], pendingPlace?: Place | null) {
    const retrySession = bulkRef.current;
    if (bulkRetry && retrySession?.isActive) {
      // Reenvio: só as datas pendentes, com as mesmas chaves e o mesmo conteúdo.
      await runBulk(retrySession, bulkRetry.input);
      return;
    }
    const status = String(data.get("status")) as ShiftStatus;
    const rawValue = String(data.get("valor_previsto") ?? "").trim();
    const value = rawValue === "" ? null : Number(rawValue);
    const responsibleType = String(data.get("responsavel_tipo") ?? "");
    const responsibleId = String(data.get("responsavel_id") ?? "");
    const dueDate = String(data.get("data_prevista") ?? "");

    const validResponsible =
      responsibleType === "local"
        ? isAvailablePlace(responsibleId, places, pendingPlace)
        : responsibleType === "contato"
        ? contacts.some((contact) => contact.id === responsibleId)
        : false;

    const input = {
      template_id: data.has("template_id") ? String(data.get("template_id")) || null : undefined,
      place_id: String(data.get("place_id")),
      data: String(data.get("data")),
      hora_inicio: String(data.get("hora_inicio")),
      hora_fim: String(data.get("hora_fim")),
      valor_previsto: value,
      status,
    };

    if (
      status === "realizado" &&
      (value === null || !Number.isFinite(value) || value < 0 || !dueDate || !validResponsible)
    ) {
      throw new Error("Plantão realizado exige valor, data prevista e responsável.");
    }

    if (!isAvailablePlace(input.place_id, places, pendingPlace)) {
      throw new Error("Escolha ou salve o local do plantão antes de continuar.");
    }

    const isNew = !editing;
    if (isNew && status === "agendado" && extraDates.length > 0) {
      if (extraDates.length > MAX_BULK_DATES) {
        throw new Error(`Escolha no máximo ${MAX_BULK_DATES} datas extras.`);
      }
      const session = (bulkRef.current ??= new BulkCreateSession<Shift>(newIdempotencyKey));
      session.keyFor(input.data, keyForShiftSave(true, intent) ?? undefined);
      await runBulk(session, input, [input.data, ...extraDates]);
      return;
    }
    const result = await saveShiftWithObligation(editing ? editing.id : null, {
      ...input,
      data_prevista: status === "realizado" ? dueDate : null,
      responsavel_place_id: status === "realizado" && responsibleType === "local" ? responsibleId : null,
      responsavel_contact_id: status === "realizado" && responsibleType === "contato" ? responsibleId : null,
      idempotency_key: keyForShiftSave(isNew, intent),
    });

    setShifts((list) => (editing ? list.map((s) => (s.id === result.id ? result : s)) : [result, ...list]));
    setSelected(result.data);
    intent?.markSucceeded();
    setIntent(null);
    setEditing(false);
  }

  async function remove() {
    if (editing && !confirm("Excluir este plantão?")) return;
    if (editing) {
      await removeShift(editing.id);
      setShifts((list) => list.filter((s) => s.id !== editing.id));
      intent?.markCancelled();
      setIntent(null);
      setEditing(false);
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      {/* Top Header */}
      <header className="mx-auto flex max-w-6xl flex-col gap-3 px-4 pt-4 pb-1 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:pt-5 sm:pb-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Agenda</h1>
          <ScheduleMenu onImport={() => setImporting(true)} onShare={() => setSharing(true)} />
        </div>
        <div className="hidden w-full flex-wrap items-center gap-2 sm:flex sm:w-auto">
          <Link
            href="/configuracoes#agenda"
            className="hidden min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
          >
            <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>Google Agenda</span>
          </Link>
          <Button variant="outline" onClick={() => setImporting(true)} className="min-h-[44px] flex-1 rounded-xl border-border/70 bg-card sm:flex-none">
            <FileSpreadsheet className="size-4" /> Importar escala
          </Button>
          <Button variant="outline" onClick={() => setSharing(true)} className="min-h-[44px] flex-1 rounded-xl border-border/70 bg-card sm:flex-none">
            <Share2 className="size-4" /> Compartilhar escala
          </Button>
          <span data-tour="agenda-novo" className="inline-flex w-full rounded-xl sm:w-auto">
            <Button onClick={openNew} className="min-h-[44px] w-full rounded-xl font-semibold">
              <Plus className="size-4" /> Novo plantão
            </Button>
          </span>
        </div>
      </header>

      {/* Main Grid: Monthly Calendar + Day Agenda */}
      <div className="mx-auto grid max-w-6xl gap-3 px-4 py-3 sm:gap-5 sm:px-6 sm:py-5 lg:grid-cols-[1fr_340px]">
        {/* Month Calendar Section */}
        <section className="rounded-2xl border border-border/60 bg-card p-3 sm:p-5">
          {/* Month Navigation */}
          <div data-tour="agenda-mes" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 sm:gap-1.5">
              <Button
                variant="outline"
                size="icon"
                aria-label="Mês anterior"
                className="min-h-[44px] min-w-[44px] rounded-xl border-border/70"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Próximo mês"
                className="min-h-[44px] min-w-[44px] rounded-xl border-border/70"
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
              >
                <ChevronRight className="size-4" />
              </Button>
              <h2 className="order-first mr-1 text-base font-bold tracking-tight sm:order-none sm:mr-0 sm:ml-2 sm:text-lg">
                {months[cursor.getMonth()]}{" "}
                <span className="font-semibold tabular-nums text-muted-foreground">{cursor.getFullYear()}</span>
              </h2>
            </div>
            <Button
              variant="ghost"
              className="min-h-[44px] rounded-xl px-2 font-semibold text-primary hover:bg-primary/10 hover:text-primary sm:px-4"
              onClick={() => {
                setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
                setSelected(iso(today));
              }}
            >
              Hoje
            </Button>
          </div>

          {/* MOBILE COMPACT VIEW (< 768px): 7-col grid with dot badges */}
          <div data-tour="agenda-grade">
          <div className="mt-2 md:hidden">
            <div className="grid grid-cols-7 border-b border-border pb-2">
              {weekShort.map((day, idx) => (
                <div
                  key={idx}
                  className="text-center text-xs font-bold uppercase text-muted-foreground"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 pt-2">
              {days.map((day, i) => {
                if (!day) {
                  return (
                    <div
                      key={`empty-${i}`}
                      className="h-11 min-h-[44px] pointer-events-none"
                      aria-hidden="true"
                    />
                  );
                }
                const date = iso(day);
                const dayShifts = visible.filter((s) => s.data === date);
                const holiday = holidayMap.get(date);
                const isSelected = date === selected;
                const isToday = date === iso(today);

                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => setSelected(date)}
                    aria-label={dayAriaLabel(day, dayShifts.length, holiday)}
                    aria-pressed={isSelected}
                    className={cn(
                      "h-11 min-h-[44px] w-full rounded-xl flex flex-col items-center justify-center p-1 relative transition-all touch-manipulation cursor-pointer",
                      isSelected
                        ? "bg-primary text-primary-foreground font-bold shadow-xs"
                        : isToday
                        ? "bg-primary/10 text-primary font-bold ring-1 ring-primary/30 hover:bg-primary/20"
                        : "hover:bg-muted text-foreground"
                    )}
                  >
                    {holiday && (
                      <HolidayMarker
                        className={cn(
                          "pointer-events-none absolute top-1 right-1.5",
                          isSelected ? "text-primary-foreground" : holidayTextColors[holiday.kind]
                        )}
                      />
                    )}
                    <span className="text-sm leading-none">{day.getDate()}</span>
                    {/* Shift Dot Badges */}
                    <div className="flex items-center gap-0.5 mt-1 h-1.5 justify-center">
                      {dayShifts.slice(0, 3).map((s) => (
                        <span
                          key={s.id}
                          className={cn(
                            "size-1.5 rounded-full shrink-0",
                            s.template_id && templateById.has(s.template_id)
                              ? templateColors[templateById.get(s.template_id)!.cor]
                              : isSelected
                              ? "bg-primary-foreground"
                              : s.status === "realizado"
                              ? "bg-emerald-500"
                              : s.status === "agendado"
                              ? "bg-amber-500"
                              : "bg-muted-foreground/40"
                          )}
                        />
                      ))}
                      {dayShifts.length > 3 && (
                        <span
                          className={cn(
                            "text-[8px] font-bold leading-none shrink-0",
                            isSelected ? "text-primary-foreground" : "text-muted-foreground"
                          )}
                        >
                          +
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          </div>

          {/* DESKTOP EXPANDED VIEW (>= 768px): 7-col grid with text pills */}
          <div data-tour="agenda-grade">
          <div className="hidden md:grid grid-cols-7 border-l border-t border-border mt-6">
            {week.map((day) => (
              <div
                key={day}
                className="border-b border-r border-border bg-muted/40 p-2 text-center text-xs font-semibold uppercase text-muted-foreground"
              >
                {day}
              </div>
            ))}
            {days.map((day, i) => {
              const date = day && iso(day);
              const list = date ? visible.filter((s) => s.data === date) : [];
              const holiday = date ? holidayMap.get(date) : undefined;
              const isSelected = date === selected;
              const isToday = date === iso(today);

              return (
                <button
                  key={i}
                  disabled={!day}
                  type="button"
                  onClick={() => date && setSelected(date)}
                  className={cn(
                    "min-h-24 min-w-0 border-b border-r border-border p-2 text-left align-top transition-colors touch-manipulation cursor-pointer hover:bg-muted/50",
                    isSelected && "bg-muted ring-2 ring-inset ring-primary",
                    !day && "cursor-default bg-muted/10 pointer-events-none"
                  )}
                >
                  {day && (
                    <>
                      <span
                        className={cn(
                          "inline-flex size-7 items-center justify-center rounded-full text-sm",
                          isToday
                            ? "bg-primary font-bold text-primary-foreground"
                            : isSelected
                            ? "font-bold text-foreground"
                            : "text-muted-foreground"
                        )}
                      >
                        {day.getDate()}
                      </span>
                      {holiday && (
                        <div
                          title={holiday.name}
                          className={cn(
                            "mt-1 flex w-full min-w-0 items-center gap-1 text-[11px] font-medium leading-tight",
                            holidayTextColors[holiday.kind]
                          )}
                        >
                          <HolidayMarker className="size-1.5" />
                          <span className="truncate">{holiday.name}</span>
                        </div>
                      )}
                      <div className="mt-1 space-y-1">
                        {list.slice(0, 2).map((s) => (
                          <div
                            key={s.id}
                            className={cn(
                              "truncate rounded px-1.5 py-0.5 text-[10px] font-semibold",
                              colors[s.status]
                            )}
                          >
                            {s.template_id && <TemplateDot template={templateById.get(s.template_id)} />}
                            {s.hora_inicio.slice(0, 5)} · {(s.template_id && templateById.get(s.template_id)?.nome) || name(s.place_id)}
                          </div>
                        ))}
                        {list.length > 2 && (
                          <div className="text-[10px] font-medium text-muted-foreground px-1">
                            +{list.length - 2} mais
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </button>
              );
            })}
          </div>
          </div>

          {/* Legenda de feriados */}
          <div
            aria-label="Legenda de feriados"
            className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/60 pt-1 text-xs text-foreground sm:mt-4 sm:pt-3"
          >
            <span className="inline-flex items-center gap-1.5">
              <HolidayMarker className={holidayTextColors.nacional} />
              <span>Feriado nacional</span>
            </span>
            {holidayPrefs.uf && (
              <span className="inline-flex items-center gap-1.5">
                <HolidayMarker className={holidayTextColors.estadual} />
                <span>Feriado estadual ({UFS.find(([uf]) => uf === holidayPrefs.uf)?.[1] ?? holidayPrefs.uf})</span>
              </span>
            )}
            {holidayPrefs.facultativos && (
              <span className="inline-flex items-center gap-1.5">
                <HolidayMarker className={holidayTextColors.facultativo} />
                <span>Ponto facultativo</span>
              </span>
            )}
            <Link href="/configuracoes#feriados" className="ml-auto min-h-[44px] content-center font-semibold text-primary hover:underline">
              Escolher feriados
            </Link>
          </div>
        </section>

        {/* Day Agenda Aside */}
        <div className="grid min-w-0">
        <aside className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <div data-tour="agenda-dia" className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Plantões do dia
              </p>
              <h2 className="mt-0.5 text-lg font-bold first-letter:uppercase tracking-tight text-foreground">
                {new Date(`${selected}T12:00:00`).toLocaleDateString("pt-BR", {
                  weekday: "short",
                  day: "numeric",
                  month: "long",
                })}
              </h2>
            </div>
            <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold tabular-nums text-muted-foreground">
              {selectedShifts.length} {selectedShifts.length === 1 ? "plantão" : "plantões"}
            </span>
          </div>

          {/* No celular a ação fica junto da data escolhida. */}
          <span data-tour="agenda-novo" className="inline-flex w-full rounded-xl sm:hidden">
            <Button onClick={openNew} className="min-h-[44px] w-full rounded-xl font-semibold">
              <Plus className="size-4" /> Adicionar em {formatDayMonth(selected)}
            </Button>
          </span>

          {selectedHoliday && (
            <div
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold leading-snug",
                holidayBadgeColors[selectedHoliday.kind]
              )}
            >
              <HolidayMarker className="size-2 shrink-0" />
              <span>
                {holidayKindLabel[selectedHoliday.kind]}:{" "}
                {selectedHoliday.name}
              </span>
            </div>
          )}

          {/* Filter Pills (44px min touch target) */}
          <div className="flex gap-1 rounded-xl bg-muted/60 p-1 border border-border/50">
            {(["todos", "agendado", "realizado"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setFilter(v)}
                className={cn(
                  "flex-1 h-10 min-h-[44px] rounded-lg px-2 text-xs font-semibold transition-all touch-manipulation cursor-pointer",
                  filter === v
                    ? "bg-background text-foreground shadow-xs font-bold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {v === "todos" ? "Todos" : labels[v]}
              </button>
            ))}
          </div>

          {/* Agenda Shift List */}
          <div className="space-y-3">
            {selectedShifts.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="Nenhum plantão neste dia"
                description="Não há plantões agendados ou realizados nesta data."
                compact
                action={
                  <>
                    <Button variant="outline" size="sm" onClick={openNew} className="hidden min-h-[44px] rounded-xl sm:inline-flex">
                      <Plus className="size-4" /> Adicionar plantão
                    </Button>
                    {/* Agenda ainda vazia: a importação não fica escondida no menu. */}
                    {shifts.length === 0 && (
                      <Button variant="outline" size="sm" onClick={() => setImporting(true)} className="min-h-[44px] rounded-xl sm:hidden">
                        <FileSpreadsheet className="size-4" /> Importar escala
                      </Button>
                    )}
                  </>
                }
              />
            ) : (
              selectedShifts.map((s) => {
                const template = s.template_id ? templateById.get(s.template_id) : undefined;
                const handoff = handoffByShiftId.get(s.id);
                const isNight = s.hora_inicio >= "18:00" || s.hora_inicio < "06:00";
                const obl = obligations.find((item) => item.shift_id === s.id);
                const saldo = obl ? Math.max(0, Number(obl.saldo ?? 0)) : null;
                const isQuitado = obl && saldo === 0;

                return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-border/60 bg-background/60 p-3.5 transition-colors hover:border-primary/35 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <Link
                          href={`/calendario/plantao/${s.id}`}
                          className="block truncate text-sm font-bold leading-snug text-foreground hover:text-primary"
                        >
                          {template && <><TemplateDot template={template} />{template.nome} · </>}{name(s.place_id)}
                        </Link>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Clock3 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span>
                              {s.hora_inicio.slice(0, 5)} – {s.hora_fim.slice(0, 5)}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                            {isNight ? (
                              <Moon className="size-3 text-indigo-500" aria-hidden="true" />
                            ) : (
                              <Sun className="size-3 text-amber-500" aria-hidden="true" />
                            )}
                            <span>{isNight ? "Noturno" : "Diurno"}</span>
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {s.valor_previsto !== null && (
                          <span className="valor-sensivel text-sm font-bold tabular-nums tracking-tight text-foreground">
                            {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
                              Number(s.valor_previsto)
                            )}
                          </span>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Editar plantão em ${name(s.place_id)}`}
                          onClick={() => setEditing(s)}
                          className="min-h-[44px] min-w-[44px] rounded-xl"
                        >
                          <Pencil className="size-4 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-border/50 pt-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            s.status === "realizado"
                              ? "success"
                              : s.status === "agendado"
                              ? "warning"
                              : "neutral"
                          }
                          dot
                        >
                          {labels[s.status]}
                        </Badge>
                        {s.status === "realizado" && isQuitado && (
                          <span className="rounded-md border border-emerald-500/20 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            Quitado
                          </span>
                        )}
                        {handoff && (
                          <Badge
                            variant={isPendingHandoff(handoff) ? "warning" : "info"}
                            dot={isPendingHandoff(handoff)}
                          >
                            {HANDOFF_KIND_SHORT[handoff.kind]} · {handoff.colleague_name}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openDuplicate(s)}
                          aria-label={`Duplicar plantão em ${name(s.place_id)}`}
                          className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer touch-manipulation items-center gap-1 text-xs font-semibold text-primary hover:underline py-1"
                        >
                          <Copy className="size-3.5 shrink-0" />
                          Duplicar
                        </button>
                        <Link
                          href={`/calendario/plantao/${s.id}`}
                          className="inline-flex min-h-[44px] items-center text-xs font-semibold text-primary hover:underline py-1"
                        >
                          Ver ficha
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <Button className="hidden w-full min-h-[44px] rounded-xl border-border/70 sm:inline-flex" variant="outline" onClick={openNew}>
            <Plus className="size-4" /> Adicionar neste dia
          </Button>
        </aside>
        </div>
      </div>

      {/* Modal Form */}
      {editing !== false && (
        <ShiftEditor
          key={editing ? editing.id : "new"}
          shift={editing || undefined}
          existingShifts={shifts}
          places={places}
          contacts={contacts}
          onPlaceCreated={addPlace}
          onContactCreated={addContact}
          date={selected}
          draft={editing ? null : draft}
          templates={templates}
          templateState={templateState}
          onTemplateCreated={(item) => setTemplates((items) => [...items, item])}
          presets={recentPresets}
          retry={editing ? null : bulkRetry}
          close={closeForm}
          save={save}
          remove={remove}
        />
      )}

      {sharing && (
        <ShareScheduleModal
          year={cursor.getFullYear()}
          monthIndex={cursor.getMonth()}
          shifts={shifts}
          places={places}
          templates={templates}
          onClose={() => setSharing(false)}
        />
      )}

      {importing && (
        <ImportScheduleModal
          year={cursor.getFullYear()}
          monthIndex={cursor.getMonth()}
          shifts={shifts}
          places={places}
          templates={templates}
          onPlaceCreated={addPlace}
          onImported={(created) => {
            if (created.length === 0) return;
            setShifts((list) => {
              const seen = new Set(list.map((s) => s.id));
              const fresh = created.filter((s) => !seen.has(s.id));
              return [...fresh.reverse(), ...list];
            });
            const earliest = [...created].sort((a, b) => a.data.localeCompare(b.data))[0];
            if (earliest && /^\d{4}-\d{2}-\d{2}$/.test(earliest.data)) {
              const [y, m] = earliest.data.split("-").map(Number);
              setCursor(new Date(y, m - 1, 1));
              setSelected(earliest.data);
            }
          }}
          onClose={() => setImporting(false)}
        />
      )}

      <PageTour id="agenda" steps={TOURS.agenda} ready={editing === false && !sharing && !importing} />
    </main>
  );
}

const menuItemClass =
  "flex min-h-[44px] w-full cursor-pointer touch-manipulation items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Celular: importar, compartilhar e Google Agenda reunidos num botão só. */
function ScheduleMenu({ onImport, onShare }: { onImport: () => void; onShare: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeIfOutside = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeIfOutside);
    document.addEventListener("focusin", closeIfOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeIfOutside);
      document.removeEventListener("focusin", closeIfOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function choose(action: () => void) {
    // O foco volta ao botão antes de a janela abrir.
    triggerRef.current?.focus();
    setOpen(false);
    action();
  }

  return (
    <div ref={rootRef} className="relative sm:hidden">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls="agenda-escala-menu"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" />
        Escala
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <div id="agenda-escala-menu" hidden={!open}>
        <div className="absolute right-0 top-full z-30 mt-1 grid w-60 gap-1 rounded-xl border border-border bg-card p-1.5 shadow-lg">
          <button type="button" className={menuItemClass} onClick={() => choose(onImport)}>
            <FileSpreadsheet className="size-4 shrink-0 text-primary" aria-hidden="true" /> Importar escala
          </button>
          <button type="button" className={menuItemClass} onClick={() => choose(onShare)}>
            <Share2 className="size-4 shrink-0 text-primary" aria-hidden="true" /> Compartilhar escala
          </button>
          <Link href="/configuracoes#agenda" className={menuItemClass}>
            <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" /> Google Agenda
          </Link>
        </div>
      </div>
    </div>
  );
}

const moneyWhole = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const moneyCents = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** "R$ 1.200" ou "R$ 1.200,50" para caber no botão do atalho. */
function formatMoneyShort(value: number): string {
  return Number.isInteger(value) ? moneyWhole.format(value) : moneyCents.format(value);
}

function TemplateDot({ template }: { template?: ShiftTemplate }) {
  return template ? <span aria-hidden="true" className={cn("mr-1.5 inline-block size-2.5 rounded-full", templateColors[template.cor])} /> : null;
}

function ShiftEditor(props: Omit<ComponentProps<typeof Form>, "obligation" | "hasPaymentHistory">) {
  const shiftId = props.shift?.status === "realizado" ? props.shift.id : undefined;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ obligation: Obligation | null; hasPaymentHistory: boolean } | "error" | null>(null);
  useEffect(() => {
    if (!shiftId) return;
    let active = true;
    void getShiftObligation(shiftId)
      .then(async (obligation) => {
        if (!active) return;
        const hasPaymentHistory = obligation ? await hasPaymentForObligation(obligation.id) : false;
        if (active) setResult({ obligation, hasPaymentHistory });
      })
      .catch(() => { if (active) setResult("error"); });
    return () => { active = false; };
  }, [shiftId, attempt]);

  if (!shiftId) return <Form {...props} />;
  if (result && result !== "error") {
    return <Form {...props} obligation={result.obligation ?? undefined} hasPaymentHistory={result.hasPaymentHistory} />;
  }
  return (
    <div className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-xl border bg-background p-4 shadow-lg">
      <p role={result === "error" ? "alert" : "status"}>
        {result === "error" ? "Não foi possível carregar os dados de recebimento." : "Carregando dados de recebimento…"}
      </p>
      <div className="mt-2 flex gap-2">
        {result === "error" && (
          <Button type="button" onClick={() => { setResult(null); setAttempt(n => n + 1); }}>
            Tentar novamente
          </Button>
        )}
        <Button type="button" variant="outline" onClick={props.close}>Fechar</Button>
      </div>
    </div>
  );
}

function Form({
  shift,
  existingShifts,
  obligation,
  hasPaymentHistory = false,
  places,
  contacts,
  onPlaceCreated,
  onContactCreated,
  date,
  draft,
  presets,
  templates,
  templateState,
  onTemplateCreated,
  retry,
  close: discardAndClose,
  save,
  remove,
}: {
  shift?: Shift;
  /** Todos os plantões já carregados, para avisar de conflito de horário. */
  existingShifts: Shift[];
  obligation?: Obligation;
  hasPaymentHistory?: boolean;
  places: Place[];
  contacts: Contact[];
  onPlaceCreated: (place: Place) => void;
  onContactCreated: (contact: Contact) => void;
  date: string;
  draft: ShiftDraft | null;
  presets: ShiftPreset[];
  templates: ShiftTemplate[];
  templateState: "loading" | "ready" | "error";
  onTemplateCreated: (item: ShiftTemplate) => void;
  retry: BulkRetry | null;
  close: () => void;
  save: (data: FormData, extraDates?: string[], pendingPlace?: Place | null) => Promise<void>;
  remove: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  // Ajusta a altura/base da folha quando o teclado virtual do celular abre
  // (Android Chrome mantém o layout viewport atrás do teclado por padrão).
  const [viewportKeyboard, setViewportKeyboard] = useState<{ bottom: number; top: number; height: number } | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const bottom = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      if (bottom > 80) {
        setViewportKeyboard({
          bottom,
          top: Math.max(0, Math.round(vv.offsetTop)),
          height: Math.max(220, Math.round(vv.height) - 12),
        });
      } else {
        setViewportKeyboard(null);
      }
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);
  const [error, setError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const submitPendingPlaceRef = useRef<(() => Promise<Place | null>) | null>(null);
  const initialResponsibleType = obligation?.responsavel_contact_id
    ? "contato"
    : obligation?.responsavel_place_id
      ? "local"
      : "";
  const [status, setStatus] = useState<ShiftStatus>(shift?.status ?? "agendado");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [chosenPayer, setChosenPayer] = useState<ShiftPayer | null>(
    initialResponsibleType
      ? { type: initialResponsibleType, id: obligation?.responsavel_contact_id ?? obligation?.responsavel_place_id ?? "" }
      : null
  );
  const isNewShift = !shift;
  const [placeId, setPlaceId] = useState(shift?.place_id ?? draft?.place_id ?? places[0]?.id ?? "");
  const originalTemplate = shift?.template_id ?? draft?.template_id ?? "";
  const [templateId, setTemplateId] = useState(originalTemplate);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateColor, setTemplateColor] = useState<TemplateColor>("azul");
  const [horaInicio, setHoraInicio] = useState(shift?.hora_inicio ?? draft?.hora_inicio ?? "");
  const [horaFim, setHoraFim] = useState(shift?.hora_fim ?? draft?.hora_fim ?? "");
  const [dataValue, setDataValue] = useState(shift?.data ?? (draft ? "" : date));
  const [value, setValue] = useState<FormValue>(() =>
    initialFormValue({
      isNewShift,
      saved: obligation?.valor_devido ?? shift?.valor_previsto,
      copied: draft?.valor_previsto,
      placeDefault: places.find((p) => p.id === (draft?.place_id ?? places[0]?.id))?.valor_padrao,
    }),
  );
  const valor = value.valor;
  // Olho fechado: o valor só aparece depois do toque em "Mostrar e editar".
  const valuesHidden = useValuesHidden();
  // Guarda qual número foi visto: um valor novo preenchido pelo app volta a ficar oculto.
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const revealed = value.source === "digitado" || revealedValue === valor;
  const [placeChanged, setPlaceChanged] = useState(false);
  const privacy = { hidden: valuesHidden, revealed };
  const valueMasked = isValueMasked(value, privacy);
  const blindSuggestion = isBlindSuggestion(value, privacy);
  const reviewValueMessage = "Confira o valor antes de salvar: toque em “Mostrar e editar”.";
  const [moreOpen, setMoreOpen] = useState(false);
  const [chosenDate, setDueDate] = useState<string | null>(obligation?.data_prevista ?? null);
  const [addingPlace, setAddingPlace] = useState(false);
  const [firstPlaceEdited, setFirstPlaceEdited] = useState(false);
  const [addingContact, setAddingContact] = useState(false);
  const showPlaceForm = places.length === 0 || addingPlace;
  const currentPlace = places.find((p) => p.id === placeId);
  const placeOffer = placeChanged && !showPlaceForm ? offeredPlaceDefault(value, currentPlace?.valor_padrao) : null;
  const shiftSpan = describeShiftSpan(dataValue, horaInicio, horaFim);
  const { dueDate, responsibleType, responsibleId } = formPaymentTerms(
    dataValue,
    status === "realizado" && !showPlaceForm ? currentPlace : undefined,
    chosenDate,
    chosenPayer,
  );
  const pendingPlaceWillPay = showPlaceForm && !responsibleType && !responsibleId;
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [extraDates, setExtraDates] = useState<string[]>([]);
  const canRepeat = isNewShift && status === "agendado";
  const locked = retry !== null;

  // Aviso (nunca bloqueio) de horário que bate com outro plantão ativo. Cancelado não ocupa horário.
  const conflicts = useMemo(
    () =>
      status === "cancelado" || locked || !dataValue
        ? []
        : findShiftConflicts(
            canRepeat ? [dataValue, ...extraDates] : [dataValue],
            horaInicio,
            horaFim,
            existingShifts,
            { excludeShiftId: shift?.id },
          ),
    [status, locked, canRepeat, dataValue, extraDates, horaInicio, horaFim, existingShifts, shift?.id],
  );
  const conflictPlaceName = (placeId: string) => places.find((place) => place.id === placeId)?.nome ?? "Local não informado";

  const currentSnapshot: ShiftFormSnapshot = {
    placeId,
    data: dataValue,
    horaInicio,
    horaFim,
    valor,
    status,
    responsibleType,
    responsibleId,
    dueDate,
    extraDates,
  };
  const [initialSnapshot] = useState<ShiftFormSnapshot>(() => currentSnapshot);
  const dirty = templateId !== originalTemplate || creatingTemplate || isShiftFormDirty(initialSnapshot, currentSnapshot, {
    hasBulkRetry: retry !== null,
    hasOpenSubform: addingContact || addingPlace || (places.length === 0 && firstPlaceEdited),
  });

  // Fechar/Escape/clique fora/voltar: com alterações, pede confirmação antes de descartar.
  function close(): "keep-open" | void {
    if (busy) return "keep-open";
    if (dirty) {
      setConfirmDiscard(true);
      return "keep-open";
    }
    discardAndClose();
  }

  // Mesmo vazio, o formulário ocupa um único passo no histórico do Android.
  // O mesmo fechamento decide se é preciso confirmar o descarte.
  useBackGuard(true, close);

  useEffect(() => {
    if (confirmDiscard) keepEditingRef.current?.focus();
  }, [confirmDiscard]);
  const bulkLabel = retry
    ? `Reenviar ${retry.failed.length} pendente${retry.failed.length > 1 ? "s" : ""}`
    : canRepeat && extraDates.length > 0
      ? `Salvar ${extraDates.length + 1} plantões`
      : null;

  const isBecomingCanceled = status === "cancelado" && (!shift || shift.status !== "cancelado");
  const canSaveTemplate = templateState === "ready" && !showPlaceForm;
  const showMore = moreOpen || creatingTemplate;
  // Com o teclado aberto numa tela muito baixa, o rodapé rola junto para não cobrir os campos.
  const pinFooter = !viewportKeyboard || viewportKeyboard.height >= 360;

  function followPlace(place: Place | undefined) {
    // Atualização funcional: o local novo pode chegar depois de a pessoa digitar.
    setValue((current) => valueAfterPlaceChange(current, place?.valor_padrao, isNewShift));
    setPlaceChanged(true);
  }

  function revealValue() {
    setRevealedValue(valor);
    setError("");
    requestAnimationFrame(() => document.getElementById("shift-valor")?.focus());
  }

  function handlePlaceChange(nextPlaceId: string) {
    setTemplateId("");
    setPlaceId(nextPlaceId);
    followPlace(places.find((p) => p.id === nextPlaceId));
  }

  // Atalho de plantão recente: preenche local, horário e valor; mantém a data escolhida.
  function applyPreset(preset: ShiftPreset) {
    setTemplateId("");
    setPlaceId(preset.place_id);
    setAddingPlace(false);
    setHoraInicio(preset.hora_inicio);
    setHoraFim(preset.hora_fim);
    setValue({ valor: preset.valor_previsto === null ? "" : String(preset.valor_previsto), source: "atalho" });
    setPlaceChanged(false);
  }
  const showPresets = isNewShift && !draft && !locked && presets.length > 0;

  function handlePlaceCreated(place: Place) {
    setTemplateId("");
    onPlaceCreated(place);
    setPlaceId(place.id);
    setAddingPlace(false);
    followPlace(place);
  }

  function chooseTemplate(id: string) {
    setTemplateId(id);
    const item = templates.find((candidate) => candidate.id === id);
    if (!item) return;
    setAddingPlace(false);
    setPlaceId(item.place_id);
    setHoraInicio(item.hora_inicio.slice(0, 5));
    setHoraFim(item.hora_fim.slice(0, 5));
    setValue({ valor: item.valor_previsto === null ? "" : String(item.valor_previsto), source: "atalho" });
    setPlaceChanged(false);
  }

  async function saveTemplate() {
    if (!templateName.trim() || !placeId || showPlaceForm || !horaInicio || !horaFim || horaInicio === horaFim)
      throw new Error("Escolha um local salvo, preencha início e fim diferentes e dê um nome ao turno.");
    if (blindSuggestion) throw new Error(reviewValueMessage);
    const amount = valor.trim() ? Number(valor) : null;
    if (amount !== null && (!Number.isFinite(amount) || amount < 0))
      throw new Error("Confira o valor do plantão.");
    const item = await createShiftTemplate({
      nome: templateName.trim(), cor: templateColor, place_id: placeId,
      hora_inicio: horaInicio, hora_fim: horaFim, valor_previsto: amount,
    });
    onTemplateCreated(item);
    setTemplateId(item.id);
    setTemplateName("");
    setCreatingTemplate(false);
  }

  function handleContactCreated(contact: Contact) {
    onContactCreated(contact);
    setChosenPayer({ type: "contato", id: contact.id });
    setAddingContact(false);
  }

  function handleStatusChange(newStatus: ShiftStatus) {
    if (hasPaymentHistory) return;
    if (newStatus === "realizado" && status !== "realizado" && !showPlaceForm &&
        valor.trim() === "" && currentPlace?.valor_padrao != null) {
      setValue({ valor: String(currentPlace.valor_padrao), source: "local" });
    }
    setStatus(newStatus);
    if (newStatus !== "cancelado") {
      setConfirmCancel(false);
    }
  }

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center"
      style={
        viewportKeyboard
          ? { paddingBottom: `${viewportKeyboard.bottom}px`, paddingTop: `${viewportKeyboard.top}px` }
          : undefined
      }
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={shift ? "Editar plantão" : "Novo plantão"}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) {
            event.stopPropagation();
            if (confirmDiscard) setConfirmDiscard(false);
            else close();
          }
          if (event.key === "Tab") {
            const controls = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                "button:not(:disabled), input:not(:disabled), select:not(:disabled)"
              )
            ).filter((control) => !control.closest("[inert]"));
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            }
            if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          if (creatingTemplate) {
            setError("Salve o turno ou feche o cadastro de turno antes de continuar.");
            return;
          }
          // Sugestão oculta não é salva às cegas. Com um local sendo cadastrado,
          // a sugestão do local anterior é descartada logo abaixo.
          if (!retry && blindSuggestion && !(showPlaceForm && value.source === "local")) {
            setError(reviewValueMessage);
            document.getElementById("shift-valor-mostrar")?.focus();
            return;
          }
          if (isBecomingCanceled && !confirmCancel) {
            setConfirmCancel(true);
            return;
          }
          // Capture antes de busy desabilitar o fieldset durante a criacao do local.
          const data = new FormData(event.currentTarget);
          void run(async () => {
            const submitPendingPlace = submitPendingPlaceRef.current;
            const pendingPlace = await submitPendingPlace?.();
            if (submitPendingPlace && !pendingPlace) {
              throw new Error("Não foi possível salvar o local. Confira os dados e tente novamente.");
            }
            if (pendingPlace) {
              // O valor automático era do local anterior: vale o padrão do novo.
              if (value.source === "local") data.set("valor_previsto", "");
              applyPendingPlace(data, pendingPlace);
              if (data.has("template_id")) data.set("template_id", "");
            }
            await save(data, canRepeat ? extraDates : [], pendingPlace);
          });
        }}
        className={cn(
          "max-h-folha overflow-y-auto w-full max-w-md rounded-t-2xl border border-border bg-card px-5 pt-5 sm:px-6 sm:pt-6 shadow-xl text-card-foreground sm:rounded-2xl",
          // O navegador rola o campo em foco para cima do rodapé fixo.
          pinFooter && "scroll-pb-32"
        )}
        style={viewportKeyboard ? { maxHeight: `${viewportKeyboard.height}px` } : undefined}
      >
        {/* Mobile handle indicator */}
        <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-muted-foreground/30 sm:hidden" />

        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight text-foreground">
            {shift ? "Editar plantão" : "Novo plantão"}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            aria-label="Fechar"
            className="inline-flex size-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        <fieldset disabled={busy || locked} className="mt-4 grid gap-4">
          <div className="grid gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Quando e onde</h3>
          {templateState === "error" && <p role="status" className="text-xs text-muted-foreground">Turnos salvos indisponíveis. Você pode preencher o plantão normalmente.</p>}
          {templateState === "ready" && templates.length > 0 && (
            <div className="grid gap-1.5">
              <p id="shift-templates-label" className="text-xs font-semibold text-muted-foreground">
                Turnos salvos
              </p>
              <div role="group" aria-labelledby="shift-templates-label" className="flex flex-wrap gap-2">
                {templates.map((item) => {
                  const selectedTemplate = templateId === item.id;
                  const placeLabel = places.find((place) => place.id === item.place_id)?.nome;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selectedTemplate}
                      onClick={() => chooseTemplate(selectedTemplate ? "" : item.id)}
                      className={cn(
                        "inline-flex min-h-[44px] max-w-full cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        selectedTemplate
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/70 bg-muted/40 text-foreground hover:border-primary/40 hover:bg-muted"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          selectedTemplate ? "bg-primary-foreground" : templateColors[item.cor]
                        )}
                      />
                      <span className="truncate">{item.nome}</span>
                      {placeLabel && (
                        <span className={cn("truncate font-normal", selectedTemplate ? "text-primary-foreground/85" : "text-muted-foreground")}>
                          · {placeLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {(templateId || originalTemplate) && <Input type="hidden" name="template_id" value={templateId} />}
          {showPresets && (
            <div className="grid gap-1.5">
              <p id="shift-presets-label" className="text-xs font-semibold text-muted-foreground">
                Repetir um plantão recente
              </p>
              <div role="group" aria-labelledby="shift-presets-label" className="flex flex-wrap gap-2">
                {presets.map((preset) => {
                  const placeName = places.find((p) => p.id === preset.place_id)?.nome ?? "Local";
                  const pressed = !templateId && matchesPreset(preset, { placeId, horaInicio, horaFim, valor });
                  const valueLabel =
                    preset.valor_previsto === null ? "sem valor" : formatMoneyShort(preset.valor_previsto);
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => applyPreset(preset)}
                      className={cn(
                        "inline-flex min-h-[44px] max-w-full cursor-pointer touch-manipulation items-center gap-1.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        pressed
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/40 text-foreground hover:border-primary/50 hover:bg-muted"
                      )}
                    >
                      <span className="truncate">{placeName}</span>
                      <span className={cn("shrink-0 font-medium", pressed ? "text-primary-foreground/90" : "text-muted-foreground")}>
                        {preset.hora_inicio}–{preset.hora_fim} ·{" "}
                        <span className={preset.valor_previsto === null ? undefined : "valor-sensivel"}>{valueLabel}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="grid gap-1.5 text-sm font-medium text-foreground">
            <label htmlFor="shift-place-select">Local</label>
            {places.length > 0 && (
              <div className="flex items-start gap-2">
                <Select name="place_id"
                  id="shift-place-select"
                  autoFocus
                  required
                  value={placeId}
                  onChange={(event) => handlePlaceChange(event.target.value)}
                >
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </Select>
                {!addingPlace && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingTemplate(false);
                      setAddingPlace(true);
                    }}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer touch-manipulation items-center rounded-lg px-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    + Novo local
                  </button>
                )}
              </div>
            )}
            {showPlaceForm && (
              <div onChangeCapture={() => setFirstPlaceEdited(true)}>
                <InlinePlaceForm
                  onCreated={handlePlaceCreated}
                  onSubmitReady={(submit) => { submitPendingPlaceRef.current = submit; }}
                  onCancel={places.length > 0 ? () => setAddingPlace(false) : undefined}
                />
              </div>
            )}
          </div>

          <div className="grid gap-1.5 text-sm font-medium text-foreground">
            <label htmlFor="shift-data">Data</label>
            <Input name="data" type="date"
              id="shift-data"
              required
              value={dataValue}
              onChange={(event) => setDataValue(event.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5 text-sm font-medium text-foreground">
              <label htmlFor="shift-hora-inicio">Início</label>
              <Input
                name="hora_inicio"
                type="time"
                id="shift-hora-inicio"
                required
                value={horaInicio}
                onChange={(event) => setHoraInicio(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5 text-sm font-medium text-foreground">
              <label htmlFor="shift-hora-fim">Fim</label>
              <Input
                name="hora_fim"
                type="time"
                id="shift-hora-fim"
                required
                value={horaFim}
                onChange={(event) => setHoraFim(event.target.value)}
              />
            </div>
          </div>
          <p aria-live="polite" className={shiftSpan ? "text-xs font-semibold text-muted-foreground" : "sr-only"}>
            {shiftSpan}
          </p>

          </div>

          <div className="grid gap-3 border-t border-border/60 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Valor e recebimento</h3>

          <div className="grid gap-1.5 text-sm font-medium text-foreground">
            <label htmlFor="shift-valor">Valor do plantão (R$)</label>
            {valueMasked && (
              <div className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-input bg-muted/30 pl-3.5">
                <span className="text-muted-foreground">
                  <span aria-hidden="true">R$ ••••</span>
                  <span className="sr-only">Valor oculto</span>
                </span>
                <button
                  type="button"
                  id="shift-valor-mostrar"
                  onClick={revealValue}
                  className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center rounded-lg px-3 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Mostrar e editar
                </button>
              </div>
            )}
            {/* Escondido, o campo continua no formulário e é enviado. */}
            <div
              className={cn(
                valueMasked && "hidden",
                // Antes da hidratação o CSS já segura o valor com o olho fechado.
                !revealed && valor !== "" && "[html[data-ocultar-valores=true]_&]:invisible"
              )}
            >
              <Input
                name="valor_previsto"
                type="number"
                id="shift-valor"
                min="0"
                step="0.01"
                placeholder="0,00"
                value={valor}
                onChange={(event) => setValue({ valor: event.target.value, source: "digitado" })}
              />
            </div>
            {value.source === "local" && valor !== "" && (
              <p className="text-xs font-normal text-muted-foreground">
                {showPlaceForm
                  ? "Ao salvar, vale o valor padrão do novo local."
                  : `Sugestão do local: ${currentPlace?.nome ?? "selecionado"}`}
              </p>
            )}
            {placeOffer !== null && (
              <button
                type="button"
                onClick={() => setValue({ valor: String(placeOffer), source: "local" })}
                className="inline-flex min-h-[44px] w-fit cursor-pointer touch-manipulation items-center gap-1 rounded-lg px-2 text-left text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Usar padrão do local (<span className="valor-sensivel">{formatMoneyShort(placeOffer)}</span>)
              </button>
            )}
          </div>

          {status === "realizado" && (
            <div className="grid gap-4 rounded-xl border border-border/70 bg-muted/20 p-3.5 sm:p-4">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Preencha estes dados para acompanhar o recebimento deste plantão.
              </p>
          <div className="grid gap-1.5 text-sm font-medium text-foreground">
            <label htmlFor="shift-data-prevista">Data prevista: quando você espera receber?</label>
            <Input
              name="data_prevista"
              type="date"
              id="shift-data-prevista"
              required
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </div>

          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            <span>Quem deve pagar?</span>
            <Select
              name="responsavel_tipo"
              value={responsibleType}
              required={!pendingPlaceWillPay}
              onChange={(event) => {
                const nextType = event.target.value as "" | "local" | "contato";
                setChosenPayer({ type: nextType, id: "" });
                setAddingContact(nextType === "contato" && contacts.length === 0);
              }}
            >
              <option value="">Selecione...</option>
              <option value="local">O próprio local</option>
              <option value="contato">Uma pessoa de contato</option>
            </Select>
            <span className="text-xs font-normal leading-relaxed text-muted-foreground">
              Primeiro escolha o tipo para ver as opções corretas.
            </span>
          </label>

          <label className="grid gap-1.5 text-sm font-medium text-foreground">
            <span>Responsável pelo repasse</span>
            <Select
              name="responsavel_id"
              value={responsibleId}
              required={!pendingPlaceWillPay}
              disabled={!responsibleType}
              onChange={(event) => setChosenPayer({ type: responsibleType, id: event.target.value })}
            >
              <option value="">
                {responsibleType ? "Selecione..." : "Escolha o tipo primeiro"}
              </option>
              {responsibleType === "local" && places.map((p) => (
                <option key={`place-${p.id}`} value={p.id}>
                  {p.nome}
                </option>
              ))}
              {responsibleType === "contato" && contacts.map((c) => (
                <option key={`contact-${c.id}`} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Select>
          </label>

          {!addingContact ? (
            <button
              type="button"
              onClick={() => {
                setChosenPayer({ type: "contato", id: "" });
                setAddingContact(true);
              }}
              className="inline-flex min-h-[44px] w-fit cursor-pointer touch-manipulation items-center rounded-lg px-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              + Novo pagador
            </button>
          ) : (
            <InlineContactForm onCreated={handleContactCreated} onCancel={() => setAddingContact(false)} />
          )}
            </div>
          )}

          <div className="grid gap-3 border-t border-border/60 pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Situação</h3>

            <Input type="hidden" name="status" value={status} />

            <div
              role="radiogroup"
              aria-label="Situação do plantão"
              aria-disabled={hasPaymentHistory}
              className="grid grid-cols-3 gap-2 [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50"
              onKeyDown={(e) => {
                if (hasPaymentHistory) return;
                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  e.preventDefault();
                  const options: ShiftStatus[] = ["agendado", "realizado", "cancelado"];
                  const currentIndex = options.indexOf(status);
                  const nextIndex = (currentIndex + 1) % options.length;
                  handleStatusChange(options[nextIndex]);
                  const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>("button[role='radio']");
                  buttons[nextIndex]?.focus();
                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const options: ShiftStatus[] = ["agendado", "realizado", "cancelado"];
                  const currentIndex = options.indexOf(status);
                  const nextIndex = (currentIndex - 1 + options.length) % options.length;
                  handleStatusChange(options[nextIndex]);
                  const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>("button[role='radio']");
                  buttons[nextIndex]?.focus();
                }
              }}
            >
              <button
                type="button"
                role="radio"
                disabled={hasPaymentHistory}
                aria-checked={status === "agendado"}
                tabIndex={status === "agendado" ? 0 : -1}
                onClick={() => handleStatusChange("agendado")}
                className={cn(
                  "flex min-h-[56px] flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-xs font-semibold transition-all duration-180 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer",
                  status === "agendado"
                    ? "border-amber-500/60 bg-amber-500/10 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/25 shadow-xs"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <CalendarDays className={cn("size-4 shrink-0", status === "agendado" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")} />
                <span>Agendado</span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={status === "realizado"}
                tabIndex={status === "realizado" ? 0 : -1}
                onClick={() => handleStatusChange("realizado")}
                className={cn(
                  "flex min-h-[56px] flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-xs font-semibold transition-all duration-180 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer",
                  status === "realizado"
                    ? "border-emerald-600/60 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/25 shadow-xs"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <CheckCircle2 className={cn("size-4 shrink-0", status === "realizado" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")} />
                <span>Realizado</span>
              </button>

              <button
                type="button"
                role="radio"
                disabled={hasPaymentHistory}
                aria-checked={status === "cancelado"}
                tabIndex={status === "cancelado" ? 0 : -1}
                onClick={() => handleStatusChange("cancelado")}
                className={cn(
                  "flex min-h-[56px] flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-xs font-semibold transition-all duration-180 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive cursor-pointer",
                  status === "cancelado"
                    ? "border-destructive/60 bg-destructive/10 text-destructive dark:text-rose-200 ring-2 ring-destructive/25 shadow-xs"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Ban className={cn("size-4 shrink-0", status === "cancelado" ? "text-destructive" : "text-muted-foreground")} />
                <span>Cancelado</span>
              </button>
            </div>

            <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {status === "agendado" && "O plantão ainda vai acontecer conforme o planejamento."}
              {status === "realizado" && (hasPaymentHistory
                ? "Este plantão tem histórico de pagamentos. Mesmo após um estorno, ele deve continuar como realizado e não pode ser excluído."
                : "O plantão aconteceu e gera previsão de repasse financeiro.")}
              {status === "cancelado" && "O plantão não aconteceu e não gerará previsão de repasse financeiro."}
            </div>
          </div>
          </div>
        </fieldset>

        {retry && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm text-amber-950 dark:text-amber-100"
          >
            <p className="font-semibold">Datas pendentes</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {retry.failed.map((item) => (
                <li
                  key={item.data}
                  className="rounded-md border border-amber-600/40 bg-background px-2 py-1 text-xs font-semibold text-foreground"
                >
                  {formatDate(item.data)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs leading-relaxed">
              O que já foi salvo não será duplicado. Reenviar usa as mesmas chaves, só para estas datas.
            </p>
          </div>
        )}

        {(canSaveTemplate || (canRepeat && !retry)) && (
          <div className="mt-4 border-t border-border/60 pt-2">
            <button
              type="button"
              aria-expanded={showMore}
              aria-controls="shift-more-options"
              onClick={() => {
                if (showMore) setCreatingTemplate(false);
                setMoreOpen(!showMore);
              }}
              className="flex min-h-[44px] w-full cursor-pointer touch-manipulation items-center justify-between gap-2 rounded-lg text-left text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>
                Mais opções
                {canRepeat && extraDates.length > 0 && (
                  <span className="ml-2 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-bold text-primary">
                    {extraDates.length} {extraDates.length === 1 ? "data extra" : "datas extras"}
                  </span>
                )}
              </span>
              {showMore ? (
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              )}
            </button>
            <div id="shift-more-options" hidden={!showMore}>
              {showMore && (
                <div className="grid gap-3 pt-2">
                  {canSaveTemplate && (
                    <fieldset disabled={busy || locked} className="grid gap-2">
                      <button type="button" aria-expanded={creatingTemplate} className="min-h-11 justify-self-start text-sm font-semibold text-primary" onClick={() => setCreatingTemplate(!creatingTemplate)}>
                        {creatingTemplate ? "Fechar cadastro de turno" : "Salvar estes dados como turno"}
                      </button>
                      {creatingTemplate && (
                        <div className="grid gap-3 rounded-xl border p-3">
                          <label className="grid gap-1 text-sm">Nome do turno
                            <Input maxLength={50} value={templateName} placeholder="Ex.: UTI Noite" onChange={(event) => setTemplateName(event.target.value)} />
                          </label>
                          <label className="grid gap-1 text-sm">Cor no calendário
                            <Select value={templateColor} onChange={(event) => setTemplateColor(event.target.value as TemplateColor)}>
                              {Object.keys(templateColors).map((color) => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}
                            </Select>
                          </label>
                          <Button type="button" variant="outline" className="min-h-11" onClick={() => void run(saveTemplate)}>Salvar turno</Button>
                        </div>
                      )}
                    </fieldset>
                  )}
                {canRepeat && !retry && (
                  <fieldset disabled={busy} className="border-t border-border pt-2">
                    <button
                      type="button"
                      id="repeat-toggle"
                      aria-expanded={repeatOpen}
                      aria-controls="repeat-panel"
                      onClick={() => setRepeatOpen((value) => !value)}
                      className="flex min-h-[44px] w-full cursor-pointer touch-manipulation items-center justify-between gap-2 rounded-lg text-left text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span>
                        Repetir em outras datas
                        {extraDates.length > 0 && (
                          <span className="ml-2 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-bold text-primary">
                            {extraDates.length}
                          </span>
                        )}
                      </span>
                      {repeatOpen ? (
                        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      )}
                    </button>
                    <div
                      id="repeat-panel"
                      role="region"
                      aria-labelledby="repeat-toggle"
                      className={cn(
                        "grid transition-[grid-template-rows,opacity] duration-[190ms] ease-out motion-reduce:transition-none",
                        repeatOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                      )}
                    >
                      <div className="overflow-hidden" inert={!repeatOpen}>
                        <RepeatDatesPicker
                          mainDate={dataValue}
                          selected={extraDates}
                          onChange={setExtraDates}
                          max={MAX_BULK_DATES}
                        />
                      </div>
                    </div>
                  </fieldset>
                )}
                </div>
              )}
            </div>
          </div>
        )}

        {conflicts.length > 0 && (
          <div
            role="status"
            data-testid="shift-conflict-warning"
            className="mt-5 flex items-start gap-3 rounded-xl border border-warning/50 bg-warning/10 p-3.5 text-sm text-foreground animate-in fade-in duration-200 motion-reduce:animate-none"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold">Horário em conflito</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {conflicts.length === 1 ? "Este horário bate com outro plantão seu." : "Estes horários batem com outros plantões seus."} Você
                ainda pode salvar, se for isso mesmo (ex.: sobreaviso).
              </p>
              <ul className="mt-2 space-y-1">
                {conflicts.slice(0, 5).map(({ data: candidateDate, shift: other }) => (
                  <li key={`${candidateDate}-${other.id}`} className="break-words text-xs font-medium">
                    {canRepeat && extraDates.length > 0 && (
                      <span className="text-muted-foreground">Em {formatDate(candidateDate)}: </span>
                    )}
                    {formatDate(other.data)} · {conflictPlaceName(other.place_id)} · {other.hora_inicio.slice(0, 5)}–
                    {other.hora_fim.slice(0, 5)}
                    {crossesMidnight(other.hora_inicio, other.hora_fim) && " (termina no dia seguinte)"}
                  </li>
                ))}
              </ul>
              {conflicts.length > 5 && (
                <p className="mt-1 text-xs text-muted-foreground">e mais {conflicts.length - 5}</p>
              )}
            </div>
          </div>
        )}

        {shift && !hasPaymentHistory && (
          <div className="mt-5 flex">
            <Button
              type="button"
              variant="destructive"
              size="default"
              disabled={busy}
              onClick={() => void run(remove)}
              className="min-h-[44px] w-full sm:w-auto"
            >
              <Trash2 className="size-4" />
              <span>Excluir plantão</span>
            </Button>
          </div>
        )}

        {/* Rodapé fixo: salvar sempre à mão, sem ficar sobre os campos. */}
        <div
          className={cn(
            "z-10 -mx-5 mt-4 border-t border-border bg-card px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6",
            pinFooter && "sticky bottom-0"
          )}
        >
          {isBecomingCanceled && confirmCancel && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive animate-in fade-in duration-200"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="size-5 shrink-0 mt-0.5 text-destructive" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-destructive">
                    Confirmar cancelamento do plantão?
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Marcar como cancelado indica que o plantão não foi realizado. Nenhuma obrigação financeira ou recebimento será gerado.
                  </p>
                </div>
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mb-3 max-h-24 overflow-y-auto text-sm font-medium text-destructive">
              {error}
            </p>
          )}

          {confirmDiscard && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 animate-in fade-in duration-200 motion-reduce:animate-none"
            >
              <p className="text-sm font-semibold text-destructive">Descartar alterações?</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                O que você preencheu neste formulário será perdido.
              </p>
              <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={discardAndClose}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  Descartar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  ref={keepEditingRef}
                  onClick={() => setConfirmDiscard(false)}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  Continuar editando
                </Button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-[1fr_2fr] gap-2 sm:flex sm:justify-end">
            {isBecomingCanceled && confirmCancel ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  disabled={busy}
                  onClick={() => setConfirmCancel(false)}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  Voltar
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  size="default"
                  disabled={busy}
                  className="min-h-[44px] w-full sm:w-auto font-semibold"
                >
                  {busy ? "Cancelando..." : "Confirmar cancelamento"}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  disabled={busy}
                  onClick={close}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  Fechar
                </Button>
                {bulkLabel ? (
                  <Button
                    type="submit"
                    size="default"
                    disabled={busy}
                    className="min-h-[44px] w-full sm:w-auto font-semibold"
                  >
                    {busy ? "Salvando..." : bulkLabel}
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    size="default"
                    disabled={busy}
                    className="min-h-[44px] w-full sm:w-auto font-semibold"
                  >
                    {busy ? "Salvando..." : isNewShift ? "Cadastrar plantão" : "Salvar alterações"}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

function RepeatDatesPicker({
  mainDate,
  selected,
  onChange,
  max,
}: {
  mainDate: string;
  selected: string[];
  onChange: (dates: string[]) => void;
  max: number;
}) {
  const [month, setMonth] = useState(() => {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(mainDate) ? new Date(`${mainDate}T12:00:00`) : new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  const cells = useMemo(() => {
    const start = month.getDay();
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return Array.from({ length: Math.ceil((start + count) / 7) * 7 }, (_, i) =>
      i < start || i >= start + count ? null : new Date(month.getFullYear(), month.getMonth(), i - start + 1)
    );
  }, [month]);

  const atLimit = selected.length >= max;

  function toggle(date: string) {
    onChange(
      selected.includes(date)
        ? selected.filter((item) => item !== date)
        : atLimit
          ? selected
          : [...selected, date].sort()
    );
  }

  return (
    <div className="pt-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Mês anterior das datas extras"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer touch-manipulation items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronLeft className="size-4" />
        </button>
        <p className="text-sm font-semibold text-foreground" aria-live="polite">
          {months[month.getMonth()]} {month.getFullYear()}
        </p>
        <button
          type="button"
          aria-label="Próximo mês das datas extras"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer touch-manipulation items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      <div className="mt-1 grid grid-cols-7 text-center text-xs font-bold uppercase text-muted-foreground">
        {weekShort.map((day, index) => (
          <span key={index} className="py-1">
            {day}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, index) => {
          if (!day) return <div key={`blank-${index}`} className="min-h-[44px]" aria-hidden="true" />;
          const date = iso(day);
          const isMain = date === mainDate;
          const isOn = selected.includes(date);
          return (
            <button
              key={date}
              type="button"
              disabled={isMain || (!isOn && atLimit)}
              aria-pressed={isMain ? true : isOn}
              aria-label={`${day.getDate()} de ${months[day.getMonth()]}${isMain ? ", data principal" : ""}`}
              onClick={() => toggle(date)}
              className={cn(
                "min-h-[44px] min-w-[44px] cursor-pointer touch-manipulation rounded-lg text-sm font-medium transition-colors duration-[190ms] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed",
                isMain
                  ? "border border-primary/50 bg-primary/10 font-bold text-foreground"
                  : isOn
                    ? "bg-primary font-bold text-primary-foreground"
                    : "text-foreground hover:bg-muted disabled:text-muted-foreground disabled:opacity-60"
              )}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex min-h-[44px] items-center justify-between gap-2 text-xs text-muted-foreground">
        <span aria-live="polite">
          {selected.length === 0
            ? "Toque nos dias para repetir este plantão."
            : `${selected.length} ${selected.length === 1 ? "data extra marcada" : "datas extras marcadas"} · máximo de ${max}`}
        </span>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="inline-flex min-h-[44px] cursor-pointer items-center px-2 font-semibold text-primary hover:underline"
          >
            Limpar
          </button>
        )}
      </div>
    </div>
  );
}
