-- Mostra a decisão registrada, inclusive nas revisões feitas antes desta migração.
create or replace function public.referral_admin_report() returns jsonb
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
    'adjustments', (select coalesce(jsonb_agg(to_jsonb(recent) order by recent."createdAt" desc, recent.id), '[]'::jsonb) from (
      select adjustment.id, beneficiary.email, adjustment.reason, adjustment.previous_end as "previousEnd",
             adjustment.new_end as "newEnd", adjustment.created_at as "createdAt", bonus.resolution
        from public.referral_adjustments adjustment
        join auth.users beneficiary on beneficiary.id = adjustment.user_id
        left join public.referral_bonuses bonus on bonus.id = adjustment.bonus_id
       order by adjustment.created_at desc, adjustment.id limit 10
    ) recent)
  );
end;
$$;
