-- Migration: Registro de troca e repasse de plantão com colega (Lote 4 — Parte 1).
--
-- Isolamento estrito por usuário (RLS + has_active_entitlement nas escritas).
-- Não altera grants/policies de public.shifts nem relaxa travas financeiras:
-- repassar um plantão continua usando save_shift_with_obligation (que bloqueia
-- cancelamento se houver pagamento ativo).

create table if not exists public.shift_handoffs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  shift_id uuid not null,
  kind text not null check (kind in ('repassado', 'assumido', 'troca')),
  contact_id uuid,
  colleague_name text not null check (colleague_name = btrim(colleague_name) and length(colleague_name) between 1 and 80),
  return_date date,
  resolved boolean not null default false,
  notes text check (notes is null or (notes = btrim(notes) and length(notes) <= 240)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shift_id),
  foreign key (shift_id, user_id) references public.shifts (id, user_id) on delete cascade,
  foreign key (contact_id, user_id) references public.contacts (id, user_id) on delete set null (contact_id)
);

create index if not exists shift_handoffs_user_idx
  on public.shift_handoffs (user_id, created_at desc);

alter table public.shift_handoffs enable row level security;

revoke all on public.shift_handoffs from public, anon, authenticated;
grant select, insert, update, delete on public.shift_handoffs to authenticated;
grant select, insert, update, delete on public.shift_handoffs to service_role;

create policy shift_handoffs_select_own on public.shift_handoffs
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy shift_handoffs_insert_own on public.shift_handoffs
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.has_active_entitlement((select auth.uid()))
  );

create policy shift_handoffs_update_own on public.shift_handoffs
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.has_active_entitlement((select auth.uid()))
  );

create policy shift_handoffs_delete_own on public.shift_handoffs
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and public.has_active_entitlement((select auth.uid()))
  );

update public.schema_contract
   set contract_version = '1.5.0',
       description = 'Registro de troca e repasse de plantão com colega',
       applied_by = current_user,
       updated_at = now()
 where id = 1;
