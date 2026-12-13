create or replace function public.referral_admin_adjust(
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

  -- O período de teste só compõe a vigência registrada quando o Pro está agendado.
  -- Com o Pro ativo, o teste gratuito tem vigência própria.
  if v_remove > interval '0' and v_before > now() then
    v_after := least(v_before, greatest(
      now(), case when v_pending_trial then v_trial_end end,
      public.referral_paid_floor(v_user), v_before - v_remove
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
