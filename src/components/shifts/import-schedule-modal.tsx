"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Input, Select } from "@/components/ui/primitives";
import { InlinePlaceForm } from "@/components/shifts/inline-place-form";
import { useValuesHidden } from "@/components/privacy/hide-values-toggle";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { useBackGuard } from "@/lib/shifts/use-back-guard";
import { useNickname } from "@/lib/profile/use-nickname";
import { saveShiftWithObligation, type Shift } from "@/lib/shifts";
import { findShiftConflicts } from "@/lib/shifts/conflict";
import { newIdempotencyKey } from "@/lib/shifts/idempotency";
import type { ShiftTemplate } from "@/lib/shifts/templates";
import type { Place } from "@/lib/places";
import {
  readSpreadsheetFile,
  type SpreadsheetWorkbook,
} from "@/lib/imports/spreadsheet-reader";
import {
  annotateImportedShifts,
  ImportBatchSession,
  isValidHHMM,
  MAX_IMPORT_SHIFTS,
  normalizeSiglaKey,
  parseScheduleSheet,
  suggestProfessional,
  type ImportBatchFailure,
  type ImportBatchItem,
  type SiglaRule,
} from "@/lib/imports/schedule-parser";
import { deleteSiglaRule, saveSiglaRule, useSiglaMemory } from "@/lib/imports/siglas-storage";
import { cn } from "cn";

const MONTHS = [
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

const WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function formatDateBr(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  const wd = Number.isNaN(dt.getTime()) ? "" : ` · ${WEEKDAYS_SHORT[dt.getDay()]}`;
  return `${d}/${m}${wd}`;
}

type ItemOverride = {
  hora_inicio?: string;
  hora_fim?: string;
  place_id?: string | null;
  valor_previsto?: number | null;
};

type UnknownDraft = {
  hora_inicio: string;
  hora_fim: string;
  label: string;
};

export function ImportScheduleModal({
  year,
  monthIndex,
  shifts,
  places,
  templates,
  onPlaceCreated,
  onImported,
  onClose,
}: {
  year: number;
  monthIndex: number;
  shifts: readonly Shift[];
  places: readonly Place[];
  templates: readonly ShiftTemplate[];
  onPlaceCreated: (place: Place) => void;
  onImported: (created: Shift[]) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nickname = useNickname();
  const valuesHidden = useValuesHidden();
  const siglaMemory = useSiglaMemory();

  const [workbook, setWorkbook] = useState<SpreadsheetWorkbook | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [readingFile, setReadingFile] = useState(false);
  const [fileError, setFileError] = useState("");

  // Mês/Ano opcional (usado quando a planilha é grade 1..31 ou o usuário quer ajustar)
  const [overrideYear, setOverrideYear] = useState<number | null>(null);
  const [overrideMonthIndex, setOverrideMonthIndex] = useState<number | null>(null);

  // Filtro de profissional (quando a planilha traz várias pessoas)
  const [professionalFilter, setProfessionalFilter] = useState<string>("");
  const [professionalTouched, setProfessionalTouched] = useState(false);

  // Padrões da importação
  const [defaultPlaceId, setDefaultPlaceId] = useState<string>(() => (places.length === 1 ? places[0].id : ""));
  const [defaultValueText, setDefaultValueText] = useState<string>(() =>
    places.length === 1 && places[0].valor_padrao !== null ? String(places[0].valor_padrao) : "",
  );
  const [addingPlace, setAddingPlace] = useState(false);

  // Seleção e edições linha a linha
  const [selectionOverrides, setSelectionOverrides] = useState<Record<string, boolean>>({});
  const [itemOverrides, setItemOverrides] = useState<Record<string, ItemOverride>>({});
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  // Memória de siglas (novas + painel de regras salvas)
  const [unknownDrafts, setUnknownDrafts] = useState<Record<string, UnknownDraft>>({});
  const [showSiglaMemory, setShowSiglaMemory] = useState(false);
  const [newRuleCode, setNewRuleCode] = useState("");
  const [newRuleStart, setNewRuleStart] = useState("07:00");
  const [newRuleEnd, setNewRuleEnd] = useState("19:00");
  const [newRuleIgnore, setNewRuleIgnore] = useState(false);
  const [siglaFeedback, setSiglaFeedback] = useState("");

  // Salvamento em lote com idempotência
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [saveError, setSaveError] = useState("");
  const [failedItems, setFailedItems] = useState<ImportBatchFailure[]>([]);
  const [importedShifts, setImportedShifts] = useState<Shift[] | null>(null);
  const batchRef = useRef<ImportBatchSession<Shift> | null>(null);

  // Teclado virtual no celular: mantém o botão de importar sempre visível
  const [viewport, setViewport] = useState<{ bottomInset: number; topInset: number; height: number | null }>({
    bottomInset: 0,
    topInset: 0,
    height: null,
  });

  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const sync = () => {
      const topInset = Math.max(0, Math.round(vv.offsetTop));
      const bottomInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setViewport({ bottomInset, topInset, height: Math.round(vv.height) });
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const handleClose = useCallback(() => {
    if (saving) return;
    batchRef.current?.discard();
    batchRef.current = null;
    onClose();
  }, [saving, onClose]);

  useFocusTrap(true, dialogRef);

  // Liga o guard do botão Voltar 1 tick após montar (evita consumo duplo no React StrictMode).
  const [guardBack, setGuardBack] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setGuardBack(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useBackGuard(guardBack, handleClose);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose]);

  const activeSheet = workbook?.sheets[sheetIndex] ?? null;

  // Passo inicial sem filtro para descobrir todos os profissionais e sugerir pelo apelido
  const baseParsed = useMemo(() => {
    if (!activeSheet) return null;
    return parseScheduleSheet(activeSheet.rows, {
      sheetName: activeSheet.name,
      fallbackYear: year,
      fallbackMonthIndex: monthIndex,
      overrideYear,
      overrideMonthIndex,
      siglaMemory,
      templates,
    });
  }, [activeSheet, year, monthIndex, overrideYear, overrideMonthIndex, siglaMemory, templates]);

  const suggestedProf = useMemo(() => {
    if (!baseParsed) return null;
    return suggestProfessional(baseParsed.professionals, nickname);
  }, [baseParsed, nickname]);

  const effectiveProfessional = professionalTouched
    ? professionalFilter.trim() || null
    : suggestedProf ?? (baseParsed?.professionals.length === 1 ? baseParsed.professionals[0] : null);

  const parsed = useMemo(() => {
    if (!activeSheet) return null;
    return parseScheduleSheet(activeSheet.rows, {
      sheetName: activeSheet.name,
      fallbackYear: year,
      fallbackMonthIndex: monthIndex,
      overrideYear,
      overrideMonthIndex,
      professionalFilter: effectiveProfessional,
      siglaMemory,
      templates,
    });
  }, [
    activeSheet,
    year,
    monthIndex,
    overrideYear,
    overrideMonthIndex,
    effectiveProfessional,
    siglaMemory,
    templates,
  ]);

  const annotated = useMemo(() => {
    if (!parsed) return [];
    return annotateImportedShifts(parsed.shifts, shifts, places, findShiftConflicts);
  }, [parsed, shifts, places]);

  const defaultValueNumber = useMemo(() => {
    const clean = defaultValueText.trim().replace(",", ".");
    if (clean === "") return null;
    const n = Number(clean);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }, [defaultValueText]);

  const resolvedRows = useMemo(() => {
    return annotated.map((row) => {
      const ov = itemOverrides[row.id];
      const hora_inicio = ov?.hora_inicio ?? row.hora_inicio;
      const hora_fim = ov?.hora_fim ?? row.hora_fim;
      const place_id = ov?.place_id !== undefined ? ov.place_id : row.placeId ?? (defaultPlaceId || null);
      const valor_previsto =
        ov?.valor_previsto !== undefined
          ? ov.valor_previsto
          : row.valor_previsto !== null
          ? row.valor_previsto
          : defaultValueNumber;
      const selected =
        selectionOverrides[row.id] !== undefined ? selectionOverrides[row.id] : !row.isDuplicate;
      return {
        ...row,
        hora_inicio,
        hora_fim,
        place_id,
        valor_previsto,
        selected,
      };
    });
  }, [annotated, itemOverrides, defaultPlaceId, defaultValueNumber, selectionOverrides]);

  const selectedRows = useMemo(() => resolvedRows.filter((r) => r.selected), [resolvedRows]);
  const duplicateCount = useMemo(() => resolvedRows.filter((r) => r.isDuplicate).length, [resolvedRows]);
  const conflictCount = useMemo(
    () => selectedRows.filter((r) => !r.isDuplicate && r.conflicts.length > 0).length,
    [selectedRows],
  );
  const missingPlaceCount = useMemo(
    () => selectedRows.filter((r) => !r.place_id).length,
    [selectedRows],
  );
  const overLimit = selectedRows.length > MAX_IMPORT_SHIFTS;

  const placeNameById = useMemo(() => new Map(places.map((p) => [p.id, p.nome])), [places]);

  async function onFilePicked(file: File | null | undefined) {
    if (!file) return;
    setReadingFile(true);
    setFileError("");
    setSaveError("");
    setFailedItems([]);
    setImportedShifts(null);
    batchRef.current?.discard();
    batchRef.current = null;

    try {
      const wb = await readSpreadsheetFile(file);
      setWorkbook(wb);
      setSheetIndex(0);
      setOverrideYear(null);
      setOverrideMonthIndex(null);
      setProfessionalFilter("");
      setProfessionalTouched(false);
      setSelectionOverrides({});
      setItemOverrides({});
      setEditingItemId(null);
      setUnknownDrafts({});
    } catch (error) {
      setWorkbook(null);
      setFileError(error instanceof Error ? error.message : "Não foi possível ler essa planilha.");
    } finally {
      setReadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleDefaultPlaceChange(nextPlaceId: string) {
    setDefaultPlaceId(nextPlaceId);
    const chosen = places.find((p) => p.id === nextPlaceId);
    if (chosen && chosen.valor_padrao !== null && defaultValueText.trim() === "") {
      setDefaultValueText(String(chosen.valor_padrao));
    }
  }

  function getUnknownDraft(code: string): UnknownDraft {
    return unknownDrafts[code] ?? { hora_inicio: "07:00", hora_fim: "19:00", label: code };
  }

  function saveUnknownSigla(code: string, ignore: boolean) {
    const draft = getUnknownDraft(code);
    if (!ignore && (!isValidHHMM(draft.hora_inicio) || !isValidHHMM(draft.hora_fim))) {
      setSiglaFeedback("Informe horários válidos no formato HH:MM.");
      return;
    }
    const rule: SiglaRule = {
      code,
      label: ignore ? "Folga / ignorar" : draft.label.trim() || code,
      hora_inicio: ignore ? "" : draft.hora_inicio,
      hora_fim: ignore ? "" : draft.hora_fim,
      ignore,
    };
    saveSiglaRule(rule);
    setSiglaFeedback(
      ignore
        ? `Sigla "${code}" salva como folga e lembrada nos próximos meses.`
        : `Sigla "${code}" (${draft.hora_inicio}–${draft.hora_fim}) salva na memória.`,
    );
  }

  function addCustomRule() {
    const code = normalizeSiglaKey(newRuleCode);
    if (!code) {
      setSiglaFeedback("Digite a sigla (ex.: SD, UTI-D, P12).");
      return;
    }
    if (!newRuleIgnore && (!isValidHHMM(newRuleStart) || !isValidHHMM(newRuleEnd))) {
      setSiglaFeedback("Informe horários válidos no formato HH:MM.");
      return;
    }
    saveSiglaRule({
      code,
      label: newRuleIgnore ? "Folga / ignorar" : `${code} (${newRuleStart}–${newRuleEnd})`,
      hora_inicio: newRuleIgnore ? "" : newRuleStart,
      hora_fim: newRuleIgnore ? "" : newRuleEnd,
      ignore: newRuleIgnore,
    });
    setNewRuleCode("");
    setNewRuleIgnore(false);
    setSiglaFeedback(`Sigla "${code}" salva e lembrada para futuras importações.`);
  }

  async function executeImport(isRetry = false) {
    setSaveError("");
    if (!isRetry) {
      if (selectedRows.length === 0) {
        setSaveError("Marque pelo menos um plantão para importar.");
        return;
      }
      if (missingPlaceCount > 0) {
        setSaveError("Escolha o local padrão acima (ou um local em cada linha) antes de importar.");
        return;
      }
      if (overLimit) {
        setSaveError(`Selecione no máximo ${MAX_IMPORT_SHIFTS} plantões por importação.`);
        return;
      }
    }

    const session =
      isRetry && batchRef.current?.isActive
        ? batchRef.current
        : (batchRef.current = new ImportBatchSession<Shift>(newIdempotencyKey));

    const items: ImportBatchItem[] | undefined = isRetry
      ? undefined
      : selectedRows.map((row) => ({
          id: row.id,
          data: row.data,
          hora_inicio: row.hora_inicio,
          hora_fim: row.hora_fim,
          place_id: row.place_id!,
          valor_previsto: row.valor_previsto,
          template_id: row.templateId,
        }));

    setSaving(true);
    const totalCount = items ? items.length : session.pendingItems.length;
    setProgress({ done: 0, total: totalCount });

    try {
      const result = await session.run(
        (item, key) =>
          saveShiftWithObligation(null, {
            place_id: item.place_id,
            data: item.data,
            hora_inicio: item.hora_inicio,
            hora_fim: item.hora_fim,
            valor_previsto: item.valor_previsto,
            status: "agendado",
            template_id: item.template_id ?? undefined,
            data_prevista: null,
            responsavel_place_id: null,
            responsavel_contact_id: null,
            idempotency_key: key,
          }),
        items,
        (done, total) => setProgress({ done, total }),
      );

      if (result.saved.length > 0) {
        onImported(result.saved.map((entry) => entry.result));
      }

      if (!result.complete) {
        setFailedItems(result.failed);
        setSaveError(
          `${result.saved.length} plantão(ões) importado(s). ${result.failed.length} falharam: ${result.failed[0].message}`,
        );
      } else {
        setFailedItems([]);
        setImportedShifts(result.saved.map((entry) => entry.result));
        batchRef.current?.discard();
        batchRef.current = null;
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Erro ao importar os plantões.");
    } finally {
      setSaving(false);
    }
  }

  const savedRulesList = useMemo(
    () => Object.values(siglaMemory).sort((a, b) => a.code.localeCompare(b.code)),
    [siglaMemory],
  );

  const effectiveYear = parsed?.detectedYear ?? year;
  const effectiveMonthIndex = parsed?.detectedMonthIndex ?? monthIndex;
  const yearOptions = useMemo(() => {
    const base = new Date().getFullYear();
    return [base - 1, base, base + 1, base + 2];
  }, []);

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
      style={
        viewport.bottomInset > 0 || viewport.topInset > 0
          ? { paddingBottom: `${viewport.bottomInset}px`, paddingTop: `${viewport.topInset}px` }
          : undefined
      }
      onClick={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={
          viewport.height && viewport.bottomInset > 0
            ? { maxHeight: `${Math.max(280, viewport.height - 16)}px` }
            : undefined
        }
        className="max-h-folha flex w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-border/70 bg-card text-foreground shadow-xl sm:rounded-2xl"
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <FileSpreadsheet className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-base font-bold tracking-tight sm:text-lg">
                Importar escala do Excel
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                {workbook ? workbook.fileName : "Planilhas .xlsx, .xls ou .csv · leitura local grátis"}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={saving}
            aria-label="Fechar importação"
            onClick={handleClose}
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Input oculto de arquivo */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
            className="sr-only"
            onChange={(event) => void onFilePicked(event.target.files?.[0])}
          />

          {/* Estado final: importação concluída */}
          {importedShifts ? (
            <div className="space-y-4 py-6 text-center">
              <div className="mx-auto inline-flex size-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold tracking-tight">
                  {importedShifts.length === 1
                    ? "1 plantão importado com sucesso"
                    : `${importedShifts.length} plantões importados com sucesso`}
                </h3>
                <p className="text-sm text-muted-foreground">
                  Todos entraram como <strong>Agendado</strong> na sua Agenda. Quando realizar cada um, é só confirmar na ficha.
                </p>
              </div>
              <div className="flex justify-center pt-2">
                <Button type="button" onClick={handleClose} className="min-h-[44px] rounded-xl px-6 font-semibold">
                  Ver na Agenda
                </Button>
              </div>
            </div>
          ) : !workbook ? (
            /* Passo 1: Escolher arquivo */
            <div className="space-y-4">
              <button
                type="button"
                disabled={readingFile}
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[156px] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-border/80 bg-muted/20 p-6 text-center transition-colors hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Upload className="size-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    {readingFile ? "Lendo planilha..." : "Escolher arquivo Excel (.xlsx, .xls ou .csv)"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Aceita escala em lista ou grade mensal de hospital (até 5 MB)
                  </p>
                </div>
              </button>

              {fileError && (
                <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {fileError}
                </div>
              )}

              <div className="space-y-2 rounded-2xl border border-border/60 bg-muted/20 p-4 text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">Como funciona:</p>
                <ul className="space-y-1.5 leading-relaxed">
                  <li>• <strong>Privado e grátis:</strong> a planilha é lida direto no seu aparelho, sem enviar o arquivo para fora.</li>
                  <li>• <strong>Siglas reconhecidas:</strong> SD, SN, 24h, M, T, Folga, DSR, horários (07:00–19:00) e os seus turnos salvos.</li>
                  <li>• <strong>Conferência antes de salvar:</strong> nada entra na Agenda sem você revisar; duplicados já vêm desmarcados.</li>
                </ul>
              </div>

              <p className="text-center text-xs text-muted-foreground">
                Recebeu a escala em PDF, foto ou mensagem no WhatsApp? A importação com IA chega na próxima atualização.
              </p>
            </div>
          ) : (
            /* Passo 2 e 3: Filtros, siglas e conferência */
            <>
              {/* Barra de arquivo / aba / mês */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-muted/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  {workbook.sheets.length > 1 && (
                    <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <span>Aba:</span>
                      <Select
                        aria-label="Aba da planilha"
                        value={String(sheetIndex)}
                        onChange={(event) => {
                          setSheetIndex(Number(event.target.value));
                          setSelectionOverrides({});
                          setItemOverrides({});
                          setProfessionalTouched(false);
                          setProfessionalFilter("");
                        }}
                        className="h-9 min-h-[36px] w-auto rounded-lg px-2.5 text-xs"
                      >
                        {workbook.sheets.map((s, idx) => (
                          <option key={`${s.name}-${idx}`} value={idx}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </label>
                  )}

                  {(parsed?.layout === "grid_rows" || parsed?.layout === "grid_columns" || parsed?.monthSource === "fallback") && (
                    <div className="flex items-center gap-1.5">
                      <Select
                        aria-label="Mês da escala"
                        value={String(effectiveMonthIndex)}
                        onChange={(event) => {
                          setOverrideMonthIndex(Number(event.target.value));
                          if (overrideYear === null) setOverrideYear(effectiveYear);
                          setSelectionOverrides({});
                        }}
                        className="h-9 min-h-[36px] w-auto rounded-lg px-2.5 text-xs"
                      >
                        {MONTHS.map((label, idx) => (
                          <option key={label} value={idx}>
                            {label}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label="Ano da escala"
                        value={String(effectiveYear)}
                        onChange={(event) => {
                          setOverrideYear(Number(event.target.value));
                          if (overrideMonthIndex === null) setOverrideMonthIndex(effectiveMonthIndex);
                          setSelectionOverrides({});
                        }}
                        className="h-9 min-h-[36px] w-auto rounded-lg px-2.5 text-xs tabular-nums"
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[36px] rounded-lg text-xs font-semibold"
                >
                  <RefreshCw className="size-3.5" /> Trocar arquivo
                </Button>
              </div>

              {/* Filtro de profissional (quando há mais de 1 nome na escala) */}
              {baseParsed && baseParsed.professionals.length > 1 && (
                <div className="space-y-2.5 rounded-2xl border border-border/60 bg-card p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="import-prof-filter" className="text-xs font-semibold text-foreground">
                      Qual é o seu nome nessa escala?
                    </label>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {baseParsed.professionals.length} nomes encontrados
                    </span>
                  </div>
                  <Input
                    id="import-prof-filter"
                    value={professionalTouched ? professionalFilter : effectiveProfessional ?? ""}
                    placeholder="Digite seu nome ou toque em uma sugestão abaixo"
                    onChange={(event) => {
                      setProfessionalTouched(true);
                      setProfessionalFilter(event.target.value);
                      setSelectionOverrides({});
                    }}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {baseParsed.professionals.slice(0, 12).map((name) => {
                      const active = effectiveProfessional === name;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => {
                            setProfessionalTouched(true);
                            setProfessionalFilter(name);
                            setSelectionOverrides({});
                          }}
                          className={cn(
                            "min-h-[36px] rounded-xl border px-3 py-1 text-xs font-medium transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border/70 bg-muted/30 text-foreground hover:bg-muted",
                          )}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Siglas novas encontradas */}
              {parsed && parsed.unknownSiglas.length > 0 && (
                <div className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-foreground">
                        Siglas novas encontradas ({parsed.unknownSiglas.length})
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Diga o horário de cada sigla uma única vez — o app guarda na memória para os próximos meses.
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {parsed.unknownSiglas.map((item) => {
                      const draft = getUnknownDraft(item.code);
                      return (
                        <div
                          key={item.code}
                          className="space-y-2 rounded-xl border border-border/60 bg-card p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                              <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300">
                                {item.code}
                              </Badge>
                              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                                {item.count} {item.count === 1 ? "vez" : "vezes"}
                              </span>
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => saveUnknownSigla(item.code, true)}
                              className="min-h-[36px] rounded-lg text-xs text-muted-foreground"
                            >
                              É folga (ignorar)
                            </Button>
                          </div>
                          <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                            <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                              <span>Início</span>
                              <Input
                                type="time"
                                value={draft.hora_inicio}
                                onChange={(event) =>
                                  setUnknownDrafts((prev) => ({
                                    ...prev,
                                    [item.code]: { ...draft, hora_inicio: event.target.value },
                                  }))
                                }
                              />
                            </label>
                            <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                              <span>Fim</span>
                              <Input
                                type="time"
                                value={draft.hora_fim}
                                onChange={(event) =>
                                  setUnknownDrafts((prev) => ({
                                    ...prev,
                                    [item.code]: { ...draft, hora_fim: event.target.value },
                                  }))
                                }
                              />
                            </label>
                            <Button
                              type="button"
                              onClick={() => saveUnknownSigla(item.code, false)}
                              className="min-h-[44px] rounded-xl px-3 text-xs font-semibold"
                            >
                              <BookmarkCheck className="size-3.5" /> Salvar
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Painel recolhível de Memória de Siglas */}
              <div className="rounded-2xl border border-border/60 bg-card">
                <button
                  type="button"
                  onClick={() => setShowSiglaMemory((v) => !v)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-foreground"
                >
                  <span className="inline-flex items-center gap-2">
                    <BookmarkCheck className="size-4 text-primary" aria-hidden="true" />
                    <span>Memória de siglas ({savedRulesList.length} personalizada{savedRulesList.length === 1 ? "" : "s"})</span>
                  </span>
                  {showSiglaMemory ? <ChevronUp className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
                </button>

                {showSiglaMemory && (
                  <div className="space-y-3 border-t border-border/60 p-3.5">
                    <p className="text-xs text-muted-foreground">
                      Personalize qualquer sigla do seu hospital (ex.: se o <strong>SD</strong> aí for 08:00–20:00). Fica salvo neste aparelho.
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                        <span>Sigla</span>
                        <Input
                          placeholder="Ex.: SD"
                          value={newRuleCode}
                          onChange={(event) => setNewRuleCode(event.target.value)}
                        />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                        <span>Início</span>
                        <Input
                          type="time"
                          disabled={newRuleIgnore}
                          value={newRuleStart}
                          onChange={(event) => setNewRuleStart(event.target.value)}
                        />
                      </label>
                      <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                        <span>Fim</span>
                        <Input
                          type="time"
                          disabled={newRuleIgnore}
                          value={newRuleEnd}
                          onChange={(event) => setNewRuleEnd(event.target.value)}
                        />
                      </label>
                      <div className="flex items-end">
                        <Button
                          type="button"
                          onClick={addCustomRule}
                          className="min-h-[44px] w-full rounded-xl text-xs font-semibold"
                        >
                          Salvar sigla
                        </Button>
                      </div>
                    </div>
                    <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={newRuleIgnore}
                        onChange={(event) => setNewRuleIgnore(event.target.checked)}
                        className="size-4 rounded accent-primary"
                      />
                      <span>Ignorar esta sigla (folga / ausência)</span>
                    </label>

                    {savedRulesList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {savedRulesList.map((rule) => (
                          <span
                            key={rule.code}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border/70 bg-muted/30 px-2.5 py-1 text-xs"
                          >
                            <strong>{rule.code}</strong>
                            <span className="tabular-nums text-muted-foreground">
                              {rule.ignore ? "Folga" : `${rule.hora_inicio}–${rule.hora_fim}`}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remover regra ${rule.code}`}
                              onClick={() => deleteSiglaRule(rule.code)}
                              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {siglaFeedback && (
                <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {siglaFeedback}
                </p>
              )}

              {/* Local e valor padrão */}
              <div className="space-y-3 rounded-2xl border border-border/60 bg-card p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Local e valor padrão da importação</span>
                  {!addingPlace && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setAddingPlace(true)}
                      className="min-h-[36px] rounded-lg text-xs font-semibold text-primary"
                    >
                      <Plus className="size-3.5" /> Novo local
                    </Button>
                  )}
                </div>

                {addingPlace ? (
                  <InlinePlaceForm
                    onCreated={(place) => {
                      onPlaceCreated(place);
                      setDefaultPlaceId(place.id);
                      if (place.valor_padrao !== null && defaultValueText.trim() === "") {
                        setDefaultValueText(String(place.valor_padrao));
                      }
                      setAddingPlace(false);
                    }}
                    onCancel={places.length > 0 ? () => setAddingPlace(false) : undefined}
                  />
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      <span>Local dos plantões</span>
                      <Select
                        aria-label="Local padrão dos plantões"
                        value={defaultPlaceId}
                        onChange={(event) => handleDefaultPlaceChange(event.target.value)}
                      >
                        <option value="">Selecione um local...</option>
                        {places.map((place) => (
                          <option key={place.id} value={place.id}>
                            {place.nome}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                      <span>Valor previsto padrão (R$, opcional)</span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        placeholder="Ex.: 1200"
                        value={defaultValueText}
                        onChange={(event) => setDefaultValueText(event.target.value)}
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Avisos do parser */}
              {parsed && parsed.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                  {parsed.warnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                </div>
              )}

              {/* Lista de conferência */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-foreground tabular-nums">
                    Conferência ({selectedRows.length} de {resolvedRows.length} selecionado{selectedRows.length === 1 ? "" : "s"})
                    {parsed && parsed.ignoredCount > 0 && (
                      <span className="ml-1.5 font-normal text-muted-foreground">
                        · {parsed.ignoredCount} folga{parsed.ignoredCount === 1 ? "" : "s"} ignorada{parsed.ignoredCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                  {resolvedRows.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          resolvedRows.forEach((r) => {
                            next[r.id] = !r.isDuplicate;
                          });
                          setSelectionOverrides(next);
                        }}
                        className="min-h-[36px] rounded-lg text-xs"
                      >
                        Marcar novos
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const next: Record<string, boolean> = {};
                          resolvedRows.forEach((r) => {
                            next[r.id] = false;
                          });
                          setSelectionOverrides(next);
                        }}
                        className="min-h-[36px] rounded-lg text-xs text-muted-foreground"
                      >
                        Desmarcar
                      </Button>
                    </div>
                  )}
                </div>

                {resolvedRows.length === 0 ? (
                  <div className="rounded-2xl border border-border/60 bg-muted/20 p-5 text-center text-xs text-muted-foreground">
                    Nenhum plantão pronto nesta visualização ainda. Confira o nome selecionado ou configure as siglas acima.
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {resolvedRows.map((row) => {
                      const isEditing = editingItemId === row.id;
                      const resolvedPlaceName = row.place_id
                        ? placeNameById.get(row.place_id) ?? row.placeName ?? "Local"
                        : row.placeName ?? "Sem local definido";

                      return (
                        <li
                          key={row.id}
                          className={cn(
                            "rounded-2xl border p-3 transition-colors",
                            row.selected
                              ? "border-border/70 bg-card"
                              : "border-border/40 bg-muted/20 opacity-75",
                          )}
                        >
                          <div className="flex items-start gap-2.5">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={row.selected}
                              aria-label={`Selecionar plantão de ${formatDateBr(row.data)}`}
                              onClick={() =>
                                setSelectionOverrides((prev) => ({
                                  ...prev,
                                  [row.id]: !row.selected,
                                }))
                              }
                              className={cn(
                                "mt-0.5 inline-flex size-11 shrink-0 items-center justify-center rounded-xl border transition-colors",
                                row.selected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background text-transparent",
                              )}
                            >
                              <Check className="size-4" aria-hidden="true" />
                            </button>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold tabular-nums text-foreground">
                                  {formatDateBr(row.data)}
                                </span>
                                <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                                  {row.hora_inicio}–{row.hora_fim}
                                </span>
                                {row.sourceCode && (
                                  <Badge className="bg-muted text-muted-foreground">
                                    {row.sourceCode}
                                  </Badge>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                                <span className={cn(!row.place_id && "font-medium text-amber-700 dark:text-amber-300")}>
                                  {resolvedPlaceName}
                                </span>
                                {row.valor_previsto !== null && (
                                  <span className="valor-sensivel font-medium tabular-nums text-foreground">
                                    {valuesHidden ? "R$ ••••" : brl.format(row.valor_previsto)}
                                  </span>
                                )}
                              </div>

                              {row.isDuplicate && (
                                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                  <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                                  Já existe na agenda (desmarcado para não duplicar)
                                </p>
                              )}

                              {!row.isDuplicate && row.conflicts.length > 0 && (
                                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                  <AlertTriangle className="size-3.5 shrink-0" />
                                  Conflito com plantão das {row.conflicts[0].shift.hora_inicio.slice(0, 5)}–{row.conflicts[0].shift.hora_fim.slice(0, 5)}
                                </p>
                              )}
                            </div>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Editar plantão de ${formatDateBr(row.data)}`}
                              onClick={() => setEditingItemId(isEditing ? null : row.id)}
                              className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl text-muted-foreground"
                            >
                              <Pencil className="size-4" />
                            </Button>
                          </div>

                          {isEditing && (
                            <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-border/50 pt-3 sm:grid-cols-4">
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                <span>Início</span>
                                <Input
                                  type="time"
                                  value={row.hora_inicio}
                                  onChange={(event) =>
                                    setItemOverrides((prev) => ({
                                      ...prev,
                                      [row.id]: { ...prev[row.id], hora_inicio: event.target.value },
                                    }))
                                  }
                                />
                              </label>
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                <span>Fim</span>
                                <Input
                                  type="time"
                                  value={row.hora_fim}
                                  onChange={(event) =>
                                    setItemOverrides((prev) => ({
                                      ...prev,
                                      [row.id]: { ...prev[row.id], hora_fim: event.target.value },
                                    }))
                                  }
                                />
                              </label>
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                <span>Local</span>
                                <Select
                                  value={row.place_id ?? ""}
                                  onChange={(event) =>
                                    setItemOverrides((prev) => ({
                                      ...prev,
                                      [row.id]: { ...prev[row.id], place_id: event.target.value || null },
                                    }))
                                  }
                                >
                                  <option value="">Padrão</option>
                                  {places.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.nome}
                                    </option>
                                  ))}
                                </Select>
                              </label>
                              <label className="grid gap-1 text-[11px] font-medium text-muted-foreground">
                                <span>Valor (R$)</span>
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="0.01"
                                  value={row.valor_previsto ?? ""}
                                  onChange={(event) => {
                                    const raw = event.target.value.trim();
                                    const num = raw === "" ? null : Number(raw);
                                    setItemOverrides((prev) => ({
                                      ...prev,
                                      [row.id]: {
                                        ...prev[row.id],
                                        valor_previsto:
                                          num !== null && Number.isFinite(num) && num >= 0 ? num : null,
                                      },
                                    }));
                                  }}
                                />
                              </label>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>

        {/* Rodapé fixo com progresso e ação principal */}
        {workbook && !importedShifts && (
          <div className="space-y-2.5 border-t border-border/60 bg-card px-5 py-3.5">
            {saving && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-medium tabular-nums text-muted-foreground">
                  <span>Salvando plantões...</span>
                  <span>
                    {progress.done} de {progress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-200"
                    style={{
                      width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {saveError && (
              <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {saveError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
              <span>
                {duplicateCount > 0 ? `${duplicateCount} duplicado${duplicateCount === 1 ? "" : "s"}` : "Sem duplicados"}
                {conflictCount > 0 ? ` · ${conflictCount} conflito${conflictCount === 1 ? "" : "s"}` : ""}
              </span>
              {overLimit && (
                <span className="font-semibold text-destructive">
                  Limite de {MAX_IMPORT_SHIFTS} plantões por vez
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={handleClose}
                className="min-h-[44px] rounded-xl border-border/70 px-4"
              >
                Cancelar
              </Button>
              {failedItems.length > 0 ? (
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => void executeImport(true)}
                  className="min-h-[44px] flex-1 rounded-xl font-semibold"
                >
                  Tentar {failedItems.length} pendente{failedItems.length === 1 ? "" : "s"} novamente
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={saving || selectedRows.length === 0 || missingPlaceCount > 0 || overLimit}
                  onClick={() => void executeImport(false)}
                  className="min-h-[44px] flex-1 rounded-xl font-semibold"
                >
                  {saving
                    ? "Importando..."
                    : selectedRows.length === 0
                    ? "Selecione plantões para importar"
                    : `Importar ${selectedRows.length} ${selectedRows.length === 1 ? "plantão" : "plantões"}`}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modalContent, document.body);
}
