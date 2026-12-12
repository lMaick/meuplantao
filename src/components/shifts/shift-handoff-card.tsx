"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, Input, Select } from "@/components/ui/primitives";
import { InlineContactForm } from "@/components/shifts/inline-contact-form";
import { useFocusTrap } from "@/lib/accessibility/use-focus-trap";
import { useBackGuard } from "@/lib/shifts/use-back-guard";
import type { Contact } from "@/lib/contacts";
import type { Shift } from "@/lib/shifts";
import {
  buildHandoffWhatsAppMessage,
  buildHandoffWhatsAppUrl,
  canRepassShift,
  HANDOFF_KIND_DESCRIPTIONS,
  HANDOFF_KIND_LABELS,
  isPendingHandoff,
  validateHandoffInput,
  type HandoffKind,
  type ShiftHandoff,
  type ShiftHandoffInput,
} from "@/lib/shifts/handoff";
import { cn } from "cn";

const fmtDate = (isoDate: string) => new Date(`${isoDate}T12:00:00`).toLocaleDateString("pt-BR");

const KIND_OPTIONS: readonly HandoffKind[] = ["repassado", "assumido", "troca"];

export function ShiftHandoffCard({
  shift,
  placeName,
  hasPaymentHistory,
  handoff,
  contacts,
  onContactCreated,
  onSave,
  onToggleResolved,
  onRemove,
  onRequireEntitlement,
}: {
  shift: Shift;
  placeName: string;
  hasPaymentHistory: boolean;
  handoff: ShiftHandoff | null;
  contacts: readonly Contact[];
  onContactCreated: (contact: Contact) => void;
  onSave: (input: ShiftHandoffInput) => Promise<void>;
  onToggleResolved: (resolved: boolean) => Promise<void>;
  onRemove: () => Promise<void>;
  onRequireEntitlement: () => boolean;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [cardError, setCardError] = useState("");

  const linkedContact = useMemo(
    () => (handoff?.contact_id ? contacts.find((c) => c.id === handoff.contact_id) ?? null : null),
    [handoff, contacts],
  );

  const whatsAppUrl = useMemo(() => {
    if (!handoff || !linkedContact?.telefone) return null;
    const msg = buildHandoffWhatsAppMessage({
      kind: handoff.kind,
      colleagueName: handoff.colleague_name,
      placeName,
      shiftDate: shift.data,
      horaInicio: shift.hora_inicio,
      horaFim: shift.hora_fim,
      returnDate: handoff.return_date,
      notes: handoff.notes,
    });
    return buildHandoffWhatsAppUrl(linkedContact.telefone, msg);
  }, [handoff, linkedContact, placeName, shift]);

  const pending = handoff ? isPendingHandoff(handoff) : false;

  function openEditor() {
    setCardError("");
    if (!onRequireEntitlement()) return;
    setModalOpen(true);
  }

  async function handleToggleResolved() {
    if (!handoff || busyAction) return;
    if (!onRequireEntitlement()) return;
    setBusyAction("toggle");
    setCardError("");
    try {
      await onToggleResolved(!handoff.resolved);
    } catch (error) {
      setCardError(error instanceof Error ? error.message : "Não foi possível atualizar o status da troca.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleRemove() {
    if (!handoff || busyAction) return;
    if (!onRequireEntitlement()) return;
    if (!confirm("Remover o registro de troca/repasse deste plantão?")) return;
    setBusyAction("remove");
    setCardError("");
    try {
      await onRemove();
    } catch (error) {
      setCardError(error instanceof Error ? error.message : "Não foi possível remover o registro.");
    } finally {
      setBusyAction("");
    }
  }

  return (
    <>
      <Card className="space-y-4 border-border/60 p-5 shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <ArrowLeftRight className="size-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-foreground">
                Troca e repasse com colega
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {handoff
                  ? HANDOFF_KIND_LABELS[handoff.kind]
                  : "Anote quando passar, assumir ou trocar este plantão com um colega."}
              </p>
            </div>
          </div>

          {!handoff && (
            <Button
              type="button"
              variant="outline"
              onClick={openEditor}
              className="min-h-[44px] w-full rounded-xl border-border/70 font-semibold sm:w-auto"
            >
              <ArrowLeftRight className="size-4" aria-hidden="true" />
              Registrar troca ou repasse
            </Button>
          )}
        </div>

        {cardError && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
            {cardError}
          </div>
        )}

        {handoff && (
          <div className="space-y-3.5 rounded-2xl border border-border/60 bg-muted/20 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={handoff.kind === "repassado" ? "neutral" : "info"}>
                {HANDOFF_KIND_LABELS[handoff.kind]}
              </Badge>
              {(handoff.kind === "troca" || handoff.return_date) && (
                <Badge variant={pending ? "warning" : "success"} dot>
                  {pending ? "Devolução pendente" : "Troca acertada"}
                </Badge>
              )}
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex items-center gap-2 text-sm">
                <UserCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div>
                  <span className="text-xs text-muted-foreground">Colega: </span>
                  <strong className="font-semibold text-foreground">{handoff.colleague_name}</strong>
                </div>
              </div>
              {handoff.return_date && (
                <div className="flex items-center gap-2 text-sm tabular-nums">
                  <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div>
                    <span className="text-xs text-muted-foreground">Devolução: </span>
                    <strong className="font-semibold text-foreground">{fmtDate(handoff.return_date)}</strong>
                  </div>
                </div>
              )}
            </div>

            {handoff.notes && (
              <p className="rounded-xl border border-border/50 bg-card px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                {handoff.notes}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {whatsAppUrl && (
                <a
                  href={whatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  Confirmar no WhatsApp
                </a>
              )}

              {(handoff.kind === "troca" || handoff.return_date) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction !== ""}
                  onClick={() => void handleToggleResolved()}
                  className="min-h-[44px] rounded-xl border-border/70 text-xs font-semibold"
                >
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  {busyAction === "toggle"
                    ? "Atualizando..."
                    : handoff.resolved
                    ? "Marcar como pendente"
                    : "Marcar troca acertada"}
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                disabled={busyAction !== ""}
                onClick={openEditor}
                className="min-h-[44px] rounded-xl border-border/70 text-xs font-semibold"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                Editar
              </Button>

              <Button
                type="button"
                variant="ghost"
                disabled={busyAction !== ""}
                onClick={() => void handleRemove()}
                className="min-h-[44px] rounded-xl text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {busyAction === "remove" ? "Removendo..." : "Remover"}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {modalOpen && (
        <HandoffEditorModal
          shift={shift}
          placeName={placeName}
          hasPaymentHistory={hasPaymentHistory}
          initialHandoff={handoff}
          contacts={contacts}
          onContactCreated={onContactCreated}
          onSave={async (input) => {
            await onSave(input);
            setModalOpen(false);
          }}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  );
}

function HandoffEditorModal({
  shift,
  placeName,
  hasPaymentHistory,
  initialHandoff,
  contacts,
  onContactCreated,
  onSave,
  onClose,
}: {
  shift: Shift;
  placeName: string;
  hasPaymentHistory: boolean;
  initialHandoff: ShiftHandoff | null;
  contacts: readonly Contact[];
  onContactCreated: (contact: Contact) => void;
  onSave: (input: ShiftHandoffInput) => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const [kind, setKind] = useState<HandoffKind>(
    initialHandoff?.kind ?? (hasPaymentHistory ? "assumido" : "troca"),
  );
  const [contactId, setContactId] = useState<string>(initialHandoff?.contact_id ?? "");
  const [colleagueName, setColleagueName] = useState<string>(initialHandoff?.colleague_name ?? "");
  const [returnDate, setReturnDate] = useState<string>(initialHandoff?.return_date ?? "");
  const [resolved, setResolved] = useState<boolean>(initialHandoff?.resolved ?? false);
  const [notes, setNotes] = useState<string>(initialHandoff?.notes ?? "");
  const [addingContact, setAddingContact] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Teclado virtual no celular: mantém o botão de salvar acima do teclado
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
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const safeClose = useCallback(() => {
    if (saving) return "keep-open" as const;
    onClose();
  }, [saving, onClose]);

  useFocusTrap(true, dialogRef);

  const [guardBack, setGuardBack] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setGuardBack(true), 0);
    return () => window.clearTimeout(timer);
  }, []);
  useBackGuard(guardBack, safeClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") safeClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [safeClose]);

  const repassCheck = canRepassShift(hasPaymentHistory);
  const repassBlocked = kind === "repassado" && !repassCheck.ok;

  const previewMsg = useMemo(() => {
    if (!colleagueName.trim()) return "";
    return buildHandoffWhatsAppMessage({
      kind,
      colleagueName,
      placeName,
      shiftDate: shift.data,
      horaInicio: shift.hora_inicio,
      horaFim: shift.hora_fim,
      returnDate: returnDate || null,
      notes: notes || null,
    });
  }, [kind, colleagueName, placeName, shift, returnDate, notes]);

  async function submit() {
    setError("");
    if (repassBlocked && !repassCheck.ok) {
      setError(repassCheck.error);
      return;
    }

    const validated = validateHandoffInput({
      shift_id: shift.id,
      kind,
      contact_id: contactId || null,
      colleague_name: colleagueName,
      return_date: returnDate || null,
      resolved,
      notes: notes || null,
    });
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    setSaving(true);
    try {
      await onSave(validated.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar a troca/repasse.");
    } finally {
      setSaving(false);
    }
  }

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
      style={
        viewport.bottomInset > 0 || viewport.topInset > 0
          ? { paddingBottom: `${viewport.bottomInset}px`, paddingTop: `${viewport.topInset}px` }
          : undefined
      }
      onClick={(event) => {
        if (event.target === event.currentTarget) safeClose();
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
        className="max-h-folha flex w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-border/70 bg-card text-foreground shadow-xl sm:rounded-2xl"
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4">
          <div>
            <h2 id={titleId} className="text-base font-bold tracking-tight sm:text-lg">
              {initialHandoff ? "Editar troca ou repasse" : "Registrar troca ou repasse"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {placeName} · {fmtDate(shift.data)} ({shift.hora_inicio.slice(0, 5)}–{shift.hora_fim.slice(0, 5)})
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={saving}
            aria-label="Fechar janela de troca"
            onClick={safeClose}
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Tipo de movimentação */}
          <div className="space-y-2">
            <span className="text-xs font-semibold text-foreground">O que aconteceu com este plantão?</span>
            <div className="grid gap-2">
              {KIND_OPTIONS.map((option) => {
                const active = kind === option;
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setKind(option);
                      setError("");
                    }}
                    className={cn(
                      "min-h-[44px] rounded-xl border p-3 text-left transition-colors",
                      active
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border/70 bg-card text-muted-foreground hover:bg-muted/30",
                    )}
                  >
                    <p className="text-sm font-semibold text-foreground">{HANDOFF_KIND_LABELS[option]}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{HANDOFF_KIND_DESCRIPTIONS[option]}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {repassBlocked && !repassCheck.ok && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{repassCheck.error}</span>
            </div>
          )}

          {/* Colega (Contatos + texto livre) */}
          <div className="space-y-2.5 rounded-2xl border border-border/60 bg-muted/20 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Colega</span>
              {!addingContact && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAddingContact(true)}
                  className="min-h-[36px] rounded-lg text-xs font-semibold text-primary"
                >
                  <Plus className="size-3.5" /> Novo contato
                </Button>
              )}
            </div>

            {addingContact ? (
              <InlineContactForm
                onCreated={(contact) => {
                  onContactCreated(contact);
                  setContactId(contact.id);
                  setColleagueName(contact.nome);
                  setAddingContact(false);
                }}
                onCancel={() => setAddingContact(false)}
              />
            ) : (
              <>
                {contacts.length > 0 && (
                  <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                    <span>Escolher dos Contatos (habilita confirmação no WhatsApp)</span>
                    <Select
                      aria-label="Escolher colega dos Contatos"
                      value={contactId}
                      disabled={saving}
                      onChange={(event) => {
                        const nextId = event.target.value;
                        setContactId(nextId);
                        const found = contacts.find((c) => c.id === nextId);
                        if (found) setColleagueName(found.nome);
                      }}
                    >
                      <option value="">Outro / digitar nome abaixo</option>
                      {contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}

                <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                  <span>Nome do colega</span>
                  <Input
                    required
                    maxLength={80}
                    disabled={saving}
                    placeholder="Ex.: Dr. Carlos Silva"
                    value={colleagueName}
                    onChange={(event) => {
                      setColleagueName(event.target.value);
                      if (contactId) {
                        const current = contacts.find((c) => c.id === contactId);
                        if (current && current.nome !== event.target.value) setContactId("");
                      }
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {/* Data de devolução e observação */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
              <span>Data combinada de devolução (opcional)</span>
              <Input
                type="date"
                disabled={saving}
                value={returnDate}
                onChange={(event) => setReturnDate(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
              <span>Observação curta (opcional)</span>
              <Input
                maxLength={240}
                disabled={saving}
                placeholder="Ex.: Hospital paga direto"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
          </div>

          {(kind === "troca" || returnDate) && (
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={resolved}
                disabled={saving}
                onChange={(event) => setResolved(event.target.checked)}
                className="size-4 rounded accent-primary"
              />
              <span>Devolução / troca já foi acertada</span>
            </label>
          )}

          {previewMsg && (
            <div className="space-y-1 rounded-xl border border-border/60 bg-muted/20 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Prévia da mensagem para WhatsApp (sem valores)
              </p>
              <p className="text-xs leading-relaxed text-foreground">{previewMsg}</p>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
              {error}
            </div>
          )}
        </div>

        {/* Rodapé fixo */}
        <div className="flex items-center gap-2 border-t border-border/60 bg-card px-5 py-3.5">
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={safeClose}
            className="min-h-[44px] rounded-xl border-border/70 px-4"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={saving || repassBlocked || !colleagueName.trim()}
            onClick={() => void submit()}
            className="min-h-[44px] flex-1 rounded-xl font-semibold"
          >
            {saving
              ? "Salvando..."
              : kind === "repassado" && shift.status !== "cancelado"
              ? "Repassar e cancelar na Agenda"
              : "Salvar registro"}
          </Button>
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(content, document.body);
}
