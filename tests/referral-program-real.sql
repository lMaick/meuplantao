-- Exercita o cadastro, a conciliação e os ajustes no banco descartável do CI.
begin;

create function pg_temp.must_referral(p_ok boolean, p_message text) returns void
language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'Indicações: %', p_message; end if;
end;
$$;

create function pg_temp.referral_user(p_email text, p_date timestamptz, p_token uuid default null, p_app jsonb default '{}')
returns uuid language sql as $$
  insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at, raw_user_meta_data, raw_app_meta_data)
  values (gen_random_uuid(), 'authenticated', 'authenticated', p_email, now(), p_date, now(),
    jsonb_build_object('meuplantao_referral', p_token::text), p_app)
  returning id;
$$;

create function pg_temp.referral_quote(p_user uuid) returns uuid
language sql as $$
  insert into public.subscription_checkouts (user_id, plan_id, months, validity_days, amount, amount_cents)
  values (p_user, 'meuplantao-pro-1', 1, 30, 12.90, 1290) returning id;
$$;

create function pg_temp.referral_pay(p_user uuid, p_payment text, p_quote uuid, p_payer text default null)
returns jsonb language sql as $$
  select public.process_mercadopago_payment_with_referral(p_payment, p_user, 1, 30, 12.90, 'approved', p_quote, p_payer);
$$;

do $$
declare
  v_sponsor uuid := pg_temp.referral_user('sponsor@referral.example.test', now() - interval '240 hours');
  v_other uuid := pg_temp.referral_user('other@referral.example.test', now() - interval '50 days');
  v_admin uuid := pg_temp.referral_user('admin@referral.example.test', now(), null, '{"referral_admin":true}');
  v_existing uuid := pg_temp.referral_user('old@referral.example.test', now() - interval '1 day');
  v_buyer uuid;
  v_first uuid;
  v_google uuid;
  v_session uuid := gen_random_uuid();
  v_second_session uuid := gen_random_uuid();
  v_token uuid;
  v_expired uuid;
  v_quote uuid;
  v_code text;
  v_other_code text;
  v_review uuid;
  v_request uuid := gen_random_uuid();
  v_payment text;
  v_data jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_sponsor)::text, true);
  v_code := public.get_my_referral_link() ->> 'code';
  perform pg_temp.must_referral(public.get_my_referral_link() ->> 'code' = v_code, 'link pessoal estável');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other)::text, true);
  v_other_code := public.get_my_referral_link() ->> 'code';
  perform pg_temp.must_referral(v_code <> v_other_code, 'códigos únicos');

  perform pg_temp.must_referral(public.start_referral_visit(repeat('0', 32), null) is null, 'código inválido');
  v_token := public.start_referral_visit(v_code, null);
  perform pg_temp.must_referral(public.start_referral_visit(v_other_code, v_token) is null, 'primeiro convite válido');
  v_expired := public.start_referral_visit(v_other_code, null);
  update public.referral_visits set captured_at = now() - interval '31 days', expires_at = now() - interval '1 day'
   where token = v_expired;
  v_buyer := pg_temp.referral_user('expired@referral.example.test', now(), v_expired);
  perform pg_temp.must_referral(not exists (select 1 from public.referral_signups where user_id = v_buyer), 'convite vencido');

  update auth.users set raw_user_meta_data = jsonb_build_object('meuplantao_referral', v_token) where id = v_existing;
  perform pg_temp.must_referral(not exists (select 1 from public.referral_signups where user_id = v_existing), 'conta existente');
  perform pg_temp.must_referral(not public.claim_referral_visit(v_sponsor, v_token, now()), 'autoindicação');

  for v_index in 1..7 loop
    if v_index > 1 then v_token := public.start_referral_visit(v_code, null); end if;
    v_buyer := pg_temp.referral_user('buyer-' || v_index || '@referral.example.test', now(), v_token);
    v_quote := pg_temp.referral_quote(v_buyer);
    v_payment := 'referral-fixture-' || v_index;
    v_data := pg_temp.referral_pay(v_buyer, v_payment, v_quote, (10000000 + v_index)::text);
    perform pg_temp.must_referral((v_data->>'current_period_end')::timestamptz = now() + interval '1080 hours',
      'indicado recebe 30 dias comprados e 15 de bônus');
    perform pg_temp.must_referral((select referrer_id from public.referral_signups where user_id = v_buyer) = v_sponsor,
      'cadastro vinculado ao primeiro convite');

    if v_index = 1 then
      v_first := v_buyer;
      perform pg_temp.must_referral((select status = 'trialing' and current_period_end = now() + interval '840 hours'
        from public.subscriptions where user_id = v_sponsor), 'teste de quem indica estendido de 20 para 35 dias restantes');
      perform pg_temp.must_referral((select starts_at = now() + interval '480 hours'
        from public.referral_bonuses where payment_id = v_payment and kind = 'referrer'), 'bônus começa após teste');
      v_data := pg_temp.referral_pay(v_buyer, v_payment, v_quote);
      perform pg_temp.must_referral((v_data->>'already_processed')::boolean
        and (v_data->>'current_period_end')::timestamptz = now() + interval '1080 hours', 'repetição do pagamento');
      v_data := pg_temp.referral_pay(v_buyer, 'referral-fixture-renew', pg_temp.referral_quote(v_buyer));
      perform pg_temp.must_referral((v_data->>'current_period_end')::timestamptz = now() + interval '1800 hours',
        'renovação soma apenas os dias comprados');
    end if;
  end loop;
  perform pg_temp.must_referral((select bonuses_granted = 6 from public.referral_codes where user_id = v_sponsor),
    'limite de seis para quem indica');
  perform pg_temp.must_referral((select count(*) from public.referral_bonuses where payment_id = 'referral-fixture-7') = 1,
    'sétima indicação só premia o colega');

  perform pg_temp.referral_pay(v_other, 'referral-fixture-sponsor', pg_temp.referral_quote(v_other), '123456789');
  v_token := public.start_referral_visit(v_other_code, null);
  v_buyer := pg_temp.referral_user('same-payer@referral.example.test', now(), v_token);
  v_data := pg_temp.referral_pay(v_buyer, 'referral-fixture-same-payer', pg_temp.referral_quote(v_buyer), '123456789');
  perform pg_temp.must_referral((select denied_reason = 'same_payer' from public.referral_signups where user_id = v_buyer)
    and (v_data->>'current_period_end')::timestamptz = now() + interval '720 hours',
    'mesmo pagador não recebe bônus e conserva plano comprado');

  v_token := public.start_referral_visit(v_other_code, null);
  v_google := pg_temp.referral_user('first-google@referral.example.test', now(), null, '{"provider":"google"}');
  insert into auth.sessions (id, user_id, created_at, updated_at) values (v_session, v_google, now(), now());
  insert into auth.sessions (id, user_id, created_at, updated_at) values (v_second_session, v_google, now(), now());
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_google, 'session_id', v_second_session)::text, true);
  perform pg_temp.must_referral(not public.claim_google_referral(v_token), 'segundo login Google não atribui');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_google, 'session_id', v_session)::text, true);
  perform pg_temp.must_referral(public.claim_google_referral(v_token), 'conta nova com Google');
  perform pg_temp.must_referral(not public.claim_google_referral(v_token), 'conta Google só recebe uma atribuição');

  perform public.reconcile_mercadopago_reversal('referral-fixture-1', v_first, 'refunded', 1, 30, 12.90);
  perform pg_temp.must_referral((select count(*) from public.referral_bonuses
    where payment_id = 'referral-fixture-1' and flagged_at is not null and resolved_at is null) = 2, 'os dois bônus ficam para revisão');
  perform pg_temp.must_referral((select current_period_end = now() + interval '1080 hours'
    from public.subscriptions where user_id = v_first), 'estorno reduz plano; mantém bônus até revisão');

  begin
    perform public.referral_admin_report();
    raise exception 'Usuário comum leu o relatório';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin)::text, true);
  v_data := public.referral_admin_report();
  perform pg_temp.must_referral((v_data->>'pendingCount')::int = 2 and (v_data->>'signups')::int = 9
    and (v_data->>'paid')::int = 8 and (v_data->>'bonuses')::int = 13, 'contagens do relatório');

  select id into v_review from public.referral_bonuses where payment_id = 'referral-fixture-1' and kind = 'referred';
  v_data := public.referral_admin_adjust(null, null, 'Estorno conferido', v_review, false, v_request);
  perform pg_temp.must_referral((v_data->>'newEnd')::timestamptz = now() + interval '720 hours',
    'revisão preserva renovação aprovada');
  perform pg_temp.must_referral(public.referral_admin_adjust(null, null, 'Estorno conferido', v_review, false, v_request) = v_data,
    'reenvio do ajuste não muda a vigência novamente');

  select id into v_review from public.referral_bonuses where payment_id = 'referral-fixture-1' and kind = 'referrer';
  perform public.referral_admin_adjust(null, null, 'Bônus mantido após revisão', v_review, true, gen_random_uuid());
  v_data := public.referral_admin_report();
  perform pg_temp.must_referral((v_data->>'pendingCount')::int = 0
    and (v_data->'adjustments') @> '[{"resolution":"kept"},{"resolution":"removed"}]',
    'relatório mostra as decisões de manter e retirar, inclusive quando as datas não mudam');

  v_data := public.referral_admin_adjust('buyer-1@referral.example.test', 10, 'Ajuste de teste', null, null, gen_random_uuid());
  perform pg_temp.must_referral((v_data->>'newEnd')::timestamptz = now() + interval '960 hours', 'ajuste soma dias');
  v_data := public.referral_admin_adjust('buyer-1@referral.example.test', -20, 'Ajuste de teste', null, null, gen_random_uuid());
  perform pg_temp.must_referral((v_data->>'newEnd')::timestamptz = now() + interval '720 hours', 'ajuste não corta dias pagos');

  v_token := public.start_referral_visit(v_other_code, null);
  v_buyer := pg_temp.referral_user('buyer-refund-in-trial@referral.example.test', now(), v_token);
  perform pg_temp.referral_pay(v_buyer, 'referral-fixture-trial-refund', pg_temp.referral_quote(v_buyer));
  perform public.reconcile_mercadopago_reversal('referral-fixture-trial-refund', v_buyer, 'refunded', 1, 30, 12.90);
  select id into v_review from public.referral_bonuses where payment_id = 'referral-fixture-trial-refund' and kind = 'referred';
  v_data := public.referral_admin_adjust(null, null, 'Retirar bônus após estorno', v_review, false, gen_random_uuid());
  perform pg_temp.must_referral((v_data->>'previousEnd')::timestamptz = now() + interval '360 hours'
    and (v_data->>'newEnd')::timestamptz = now(), 'retira o único bônus mesmo dentro do teste grátis');
  perform pg_temp.must_referral((select status = 'canceled' from public.subscriptions where user_id = v_buyer),
    'sem Pro restante, volta ao período de teste da conta');

  perform pg_temp.must_referral(not has_table_privilege('authenticated', 'public.referral_bonuses', 'select')
    and not has_function_privilege('authenticated', 'public.process_mercadopago_payment_with_referral(text,uuid,integer,integer,numeric,text,uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.get_my_referral_link()', 'execute'), 'permissões mínimas');

  raise notice 'Indicado % → %; quem indicou (teste) % → %; fim após estorno e retirada do bônus %',
    now() + interval '720 hours', now() + interval '1080 hours',
    now() + interval '480 hours', now() + interval '840 hours', now() + interval '720 hours';
end;
$$;

rollback;
