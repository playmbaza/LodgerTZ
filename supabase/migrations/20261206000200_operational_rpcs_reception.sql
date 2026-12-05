-- LodgeLedger TZ backend completion: reception and financial RPCs.
-- Preserves existing contract style: security definer, empty search path,
-- private.allowed() authorization, idempotency keys, audit logging,
-- explicit revoke/grant.

-- ============================================================
-- Reception operations
-- ============================================================

create function public.update_reservation(
  p_reservation uuid,
  p_guest_name text,
  p_guest_phone text,
  p_check_in timestamptz,
  p_expected_out timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.reservations;
  v_room public.rooms;
begin
  select * into v_reservation from public.reservations where id = p_reservation for update;
  if not found or not private.allowed(v_reservation.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if v_reservation.status <> 'CONFIRMED' then
    raise exception 'Only confirmed reservations can be updated';
  end if;
  if nullif(trim(p_guest_name), '') is null or p_check_in is null or p_expected_out is null
     or p_expected_out <= p_check_in
     or p_expected_out > p_check_in + interval '365 days' then
    raise exception 'Invalid reservation details';
  end if;

  select * into v_room from public.rooms where id = v_reservation.room_id for update;
  if v_room.status = 'Maintenance' and v_reservation.check_in <= now() then
    raise exception 'Room is under maintenance';
  end if;

  if exists (
    select 1 from public.stays s
    where s.room_id = v_reservation.room_id
      and s.check_in < p_expected_out
      and coalesce(s.check_out, s.expected_out) > p_check_in
  ) or exists (
    select 1 from public.reservations r
    where r.room_id = v_reservation.room_id and r.status = 'CONFIRMED'
      and r.id <> v_reservation.id
      and r.check_in < p_expected_out and r.expected_out > p_check_in
  ) then
    raise exception 'Room is already reserved for the requested period';
  end if;

  update public.reservations
  set check_in = p_check_in, expected_out = p_expected_out, updated_at = now()
  where id = v_reservation.id;

  update public.reservation_contacts
  set guest_name = trim(p_guest_name), phone = nullif(trim(p_guest_phone), '')
  where reservation_id = v_reservation.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_reservation.lodge_id, auth.uid(), 'RESERVATION_UPDATED', v_reservation.id);
end
$$;

create function public.update_room_status(p_room uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.rooms;
  v_has_active_stay boolean;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST', 'LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_status not in ('Available', 'Needs Cleaning', 'Maintenance') then
    raise exception 'Rooms become Occupied only through check-in';
  end if;

  select exists (
    select 1 from public.stays s where s.room_id = v_room.id and s.check_out is null
  ) into v_has_active_stay;

  if (p_status = 'Available' and v_room.status <> 'Needs Cleaning' and v_room.status <> 'Maintenance')
     or (p_status = 'Available' and v_has_active_stay)
     or (p_status = 'Maintenance' and v_has_active_stay) then
    raise exception 'Invalid room status transition from % to %', v_room.status, p_status;
  end if;

  update public.rooms set status = p_status where id = v_room.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'ROOM_STATUS_UPDATED', v_room.id);
end
$$;

create function public.record_partial_payment(
  p_stay uuid,
  p_amount bigint,
  p_method text,
  p_request uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stay public.stays;
  v_paid bigint;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  if p_amount is null or p_amount <= 0 or v_paid >= v_stay.rate * v_stay.nights then
    raise exception 'The stay has no outstanding balance';
  end if;
  return public.record_payment(p_stay, p_amount, p_method, p_request);
end
$$;

-- ============================================================
-- Financial operations
-- ============================================================

create function public.adjust_payment(
  p_payment uuid,
  p_amount_delta bigint,
  p_reason_code text,
  p_request uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_existing public.payment_adjustments;
  v_stay public.stays;
  v_open_deltas bigint;
  v_adjustment_id uuid;
begin
  select * into v_payment from public.payments where id = p_payment for update;
  if not found or not private.allowed(v_payment.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_amount_delta is null or p_amount_delta = 0 or p_request is null
     or nullif(trim(p_reason_code), '') is null
     or p_reason_code !~ '^[A-Z0-9_]{1,80}$' then
    raise exception 'Invalid adjustment request';
  end if;

  select * into v_existing from public.payment_adjustments where request_id = p_request;
  if found then
    if v_existing.payment_id = v_payment.id and v_existing.amount_delta = p_amount_delta
       and v_existing.requested_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  select * into v_stay from public.stays where id = v_payment.stay_id for update;
  select coalesce(sum(amount_delta), 0) into v_open_deltas
  from public.payment_adjustments
  where payment_id = v_payment.id and status in ('REQUESTED', 'APPROVED');

  if v_payment.amount + v_open_deltas + p_amount_delta <= 0 then
    raise exception 'Adjustment would invalidate the payment amount';
  end if;
  if v_payment.amount + v_open_deltas + p_amount_delta
     > v_stay.rate * v_stay.nights - (
       select coalesce(sum(p.amount), 0) from public.payments p
       where p.stay_id = v_stay.id and p.id <> v_payment.id
     ) then
    raise exception 'Adjustment would exceed the stay balance';
  end if;

  insert into public.payment_adjustments(lodge_id, payment_id, amount_delta, reason_code, requested_by, request_id)
  values (v_payment.lodge_id, v_payment.id, p_amount_delta, trim(p_reason_code), auth.uid(), p_request)
  returning id into v_adjustment_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_payment.lodge_id, auth.uid(), 'PAYMENT_ADJUSTMENT_REQUESTED', v_adjustment_id);
  return v_adjustment_id;
end
$$;

create function public.review_payment_adjustment(
  p_adjustment uuid,
  p_approve boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_adjustment public.payment_adjustments;
  v_payment public.payments;
  v_stay public.stays;
begin
  select * into v_adjustment from public.payment_adjustments where id = p_adjustment for update;
  if not found or not private.allowed(v_adjustment.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_approve is null or nullif(trim(p_reason), '') is null then
    raise exception 'A review decision and reason are required';
  end if;
  if v_adjustment.status = 'APPROVED' and p_approve then return; end if;
  if v_adjustment.status = 'REJECTED' and not p_approve then return; end if;
  if v_adjustment.status <> 'REQUESTED' then
    raise exception 'Adjustment was already reviewed';
  end if;

  if p_approve then
    select * into v_payment from public.payments where id = v_adjustment.payment_id for update;
    select * into v_stay from public.stays where id = v_payment.stay_id for update;
    if v_payment.amount + v_adjustment.amount_delta <= 0 then
      raise exception 'Payment amount would become invalid';
    end if;
    if (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = v_stay.id)
         + v_adjustment.amount_delta > v_stay.rate * v_stay.nights then
      raise exception 'Adjusted payments would exceed the stay balance';
    end if;

    update public.payments set amount = amount + v_adjustment.amount_delta where id = v_payment.id;
    update public.revenue_ledger set amount = amount + v_adjustment.amount_delta
    where entry_type = 'PAYMENT' and source_id = v_payment.id;
  end if;

  update public.payment_adjustments
  set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
      reviewed_by = auth.uid(), reviewed_at = now()
  where id = v_adjustment.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (
    v_adjustment.lodge_id, auth.uid(),
    case when p_approve then 'PAYMENT_ADJUSTMENT_APPROVED' else 'PAYMENT_ADJUSTMENT_REJECTED' end,
    v_adjustment.id
  );
end
$$;

create function public.calculate_outstanding_balance(p_stay uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

create function public.reconcile_payments(p_lodge uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

create function public.calculate_daily_revenue(p_lodge uuid, p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

create function public.calculate_monthly_revenue(p_lodge uuid, p_period date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

create function public.calculate_occupancy(p_lodge uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;

revoke all on function public.update_reservation(uuid, text, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.update_reservation(uuid, text, text, timestamptz, timestamptz) to authenticated;
revoke all on function public.update_room_status(uuid, text) from public, anon, authenticated;
grant execute on function public.update_room_status(uuid, text) to authenticated;
revoke all on function public.record_partial_payment(uuid, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.record_partial_payment(uuid, bigint, text, uuid) to authenticated;
revoke all on function public.adjust_payment(uuid, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.adjust_payment(uuid, bigint, text, uuid) to authenticated;
revoke all on function public.review_payment_adjustment(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.review_payment_adjustment(uuid, boolean, text) to authenticated;
revoke all on function public.calculate_outstanding_balance(uuid) from public, anon, authenticated;
grant execute on function public.calculate_outstanding_balance(uuid) to authenticated;
revoke all on function public.reconcile_payments(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.reconcile_payments(uuid, timestamptz, timestamptz) to authenticated;
revoke all on function public.calculate_daily_revenue(uuid, date) from public, anon, authenticated;
grant execute on function public.calculate_daily_revenue(uuid, date) to authenticated;
revoke all on function public.calculate_monthly_revenue(uuid, date) from public, anon, authenticated;
grant execute on function public.calculate_monthly_revenue(uuid, date) to authenticated;
revoke all on function public.calculate_occupancy(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.calculate_occupancy(uuid, timestamptz, timestamptz) to authenticated;
