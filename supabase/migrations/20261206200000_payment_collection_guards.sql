-- Payment collection guards.
-- 1. record_partial_payment must treat a retried request as idempotent before it checks the
--    outstanding balance. Previously a retry of the payment that cleared the balance failed with
--    "no outstanding balance" instead of returning the payment that was already recorded.
-- 2. Reusing a request id for a different stay, amount or method is rejected explicitly.
-- 3. Amounts above the outstanding balance are rejected before they reach record_payment.
-- 4. Internal receipt codes keep the INTERNAL- prefix (not a fiscal receipt) but use a short
--    readable suffix so staff can print and read them.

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
  if v_paid >= v_stay.rate * v_stay.nights then
    raise exception 'The stay has no outstanding balance';
  end if;
  if p_amount > v_stay.rate * v_stay.nights - v_paid then
    raise exception 'Payment exceeds the outstanding balance';
  end if;
  return public.record_payment(p_stay, p_amount, p_method, p_request);
end
$$;

revoke all on function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid) from public, anon, authenticated;
grant execute on function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid) to authenticated;

create or replace function public.create_internal_receipt(p_payment uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_receipt_id uuid;
  v_existing public.receipts;
  v_code text;
begin
  select * into v_payment from public.payments where id = p_payment for update;
  if not found or not private.allowed(v_payment.lodge_id, array['RECEPTIONIST', 'LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'Request id is required';
  end if;

  select * into v_existing from public.receipts where request_id = p_request;
  if found then
    if v_existing.payment_id = v_payment.id and v_existing.created_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;
  select * into v_existing from public.receipts where payment_id = v_payment.id;
  if found then
    return v_existing.id;
  end if;

  loop
    v_code := 'INTERNAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.receipts where receipt_code = v_code);
  end loop;

  insert into public.receipts(lodge_id, payment_id, receipt_code, created_by, request_id)
  values (v_payment.lodge_id, v_payment.id, v_code, auth.uid(), p_request)
  returning id into v_receipt_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_payment.lodge_id, auth.uid(), 'INTERNAL_RECEIPT_CREATED', v_receipt_id);
  return v_receipt_id;
end
$$;

revoke all on function public.create_internal_receipt(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_internal_receipt(uuid, uuid) to authenticated;
