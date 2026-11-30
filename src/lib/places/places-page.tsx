"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/empty-state";
import { CardSkeleton } from "@/components/ui/skeletons";
import { listContacts, type Contact } from "@/lib/contacts";
import { createPlace, listPlaces, removePlace, updatePlace, type Place } from "@/lib/places";
import { getCachedResource } from "@/lib/cache/data-cache";
import { isFormDirty, useFormBackGuard } from "@/lib/forms/use-form-back-guard";
import { DiscardPrompt } from "@/components/ui/discard-prompt";

const emptyForm = { nome: "", endereco: "", valorPadrao: "", prazoDias: "", responsavelContactId: "" };

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function parseDefaults(form: typeof emptyForm):
  | { ok: true; valor_padrao: number | null; prazo_recebimento_dias: number | null; responsavel_contact_id: string | null }
  | { ok: false; message: string } {
  const rawValor = form.valorPadrao.trim().replace(",", ".");
  let valor: number | null = null;
  if (rawValor !== "") {
    valor = Number(rawValor);
    if (!Number.isFinite(valor) || valor < 0) return { ok: false, message: "O valor padrão deve ser zero ou maior." };
  }
  const rawPrazo = form.prazoDias.trim();
  let prazo: number | null = null;
  if (rawPrazo !== "") {
    prazo = Number(rawPrazo);
    if (!Number.isInteger(prazo) || prazo < 0 || prazo > 365) {
      return { ok: false, message: "O prazo de recebimento deve ser um número inteiro de 0 a 365 dias." };
    }
  }
  return {
    ok: true,
    valor_padrao: valor,
    prazo_recebimento_dias: prazo,
    responsavel_contact_id: form.responsavelContactId || null,
  };
}

export default function PlacesPage() {
  const [initialCache] = useState(() => {
    const p = getCachedResource<Place[]>("places");
    const c = getCachedResource<Contact[]>("contacts");
    return { p, c, ready: p !== null };
  });
  const [places, setPlaces] = useState<Place[]>(initialCache.p ?? []);
  const [contacts, setContacts] = useState<Contact[]>(initialCache.c ?? []);
  const [form, setForm] = useState(emptyForm);
  const [initialForm, setInitialForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(!initialCache.ready);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function refresh({ background = false, force = false }: { background?: boolean; force?: boolean } = {}) {
    if (!background) setLoading(true);
    setLoadError(false);
    return listPlaces({ force })
      .then((result) => {
        setPlaces(result);
        setError("");
      })
      .catch(() => {
        if (!background) {
          setLoadError(true);
          setError("Não foi possível carregar os locais. Tente novamente.");
        }
      })
      .finally(() => {
        if (!background) setLoading(false);
      });
  }

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refresh({ background: initialCache.ready });
    });
    // Contatos só alimentam o select opcional; falha aqui não bloqueia a tela.
    void listContacts()
      .then((result) => {
        if (active) setContacts(result);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialCache.ready]);

  function startCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setInitialForm(emptyForm);
    setError("");
    setOpen(true);
  }

  function startEdit(place: Place) {
    setEditingId(place.id);
    const editForm = {
      nome: place.nome,
      endereco: place.endereco ?? "",
      valorPadrao: place.valor_padrao === null || place.valor_padrao === undefined ? "" : String(place.valor_padrao),
      prazoDias:
        place.prazo_recebimento_dias === null || place.prazo_recebimento_dias === undefined
          ? ""
          : String(place.prazo_recebimento_dias),
      responsavelContactId: place.responsavel_contact_id ?? "",
    };
    setForm(editForm);
    setInitialForm(editForm);
    setError("");
    setOpen(true);
  }

  function closeForm() {
    if (!saving) setOpen(false);
  }

  // "Voltar" do Android com o formulário aberto não sai da tela nem perde o rascunho.
  const backGuard = useFormBackGuard({
    open,
    dirty: isFormDirty(initialForm, form),
    busy: saving,
    onClose: closeForm,
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nome = form.nome.trim();
    if (!nome) {
      setError("Informe o nome do local.");
      return;
    }
    const defaults = parseDefaults(form);
    if (!defaults.ok) {
      setError(defaults.message);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const input = {
        nome,
        endereco: form.endereco.trim() || null,
        valor_padrao: defaults.valor_padrao,
        prazo_recebimento_dias: defaults.prazo_recebimento_dias,
        responsavel_contact_id: defaults.responsavel_contact_id,
      };
      if (editingId) await updatePlace(editingId, input);
      else await createPlace(input);
      setOpen(false);
      await refresh({ background: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar o local.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(place: Place) {
    if (!window.confirm(`Excluir “${place.nome}”?`)) return;
    try {
      await removePlace(place.id);
      await refresh({ background: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível excluir o local.");
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 text-foreground sm:px-8 sm:py-10">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 w-fit">
            <span className="size-1.5 rounded-full bg-emerald-500 inline-block animate-pulse" />
            <span>Unidades de Atendimento</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground mt-1">Locais de trabalho</h1>
          <p className="mt-1 text-sm sm:text-base text-muted-foreground">Cadastre hospitais, UPAs e clínicas onde você dá plantão.</p>
        </div>
        <Button
          onClick={startCreate}
          size="default"
          className="min-h-[44px] gap-2 shrink-0 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-sm shadow-emerald-700/20 font-semibold"
          aria-label="Adicionar novo local"
        >
          <Plus className="size-4" />
          <span className="hidden sm:inline">Novo local</span>
          <span className="sm:hidden">Novo</span>
        </Button>
      </header>

      {error && !open && (
        <div role="alert" className="mb-5 rounded-xl border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div role="status" aria-label="Carregando locais..." className="space-y-3">
          <CardSkeleton lines={2} />
          <CardSkeleton lines={2} />
          <CardSkeleton lines={2} />
        </div>
      ) : loadError ? (
        <div className="rounded-2xl border border-border/80 bg-card p-8 text-center space-y-4">
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={() => void refresh({ force: true })} variant="outline" className="min-h-[44px] rounded-xl">
            Tentar novamente
          </Button>
        </div>
      ) : places.length === 0 ? (
        <EmptyState
          icon={MapPin}
          title="Nenhum local cadastrado"
          description="Cadastre hospitais e clínicas onde você realiza plantões."
          action={
            <Button onClick={startCreate} className="min-h-[44px] gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-sm shadow-emerald-700/20">
              <Plus className="size-4" />
              + Novo Local
            </Button>
          }
        />
      ) : (
        <section className="space-y-3" aria-label="Locais cadastrados">
          {places.map((place) => (
            <article
              key={place.id}
              className="group relative overflow-hidden flex items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs transition-all hover:border-primary/40 hover:shadow-md"
            >
              <div className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-primary/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="rounded-xl bg-primary/10 p-2.5 text-primary ring-1 ring-primary/20 shrink-0">
                  <MapPin className="size-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h2 className="truncate text-base font-semibold text-foreground">{place.nome}</h2>
                  {place.endereco ? (
                    <p className="truncate text-sm text-muted-foreground">{place.endereco}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground/70">Endereço não informado</p>
                  )}
                  {(place.valor_padrao != null || place.prazo_recebimento_dias != null) && (
                    <p className="truncate text-xs text-muted-foreground">
                      {place.valor_padrao != null && (
                        <>
                          Padrão <span className="valor-sensivel">{brl.format(Number(place.valor_padrao))}</span>
                        </>
                      )}
                      {place.valor_padrao != null && place.prazo_recebimento_dias != null && " · "}
                      {place.prazo_recebimento_dias != null && `recebe em ${place.prazo_recebimento_dias} dias`}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => startEdit(place)}
                  aria-label={`Editar ${place.nome}`}
                  className="size-11 min-h-[44px] min-w-[44px] rounded-xl hover:bg-muted"
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => void handleRemove(place)}
                  aria-label={`Excluir ${place.nome}`}
                  className="size-11 min-h-[44px] min-w-[44px] rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </article>
          ))}
        </section>
      )}

      {!loading && !loadError && places.length > 0 && (
        <p className="mt-8 text-center text-sm text-muted-foreground">
          Local pronto!{" "}
          <Link href="/calendario" className="font-semibold text-primary underline-offset-4 hover:underline">
            Abra o calendário para cadastrar um plantão
          </Link>
          .
        </p>
      )}

      {open && <div className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-sm sm:items-center sm:justify-center sm:p-4" onKeyDown={(e) => { if (e.key === "Escape" && !saving) setOpen(false); }}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="place-form-title"
            tabIndex={-1}
            className="max-h-folha w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-6 shadow-xl sm:max-w-md sm:rounded-2xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 id="place-form-title" className="text-xl font-bold tracking-tight text-foreground">
                {editingId ? "Editar local" : "Novo local"}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={closeForm}
                aria-label="Fechar formulário"
                className="size-11 min-h-[44px] min-w-[44px]"
              >
                <X className="size-5" />
              </Button>
            </div>
            {backGuard.confirmDiscard && (
              <DiscardPrompt onKeepEditing={backGuard.keepEditing} onDiscard={backGuard.discard} />
            )}
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="place-nome" className="block text-sm font-medium text-foreground">
                  Nome do local
                </label>
                <Input
                  id="place-nome"
                  required
                  autoFocus
                  value={form.nome}
                  onChange={(e) => setForm({ ...form, nome: e.target.value })}
                  placeholder="Ex.: Hospital Central"
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="place-endereco" className="block text-sm font-medium text-foreground">
                    Endereço ou contato responsável
                  </label>
                  <span className="text-xs text-muted-foreground">Opcional</span>
                </div>
                <Input
                  id="place-endereco"
                  value={form.endereco}
                  onChange={(e) => setForm({ ...form, endereco: e.target.value })}
                  placeholder="Ex.: Rua das Flores, 100"
                />
              </div>
              <div className="space-y-4 border-t border-border pt-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Padrões opcionais: preenchem o plantão por você e podem ser alterados a cada lançamento.
                </p>
                <div className="space-y-1.5">
                  <label htmlFor="place-valor-padrao" className="block text-sm font-medium text-foreground">
                    Valor padrão do plantão (R$)
                  </label>
                  <Input
                    id="place-valor-padrao"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    placeholder="0,00"
                    value={form.valorPadrao}
                    onChange={(e) => setForm({ ...form, valorPadrao: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="place-prazo" className="block text-sm font-medium text-foreground">
                    Prazo de recebimento (dias)
                  </label>
                  <Input
                    id="place-prazo"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="365"
                    step="1"
                    placeholder="Ex.: 30"
                    value={form.prazoDias}
                    onChange={(e) => setForm({ ...form, prazoDias: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="place-responsavel" className="block text-sm font-medium text-foreground">
                    Responsável pelo pagamento
                  </label>
                  <Select
                    id="place-responsavel"
                    value={form.responsavelContactId}
                    onChange={(e) => setForm({ ...form, responsavelContactId: e.target.value })}
                  >
                    <option value="">O próprio local</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              {error && (
                <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
                  {error}
                </div>
              )}
              <div className="flex flex-col-reverse gap-2.5 pt-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeForm}
                  disabled={saving}
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] w-full sm:w-auto font-semibold"
                >
                  {saving ? "Salvando..." : "Salvar local"}
                </Button>
              </div>
            </form>
          </section>
        </div>
      }
    </main>
  );
}

