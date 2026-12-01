-- Migration: Sincronização de agenda (.ics) com token pessoal revogável.
--
-- Permite ao titular gerar, girar (revogando o anterior) ou desativar um link
-- pessoal de assinatura .ics (Google Agenda / Apple Calendário / Outlook).
-- O endpoint público lê apenas datas, horários e locais — nunca valores em R$.
-- Sem policies diretas: o titular só opera via RPCs security definer abaixo.

create table if not exists public.calendar_feed_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.calendar_feed_tokens enable row level security;

revoke all on public.calendar_feed_tokens from anon, authenticated, public;
grant select, insert, update, delete on public.calendar_feed_tokens to service_role;

create or replace function public.get_my_calendar_feed_token()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  select token into v_token
    from public.calendar_feed_tokens
   where user_id = v_uid;

  return v_token;
end;
$$;

create or replace function public.rotate_my_calendar_feed_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  -- Dois UUIDv4 concatenados sem hífen (64 hex chars, >244 bits de entropia).
  v_token := pg_catalog.replace(
    pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text,
    '-',
    ''
  );

  insert into public.calendar_feed_tokens (user_id, token)
  values (v_uid, v_token)
  on conflict (user_id) do update
    set token = excluded.token,
        updated_at = pg_catalog.now();

  return v_token;
end;
$$;

create or replace function public.revoke_my_calendar_feed_token()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_deleted integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  delete from public.calendar_feed_tokens
   where user_id = v_uid;
  get diagnostics v_deleted = row_count;

  return v_deleted > 0;
end;
$$;

revoke all on function public.get_my_calendar_feed_token() from public, anon;
revoke all on function public.rotate_my_calendar_feed_token() from public, anon;
revoke all on function public.revoke_my_calendar_feed_token() from public, anon;

grant execute on function public.get_my_calendar_feed_token() to authenticated, service_role;
grant execute on function public.rotate_my_calendar_feed_token() to authenticated, service_role;
grant execute on function public.revoke_my_calendar_feed_token() to authenticated, service_role;

update public.schema_contract
   set contract_version = '1.4.0',
       description = 'Sincronização de agenda (.ics) com token pessoal revogável',
       applied_by = current_user,
       updated_at = now()
 where id = 1;
