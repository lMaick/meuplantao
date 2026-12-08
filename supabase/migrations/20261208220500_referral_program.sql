-- MAI-189: indicação, bônus de Pro e revisão de estornos.
create table public.referral_settings (
  singleton boolean primary key default true check (singleton),
  referrer_bonus_limit integer not null default 6 check (referrer_bonus_limit >= 0),
  payer_salt uuid not null default gen_random_uuid()
);

insert into public.referral_settings default values;

create table public.referral_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  bonuses_granted integer not null default 0 check (bonuses_granted >= 0)
);

create table public.referral_visits (
  token uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.referral_codes(user_id) on delete cascade,
  captured_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '720 hours'
);

create index referral_visits_expiry_idx on public.referral_visits (expires_at);

create table public.referral_signups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  referrer_id uuid references public.referral_codes(user_id) on delete set null,
  created_at timestamptz not null default now(),
  first_payment_id text unique,
  first_paid_at timestamptz,
  denied_reason text check (denied_reason in ('same_email', 'same_payer')),
  check (user_id <> referrer_id)
);

create table public.referral_oauth_signups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_session_id uuid,
  created_at timestamptz not null default now()
);

create index referral_oauth_signups_creation_idx on public.referral_oauth_signups (created_at);

create table public.referral_payers (
  user_id uuid not null references auth.users(id) on delete cascade,
  payer_digest bytea not null,
  primary key (user_id, payer_digest)
);

create table public.referral_bonuses (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id uuid not null references auth.users(id) on delete cascade,
  payment_id text not null,
  kind text not null check (kind in ('referrer', 'referred')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  created_at timestamptz not null default now(),
  flagged_at timestamptz,
  resolved_at timestamptz,
  resolution text check (resolution in ('kept', 'removed')),
  unique (payment_id, kind)
);

create index referral_bonuses_pending_idx on public.referral_bonuses (flagged_at)
  where flagged_at is not null and resolved_at is null;

create table public.referral_adjustments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  admin_id uuid references auth.users(id) on delete set null,
  bonus_id uuid references public.referral_bonuses(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 300),
  previous_end timestamptz,
  new_end timestamptz,
  created_at timestamptz not null default now()
);

alter table public.referral_settings enable row level security;
alter table public.referral_codes enable row level security;
alter table public.referral_visits enable row level security;
alter table public.referral_signups enable row level security;
alter table public.referral_oauth_signups enable row level security;
alter table public.referral_payers enable row level security;
alter table public.referral_bonuses enable row level security;
alter table public.referral_adjustments enable row level security;

revoke all on public.referral_settings, public.referral_codes, public.referral_visits,
  public.referral_signups, public.referral_oauth_signups, public.referral_payers,
  public.referral_bonuses, public.referral_adjustments from public, anon, authenticated, service_role;

create function public.get_my_referral_link() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_code public.referral_codes;
begin
  if v_user is null then
    raise exception using errcode = '42501', message = 'Autenticação necessária';
  end if;

  insert into public.referral_codes (user_id) values (v_user)
    on conflict (user_id) do nothing;
  select * into strict v_code from public.referral_codes where user_id = v_user;

  return jsonb_build_object(
    'code', v_code.code,
    'bonusesGranted', v_code.bonuses_granted,
    'canAdminister', coalesce((select raw_app_meta_data @> '{"referral_admin":true}' from auth.users where id = v_user), false),
    'bonusLimit', (select referrer_bonus_limit from public.referral_settings where singleton)
  );
end;
$$;

create function public.start_referral_visit(p_code text, p_existing_token uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_referrer uuid;
  v_token uuid;
begin
  if exists (select 1 from public.referral_visits where token = p_existing_token and expires_at > now()) then
    return null;
  end if;

  select user_id into v_referrer from public.referral_codes where code = p_code for key share;
  if v_referrer is null then
    return null;
  end if;

  -- Só IDs opacos são armazenados. A limpeza é limitada por visita.
  delete from public.referral_visits where token in (
    select token from public.referral_visits where expires_at <= now()
    order by expires_at limit 50 for update skip locked
  );
  delete from public.referral_oauth_signups where user_id in (
    select user_id from public.referral_oauth_signups where created_at < now() - interval '30 minutes'
    order by created_at limit 50 for update skip locked
  );

  insert into public.referral_visits (referrer_id) values (v_referrer) returning token into v_token;
  return v_token;
end;
$$;

create function public.claim_referral_visit(p_user uuid, p_token uuid, p_created_at timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_referrer uuid;
begin
  delete from public.referral_visits
   where token = p_token and expires_at > p_created_at and captured_at <= p_created_at
     and referrer_id <> p_user
   returning referrer_id into v_referrer;

  if v_referrer is null then
    return false;
  end if;

  insert into public.referral_signups (user_id, referrer_id) values (p_user, v_referrer)
    on conflict (user_id) do nothing;
  return found;
end;
$$;

create function public.capture_referral_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := new.raw_user_meta_data ->> 'meuplantao_referral';
begin
  if new.raw_app_meta_data ->> 'provider' = 'google' then
    insert into public.referral_oauth_signups (user_id) values (new.id);
  elsif v_token ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    perform public.claim_referral_visit(new.id, v_token::uuid, coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;

create trigger capture_referral_signup after insert on auth.users
for each row execute function public.capture_referral_signup();

create function public.capture_first_referral_session() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.referral_oauth_signups set first_session_id = new.id
   where user_id = new.user_id and first_session_id is null;
  return new;
end;
$$;

create trigger capture_first_referral_session after insert on auth.sessions
for each row execute function public.capture_first_referral_session();

create function public.claim_google_referral(p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_created_at timestamptz;
begin
  -- O primeiro login precisa ser da conta criada depois da visita.
  delete from public.referral_oauth_signups
   where user_id = v_user and first_session_id::text = (auth.jwt() ->> 'session_id')
     and created_at >= now() - interval '30 minutes'
   returning created_at into v_created_at;

  if v_created_at is null then
    return false;
  end if;
  return public.claim_referral_visit(v_user, p_token, v_created_at);
end;
$$;

create function public.change_referral_access(p_user uuid, p_end timestamptz, p_pending_trial boolean)
returns void
language sql security definer set search_path = '' as $$
  insert into public.subscriptions (user_id, status, current_period_end)
  values (p_user, case when p_pending_trial then 'trialing' when p_end > now() then 'active' else 'canceled' end, p_end)
  on conflict (user_id) do update
    set status = excluded.status, current_period_end = excluded.current_period_end;
$$;

create function public.grant_referral_bonus(p_user uuid, p_payment_id text, p_kind text)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_trial_end timestamptz;
  v_end timestamptz;
  v_status text;
  v_start timestamptz;
  v_pending_trial boolean;
begin
  select created_at + interval '720 hours' into v_trial_end from auth.users where id = p_user;
  select current_period_end, status into v_end, v_status from public.subscriptions where user_id = p_user;
  v_pending_trial := coalesce(v_trial_end > now() and (v_end is null or v_end <= now() or v_status = 'trialing'), false);
  v_start := greatest(v_end, now(), case when v_pending_trial then v_trial_end end);

  insert into public.referral_bonuses (beneficiary_id, payment_id, kind, starts_at, ends_at)
    values (p_user, p_payment_id, p_kind, v_start, v_start + interval '360 hours');
  perform public.change_referral_access(p_user, v_start + interval '360 hours', v_pending_trial);
  return v_start + interval '360 hours';
end;
$$;

create function public.process_mercadopago_payment_with_referral(
  p_payment_id text, p_user_id uuid, p_months integer, p_validity_days integer,
  p_amount numeric, p_status text, p_checkout_id uuid, p_payer_account_id text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pid text := btrim(p_payment_id);
  v_referrer uuid;
  v_signup public.referral_signups;
  v_result jsonb;
  v_payer_digest bytea;
  v_same_email boolean;
  v_same_payer boolean;
  v_older_payment boolean;
  v_end timestamptz;
  v_cap integer;
begin
  select referrer_id into v_referrer from public.referral_signups where user_id = p_user_id;

  -- A conciliação e os ajustes usam o mesmo lock por conta. Quando há dois
  -- titulares, adquira os locks na mesma ordem para serializar o limite.
  if v_referrer is not null then
    perform pg_advisory_xact_lock(least(hashtext(p_user_id::text), hashtext(v_referrer::text)));
    perform pg_advisory_xact_lock(greatest(hashtext(p_user_id::text), hashtext(v_referrer::text)));
  end if;

  v_result := public.process_mercadopago_subscription_payment(
    p_payment_id, p_user_id, p_months, p_validity_days, p_amount, p_status, p_checkout_id
  );

  if not exists (select 1 from public.subscription_payments
    where mercadopago_payment_id = v_pid and user_id = p_user_id and status = 'approved') then
    return v_result;
  end if;

  select referrer_bonus_limit,
         case when p_payer_account_id ~ '^[1-9][0-9]{0,23}$'
           then sha256(convert_to(payer_salt::text || ':' || p_payer_account_id, 'UTF8')) end
    into strict v_cap, v_payer_digest from public.referral_settings where singleton;

  if v_payer_digest is not null then
    insert into public.referral_payers (user_id, payer_digest) values (p_user_id, v_payer_digest)
      on conflict do nothing;
  end if;

  select * into v_signup from public.referral_signups where user_id = p_user_id for update;
  if not found or v_signup.first_payment_id is not null then
    return v_result;
  end if;

  select exists (
    select 1 from public.subscription_payments payment
     where payment.user_id = p_user_id and payment.mercadopago_payment_id <> v_pid
       and (payment.status = 'approved' or exists (
         select 1 from public.subscription_payment_events event
          where event.user_id = p_user_id and event.mercadopago_payment_id = payment.mercadopago_payment_id
            and event.from_status = 'approved'
       ))
       and (not coalesce((v_result ->> 'already_processed')::boolean, false)
         or (payment.processed_at, payment.created_at, payment.id) < (
           select processed_at, created_at, id from public.subscription_payments where mercadopago_payment_id = v_pid
         ))
  ) into v_older_payment;
  if v_older_payment then
    return v_result;
  end if;

  if v_signup.referrer_id is not null then
    select lower(trim(buyer.email)) = lower(trim(sponsor.email)) into v_same_email
      from auth.users buyer cross join auth.users sponsor
     where buyer.id = p_user_id and sponsor.id = v_signup.referrer_id;

    select exists (select 1 from public.referral_payers
      where user_id = v_signup.referrer_id and payer_digest = v_payer_digest)
      into v_same_payer;
  end if;

  update public.referral_signups
     set first_payment_id = v_pid,
         first_paid_at = now(),
         denied_reason = case when v_same_email then 'same_email' when v_same_payer then 'same_payer' end
   where user_id = p_user_id;

  if v_same_email or v_same_payer then
    return v_result;
  end if;

  v_end := public.grant_referral_bonus(p_user_id, v_pid, 'referred');

  update public.referral_codes set bonuses_granted = bonuses_granted + 1
   where user_id = v_signup.referrer_id and bonuses_granted < v_cap;
  if found then
    perform public.grant_referral_bonus(v_signup.referrer_id, v_pid, 'referrer');
  end if;

  return v_result || jsonb_build_object('current_period_end', v_end);
end;
$$;

create function public.flag_reversed_referral_bonuses() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.referral_bonuses set flagged_at = now()
   where payment_id = new.mercadopago_payment_id and flagged_at is null;
  return new;
end;
$$;

create trigger flag_reversed_referral_bonuses after update of status on public.subscription_payments
for each row when (old.status = 'approved' and new.status in ('refunded', 'charged_back'))
execute function public.flag_reversed_referral_bonuses();

create trigger flag_deleted_account_referral_bonuses after update of status on public.deleted_account_receipts
for each row when (old.status = 'approved' and new.status in ('refunded', 'charged_back'))
execute function public.flag_reversed_referral_bonuses();

create function public.require_referral_admin() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid();
begin
  if not exists (select 1 from auth.users where id = v_admin and raw_app_meta_data @> '{"referral_admin":true}') then
    raise exception using errcode = '42501', message = 'Acesso restrito';
  end if;
  return v_admin;
end;
$$;

create function public.referral_admin_report() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_referral_admin();
  return jsonb_build_object(
    'signups', (select count(*) from public.referral_signups),
    'paid', (select count(*) from public.referral_signups where first_paid_at is not null),
    'bonuses', (select count(*) from public.referral_bonuses),
    'pendingCount', (select count(*) from public.referral_bonuses where flagged_at is not null and resolved_at is null),
    'pending', (select coalesce(jsonb_agg(to_jsonb(pending) order by pending."flaggedAt", pending.id), '[]'::jsonb) from (
      select bonus.id, beneficiary.email, bonus.kind, bonus.flagged_at as "flaggedAt"
        from public.referral_bonuses bonus join auth.users beneficiary on beneficiary.id = bonus.beneficiary_id
       where bonus.flagged_at is not null and bonus.resolved_at is null
       order by bonus.flagged_at, bonus.id limit 50
    ) pending),
    'adjustments', (select coalesce(jsonb_agg(to_jsonb(recent) order by recent."createdAt" desc), '[]'::jsonb) from (
      select adjustment.id, beneficiary.email, adjustment.reason, adjustment.previous_end as "previousEnd",
             adjustment.new_end as "newEnd", adjustment.created_at as "createdAt"
        from public.referral_adjustments adjustment join auth.users beneficiary on beneficiary.id = adjustment.user_id
       order by adjustment.created_at desc, adjustment.id limit 10
    ) recent)
  );
end;
$$;

create function public.referral_paid_floor(p_user uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_charge record;
  v_end timestamptz;
begin
  for v_charge in select validity_days, processed_at from public.subscription_payments
    where user_id = p_user and status = 'approved' order by processed_at, created_at, id
  loop
    v_end := greatest(v_end, v_charge.processed_at) + make_interval(hours => v_charge.validity_days * 24);
  end loop;
  return v_end;
end;
$$;

create function public.referral_admin_adjust(
  p_email text, p_days integer, p_reason text, p_bonus_id uuid, p_keep boolean, p_request_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public.require_referral_admin();
  v_user uuid;
  v_bonus public.referral_bonuses;
  v_before timestamptz;
  v_after timestamptz;
  v_trial_end timestamptz;
  v_status text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_existing public.referral_adjustments;
  v_remove interval;
  v_pending_trial boolean;
begin
  if p_request_id is null then
    raise exception using errcode = '22023', message = 'Ajuste inválido.';
  end if;
  perform pg_advisory_xact_lock(189, hashtext(p_request_id::text));
  select * into v_existing from public.referral_adjustments where request_id = p_request_id and admin_id = v_admin;
  if found then
    return jsonb_build_object('previousEnd', v_existing.previous_end, 'newEnd', v_existing.new_end);
  end if;

  if char_length(v_reason) not between 3 and 300 then
    raise exception using errcode = '22023', message = 'Informe um motivo de 3 a 300 caracteres.';
  end if;

  if p_bonus_id is null then
    if p_days is null or p_days = 0 or abs(p_days::bigint) > 365 then
      raise exception using errcode = '22023', message = 'Informe de 1 a 365 dias para somar ou remover.';
    end if;
    begin
      select id into strict v_user from auth.users where lower(email) = lower(btrim(p_email));
    exception
      when no_data_found then v_user := null;
      when too_many_rows then
        raise exception using errcode = '22023', message = 'Mais de uma conta usa esse e-mail.';
    end;
  else
    select beneficiary_id into v_user from public.referral_bonuses where id = p_bonus_id;
  end if;

  if v_user is null then
    raise exception using errcode = '22023', message = 'Conta ou bônus não localizado.';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_user::text));

  select created_at + interval '720 hours' into v_trial_end from auth.users where id = v_user;
  select current_period_end, status into v_before, v_status
    from public.subscriptions where user_id = v_user for update;
  v_pending_trial := coalesce(v_trial_end > now()
    and (v_before is null or v_before <= now() or v_status = 'trialing'), false);
  v_after := v_before;

  if p_bonus_id is not null then
    select * into v_bonus from public.referral_bonuses
     where id = p_bonus_id and flagged_at is not null and resolved_at is null for update;
    if not found or p_keep is null then
      raise exception using errcode = '22023', message = 'O bônus já foi revisado ou não está pendente.';
    end if;
    if not p_keep then
      v_remove := greatest(interval '0', v_bonus.ends_at - greatest(v_bonus.starts_at, now()));
    end if;
  elsif p_days > 0 then
    v_after := greatest(v_before, now(), case when v_pending_trial then v_trial_end end)
      + make_interval(hours => p_days * 24);
  else
    v_remove := make_interval(hours => -p_days * 24);
  end if;

  if v_remove > interval '0' and v_before > now() then
    v_after := least(v_before, greatest(
      now(), v_trial_end, public.referral_paid_floor(v_user), v_before - v_remove
    ));
  end if;

  if p_bonus_id is null and v_after is not distinct from v_before then
    raise exception using errcode = '22023', message = 'Nenhum dia extra disponível para remover.';
  end if;

  if v_after is distinct from v_before then
    perform public.change_referral_access(v_user, v_after, v_pending_trial);
  end if;

  insert into public.referral_adjustments (request_id, user_id, admin_id, bonus_id, reason, previous_end, new_end)
    values (p_request_id, v_user, v_admin, p_bonus_id, v_reason, v_before, v_after);

  if p_bonus_id is not null then
    update public.referral_bonuses set resolved_at = now(), resolution = case when p_keep then 'kept' else 'removed' end
     where id = p_bonus_id;
  end if;

  return jsonb_build_object('previousEnd', v_before, 'newEnd', v_after);
end;
$$;

revoke all on function public.get_my_referral_link(), public.start_referral_visit(text, uuid),
  public.claim_referral_visit(uuid, uuid, timestamptz), public.capture_referral_signup(),
  public.capture_first_referral_session(), public.claim_google_referral(uuid),
  public.change_referral_access(uuid, timestamptz, boolean), public.grant_referral_bonus(uuid, text, text),
  public.process_mercadopago_payment_with_referral(text, uuid, integer, integer, numeric, text, uuid, text),
  public.flag_reversed_referral_bonuses(), public.require_referral_admin(), public.referral_admin_report(),
  public.referral_paid_floor(uuid), public.referral_admin_adjust(text, integer, text, uuid, boolean, uuid)
from public, anon, authenticated, service_role;

grant execute on function public.get_my_referral_link(), public.claim_google_referral(uuid),
  public.referral_admin_report(), public.referral_admin_adjust(text, integer, text, uuid, boolean, uuid) to authenticated;
grant execute on function public.start_referral_visit(text, uuid),
  public.process_mercadopago_payment_with_referral(text, uuid, integer, integer, numeric, text, uuid, text)
to service_role;

update public.schema_contract set contract_version = '1.8.0',
  description = 'Indicações com bônus no primeiro pagamento e revisão de estorno',
  applied_by = current_user, updated_at = now()
where id = 1;
