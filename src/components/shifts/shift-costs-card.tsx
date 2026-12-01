"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Info, Moon, Pencil, Plus, RefreshCw, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Input, Skeleton } from "@/components/ui/primitives";
import type { Shift } from "@/lib/shifts";
import { getShiftCosts, saveShiftCosts } from "@/lib/shifts/costs-dal";
import { calculateShiftCosts, EMPTY_SHIFT_COSTS, type ShiftCosts } from "@/lib/shifts/costs";
import { cn } from "cn";

/* Limites de validação (a UI barra valores absurdos antes de chegar ao banco). */
const MAX_MONEY = 9_999_999_999.99; // R$ por campo
const MAX_PERCENT = 1000; // % de adicional

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

type FieldKey = "transport" | "meals" | "deductions" | "nightPercent" | "holidayPercent" | "holidayHours";
type FormState = Record<FieldKey, string>;
type FieldErrors = Partial<Record<FieldKey, string>>;

const EMPTY_FORM: FormState = {
  transport: "",
  meals: "",
  deductions: "",
  nightPercent: "",
  holidayPercent: "",
  holidayHours: "",
};

const FIELD_ORDER: readonly FieldKey[] = [
  "transport",
  "meals",
  "deductions",
  "nightPercent",
  "holidayPercent",
  "holidayHours",
];

const hhmm = (value: string) => value.slice(0, 5);

function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}min`;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

function numberToField(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "";
  return String(Math.round(value * 100) / 100).replace(".", ",");
}

function minutesToField(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m === 0 ? String(h) : `${h}:${String(m).padStart(2, "0")}`;
}

function costsToForm(costs: ShiftCosts | null): FormState {
  if (!costs) return EMPTY_FORM;
  return {
    transport: numberToField(costs.transport),
    meals: numberToField(costs.meals),
    deductions: numberToField(costs.deductions),
    nightPercent: numberToField(costs.nightPercent),
    holidayPercent: numberToField(costs.holidayPercent),
    holidayHours: minutesToField(costs.holidayMinutes),
  };
}

type Parsed = { ok: true; value: number } | { ok: false; error: string };

/**
 * Lê número digitado no padrão brasileiro. Vazio vale 0 (nenhuma taxa presumida).
 * Com vírgula, os pontos são separadores de milhar ("1.234,56"); sem vírgula,
 * um ponto único é decimal ("12.5").
 */
function parseDecimal(raw: string, max: number, label: string, unit: "R$" | "%"): Parsed {
  const text = raw.trim().replace(/\s+/g, "");
  if (text === "") return { ok: true, value: 0 };
  let normalized = text;
  if (text.includes(",")) normalized = text.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return { ok: false, error: `${label}: use só números, sem sinal (ex.: 12,50).` };
  }
  const decimals = normalized.split(".")[1]?.length ?? 0;
  if (decimals > 2) return { ok: false, error: `${label}: use no máximo 2 casas decimais.` };
  const value = Number(normalized);
  if (!Number.isFinite(value)) return { ok: false, error: `${label}: valor inválido.` };
  if (value > max) {
    const limit = unit === "R$" ? brl.format(max) : `${max}%`;
    return { ok: false, error: `${label}: o máximo é ${limit}.` };
  }
  return { ok: true, value: Math.round(value * 100) / 100 };
}

/** Horas em feriado: "6", "6,5" ou "6:30" → minutos inteiros. */
function parseHolidayMinutes(raw: string, maxMinutes: number): Parsed {
  const label = "Horas em feriado";
  const text = raw.trim().replace(/\s+/g, "");
  if (text === "") return { ok: true, value: 0 };
  let minutes: number;
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  if (clock) {
    minutes = Number(clock[1]) * 60 + Number(clock[2]);
  } else {
    const hours = parseDecimal(text, 24, label, "R$");
    if (!hours.ok) return { ok: false, error: `${label}: use horas (6), decimais (6,5) ou horas e minutos (6:30).` };
    minutes = Math.round(hours.value * 60);
  }
  if (!Number.isInteger(minutes) || minutes < 0) return { ok: false, error: `${label}: valor inválido.` };
  if (minutes > maxMinutes) {
    return {
      ok: false,
      error:
        maxMinutes > 0
          ? `${label}: não pode passar da duração do plantão (${formatDuration(maxMinutes)}).`
          : `${label}: confira o horário do plantão antes de informar horas em feriado.`,
    };
  }
  return { ok: true, value: minutes };
}

function parseForm(
  form: FormState,
  maxHolidayMinutes: number,
): { ok: true; costs: ShiftCosts } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const transport = parseDecimal(form.transport, MAX_MONEY, "Transporte", "R$");
  const meals = parseDecimal(form.meals, MAX_MONEY, "Alimentação", "R$");
  const deductions = parseDecimal(form.deductions, MAX_MONEY, "Descontos", "R$");
  const nightPercent = parseDecimal(form.nightPercent, MAX_PERCENT, "Adicional noturno", "%");
  const holidayPercent = parseDecimal(form.holidayPercent, MAX_PERCENT, "Adicional de feriado", "%");
  const holidayMinutes = parseHolidayMinutes(form.holidayHours, maxHolidayMinutes);

  if (!transport.ok) errors.transport = transport.error;
  if (!meals.ok) errors.meals = meals.error;
  if (!deductions.ok) errors.deductions = deductions.error;
  if (!nightPercent.ok) errors.nightPercent = nightPercent.error;
  if (!holidayPercent.ok) errors.holidayPercent = holidayPercent.error;
  if (!holidayMinutes.ok) errors.holidayHours = holidayMinutes.error;

  if (
    !transport.ok ||
    !meals.ok ||
    !deductions.ok ||
    !nightPercent.ok ||
    !holidayPercent.ok ||
    !holidayMinutes.ok
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    costs: {
      transport: transport.value,
      meals: meals.value,
      deductions: deductions.value,
      nightPercent: nightPercent.value,
      holidayPercent: holidayPercent.value,
      holidayMinutes: holidayMinutes.value,
    },
  };
}

/* ------------------------------------------------------------------ */

export function ShiftCostsCardSkeleton() {
  return (
    <Card
      role="status"
      aria-busy="true"
      aria-label="Carregando custos e adicionais..."
      className="space-y-4 border-border/60 p-5 shadow-none"
    >
      <div className="flex items-start gap-3">
        <Skeleton className="size-10 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-48 rounded-md" />
          <Skeleton className="h-3 w-full max-w-xs rounded" />
        </div>
      </div>
      <div className="space-y-2.5 rounded-2xl border border-border/60 bg-muted/20 p-4">
        <Skeleton className="h-4 w-full rounded" />
        <Skeleton className="h-4 w-full rounded" />
        <Skeleton className="h-4 w-2/3 rounded" />
      </div>
      <Skeleton className="h-11 w-full rounded-xl sm:w-48" />
    </Card>
  );
}

function BreakdownRow({
  label,
  hint,
  value,
  sign,
  strong,
}: {
  label: string;
  hint?: string;
  value: number;
  sign?: "+" | "-";
  strong?: boolean;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 text-sm", strong && "border-t border-border/60 pt-2.5")}>
      <div className="min-w-0">
        <span className={cn(strong ? "font-bold text-foreground" : "text-muted-foreground")}>{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </div>
      <span className={cn("valor-sensivel shrink-0 font-semibold tabular-nums text-foreground", strong && "text-base font-bold")}>
        {sign === "-" ? "− " : sign === "+" ? "+ " : ""}
        {brl.format(value)}
      </span>
    </div>
  );
}

function Breakdown({ shift, costs }: { shift: Shift; costs: ShiftCosts }) {
  const base = Number(shift.valor_previsto);
  const hasBase = Number.isFinite(base) && base > 0;
  const result = useMemo(
    () => calculateShiftCosts(hasBase ? base : 0, hhmm(shift.hora_inicio), hhmm(shift.hora_fim), costs),
    [hasBase, base, shift.hora_inicio, shift.hora_fim, costs],
  );

  const showNight = costs.nightPercent > 0;
  const showHoliday = costs.holidayPercent > 0;
  const nightNote =
    showNight && result.nightMinutes === 0
      ? "Este plantão não tem horas entre 22h e 5h: sem adicional."
      : showNight
      ? `${formatDuration(result.nightMinutes)} entre 22h e 5h, a ${numberToField(costs.nightPercent) || "0"}%`
      : undefined;
  const holidayNote =
    showHoliday && costs.holidayMinutes === 0
      ? "Informe quantas horas caíram em feriado para simular."
      : showHoliday
      ? `${formatDuration(Math.min(costs.holidayMinutes, result.durationMinutes))} em feriado, a ${numberToField(costs.holidayPercent) || "0"}%`
      : undefined;

  return (
    <div className="space-y-2.5 rounded-2xl border border-border/60 bg-muted/20 p-4">
      {!hasBase && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            Este plantão está sem valor cadastrado. Os adicionais são calculados sobre esse valor, então ficam em
            zero e não há líquido estimado. Você ainda pode guardar os custos.
          </span>
        </div>
      )}
      {hasBase && <BreakdownRow label="Valor cadastrado" value={base} />}
      {hasBase && showNight && <BreakdownRow label="Adicional noturno (simulado)" hint={nightNote} value={result.nightBonus} sign="+" />}
      {hasBase && showHoliday && <BreakdownRow label="Adicional de feriado (simulado)" hint={holidayNote} value={result.holidayBonus} sign="+" />}
      {!hasBase && showNight && nightNote && <p className="text-xs text-muted-foreground">Adicional noturno informado: {numberToField(costs.nightPercent)}%.</p>}
      {!hasBase && showHoliday && <p className="text-xs text-muted-foreground">Adicional de feriado informado: {numberToField(costs.holidayPercent)}%.</p>}
      <BreakdownRow label="Custos e descontos" hint="Transporte, alimentação e descontos" value={result.totalCosts} sign="-" />
      {hasBase && <BreakdownRow label="Líquido estimado" value={result.net} strong />}
    </div>
  );
}

function EstimateNotice() {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs leading-relaxed text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>
        É uma <strong className="font-semibold text-foreground">estimativa</strong> além do valor cadastrado e{" "}
        <strong className="font-semibold text-foreground">não altera o &quot;A Receber&quot;</strong>. O adicional noturno
        só conta as horas entre 22h e 5h; o de feriado, só as horas que você informar. Se o valor cadastrado já inclui
        algum adicional, deixe a taxa em branco para não somar duas vezes.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */

type LoadResult = { key: string; costs: ShiftCosts | null; error: string };

export function ShiftCostsCard({
  shift,
  onRequireEntitlement,
}: {
  shift: Shift;
  onRequireEntitlement: () => boolean;
}) {
  const uid = useId();
  const panelId = `${uid}-painel`;
  const fieldId = (key: FieldKey) => `${uid}-${key}`;

  const [reloadKey, setReloadKey] = useState(0);
  const loadKey = `${shift.id}:${reloadKey}`;
  const [loaded, setLoaded] = useState<LoadResult | null>(null);
  const loading = loaded?.key !== loadKey;
  const loadError = !loading && loaded ? loaded.error : "";
  const costs = !loading && loaded ? loaded.costs : null;

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  const savingRef = useRef(false);
  const activeShiftRef = useRef(shift.id);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const wasEditingRef = useRef(false);

  useEffect(() => {
    activeShiftRef.current = shift.id;
  }, [shift.id]);

  // Carrega os custos do plantão; ignora resposta de plantão antigo.
  useEffect(() => {
    let cancelled = false;
    getShiftCosts(shift.id)
      .then((result) => {
        if (!cancelled) setLoaded({ key: loadKey, costs: result, error: "" });
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded({
          key: loadKey,
          costs: null,
          error: "Não foi possível carregar os custos.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [shift.id, loadKey]);

  // Plantão diferente: fecha a edição e limpa avisos (estado derivado do id, sem efeito).
  const [formShiftId, setFormShiftId] = useState(shift.id);
  if (formShiftId !== shift.id) {
    setFormShiftId(shift.id);
    setEditing(false);
    setForm(EMPTY_FORM);
    setShowErrors(false);
    setSaveError("");
    setNotice("");
  }

  // Foco: primeiro campo ao abrir; botão de volta ao fechar.
  useEffect(() => {
    if (editing && !wasEditingRef.current) firstFieldRef.current?.focus();
    if (!editing && wasEditingRef.current) toggleRef.current?.focus();
    wasEditingRef.current = editing;
  }, [editing]);

  const durationMinutes = useMemo(
    () =>
      calculateShiftCosts(0, hhmm(shift.hora_inicio), hhmm(shift.hora_fim), EMPTY_SHIFT_COSTS).durationMinutes,
    [shift.hora_inicio, shift.hora_fim],
  );

  const parsed = useMemo(() => parseForm(form, durationMinutes), [form, durationMinutes]);
  const errors: FieldErrors = showErrors && !parsed.ok ? parsed.errors : {};
  const previewCosts = editing && parsed.ok ? parsed.costs : null;

  const holidayPercentFilled = parsed.ok && parsed.costs.holidayPercent > 0;
  const holidayHoursFilled = parsed.ok && parsed.costs.holidayMinutes > 0;

  function openEditor() {
    setSaveError("");
    setNotice("");
    if (!onRequireEntitlement()) return;
    setForm(costsToForm(costs));
    setShowErrors(false);
    setEditing(true);
  }

  function closeEditor() {
    if (savingRef.current) return;
    setEditing(false);
    setShowErrors(false);
    setSaveError("");
  }

  function setField(key: FieldKey, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
    if (saveError) setSaveError("");
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;

    const result = parseForm(form, durationMinutes);
    if (!result.ok) {
      setShowErrors(true);
      const firstInvalid = FIELD_ORDER.find((key) => result.errors[key]);
      if (firstInvalid) document.getElementById(fieldId(firstInvalid))?.focus();
      return;
    }
    if (!onRequireEntitlement()) return;

    const savedFor = shift.id;
    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await saveShiftCosts(savedFor, result.costs);
      if (activeShiftRef.current !== savedFor) return;
      setLoaded({ key: loadKey, costs: result.costs, error: "" });
      setEditing(false);
      setShowErrors(false);
      setNotice("Custos e adicionais salvos.");
    } catch {
      if (activeShiftRef.current !== savedFor) return;
      setSaveError("Não foi possível salvar os custos. Tente novamente.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (loading) return <ShiftCostsCardSkeleton />;

  const hasSaved = costs !== null;
  const toggleLabel = hasSaved ? "Editar custos e adicionais" : "Adicionar custos e adicionais";

  const renderField = (
    key: FieldKey,
    label: string,
    opts: { placeholder: string; inputMode?: "decimal" | "text"; money?: boolean; hint?: string; first?: boolean },
  ) => {
    const id = fieldId(key);
    const describedBy = [errors[key] ? `${id}-erro` : "", opts.hint ? `${id}-dica` : ""].filter(Boolean).join(" ");
    return (
      <div className="grid gap-1 text-xs font-medium text-muted-foreground">
        <label htmlFor={id}>{label}</label>
        <Input
          id={id}
          ref={opts.first ? firstFieldRef : undefined}
          type="text"
          inputMode={opts.inputMode ?? "decimal"}
          autoComplete="off"
          enterKeyHint="next"
          placeholder={opts.placeholder}
          value={form[key]}
          disabled={saving}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={opts.money ? "valor-sensivel" : undefined}
          onChange={(event) => setField(key, event.target.value)}
        />
        {opts.hint && !errors[key] && (
          <span id={`${id}-dica`} className="font-normal">
            {opts.hint}
          </span>
        )}
        {errors[key] && (
          <span id={`${id}-erro`} role="alert" className="font-normal text-destructive">
            {errors[key]}
          </span>
        )}
      </div>
    );
  };

  return (
    <Card className="space-y-4 border-border/60 p-5 shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <Wallet className="size-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold tracking-tight text-foreground">Custos e adicionais</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Simule o líquido deste plantão com transporte, alimentação, descontos e adicionais.
            </p>
          </div>
        </div>

        <Button
          ref={toggleRef}
          type="button"
          variant="outline"
          aria-expanded={editing}
          aria-controls={panelId}
          disabled={saving || !!loadError}
          onClick={() => (editing ? closeEditor() : openEditor())}
          className="min-h-[44px] w-full rounded-xl border-border/70 font-semibold sm:w-auto"
        >
          {editing ? (
            <>
              <X className="size-4" aria-hidden="true" />
              Fechar edição
            </>
          ) : (
            <>
              {hasSaved ? <Pencil className="size-3.5" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
              {toggleLabel}
            </>
          )}
        </Button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <span>{loadError}</span>
          <Button
            type="button"
            variant="outline"
            onClick={() => setReloadKey((current) => current + 1)}
            className="min-h-[44px] rounded-xl border-destructive/40 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Tentar novamente
          </Button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          {notice}
        </div>
      )}

      {!loadError && !editing && !hasSaved && (
        <p className="rounded-2xl border border-dashed border-border/70 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
          Nenhum custo informado para este plantão.
        </p>
      )}

      {!loadError && !editing && costs && (
        <>
          <Breakdown shift={shift} costs={costs} />
          <EstimateNotice />
        </>
      )}

      <div id={panelId} hidden={!editing}>
        {editing && (
          <form onSubmit={(event) => void handleSave(event)} noValidate className="motion-success space-y-4 motion-reduce:animate-none">
            <EstimateNotice />

            <fieldset className="space-y-3" disabled={saving}>
              <legend className="text-xs font-semibold text-foreground">Custos (em reais)</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {renderField("transport", "Transporte (R$)", { placeholder: "0,00", money: true, first: true })}
                {renderField("meals", "Alimentação (R$)", { placeholder: "0,00", money: true })}
                {renderField("deductions", "Descontos (R$)", { placeholder: "0,00", money: true })}
              </div>
            </fieldset>

            <fieldset className="space-y-3" disabled={saving}>
              <legend className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Moon className="size-3.5" aria-hidden="true" />
                Adicionais (simulação)
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {renderField("nightPercent", "Adicional noturno (%)", {
                  placeholder: "Sem taxa",
                  hint: "Só vale para as horas entre 22h e 5h.",
                })}
                {renderField("holidayPercent", "Adicional de feriado (%)", { placeholder: "Sem taxa" })}
                {renderField("holidayHours", "Horas do plantão em feriado", {
                  placeholder: "Ex.: 6 ou 6:30",
                  inputMode: "text",
                  hint:
                    durationMinutes > 0
                      ? `Até ${formatDuration(durationMinutes)} (duração do plantão).`
                      : "Confira o horário do plantão.",
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Deixe em branco o que não se aplica: nenhuma taxa é presumida. Só preencha um adicional se o valor
                cadastrado <strong className="font-semibold text-foreground">não</strong> o incluir.
              </p>
              {holidayPercentFilled && !holidayHoursFilled && (
                <p role="status" className="text-xs text-amber-800 dark:text-amber-200">
                  Informe as horas em feriado: sem elas o adicional de feriado fica em zero.
                </p>
              )}
              {holidayHoursFilled && !holidayPercentFilled && (
                <p role="status" className="text-xs text-amber-800 dark:text-amber-200">
                  Informe a taxa do adicional de feriado: sem ela as horas não geram adicional.
                </p>
              )}
            </fieldset>

            {previewCosts && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Prévia da simulação
                </p>
                <Breakdown shift={shift} costs={previewCosts} />
              </div>
            )}

            {saveError && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
              >
                {saveError}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={closeEditor}
                className="min-h-[44px] rounded-xl border-border/70 px-4"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={saving}
                aria-busy={saving}
                className="min-h-[44px] rounded-xl px-5 font-semibold"
              >
                {saving ? "Salvando..." : saveError ? "Tentar salvar novamente" : "Salvar custos"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}
