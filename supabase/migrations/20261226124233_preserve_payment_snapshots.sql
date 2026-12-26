-- Reconcile production main payment guards with immutable snapshots and multi-guest totals.
create or replace function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stay public.stays;
  v_existing public.payments;
  v_paid bigint;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'Request id is required';
  end if;

  select * into v_existing from public.payments where request_id = p_request;
  if found then
    if v_existing.stay_id = p_stay and v_existing.amount = p_amount and v_existing.method = p_method then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be positive';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  if v_paid >= (v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total,0)) then
    raise exception 'The stay has no outstanding balance';
  end if;
  if p_amount > (v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total,0)) - v_paid then
    raise exception 'Payment exceeds the outstanding balance';
  end if;
  return public.record_payment(p_stay, p_amount, p_method, p_request);
end
$$;

revoke all on function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid) from public, anon, authenticated;
grant execute on function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid) to authenticated;

create or replace function public.create_internal_receipt(p_payment uuid, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_payment public.payments;
  v_receipt_id uuid;
  v_existing public.receipts;
  v_stay public.stays;
  v_guest public.guests;
  v_room public.rooms;
  v_total_paid bigint;
  v_outstanding bigint;
  v_code text;
begin
  select * into v_payment from public.payments where id = p_payment for update;
  if not found or not private.allowed(v_payment.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then raise exception 'Request id is required'; end if;

  select * into v_existing from public.receipts where request_id = p_request;
  if found then
    if v_existing.payment_id = v_payment.id and v_existing.created_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;
  select * into v_existing from public.receipts where payment_id = v_payment.id;
  if found then return v_existing.id; end if;

  select * into v_stay from public.stays where id = v_payment.stay_id;
  select * into v_guest from public.guests where id = v_stay.guest_id;
  select * into v_room from public.rooms where id = v_stay.room_id;
  select coalesce(sum(amount), 0) into v_total_paid from public.payments where stay_id = v_stay.id;
  v_outstanding := v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total, 0) - v_total_paid;

  loop
    v_code := 'INTERNAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.receipts where receipt_code = v_code);
  end loop;
  insert into public.receipts(lodge_id, payment_id, receipt_code, created_by, request_id,
      guest_name_snapshot, room_number_snapshot, amount_snapshot, method_snapshot,
      rate_snapshot, nights_snapshot, check_in_snapshot, expected_out_snapshot,
      total_paid_at_issuance, outstanding_at_issuance, classification)
    values (v_payment.lodge_id, v_payment.id, v_code, auth.uid(), p_request,
      v_guest.full_name, v_room.number, v_payment.amount, v_payment.method,
      v_stay.rate, v_stay.nights, v_stay.check_in, v_stay.expected_out,
      v_total_paid, v_outstanding, 'INTERNAL_ONLY')
    returning id into v_receipt_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_payment.lodge_id, auth.uid(), 'INTERNAL_RECEIPT_CREATED', v_receipt_id);
  return v_receipt_id;
end $$;
revoke all on function public.create_internal_receipt(uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_internal_receipt(uuid,uuid) to authenticated;


-- Retire the historical council levy RPC introduced on main.
revoke all on function public.create_levy_assessment(uuid,date,bigint,uuid) from public, anon, authenticated, service_role;
