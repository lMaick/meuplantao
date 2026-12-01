"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { cn } from "cn";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/primitives";
import {
  getPaymentReceiptInfo,
  loadPaymentReceipt,
  removePaymentReceipt,
  savePaymentReceipt,
} from "@/lib/payments/receipts";

const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const BLOCKED_ACTIVE_EXTENSION_RE = /\.(?:html?|xhtml|svg|xml|js|mjs|cjs)$/i;
const SAFE_IMAGE_OR_PDF_EXTENSION_RE = /\.(?:jpe?g|png|webp|pdf)$/i;
const LOOKS_LIKE_ACTIVE_MARKUP_RE =
  /^(?:\ufeff)?\s*(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<script[\s>]|<svg[\s>])/i;

type ReceiptMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
type BusyAction = "saving" | "opening" | "removing" | null;

type ReceiptInfo = {
  mime: string;
};

type PreviewState = {
  url: string;
  mime: ReceiptMime;
  filename: string;
};

type ReceiptViewState = {
  paymentId: string;
  expanded: boolean;
  infoLoaded: boolean;
  info: ReceiptInfo | null;
  loadingInfo: boolean;
  busyAction: BusyAction;
  confirmingRemove: boolean;
  preview: PreviewState | null;
  errorMessage: string | null;
  successMessage: string | null;
};

export type PaymentReceiptProps = {
  paymentId: string;
  onRequireEntitlement: () => boolean;
  readOnly: boolean;
};

function createInitialState(paymentId: string): ReceiptViewState {
  return {
    paymentId,
    expanded: false,
    infoLoaded: false,
    info: null,
    loadingInfo: false,
    busyAction: null,
    confirmingRemove: false,
    preview: null,
    errorMessage: null,
    successMessage: null,
  };
}

function normalizeAllowedMime(rawMime: string | null | undefined): ReceiptMime | null {
  if (!rawMime) return null;
  const cleaned = rawMime.trim().toLowerCase().split(";")[0]?.trim() ?? "";
  if (cleaned === "image/jpg") return "image/jpeg";
  if (ALLOWED_MIME_TYPES.has(cleaned)) return cleaned as ReceiptMime;
  return null;
}

function inferMimeFromFilename(filename: string): ReceiptMime | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return null;
}

function validateReceiptFile(
  file: File,
): { ok: true; mime: ReceiptMime } | { ok: false; message: string } {
  if (file.size <= 0) {
    return { ok: false, message: "O arquivo selecionado está vazio." };
  }
  if (file.size > MAX_RECEIPT_BYTES) {
    return {
      ok: false,
      message: "O arquivo ultrapassa o limite de 2 MB. Escolha uma imagem ou PDF menor.",
    };
  }
  if (BLOCKED_ACTIVE_EXTENSION_RE.test(file.name.trim())) {
    return {
      ok: false,
      message: "Formato não permitido. Envie apenas JPEG, PNG, WebP ou PDF.",
    };
  }

  const rawMime = file.type.trim();
  if (rawMime) {
    const normalized = normalizeAllowedMime(rawMime);
    if (!normalized) {
      return {
        ok: false,
        message: "Formato inválido. Envie uma imagem JPEG, PNG, WebP ou um PDF.",
      };
    }
    return { ok: true, mime: normalized };
  }

  if (SAFE_IMAGE_OR_PDF_EXTENSION_RE.test(file.name.trim())) {
    const inferred = inferMimeFromFilename(file.name);
    if (inferred) return { ok: true, mime: inferred };
  }

  return {
    ok: false,
    message: "Formato inválido. Envie uma imagem JPEG, PNG, WebP ou um PDF.",
  };
}

function extensionForMime(mime: ReceiptMime): string {
  switch (mime) {
    case "application/pdf":
      return "pdf";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/jpeg":
    default:
      return "jpg";
  }
}

function labelForMime(mime: string | undefined): string {
  const normalized = normalizeAllowedMime(mime);
  switch (normalized) {
    case "application/pdf":
      return "PDF anexado";
    case "image/jpeg":
    case "image/png":
    case "image/webp":
      return "Imagem anexada";
    default:
      return "Arquivo anexado";
  }
}

async function resolveSafeBlob(
  blob: Blob | null | undefined,
  fallbackMime: string | undefined,
): Promise<{ blob: Blob; mime: ReceiptMime } | null> {
  if (!blob || typeof blob !== "object") return null;
  const explicitBlobMime = typeof blob.type === "string" ? blob.type.trim() : "";
  if (explicitBlobMime) {
    const allowedFromBlob = normalizeAllowedMime(explicitBlobMime);
    if (!allowedFromBlob) return null;

    if (typeof blob.slice === "function") {
      const head = blob.slice(0, 512);
      if (typeof head.text === "function") {
        const text = await head.text();
        if (LOOKS_LIKE_ACTIVE_MARKUP_RE.test(text)) return null;
      }
    }

    const safeBlob =
      explicitBlobMime.toLowerCase().split(";")[0]?.trim() === allowedFromBlob
        ? blob
        : new Blob([blob], { type: allowedFromBlob });
    return { blob: safeBlob, mime: allowedFromBlob };
  }

  const allowedFromInfo = normalizeAllowedMime(fallbackMime);
  if (!allowedFromInfo) return null;

  if (typeof blob.slice === "function") {
    const head = blob.slice(0, 512);
    if (typeof head.text === "function") {
      const text = await head.text();
      if (LOOKS_LIKE_ACTIVE_MARKUP_RE.test(text)) return null;
    }
  }

  return {
    blob: new Blob([blob], { type: allowedFromInfo }),
    mime: allowedFromInfo,
  };
}

export function PaymentReceipt({
  paymentId,
  onRequireEntitlement,
  readOnly,
}: PaymentReceiptProps) {
  const panelId = useId();
  const confirmId = useId();
  const [state, setState] = useState<ReceiptViewState>(() => createInitialState(paymentId));

  const effective = state.paymentId === paymentId ? state : createInitialState(paymentId);
  const previewUrl = effective.preview?.url ?? null;

  const mountedRef = useRef(true);
  const activePaymentIdRef = useRef(paymentId);
  const infoSeqRef = useRef(0);
  const infoLoadingIdRef = useRef<string | null>(null);
  const actionTokenRef = useRef<symbol | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (activePaymentIdRef.current !== paymentId) {
      activePaymentIdRef.current = paymentId;
      infoSeqRef.current += 1;
      infoLoadingIdRef.current = null;
      actionTokenRef.current = null;
    }
  }, [paymentId]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function updateForPayment(
    targetPaymentId: string,
    updater:
      | Partial<ReceiptViewState>
      | ((current: ReceiptViewState) => Partial<ReceiptViewState>),
  ) {
    setState((prev) => {
      const base =
        prev.paymentId === targetPaymentId ? prev : createInitialState(targetPaymentId);
      const patch = typeof updater === "function" ? updater(base) : updater;
      return { ...base, ...patch, paymentId: targetPaymentId };
    });
  }

  async function fetchReceiptInfo(targetPaymentId: string) {
    if (infoLoadingIdRef.current === targetPaymentId) return;
    infoLoadingIdRef.current = targetPaymentId;
    infoSeqRef.current += 1;
    const seq = infoSeqRef.current;

    updateForPayment(targetPaymentId, {
      loadingInfo: true,
      errorMessage: null,
    });

    try {
      const info = await getPaymentReceiptInfo(targetPaymentId);
      if (
        !mountedRef.current ||
        activePaymentIdRef.current !== targetPaymentId ||
        infoSeqRef.current !== seq
      ) {
        return;
      }
      updateForPayment(targetPaymentId, {
        loadingInfo: false,
        infoLoaded: true,
        info: info ? { mime: info.mime } : null,
      });
    } catch {
      if (
        !mountedRef.current ||
        activePaymentIdRef.current !== targetPaymentId ||
        infoSeqRef.current !== seq
      ) {
        return;
      }
      updateForPayment(targetPaymentId, {
        loadingInfo: false,
        infoLoaded: false,
        errorMessage: "Não foi possível verificar o comprovante. Tente novamente.",
      });
    } finally {
      if (infoLoadingIdRef.current === targetPaymentId) {
        infoLoadingIdRef.current = null;
      }
    }
  }

  function handleToggleExpanded() {
    const nextExpanded = !effective.expanded;
    updateForPayment(paymentId, {
      expanded: nextExpanded,
      confirmingRemove: false,
      errorMessage: null,
      successMessage: null,
      preview: nextExpanded ? effective.preview : null,
    });

    if (nextExpanded && !effective.infoLoaded && !effective.loadingInfo) {
      void fetchReceiptInfo(paymentId);
    }
  }

  function handlePickFileClick() {
    if (readOnly || actionTokenRef.current !== null || effective.busyAction !== null) return;
    updateForPayment(paymentId, {
      confirmingRemove: false,
      errorMessage: null,
      successMessage: null,
    });
    if (!onRequireEntitlement()) return;
    fileInputRef.current?.click();
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;

    const targetPaymentId = paymentId;
    if (readOnly || actionTokenRef.current !== null || effective.busyAction !== null) return;
    if (!onRequireEntitlement()) return;

    const validation = validateReceiptFile(file);
    if (!validation.ok) {
      updateForPayment(targetPaymentId, {
        errorMessage: validation.message,
        successMessage: null,
      });
      return;
    }

    const hadReceipt = Boolean(effective.info);
    const lockToken = Symbol("save-receipt");
    actionTokenRef.current = lockToken;
    updateForPayment(targetPaymentId, {
      busyAction: "saving",
      confirmingRemove: false,
      preview: null,
      errorMessage: null,
      successMessage: null,
    });

    try {
      const upload = file.type === validation.mime
        ? file : new File([file], file.name, { type: validation.mime });
      await savePaymentReceipt(targetPaymentId, upload);
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;
      updateForPayment(targetPaymentId, {
        busyAction: null,
        infoLoaded: true,
        info: { mime: validation.mime },
        successMessage: hadReceipt
          ? "Comprovante substituído com sucesso."
          : "Comprovante anexado com sucesso.",
      });
    } catch {
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;
      updateForPayment(targetPaymentId, {
        busyAction: null,
        errorMessage:
          "Não foi possível salvar o comprovante. Confira o arquivo e tente novamente.",
      });
    } finally {
      if (actionTokenRef.current === lockToken) {
        actionTokenRef.current = null;
      }
    }
  }

  async function handleOpenReceipt() {
    const targetPaymentId = paymentId;
    if (
      !effective.infoLoaded ||
      !effective.info ||
      actionTokenRef.current !== null ||
      effective.busyAction !== null
    ) {
      return;
    }

    const lockToken = Symbol("open-receipt");
    actionTokenRef.current = lockToken;
    updateForPayment(targetPaymentId, {
      busyAction: "opening",
      confirmingRemove: false,
      errorMessage: null,
      successMessage: null,
    });

    try {
      const rawBlob = await loadPaymentReceipt(targetPaymentId);
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;

      const resolved = await resolveSafeBlob(rawBlob, effective.info.mime);
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;

      if (!resolved) {
        updateForPayment(targetPaymentId, {
          busyAction: null,
          errorMessage:
            "Não foi possível abrir o comprovante com segurança. Formato não suportado.",
        });
        return;
      }

      const objectUrl = URL.createObjectURL(resolved.blob);
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) {
        URL.revokeObjectURL(objectUrl);
        return;
      }

      const filename = `comprovante-pagamento.${extensionForMime(resolved.mime)}`;
      updateForPayment(targetPaymentId, {
        busyAction: null,
        preview: {
          url: objectUrl,
          mime: resolved.mime,
          filename,
        },
      });

      if (resolved.mime === "application/pdf" && typeof window !== "undefined") {
        try {
          window.open?.(objectUrl, "_blank", "noopener,noreferrer");
        } catch {
          // Navegadores móveis ou TWA podem bloquear popups após async; os links diretos ficam visíveis no painel.
        }
      }
    } catch {
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;
      updateForPayment(targetPaymentId, {
        busyAction: null,
        errorMessage: "Não foi possível carregar o comprovante. Tente novamente.",
      });
    } finally {
      if (actionTokenRef.current === lockToken) {
        actionTokenRef.current = null;
      }
    }
  }

  function handleRequestRemove() {
    if (
      readOnly ||
      actionTokenRef.current !== null ||
      effective.busyAction !== null ||
      !effective.info
    ) {
      return;
    }
    updateForPayment(paymentId, {
      errorMessage: null,
      successMessage: null,
    });
    if (!onRequireEntitlement()) return;
    updateForPayment(paymentId, { confirmingRemove: true });
  }

  async function handleConfirmRemove() {
    const targetPaymentId = paymentId;
    if (
      readOnly ||
      actionTokenRef.current !== null ||
      effective.busyAction !== null ||
      !effective.info
    ) {
      return;
    }
    if (!onRequireEntitlement()) return;

    const lockToken = Symbol("remove-receipt");
    actionTokenRef.current = lockToken;
    updateForPayment(targetPaymentId, {
      busyAction: "removing",
      errorMessage: null,
      successMessage: null,
    });

    try {
      await removePaymentReceipt(targetPaymentId);
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;
      updateForPayment(targetPaymentId, {
        busyAction: null,
        infoLoaded: true,
        info: null,
        confirmingRemove: false,
        preview: null,
        successMessage: "Comprovante removido.",
      });
    } catch {
      if (!mountedRef.current || activePaymentIdRef.current !== targetPaymentId) return;
      updateForPayment(targetPaymentId, {
        busyAction: null,
        confirmingRemove: false,
        errorMessage: "Não foi possível remover o comprovante. Tente novamente.",
      });
    } finally {
      if (actionTokenRef.current === lockToken) {
        actionTokenRef.current = null;
      }
    }
  }

  const isBusy = effective.busyAction !== null;
  const normalizedInfoMime = normalizeAllowedMime(effective.info?.mime);
  const isPdfReceipt = normalizedInfoMime === "application/pdf";

  return (
    <div className="rounded-xl border border-border bg-card text-card-foreground">
      <button
        type="button"
        aria-expanded={effective.expanded}
        aria-controls={panelId}
        onClick={handleToggleExpanded}
        className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <span className="flex items-center gap-2">
          <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>Comprovante</span>
        </span>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          {effective.infoLoaded && (
            <span className="text-[11px] font-normal">
              {effective.info ? labelForMime(effective.info.mime) : "Sem anexo"}
            </span>
          )}
          {effective.expanded ? (
            <ChevronUp className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          )}
        </span>
      </button>

      {effective.expanded && (
        <div
          id={panelId}
          aria-busy={effective.loadingInfo || isBusy}
          className="space-y-3 border-t border-border px-3 py-3 text-xs"
        >
          {!readOnly && (
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              tabIndex={-1}
              aria-hidden="true"
              disabled={isBusy}
              onChange={(event) => void handleFileChange(event)}
              className="sr-only"
            />
          )}

          {effective.errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {effective.errorMessage}
            </div>
          )}

          {effective.successMessage && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs font-medium text-foreground"
            >
              {effective.successMessage}
            </div>
          )}

          {effective.loadingInfo ? (
            <div role="status" aria-label="Carregando comprovante..." className="space-y-2">
              <Skeleton className="h-11 w-full rounded-lg" />
              <p className="text-[11px] text-muted-foreground">Verificando comprovante...</p>
            </div>
          ) : !effective.infoLoaded ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground">
                Não foi possível carregar os dados do comprovante.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-[44px] md:min-h-[44px]"
                onClick={() => void fetchReceiptInfo(paymentId)}
              >
                Tentar novamente
              </Button>
            </div>
          ) : effective.info ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/30 px-3 py-2">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  {isPdfReceipt ? (
                    <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  ) : (
                    <ImageIcon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  )}
                  <span>{labelForMime(effective.info.mime)}</span>
                </div>
                {readOnly && (
                  <span className="text-[11px] text-muted-foreground">Somente visualização</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => void handleOpenReceipt()}
                  className="min-h-[44px] md:min-h-[44px]"
                >
                  {effective.busyAction === "opening" ? (
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                  <span>
                    {effective.busyAction === "opening"
                      ? "Abrindo..."
                      : "Visualizar comprovante"}
                  </span>
                </Button>

                {!readOnly && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      onClick={handlePickFileClick}
                      className="min-h-[44px] md:min-h-[44px]"
                    >
                      {effective.busyAction === "saving" ? (
                        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      ) : (
                        <Upload className="size-4" aria-hidden="true" />
                      )}
                      <span>
                        {effective.busyAction === "saving" ? "Enviando..." : "Substituir"}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={isBusy}
                      onClick={handleRequestRemove}
                      className="min-h-[44px] md:min-h-[44px]"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      <span>Remover</span>
                    </Button>
                  </>
                )}
              </div>

              {!readOnly && effective.confirmingRemove && (
                <div
                  id={confirmId}
                  role="alertdialog"
                  aria-labelledby={`${confirmId}-title`}
                  className="space-y-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
                >
                  <p id={`${confirmId}-title`} className="font-medium text-foreground">
                    Remover este comprovante? O arquivo será apagado deste pagamento.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleConfirmRemove()}
                      className="min-h-[44px] md:min-h-[44px]"
                    >
                      {effective.busyAction === "removing" ? (
                        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      ) : (
                        <Trash2 className="size-4" aria-hidden="true" />
                      )}
                      <span>
                        {effective.busyAction === "removing"
                          ? "Removendo..."
                          : "Confirmar remoção"}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      onClick={() =>
                        updateForPayment(paymentId, { confirmingRemove: false })
                      }
                      className="min-h-[44px] md:min-h-[44px]"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}

              {effective.preview && (
                <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-2.5">
                  {effective.preview.mime.startsWith("image/") ? (
                    // Blob URL validada localmente (apenas JPEG, PNG ou WebP).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={effective.preview.url}
                      alt="Prévia do comprovante de pagamento"
                      className="max-h-72 w-full rounded-md bg-background object-contain"
                    />
                  ) : (
                    <div className="flex items-center gap-2 rounded-md bg-background px-3 py-2 text-foreground">
                      <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <span>Comprovante em PDF pronto para abrir ou baixar.</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={effective.preview.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        buttonVariants({ variant: "outline", size: "sm" }),
                        "min-h-[44px] md:min-h-[44px]",
                      )}
                    >
                      <ExternalLink className="size-4" aria-hidden="true" />
                      <span>Abrir em nova aba</span>
                    </a>

                    <a
                      href={effective.preview.url}
                      download={effective.preview.filename}
                      className={cn(
                        buttonVariants({ variant: "outline", size: "sm" }),
                        "min-h-[44px] md:min-h-[44px]",
                      )}
                    >
                      <Download className="size-4" aria-hidden="true" />
                      <span>Baixar</span>
                    </a>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => updateForPayment(paymentId, { preview: null })}
                      className="min-h-[44px] md:min-h-[44px]"
                    >
                      <X className="size-4" aria-hidden="true" />
                      <span>Fechar visualização</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-muted-foreground">
                {readOnly
                  ? "Nenhum comprovante anexado a este pagamento."
                  : "Nenhum comprovante anexado. Aceita JPEG, PNG, WebP ou PDF até 2 MB."}
              </p>

              {!readOnly && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={handlePickFileClick}
                  className="min-h-[44px] md:min-h-[44px]"
                >
                  {effective.busyAction === "saving" ? (
                    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  ) : (
                    <Upload className="size-4" aria-hidden="true" />
                  )}
                  <span>
                    {effective.busyAction === "saving"
                      ? "Enviando comprovante..."
                      : "Anexar comprovante"}
                  </span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
