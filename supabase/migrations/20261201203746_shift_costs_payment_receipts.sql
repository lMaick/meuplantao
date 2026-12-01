-- A estimativa e os comprovantes são privados e independentes do saldo devido.
create table public.shift_costs (
  shift_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  transport numeric(12,2) not null check (transport between 0 and 9999999999.99),
  meals numeric(12,2) not null check (meals between 0 and 9999999999.99),
  deductions numeric(12,2) not null check (deductions between 0 and 9999999999.99),
  night_percent numeric(6,2) not null check (night_percent between 0 and 1000),
  holiday_percent numeric(6,2) not null check (holiday_percent between 0 and 1000),
  holiday_minutes smallint not null check (holiday_minutes between 0 and 1440),
  foreign key (shift_id, user_id) references public.shifts(id, user_id) on delete cascade
);

-- Um arquivo por pagamento. O conteúdo só é solicitado ao abrir o arquivo.
create table public.payment_receipts (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  mime text not null,
  content bytea not null check (octet_length(content) between 1 and 2097152),
  constraint receipt_format check (case mime
    when 'application/pdf' then substring(content from 1 for 5) = decode('255044462d','hex')
    when 'image/jpeg' then substring(content from 1 for 3) = decode('ffd8ff','hex')
    when 'image/png' then substring(content from 1 for 8) = decode('89504e470d0a1a0a','hex')
    when 'image/webp' then substring(content from 1 for 4) = decode('52494646','hex')
      and substring(content from 9 for 4) = decode('57454250','hex')
    else false end)
);

create index shift_costs_user_idx on public.shift_costs(user_id);
create index payment_receipts_user_idx on public.payment_receipts(user_id);
alter table public.shift_costs enable row level security;
alter table public.payment_receipts enable row level security;
revoke all on public.shift_costs, public.payment_receipts from public, anon, authenticated;
grant select, insert, update, delete on public.shift_costs, public.payment_receipts to authenticated, service_role;

create policy costs_read on public.shift_costs for select to authenticated
  using (user_id = (select auth.uid()));
create policy costs_write on public.shift_costs for all to authenticated
  using (user_id = (select auth.uid()) and public.has_active_entitlement((select auth.uid())))
  with check (user_id = (select auth.uid()) and public.has_active_entitlement((select auth.uid())));

create policy receipts_read on public.payment_receipts for select to authenticated
  using (user_id = (select auth.uid()));
create policy receipts_write on public.payment_receipts for all to authenticated
  using (user_id = (select auth.uid()) and public.has_active_entitlement((select auth.uid()))
    and exists (select 1 from public.payments p where p.id = payment_receipts.payment_id
      and p.user_id = (select auth.uid()) and p.status = 'registrado'))
  with check (user_id = (select auth.uid()) and public.has_active_entitlement((select auth.uid()))
    and exists (select 1 from public.payments p where p.id = payment_receipts.payment_id
      and p.user_id = (select auth.uid()) and p.status = 'registrado'));

update public.schema_contract set contract_version = '1.6.0',
  description = 'Custos e adicionais do plantão e comprovante por pagamento',
  applied_by = current_user, updated_at = now() where id = 1;
