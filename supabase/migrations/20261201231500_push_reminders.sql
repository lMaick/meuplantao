-- Only the server can read device capabilities. No API keys are stored here.
create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text unique not null check (length(endpoint) between 10 and 2048),
  p256dh text not null,
  auth_key text not null,
  production boolean not null default false
);
create index push_devices_owner on public.push_devices(user_id);
create table public.push_deliveries (
  device_id uuid not null references public.push_devices(id) on delete cascade,
  event_key text not null,
  claim_id uuid not null default gen_random_uuid(),
  retry_after timestamptz not null,
  sent boolean not null default false,
  primary key (device_id, event_key)
);
create table public.push_wakeups (
  token uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '2 minutes'
);
alter table public.push_devices enable row level security;
alter table public.push_deliveries enable row level security;
alter table public.push_wakeups enable row level security;
revoke all on public.push_devices, public.push_deliveries, public.push_wakeups from public, anon, authenticated;
grant select, insert, update, delete on public.push_devices, public.push_deliveries, public.push_wakeups to service_role;

-- A new account cannot claim a device previously registered by another account.
create function public.register_push_device(p_user uuid, p_endpoint text, p_key text, p_auth text, p_production boolean)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if exists(select 1 from public.push_devices where user_id = p_user and endpoint = p_endpoint
      and p256dh = p_key and auth_key = p_auth and production = p_production) then return true; end if;
  if (select count(*) from public.push_devices where user_id = p_user) >= 12 then return false; end if;
  insert into public.push_devices(user_id,endpoint,p256dh,auth_key,production)
    values(p_user,p_endpoint,p_key,p_auth,p_production) on conflict(endpoint) do nothing;
  return found;
end $$;

-- Read authoritative shift status and balance again on each dispatch attempt.
create function public.due_push_reminders(p_now timestamptz)
returns table(device_id uuid, kind text, event_key text)
language sql stable set search_path = '' as $$
  with clock as (select p_now at time zone 'America/Bahia' as local_now),
  events as (
    select s.user_id, 'shift' as kind, 's:' || s.id || ':' || s.data || ':' || s.hora_inicio as event_key
    from public.shifts s cross join clock c
    where s.status = 'agendado' and s.data between c.local_now::date and c.local_now::date + 1
      and (s.data + s.hora_inicio) > c.local_now + interval '90 minutes'
      and (s.data + s.hora_inicio) <= c.local_now + interval '2 hours'
    union all
    select distinct o.user_id, 'overdue', 'o:' || o.data_prevista
    from public.obligations_with_balance o join public.shifts s on s.id = o.shift_id and s.user_id = o.user_id
    cross join clock c where s.status = 'realizado' and o.saldo > 0
      and o.data_prevista = c.local_now::date - 1 and c.local_now::time >= time '08:00'
  )
  select d.id, e.kind, e.event_key from events e
  join public.push_devices d on d.user_id = e.user_id and d.production
  where not exists (select 1 from public.push_deliveries l where l.device_id=d.id and l.event_key=e.event_key
    and (l.sent or l.retry_after > p_now))
$$;

create function public.claim_push_reminders()
returns table(device_id uuid, kind text, event_key text, claim_id uuid, endpoint text, p256dh text, auth_key text)
language sql set search_path = '' as $$
  with batch as materialized (
    select * from public.due_push_reminders(now()) order by kind desc, event_key, device_id limit 60
  ), claimed as (
    insert into public.push_deliveries as l(device_id,event_key,retry_after)
    select b.device_id,b.event_key,now()+interval '4 minutes' from batch b
    on conflict(device_id,event_key) do update set claim_id=gen_random_uuid(), retry_after=excluded.retry_after
      where not l.sent and l.retry_after <= now()
    returning l.device_id,l.event_key,l.claim_id
  )
  select d.id,b.kind,b.event_key,c.claim_id,d.endpoint,d.p256dh,d.auth_key
  from claimed c join batch b using(device_id,event_key) join public.push_devices d on d.id=c.device_id
$$;

-- No secret in the scheduled command. Each wakeup is single-use and short-lived.
create function public.wake_push_dispatcher() returns void language plpgsql set search_path = '' as $$
declare wakeup uuid;
begin
  delete from public.push_deliveries where retry_after < now() - interval '3 days';
  delete from public.push_wakeups where expires_at <= now();
  if not exists(select 1 from public.push_devices where production) then return; end if;
  if not exists(select 1 from public.due_push_reminders(now())) then return; end if;
  insert into public.push_wakeups default values returning token into wakeup;
  perform net.http_post(url := 'https://meuplantao.pro/api/cron/push-alerts',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || wakeup),
    body := '{}'::jsonb, timeout_milliseconds := 55000);
end $$;
revoke all on function public.register_push_device(uuid,text,text,text,boolean), public.due_push_reminders(timestamptz),
  public.claim_push_reminders(),public.wake_push_dispatcher() from public,anon,authenticated;
grant execute on function public.register_push_device(uuid,text,text,text,boolean), public.claim_push_reminders(),
  public.due_push_reminders(timestamptz) to service_role;

-- Supabase includes both extensions. Plain PostgreSQL in the isolated CI has neither.
do $$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    perform cron.schedule('meuplantao-push-reminders','*/5 * * * *','select public.wake_push_dispatcher()');
  end if;
end $$;
update public.schema_contract set contract_version = '1.7.0',
  description = 'Lembretes opcionais por aparelho', applied_by = current_user, updated_at = now() where id = 1;
