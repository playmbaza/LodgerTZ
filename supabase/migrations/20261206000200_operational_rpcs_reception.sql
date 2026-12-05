-- Operational RPCs for receptionists and lodge owners:
-- room management, reservations, staff, partial payments, adjustments, inspections.
-- Reconstructed 1:1 from the live project catalog.

CREATE OR REPLACE FUNCTION public.create_room(p_lodge uuid, p_number text, p_room_type text, p_rate bigint, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room_id uuid;
  v_categories_exist boolean;
begin
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_number), '') is null or length(trim(p_number)) > 20
     or nullif(trim(p_room_type), '') is null or length(trim(p_room_type)) > 80
     or p_rate is null or p_rate <= 0 or p_request is null then
    raise exception 'Invalid room details';
  end if;

  select exists (
    select 1 from public.room_categories
    where lodge_id = p_lodge and active
  ) into v_categories_exist;
  if v_categories_exist and not exists (
    select 1 from public.room_categories
    where lodge_id = p_lodge and active and name = trim(p_room_type)
  ) then
    raise exception 'Room type must match an active room category for this lodge';
  end if;

  select id into v_room_id from public.rooms
  where lodge_id = p_lodge and number = trim(p_number);
  if found then
    select id into v_room_id from public.rooms
    where lodge_id = p_lodge and number = trim(p_number)
      and room_type = trim(p_room_type) and rate = p_rate;
    if found then
      return v_room_id;
    end if;
    raise exception 'Room number already exists with different details';
  end if;

  insert into public.rooms(lodge_id, number, room_type, rate)
  values (p_lodge, trim(p_number), trim(p_room_type), p_rate)
  returning id into v_room_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'ROOM_CREATED', v_room_id);
  return v_room_id;
end
$function$;
revoke all on function public.create_room(p_lodge uuid, p_number text, p_room_type text, p_rate bigint, p_request uuid) from public, anon, authenticated;
grant execute on function public.create_room(p_lodge uuid, p_number text, p_room_type text, p_rate bigint, p_request uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.update_room(p_room uuid, p_number text, p_room_type text, p_rate bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room public.rooms;
  v_categories_exist boolean;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_number), '') is null or length(trim(p_number)) > 20
     or nullif(trim(p_room_type), '') is null or length(trim(p_room_type)) > 80
     or p_rate is null or p_rate <= 0 then
    raise exception 'Invalid room details';
  end if;

  if exists (
    select 1 from public.rooms r
    where r.lodge_id = v_room.lodge_id and r.number = trim(p_number) and r.id <> v_room.id
  ) then
    raise exception 'Room number already exists';
  end if;

  select exists (
    select 1 from public.room_categories
    where lodge_id = v_room.lodge_id and active
  ) into v_categories_exist;
  if v_categories_exist and not exists (
    select 1 from public.room_categories
    where lodge_id = v_room.lodge_id and active and name = trim(p_room_type)
  ) then
    raise exception 'Room type must match an active room category for this lodge';
  end if;

  update public.rooms
  set number = trim(p_number), room_type = trim(p_room_type), rate = p_rate
  where id = v_room.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'ROOM_UPDATED', v_room.id);
end
$function$;
revoke all on function public.update_room(p_room uuid, p_number text, p_room_type text, p_rate bigint) from public, anon, authenticated;
grant execute on function public.update_room(p_room uuid, p_number text, p_room_type text, p_rate bigint) to authenticated;

CREATE OR REPLACE FUNCTION public.update_room_status(p_room uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.update_room_status(p_room uuid, p_status text) from public, anon, authenticated;
grant execute on function public.update_room_status(p_room uuid, p_status text) to authenticated;

CREATE OR REPLACE FUNCTION public.update_reservation(p_reservation uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.update_reservation(p_reservation uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone) from public, anon, authenticated;
grant execute on function public.update_reservation(p_reservation uuid, p_guest_name text, p_guest_phone text, p_check_in timestamp with time zone, p_expected_out timestamp with time zone) to authenticated;

CREATE OR REPLACE FUNCTION public.update_lodge(p_lodge uuid, p_name text, p_phone text, p_street text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge public.lodges;
begin
  select * into v_lodge from public.lodges where id = p_lodge for update;
  if not found or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null or length(trim(p_name)) > 200
     or (p_phone is not null and length(trim(p_phone)) > 32)
     or (p_street is not null and length(trim(p_street)) > 200) then
    raise exception 'Invalid lodge details';
  end if;

  update public.lodges
  set name = trim(p_name),
      phone = nullif(trim(p_phone), ''),
      street = nullif(trim(p_street), '')
  where id = p_lodge;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'LODGE_UPDATED', p_lodge);
end
$function$;
revoke all on function public.update_lodge(p_lodge uuid, p_name text, p_phone text, p_street text) from public, anon, authenticated;
grant execute on function public.update_lodge(p_lodge uuid, p_name text, p_phone text, p_street text) to authenticated;

CREATE OR REPLACE FUNCTION public.assign_staff(p_lodge uuid, p_user uuid, p_job_title text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_is_receptionist boolean;
begin
  if auth.uid() is null
     or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[])
     or not private.has_permission('lodge.staff.manage') then
    raise exception 'Authorized lodge-owner permission is required' using errcode = '42501';
  end if;
  if nullif(trim(p_job_title), '') is null or length(trim(p_job_title)) > 120
     or nullif(trim(p_reason), '') is null then
    raise exception 'A job title and audit reason are required';
  end if;
  select p.role = 'RECEPTIONIST' and p.account_status = 'ACTIVE' into v_is_receptionist
  from public.profiles p where p.user_id = p_user;
  if not coalesce(v_is_receptionist, false) then
    raise exception 'Only active receptionist accounts can be assigned to a lodge';
  end if;

  insert into public.lodge_memberships(lodge_id, user_id, membership_role, status, assigned_by)
  values (p_lodge, p_user, 'RECEPTIONIST', 'ACTIVE', auth.uid())
  on conflict (lodge_id, user_id) do update
  set status = 'ACTIVE', assigned_by = auth.uid(), updated_at = now();

  insert into public.staff_members(lodge_id, user_id, job_title, active)
  values (p_lodge, p_user, trim(p_job_title), true)
  on conflict (lodge_id, user_id) do update
  set job_title = trim(p_job_title), active = true, updated_at = now();

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'OWNER_STAFF_ASSIGNED', 'profile', p_user::text, trim(p_reason),
    jsonb_build_object('lodge_id', p_lodge, 'job_title', trim(p_job_title))
  );
end
$function$;
revoke all on function public.assign_staff(p_lodge uuid, p_user uuid, p_job_title text, p_reason text) from public, anon, authenticated;
grant execute on function public.assign_staff(p_lodge uuid, p_user uuid, p_job_title text, p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION public.suspend_staff(p_lodge uuid, p_user uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform public.owner_set_staff_access(p_lodge, p_user, false, p_reason);
  update public.staff_members set active = false, updated_at = now()
  where lodge_id = p_lodge and user_id = p_user;
end
$function$;
revoke all on function public.suspend_staff(p_lodge uuid, p_user uuid, p_reason text) from public, anon, authenticated;
grant execute on function public.suspend_staff(p_lodge uuid, p_user uuid, p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid) from public, anon, authenticated;
grant execute on function public.record_partial_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.adjust_payment(p_payment uuid, p_amount_delta bigint, p_reason_code text, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.adjust_payment(p_payment uuid, p_amount_delta bigint, p_reason_code text, p_request uuid) from public, anon, authenticated;
grant execute on function public.adjust_payment(p_payment uuid, p_amount_delta bigint, p_reason_code text, p_request uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.review_payment_adjustment(p_adjustment uuid, p_approve boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
revoke all on function public.review_payment_adjustment(p_adjustment uuid, p_approve boolean, p_reason text) from public, anon, authenticated;
grant execute on function public.review_payment_adjustment(p_adjustment uuid, p_approve boolean, p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION public.update_inspection(p_inspection uuid, p_notes text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_inspection public.inspections;
begin
  select * into v_inspection from public.inspections where id = p_inspection for update;
  if not found or v_inspection.officer <> auth.uid()
     or not private.allowed(v_inspection.lodge_id, array['COUNCIL_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_notes), '') is null or length(p_notes) > 4000 then
    raise exception 'Invalid inspection notes';
  end if;

  update public.inspections set notes = trim(p_notes) where id = v_inspection.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_inspection.lodge_id, auth.uid(), 'INSPECTION_UPDATED_INTERNAL', v_inspection.id);
end
$function$;
revoke all on function public.update_inspection(p_inspection uuid, p_notes text) from public, anon, authenticated;
grant execute on function public.update_inspection(p_inspection uuid, p_notes text) to authenticated;
