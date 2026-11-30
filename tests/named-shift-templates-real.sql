-- Cenário de uso real em banco descartável do CI, sem persistir a massa.
begin;
insert into auth.users(id, aud, role, email, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000184', 'authenticated', 'authenticated', 'turno@example.test', now(), now());
insert into public.subscriptions(user_id,status,current_period_end)
  values ('00000000-0000-0000-0000-000000000184','active',now()+interval '10 days')
  on conflict (user_id) do update set status='active', current_period_end=excluded.current_period_end;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000184', true);
set local role authenticated;
do $$
declare
  place uuid;
  template uuid;
  first_shift public.shifts;
  repeated public.shifts;
begin
  insert into public.places(user_id,nome) values (auth.uid(),'Hospital de teste') returning id into place;
  insert into public.shift_templates(user_id,place_id,nome,cor,hora_inicio,hora_fim,valor_previsto)
    values (auth.uid(),place,'UTI Noite','roxo','19:00','07:00',null) returning id into template;

  first_shift := public.save_shift_with_template(template,null,place,current_date,'19:00','07:00',
    null,'agendado',null,null,null,'teste-turno');
  repeated := public.save_shift_with_template(template,null,place,current_date,'19:00','07:00',
    null,'agendado',null,null,null,'teste-turno');
  if repeated.id <> first_shift.id or first_shift.template_id is distinct from template then
    raise exception 'Repetir o pedido deveria devolver o mesmo plantão com turno';
  end if;
  repeated := public.save_shift_with_obligation(first_shift.id,place,current_date,'19:00','07:00',
    1200,'realizado',current_date,place,null,null);
  if repeated.template_id is distinct from template then raise exception 'Confirmar perdeu o turno'; end if;
  repeated := public.save_shift_with_template(null,first_shift.id,place,current_date,'19:00','07:00',
    1200,'realizado',current_date,place,null,null);
  if repeated.template_id is not null then raise exception 'Remover vínculo falhou'; end if;
  if not exists (select 1 from public.shift_templates where id=template and user_id=auth.uid()) then
    raise exception 'Turno precisa continuar disponível para outros plantões';
  end if;
end;
$$;
rollback;
