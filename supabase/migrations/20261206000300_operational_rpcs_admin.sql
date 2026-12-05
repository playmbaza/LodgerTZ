-- Operational RPCs for dashboards, reporting, reconciliation, levy collection,
-- return review and tax administration. Reconstructed 1:1 from the live project catalog.

CREATE OR REPLACE FUNCTION public.register_lodge(p_owner_name text, p_phone text, p_lodge_name text, p_region text, p_district text, p_council text, p_ward text, p_street text, p_tin text, p_license_no text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  return public.submit_owner_application(
    p_owner_name, p_phone, p_lodge_name, p_region, p_district,
    p_council, p_ward, p_street, p_tin, p_license_no, p_request
  );
end
$function$;
revoke all on function public.register_lodge(p_owner_name text, p_phone text, p_lodge_name text, p_region text, p_district text, p_council text, p_ward text, p_street text, p_tin text, p_license_no text, p_request uuid) from public, anon, authenticated;
grant execute on function public.register_lodge(p_owner_name text, p_phone text, p_lodge_name text, p_region text, p_district text, p_council text, p_ward text, p_street text, p_tin text, p_license_no text, p_request uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.get_lodge_dashboard(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'LODGE_OWNER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'occupied', d.occupied,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'booked_nights', d.booked_nights,
    'outstanding_balance', (
      select coalesce(sum(x.due - x.paid), 0) from (
        select s.rate * s.nights as due,
          (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id) as paid
        from public.stays s
        where s.lodge_id = d.lodge_id and s.check_out is null
      ) x
    ),
    'pending_adjustments', (
      select count(*) from public.payment_adjustments a
      where a.lodge_id = d.lodge_id and a.status = 'REQUESTED'
    ),
    'requested_refunds', (
      select count(*) from public.refunds r
      where r.lodge_id = d.lodge_id and r.status = 'REQUESTED'
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal management dashboard; not an official financial statement.'
  );
end
$function$;
revoke all on function public.get_lodge_dashboard(p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.get_lodge_dashboard(p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.get_council_dashboard(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'COUNCIL_OFFICER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'occupied', d.occupied,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'booked_nights', d.booked_nights,
    'levy_outstanding', (
      select coalesce(sum(
        a.calculated_amount - coalesce((
          select sum(c.amount) from public.municipal_levy_collections c where c.assessment_id = a.id
        ), 0)
      ), 0)
      from public.municipal_levy_assessments a
      where a.lodge_id = d.lodge_id and a.status in ('INTERNAL_ESTIMATE', 'UNDER_REVIEW')
    ),
    'inspections_in_window', (
      select count(*) from public.inspections i
      where i.lodge_id = d.lodge_id and i.created_at >= p_from and i.created_at < p_to
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal council dashboard; not an official municipal statement.'
  );
end
$function$;
revoke all on function public.get_council_dashboard(p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.get_council_dashboard(p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.get_tra_dashboard(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.portal_role;
  v_period date := date_trunc('month', now())::date;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'TRA_OFFICER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'current_period_return', (
      select jsonb_build_object(
        'status', r.status,
        'declared_turnover', r.declared_turnover,
        'submitted_at', r.submitted_at
      )
      from public.returns r
      where r.lodge_id = d.lodge_id and r.period = v_period
    ),
    'open_notices', (
      select count(*) from public.audit_notices n
      where n.lodge_id = d.lodge_id and n.status <> 'CLOSED'
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'current_period', v_period,
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal TRA dashboard; not an official tax assessment.'
  );
end
$function$;
revoke all on function public.get_tra_dashboard(p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.get_tra_dashboard(p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.get_registered_lodges(p_search text DEFAULT NULL::text)
 RETURNS TABLE(lodge_id uuid, lodge_name text, owner_name text, region text, district text, council text, ward text, tin text, vrn text, license_no text, lodge_status text, rooms bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.account_status = 'ACTIVE'
      and p.role in ('COUNCIL_OFFICER', 'TRA_OFFICER')
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select l.id,
         l.name,
         l.owner_name,
         l.region,
         l.district,
         l.council,
         l.ward,
         l.tin,
         l.vrn,
         l.license_no,
         l.status,
         (select count(*) from public.rooms r where r.lodge_id = l.id)
  from public.lodges l
  where private.allowed(l.id, array['COUNCIL_OFFICER', 'TRA_OFFICER']::public.portal_role[])
    and (
      p_search is null
      or nullif(trim(p_search), '') is null
      or l.name ilike '%' || trim(p_search) || '%'
      or l.tin ilike '%' || trim(p_search) || '%'
      or l.license_no ilike '%' || trim(p_search) || '%'
    )
  order by l.name;
end
$function$;
revoke all on function public.get_registered_lodges(p_search text) from public, anon, authenticated;
grant execute on function public.get_registered_lodges(p_search text) to authenticated;

CREATE OR REPLACE FUNCTION public.get_taxpayer_summary(p_lodge uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge public.lodges;
  v_recent_period date := (date_trunc('month', now()) - interval '1 month')::date;
begin
  select * into v_lodge from public.lodges where id = p_lodge;
  if not found or not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge', jsonb_build_object(
      'id', v_lodge.id,
      'name', v_lodge.name,
      'owner_name', v_lodge.owner_name,
      'region', v_lodge.region,
      'district', v_lodge.district,
      'council', v_lodge.council,
      'ward', v_lodge.ward,
      'tin', v_lodge.tin,
      'vrn', v_lodge.vrn,
      'license_no', v_lodge.license_no,
      'status', v_lodge.status
    ),
    'rooms', (select count(*) from public.rooms where lodge_id = p_lodge),
    'monthly_summaries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', m.period,
        'booked_turnover', m.booked_turnover,
        'collected', m.collected,
        'refunded', m.refunded,
        'expenses', m.expenses,
        'occupied_nights', m.occupied_nights,
        'declared_turnover', m.declared_turnover
      ) order by m.period desc)
      from (
        select * from public.monthly_lodge_summaries
        where lodge_id = p_lodge
        order by period desc limit 12
      ) m
    ), '[]'::jsonb),
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', r.period,
        'declared_turnover', r.declared_turnover,
        'status', r.status,
        'submitted_at', r.submitted_at,
        'reviewed_at', r.reviewed_at,
        'review_notes', r.review_notes
      ) order by r.period desc)
      from (
        select * from public.returns
        where lodge_id = p_lodge
        order by period desc limit 12
      ) r
    ), '[]'::jsonb),
    'open_audit_notices', (
      select count(*) from public.audit_notices
      where lodge_id = p_lodge and status <> 'CLOSED'
    ),
    'recent_period', v_recent_period,
    'disclaimer', 'Internal taxpayer overview; not an official tax assessment.'
  );
end
$function$;
revoke all on function public.get_taxpayer_summary(p_lodge uuid) from public, anon, authenticated;
grant execute on function public.get_taxpayer_summary(p_lodge uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.generate_taxpayer_report(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge public.lodges;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid reporting window is required';
  end if;
  select * into v_lodge from public.lodges where id = p_lodge;
  if not found or not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge', jsonb_build_object(
      'id', v_lodge.id, 'name', v_lodge.name, 'owner_name', v_lodge.owner_name,
      'tin', v_lodge.tin, 'vrn', v_lodge.vrn, 'license_no', v_lodge.license_no,
      'region', v_lodge.region, 'council', v_lodge.council
    ),
    'window_from', p_from,
    'window_to', p_to,
    'stays', jsonb_build_object(
      'count', (
        select count(*) from public.stays
        where lodge_id = p_lodge and check_in >= p_from and check_in < p_to
      ),
      'nights', (
        select coalesce(sum(nights), 0) from public.stays
        where lodge_id = p_lodge and check_in >= p_from and check_in < p_to
      ),
      'booked_turnover', (
        select coalesce(sum(rate::numeric * nights), 0) from public.stays
        where lodge_id = p_lodge and check_in >= p_from and check_in < p_to
      )
    ),
    'payments', jsonb_build_object(
      'count', (
        select count(*) from public.payments
        where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
      ),
      'total', (
        select coalesce(sum(amount), 0) from public.payments
        where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
      ),
      'by_method', coalesce((
        select jsonb_object_agg(method, total) from (
          select method, sum(amount) as total
          from public.payments
          where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
          group by method
        ) m
      ), '{}'::jsonb)
    ),
    'refunds_total', (
      select coalesce(sum(amount), 0) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at >= p_from and authorized_at < p_to
    ),
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', r.period, 'declared_turnover', r.declared_turnover,
        'status', r.status, 'submitted_at', r.submitted_at, 'reviewed_at', r.reviewed_at
      ) order by r.period)
      from public.returns r
      where r.lodge_id = p_lodge
        and r.submitted_at >= p_from and r.submitted_at < p_to
    ), '[]'::jsonb),
    'audit_notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reference', n.reference, 'notice_type', n.notice_type,
        'reason_code', n.reason_code, 'status', n.status, 'created_at', n.created_at
      ) order by n.created_at)
      from public.audit_notices n
      where n.lodge_id = p_lodge and n.created_at >= p_from and n.created_at < p_to
    ), '[]'::jsonb),
    'generated_at', now(),
    'disclaimer', 'Internal taxpayer report; not an official tax assessment or notice.'
  );
end
$function$;
revoke all on function public.generate_taxpayer_report(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.generate_taxpayer_report(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.generate_council_report(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid reporting window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'COUNCIL_OFFICER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'booked_nights', d.booked_nights,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'levy_assessments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'period_start', a.period_start,
        'calculated_amount', a.calculated_amount,
        'collected', coalesce((
          select sum(c.amount) from public.municipal_levy_collections c where c.assessment_id = a.id
        ), 0)
      ) order by a.period_start), '[]'::jsonb)
      from public.municipal_levy_assessments a
      where a.lodge_id = d.lodge_id
        and a.created_at >= p_from and a.created_at < p_to
    ),
    'inspections', (
      select count(*) from public.inspections i
      where i.lodge_id = d.lodge_id and i.created_at >= p_from and i.created_at < p_to
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal council management report; not an official municipal statement.'
  );
end
$function$;
revoke all on function public.generate_council_report(p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.generate_council_report(p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.get_compliance_summary(p_lodge uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_expected_periods int;
  v_submitted int;
  v_accepted int;
  v_queried int;
  v_first_return date;
  v_last_return date;
begin
  if not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select count(distinct period) into v_submitted from public.returns
  where lodge_id = p_lodge and status <> 'draft';
  select count(*) into v_accepted from public.returns
  where lodge_id = p_lodge and status = 'accepted_internal';
  select count(*) into v_queried from public.returns
  where lodge_id = p_lodge and status = 'queried';
  select min(period), max(period) into v_first_return, v_last_return
  from public.returns where lodge_id = p_lodge;

  v_expected_periods := case when v_first_return is null then 0 else
    greatest(0, (
      extract(year from age(date_trunc('month', now())::date, v_first_return)) * 12
      + extract(month from age(date_trunc('month', now())::date, v_first_return))
    )::int)
  end;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'expected_periods_since_first_return', v_expected_periods,
    'submitted_periods', v_submitted,
    'accepted_periods', v_accepted,
    'queried_periods', v_queried,
    'first_return_period', v_first_return,
    'latest_return_period', v_last_return,
    'open_audit_notices', (
      select count(*) from public.audit_notices
      where lodge_id = p_lodge and status <> 'CLOSED'
    ),
    'disclaimer', 'Internal compliance overview; not an official compliance determination.'
  );
end
$function$;
revoke all on function public.get_compliance_summary(p_lodge uuid) from public, anon, authenticated;
grant execute on function public.get_compliance_summary(p_lodge uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.reconcile_declared_turnover(p_lodge uuid, p_period date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_declared bigint;
  v_booked numeric;
  v_collected bigint;
  v_return public.returns;
begin
  if p_period is null or extract(day from p_period) <> 1 then
    raise exception 'Provide the first day of the month';
  end if;
  if not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select * into v_return from public.returns
  where lodge_id = p_lodge and period = p_period;
  v_declared := v_return.declared_turnover;

  select coalesce(sum(rate::numeric * nights), 0) into v_booked
  from public.stays
  where lodge_id = p_lodge
    and check_in >= p_period and check_in < p_period + interval '1 month';
  select coalesce(sum(amount), 0) into v_collected
  from public.payments
  where lodge_id = p_lodge
    and received_at >= p_period and received_at < p_period + interval '1 month';

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'period', p_period,
    'declared_turnover', v_declared,
    'booked_turnover', v_booked,
    'collected_total', v_collected,
    'variance_declared_vs_booked', case when v_declared is null then null
      else v_declared - v_booked end,
    'status', case
      when v_return.id is null then 'NO_RETURN'
      when v_return.status = 'draft' then 'NOT_SUBMITTED'
      when abs(coalesce(v_declared, 0) - v_booked) <= 1 then 'CONSISTENT'
      else 'VARIANCE' end,
    'disclaimer', 'Internal reconciliation; statutory determinations remain with authorized TRA processes.'
  );
end
$function$;
revoke all on function public.reconcile_declared_turnover(p_lodge uuid, p_period date) from public, anon, authenticated;
grant execute on function public.reconcile_declared_turnover(p_lodge uuid, p_period date) to authenticated;

CREATE OR REPLACE FUNCTION public.reconcile_payments(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_report jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid reconciliation window is required';
  end if;
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'lodge_id', p_lodge,
    'window_from', p_from,
    'window_to', p_to,
    'payments_by_method', coalesce((
      select jsonb_object_agg(method, total)
      from (
        select method, sum(amount) as total
        from public.payments
        where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
        group by method
      ) m
    ), '{}'::jsonb),
    'payments_total', coalesce((
      select sum(amount) from public.payments
      where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
    ), 0),
    'refunds_authorized_total', coalesce((
      select sum(amount) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at >= p_from and authorized_at < p_to
    ), 0),
    'adjustments_net', coalesce((
      select sum(a.amount_delta)
      from public.payment_adjustments a
      join public.payments p on p.id = a.payment_id
      where a.lodge_id = p_lodge and a.status = 'APPROVED'
        and a.reviewed_at >= p_from and a.reviewed_at < p_to
    ), 0),
    'expenses_total', coalesce((
      select sum(amount) from public.expenses
      where lodge_id = p_lodge and created_at >= p_from and created_at < p_to
    ), 0),
    'ledger_payment_entries', coalesce((
      select sum(amount) from public.revenue_ledger
      where lodge_id = p_lodge and entry_type = 'PAYMENT'
        and recorded_at >= p_from and recorded_at < p_to
    ), 0),
    'ledger_expense_entries', coalesce((
      select sum(amount) from public.revenue_ledger
      where lodge_id = p_lodge and entry_type = 'EXPENSE'
        and recorded_at >= p_from and recorded_at < p_to
    ), 0),
    'closed_shifts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'shift_id', s.id, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
        'opening_cash', s.opening_cash, 'expected_cash', s.expected_cash,
        'counted_cash', s.counted_cash, 'difference', s.difference
      ) order by s.closed_at)
      from public.staff_shifts s
      where s.lodge_id = p_lodge and s.closed_at >= p_from and s.closed_at < p_to
    ), '[]'::jsonb),
    'shift_cash_variance_total', coalesce((
      select sum(difference) from public.staff_shifts
      where lodge_id = p_lodge and closed_at >= p_from and closed_at < p_to
    ), 0)
  ) into v_report;

  return v_report || jsonb_build_object(
    'ledger_matches_payments', (v_report->>'payments_total')::bigint = (v_report->>'ledger_payment_entries')::bigint,
    'disclaimer', 'Internal reconciliation report; not an official financial statement.'
  );
end
$function$;
revoke all on function public.reconcile_payments(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.reconcile_payments(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.calculate_daily_revenue(p_lodge uuid, p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_date is null then
    raise exception 'A date is required';
  end if;
  if not private.allowed(p_lodge, array['RECEPTIONIST', 'LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'date', p_date,
    'payments_by_method', coalesce((
      select jsonb_object_agg(method, total)
      from (
        select method, sum(amount) as total
        from public.payments
        where lodge_id = p_lodge and received_at::date = p_date
        group by method
      ) m
    ), '{}'::jsonb),
    'collected_total', coalesce((
      select sum(amount) from public.payments
      where lodge_id = p_lodge and received_at::date = p_date
    ), 0),
    'refunds_total', coalesce((
      select sum(amount) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at::date = p_date
    ), 0),
    'expenses_total', coalesce((
      select sum(amount) from public.expenses
      where lodge_id = p_lodge and incurred_on = p_date
    ), 0),
    'stays_checked_in', (
      select count(*) from public.stays
      where lodge_id = p_lodge and check_in::date = p_date
    ),
    'stays_checked_out', (
      select count(*) from public.stays
      where lodge_id = p_lodge and check_out::date = p_date
    )
  );
end
$function$;
revoke all on function public.calculate_daily_revenue(p_lodge uuid, p_date date) from public, anon, authenticated;
grant execute on function public.calculate_daily_revenue(p_lodge uuid, p_date date) to authenticated;

CREATE OR REPLACE FUNCTION public.calculate_monthly_revenue(p_lodge uuid, p_period date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_period is null or extract(day from p_period) <> 1 then
    raise exception 'Provide the first day of the month';
  end if;
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'period', p_period,
    'rooms', (select count(*) from public.rooms where lodge_id = p_lodge),
    'booked_turnover', coalesce((
      select sum(rate::numeric * nights) from public.stays
      where lodge_id = p_lodge
        and check_in >= p_period and check_in < p_period + interval '1 month'
    ), 0),
    'collected_total', coalesce((
      select sum(amount) from public.payments
      where lodge_id = p_lodge
        and received_at >= p_period and received_at < p_period + interval '1 month'
    ), 0),
    'refunds_total', coalesce((
      select sum(amount) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at >= p_period and authorized_at < p_period + interval '1 month'
    ), 0),
    'expenses_total', coalesce((
      select sum(amount) from public.expenses
      where lodge_id = p_lodge
        and incurred_on >= p_period and incurred_on < (p_period + interval '1 month')::date
    ), 0),
    'occupied_nights', coalesce((
      select sum(nights) from public.stays
      where lodge_id = p_lodge
        and check_in >= p_period and check_in < p_period + interval '1 month'
    ), 0),
    'declared_turnover', (
      select declared_turnover from public.returns
      where lodge_id = p_lodge and period = p_period
    )
  );
end
$function$;
revoke all on function public.calculate_monthly_revenue(p_lodge uuid, p_period date) from public, anon, authenticated;
grant execute on function public.calculate_monthly_revenue(p_lodge uuid, p_period date) to authenticated;

CREATE OR REPLACE FUNCTION public.calculate_occupancy(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_occupied_nights numeric;
  v_rooms bigint;
  v_capacity numeric;
  v_window_end timestamptz;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid occupancy window is required';
  end if;
  if not private.allowed(p_lodge, array['LODGE_OWNER', 'COUNCIL_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  v_window_end := least(p_to, now());
  select count(*) into v_rooms from public.rooms where lodge_id = p_lodge;
  v_capacity := v_rooms * greatest(0, extract(epoch from (v_window_end - p_from)) / 86400);

  select coalesce(sum(
    greatest(0, extract(epoch from (
      least(coalesce(s.check_out, v_window_end), v_window_end) - greatest(s.check_in, p_from)
    )) / 86400)
  ), 0) into v_occupied_nights
  from public.stays s
  where s.lodge_id = p_lodge
    and s.check_in < v_window_end
    and coalesce(s.check_out, v_window_end) > p_from;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'window_from', p_from,
    'window_to', p_to,
    'rooms', v_rooms,
    'occupied_room_nights', round(v_occupied_nights, 2),
    'capacity_room_nights', round(v_capacity, 2),
    'occupancy_rate', case when v_capacity > 0 then round(100 * v_occupied_nights / v_capacity, 2) else 0 end,
    'occupied_rooms_now', (
      select count(*) from public.stays
      where lodge_id = p_lodge and check_out is null
    )
  );
end
$function$;
revoke all on function public.calculate_occupancy(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) from public, anon, authenticated;
grant execute on function public.calculate_occupancy(p_lodge uuid, p_from timestamp with time zone, p_to timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.calculate_outstanding_balance(p_stay uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_stay public.stays;
  v_paid bigint;
begin
  select * into v_stay from public.stays where id = p_stay;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST', 'LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  return v_stay.rate * v_stay.nights - v_paid;
end
$function$;
revoke all on function public.calculate_outstanding_balance(p_stay uuid) from public, anon, authenticated;
grant execute on function public.calculate_outstanding_balance(p_stay uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.record_levy_collection(p_assessment uuid, p_amount bigint, p_reference text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_assessment public.municipal_levy_assessments;
  v_existing public.municipal_levy_collections;
  v_collected bigint;
  v_collection_id uuid;
begin
  select * into v_assessment from public.municipal_levy_assessments where id = p_assessment for update;
  if not found or not private.allowed(v_assessment.lodge_id, array['COUNCIL_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_request is null
     or nullif(trim(p_reference), '') is null or length(trim(p_reference)) > 120 then
    raise exception 'Invalid levy collection details';
  end if;

  select * into v_existing from public.municipal_levy_collections where request_id = p_request;
  if found then
    if v_existing.assessment_id = v_assessment.id and v_existing.amount = p_amount
       and v_existing.recorded_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  select coalesce(sum(amount), 0) into v_collected
  from public.municipal_levy_collections where assessment_id = v_assessment.id;
  if p_amount > v_assessment.calculated_amount - v_collected then
    raise exception 'Collection exceeds the outstanding levy balance';
  end if;

  insert into public.municipal_levy_collections(
    lodge_id, assessment_id, amount, reference, recorded_by, request_id
  ) values (
    v_assessment.lodge_id, v_assessment.id, p_amount, trim(p_reference), auth.uid(), p_request
  ) returning id into v_collection_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_assessment.lodge_id, auth.uid(), 'LEVY_COLLECTION_RECORDED_INTERNAL', v_collection_id);
  return v_collection_id;
end
$function$;
revoke all on function public.record_levy_collection(p_assessment uuid, p_amount bigint, p_reference text, p_request uuid) from public, anon, authenticated;
grant execute on function public.record_levy_collection(p_assessment uuid, p_amount bigint, p_reference text, p_request uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.review_return(p_return uuid, p_decision text, p_notes text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_return public.returns;
begin
  select * into v_return from public.returns where id = p_return for update;
  if not found or not private.allowed(v_return.lodge_id, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('under_review', 'accepted_internal', 'queried')
     or nullif(trim(p_notes), '') is null or length(trim(p_notes)) > 2000 then
    raise exception 'A valid review decision and notes are required';
  end if;
  if v_return.status not in ('submitted_internal', 'under_review', 'queried') then
    raise exception 'Return cannot be reviewed in its current state';
  end if;

  update public.returns
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_notes = trim(p_notes)
  where id = v_return.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_return.lodge_id, auth.uid(), 'RETURN_REVIEWED_INTERNAL', v_return.id);
end
$function$;
revoke all on function public.review_return(p_return uuid, p_decision text, p_notes text) from public, anon, authenticated;
grant execute on function public.review_return(p_return uuid, p_decision text, p_notes text) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_configure_tax_rate(p_tax_type text, p_jurisdiction_id uuid, p_rate numeric, p_effective_from date, p_effective_to date, p_legal_source text, p_verified boolean, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
begin
  if not private.is_active_system_admin()
     or not private.has_permission('admin.settings.manage') then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
  if p_tax_type not in ('SERVICE_LEVY', 'SKILLS_DEVELOPMENT_LEVY', 'VAT', 'CIT', 'PRESUMPTIVE_INCOME_TAX', 'OTHER')
     or p_rate is null or p_rate < 0 or p_rate > 1
     or p_effective_from is null
     or (p_effective_to is not null and p_effective_to < p_effective_from)
     or nullif(trim(p_legal_source), '') is null or length(trim(p_legal_source)) > 500
     or p_verified is null or nullif(trim(p_reason), '') is null then
    raise exception 'Valid tax configuration details and an audit reason are required';
  end if;
  if p_jurisdiction_id is not null and not exists (
    select 1 from public.geographic_jurisdictions
    where id = p_jurisdiction_id and active
  ) then
    raise exception 'Jurisdiction not found or inactive';
  end if;

  insert into public.tax_configurations(
    tax_type, jurisdiction_id, rate, effective_from, effective_to,
    legal_source, verified, created_by
  ) values (
    p_tax_type, p_jurisdiction_id, p_rate, p_effective_from, p_effective_to,
    trim(p_legal_source), p_verified, auth.uid()
  )
  on conflict (tax_type, jurisdiction_id, effective_from) do update
  set rate = p_rate,
      effective_to = p_effective_to,
      legal_source = trim(p_legal_source),
      verified = p_verified,
      updated_at = now()
  returning id into v_id;

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'TAX_CONFIGURATION_UPDATED', 'tax_configuration', v_id::text, trim(p_reason),
    jsonb_build_object(
      'tax_type', p_tax_type, 'jurisdiction_id', p_jurisdiction_id,
      'rate', p_rate, 'effective_from', p_effective_from, 'verified', p_verified
    )
  );
  return v_id;
end
$function$;
revoke all on function public.admin_configure_tax_rate(p_tax_type text, p_jurisdiction_id uuid, p_rate numeric, p_effective_from date, p_effective_to date, p_legal_source text, p_verified boolean, p_reason text) from public, anon, authenticated;
grant execute on function public.admin_configure_tax_rate(p_tax_type text, p_jurisdiction_id uuid, p_rate numeric, p_effective_from date, p_effective_to date, p_legal_source text, p_verified boolean, p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_grant_user_permission(p_user_id uuid, p_permission_key text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_active_system_admin()
     or not private.has_permission('admin.users.manage') then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'An audit reason is required';
  end if;
  if not exists (select 1 from public.permissions where permission_key = p_permission_key) then
    raise exception 'Unknown permission key';
  end if;
  if not exists (select 1 from public.profiles where user_id = p_user_id) then
    raise exception 'User not found';
  end if;

  insert into public.user_permissions(user_id, permission_key, granted_by, reason)
  values (p_user_id, p_permission_key, auth.uid(), trim(p_reason))
  on conflict (user_id, permission_key) do update
  set granted_by = auth.uid(), reason = trim(p_reason);

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'USER_PERMISSION_GRANTED', 'profile', p_user_id::text, trim(p_reason),
    jsonb_build_object('permission_key', p_permission_key)
  );
end
$function$;
revoke all on function public.admin_grant_user_permission(p_user_id uuid, p_permission_key text, p_reason text) from public, anon, authenticated;
grant execute on function public.admin_grant_user_permission(p_user_id uuid, p_permission_key text, p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_user_permission(p_user_id uuid, p_permission_key text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_active_system_admin()
     or not private.has_permission('admin.users.manage') then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'An audit reason is required';
  end if;

  delete from public.user_permissions
  where user_id = p_user_id and permission_key = p_permission_key;
  if not found then
    raise exception 'Permission was not granted to this user';
  end if;

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'USER_PERMISSION_REVOKED', 'profile', p_user_id::text, trim(p_reason),
    jsonb_build_object('permission_key', p_permission_key)
  );
end
$function$;
revoke all on function public.admin_revoke_user_permission(p_user_id uuid, p_permission_key text, p_reason text) from public, anon, authenticated;
grant execute on function public.admin_revoke_user_permission(p_user_id uuid, p_permission_key text, p_reason text) to authenticated;
