-- Modelos pessoais. Só o dono pode ler e criar um turno.
create table public.shift_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id uuid not null,
  nome text not null check (nome = btrim(nome) and length(nome) between 1 and 50),
  cor text not null check (cor in ('azul', 'verde', 'roxo', 'laranja', 'rosa')),
  hora_inicio time not null,
  hora_fim time not null check (hora_fim <> hora_inicio),
  valor_previsto numeric(12,2) check (valor_previsto >= 0),
  unique (id, user_id),
  foreign key (place_id, user_id) references public.places(id, user_id) on delete cascade
);
create unique index shift_templates_name_per_place on public.shift_templates(user_id, place_id, lower(nome));
alter table public.shift_templates enable row level security;
revoke all on public.shift_templates from public, anon, authenticated;
grant select, insert on public.shift_templates to authenticated;
create policy templates_read_own on public.shift_templates for select to authenticated
  using (user_id = (select auth.uid()));
create policy templates_create_own on public.shift_templates for insert to authenticated
  with check (user_id = (select auth.uid()) and public.has_active_entitlement((select auth.uid())));

alter table public.shifts add column template_id uuid,
  add foreign key (template_id, user_id) references public.shift_templates(id, user_id);

-- O plantão, a obrigação financeira e o vínculo são gravados na mesma transação.
-- Clientes anteriores continuam usando a função original, que preserva o vínculo.
create function public.save_shift_with_template(
  p_template_id uuid, p_shift_id uuid, p_place_id uuid, p_data date,
  p_hora_inicio time, p_hora_fim time, p_valor_previsto numeric, p_status text,
  p_data_prevista date, p_responsavel_place_id uuid, p_responsavel_contact_id uuid,
  p_idempotency_key text
) returns public.shifts language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  saved public.shifts;
  previous_template uuid;
begin
  if owner_id is null then raise exception 'Autenticação obrigatória'; end if;
  if p_template_id is not null and not exists (
    select 1 from public.shift_templates where id = p_template_id and user_id = owner_id and place_id = p_place_id
  ) then raise exception 'Turno indisponível para este local'; end if;
  if p_shift_id is null and p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':' || p_idempotency_key, 0));
    select template_id into previous_template from public.shifts
      where user_id = owner_id and idempotency_key = p_idempotency_key;
    if found and previous_template is distinct from p_template_id then
      raise exception 'O plantão já foi salvo com outro turno';
    end if;
  end if;
  saved := public.save_shift_with_obligation(p_shift_id, p_place_id, p_data, p_hora_inicio,
    p_hora_fim, p_valor_previsto, p_status, p_data_prevista, p_responsavel_place_id,
    p_responsavel_contact_id, p_idempotency_key);
  if saved.template_id is distinct from p_template_id then
    update public.shifts set template_id = p_template_id where id = saved.id and user_id = owner_id
      returning * into strict saved;
  end if;
  return saved;
end;
$$;
revoke all on function public.save_shift_with_template(uuid,uuid,uuid,date,time,time,numeric,text,date,uuid,uuid,text) from public, anon;
grant execute on function public.save_shift_with_template(uuid,uuid,uuid,date,time,time,numeric,text,date,uuid,uuid,text) to authenticated;

update public.schema_contract
   set contract_version = '1.3.0', description = 'Turnos pessoais com nome e cor',
       applied_by = current_user, updated_at = now()
 where id = 1;
