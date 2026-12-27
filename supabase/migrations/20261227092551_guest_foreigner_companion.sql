-- Optional companion details for guest QR and reception check-in.
-- Existing identified guests stay unchanged; only accompanying guests may
-- be stored without an identity document. No fabricated ID or residence.
alter table public.guests add column gender text check (gender in ('Male','Female','Other','Prefer not to say'));
alter table public.guests alter column id_type drop not null, alter column id_number drop not null;
alter table public.guests add constraint guests_document_pair check (
  (id_type is not null and id_number is not null) or
  (id_type is null and id_number is null and relationship_to_primary is not null)
);
alter table private.guest_self_requests add column quoted_companion_rate bigint not null default 0 check (quoted_companion_rate >= 0);

-- New clients send an explicit nationality choice; legacy payloads are
-- still accepted so pending requests and already-open forms can finish.
create function private.validate_checkin_identity(p_guest jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if p_guest->>'id_type' is null then raise exception 'Primary guest identification is required'; end if;
  if p_guest ? 'foreigner' then
    if jsonb_typeof(p_guest->'foreigner') <> 'boolean' then raise exception 'Invalid nationality selection'; end if;
    if (p_guest->>'foreigner')::boolean then
      if coalesce(p_guest->>'citizenship_iso','') in ('','TZ') or p_guest->>'id_type' <> 'Passport'
        or nullif(trim(p_guest->>'purpose'),'') is null or length(trim(p_guest->>'purpose')) > 200 then
        raise exception 'Foreign guests need country of origin, passport number and purpose of visit';
      end if;
    elsif p_guest->>'citizenship_iso' is distinct from 'TZ' then
      raise exception 'Select foreigner for non-Tanzanian citizenship';
    end if;
  end if;
end $$;
revoke all on function private.validate_checkin_identity(jsonb) from public,anon,authenticated;

create function private.validate_simple_companion(p_guest jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
  if p_guest is null or jsonb_typeof(p_guest) <> 'object' or pg_column_size(p_guest)>4096
    or coalesce(length(trim(p_guest->>'full_name')),0) not between 1 and 200 then
    raise exception 'Accompanying guest full name is required';
  end if;
  if coalesce(p_guest->>'gender','') not in ('Male','Female','Other','Prefer not to say') then
    raise exception 'Select the accompanying guest gender';
  end if;
  if coalesce(p_guest->>'relationship','') not in ('Partner','Spouse','Child','Other') then
    raise exception 'Select the accompanying guest relationship';
  end if;
  if not exists(select 1 from public.countries where iso_alpha2=p_guest->>'citizenship_iso' and active) then
    raise exception 'Select a valid accompanying guest nationality';
  end if;
  if coalesce(p_guest->>'phone','') <> '' and (p_guest->>'phone') !~ '^\+[1-9][0-9]{6,14}$' then
    raise exception 'Enter a valid accompanying guest mobile number';
  end if;
  if p_guest->>'relationship' <> 'Child' and coalesce(p_guest->>'phone','') = '' then
    raise exception 'Accompanying guest mobile number is required';
  end if;
end $$;
revoke all on function private.validate_simple_companion(jsonb) from public,anon,authenticated;

create or replace function public.check_in_multi_guest(
  p_room uuid, p_nights integer, p_guests jsonb,
  p_amount bigint, p_method text,
  p_checkin_request uuid, p_payment_request uuid
) returns table(stay_id uuid, payment_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_stay_id uuid;
  v_payment_id uuid;
  v_existing public.stays;
  v_existing_payment uuid;
  v_count integer;
  v_idx integer;
  v_g jsonb;
  v_guest_id uuid;
  v_rel text;
  v_charge_total bigint;
begin
  if p_checkin_request is null then raise exception 'Check-in request id is required'; end if;
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select * into v_existing from public.stays where request_id = p_checkin_request;
  if found then
    if v_existing.room_id = p_room and v_existing.created_by = auth.uid() and v_existing.nights = p_nights then
      select id into v_existing_payment from public.payments where request_id = p_payment_request;
      return query select v_existing.id, v_existing_payment;
      return;
    end if;
    raise exception 'Request id was already used';
  end if;

  if v_room.status <> 'Available' or p_nights not between 1 and 365 then
    raise exception 'Invalid check-in';
  end if;
  if jsonb_typeof(p_guests) <> 'array' or jsonb_array_length(p_guests) < 1 then
    raise exception 'At least one guest is required';
  end if;
  v_count := jsonb_array_length(p_guests);
  if v_count > v_room.max_occupancy then
    raise exception 'Guest count exceeds the room capacity of %', v_room.max_occupancy;
  end if;
  if exists (
    select 1 from public.reservations r
    where r.room_id = v_room.id and r.status = 'CONFIRMED'
      and r.check_in < now() + make_interval(days => p_nights)
      and r.expected_out > now()
  ) then
    raise exception 'Room is reserved during the requested stay';
  end if;

  v_charge_total := v_room.additional_guest_charge * (v_count - 1) * p_nights;

  -- primary guest (first element) + the stay
  v_g := p_guests->0;
  perform private.validate_checkin_identity(v_g);
  perform private.validate_guest_payload(
    v_g->>'full_name', v_g->>'phone', v_g->>'id_type', v_g->>'id_number',
    v_g->>'citizenship_iso', v_g->>'residence_iso',
    v_g->>'region', v_g->>'district', v_g->>'council', v_g->>'ward',
    v_g->>'email', v_g->>'guardian_contact');
  insert into public.guests(lodge_id, full_name, phone, id_type, id_number,
      residence, nationality, purpose, email, id_issuing_country, residence_country,
      residence_region, residence_district, residence_council, residence_ward,
      guardian_contact, relationship_to_primary)
    values (v_room.lodge_id, trim(v_g->>'full_name'),
      nullif(trim(v_g->>'phone'), ''), v_g->>'id_type', trim(v_g->>'id_number'),
      (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'residence_iso'))),
      (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'citizenship_iso'))),
      nullif(trim(v_g->>'purpose'), ''), nullif(trim(v_g->>'email'), ''),
      upper(trim(v_g->>'citizenship_iso')), upper(trim(v_g->>'residence_iso')),
      nullif(trim(v_g->>'region'), ''), nullif(trim(v_g->>'district'), ''),
      nullif(trim(v_g->>'council'), ''), nullif(trim(v_g->>'ward'), ''),
      nullif(trim(v_g->>'guardian_contact'), ''),
      nullif(trim(v_g->>'relationship'), ''))
    returning id into v_guest_id;
  insert into public.stays(lodge_id, room_id, guest_id, expected_out, rate, nights,
      created_by, request_id, additional_guest_charge_total, guest_count_at_checkin)
    values (v_room.lodge_id, v_room.id, v_guest_id,
      now() + make_interval(days => p_nights), v_room.rate, p_nights, auth.uid(), p_checkin_request,
      v_charge_total, v_count)
    returning id into v_stay_id;
  insert into public.stay_guests(lodge_id, stay_id, guest_id, is_primary, relationship, checked_in_at, created_by)
    values (v_room.lodge_id, v_stay_id, v_guest_id, true, null, now(), auth.uid());

  -- accompanying guests
  for v_idx in 1..v_count - 1 loop
    v_g := p_guests->v_idx;
    if v_g->'simple_companion' = 'true'::jsonb then
      perform private.validate_simple_companion(v_g);
      v_rel := v_g->>'relationship';
      insert into public.guests(lodge_id,full_name,phone,id_type,id_number,nationality,gender,relationship_to_primary,guardian_contact)
        values(v_room.lodge_id,trim(v_g->>'full_name'),nullif(trim(v_g->>'phone'),''),null,null,
          (select name from public.countries where iso_alpha2=v_g->>'citizenship_iso'),v_g->>'gender',v_rel,
          case when nullif(trim(v_g->>'phone'),'') is null and v_rel='Child'
            then coalesce(nullif(trim(p_guests->0->>'phone'),''),nullif(trim(p_guests->0->>'guardian_contact'),'')) end)
        returning id into v_guest_id;
      insert into public.stay_guests(lodge_id,stay_id,guest_id,is_primary,relationship,checked_in_at,created_by)
        values(v_room.lodge_id,v_stay_id,v_guest_id,false,v_rel,now(),auth.uid());
      continue;
    end if;
    if v_g->>'id_type' is null then raise exception 'Identification type is required'; end if;
    perform private.validate_guest_payload(
      v_g->>'full_name', v_g->>'phone', v_g->>'id_type', v_g->>'id_number',
      v_g->>'citizenship_iso', v_g->>'residence_iso',
      v_g->>'region', v_g->>'district', v_g->>'council', v_g->>'ward',
      v_g->>'email', v_g->>'guardian_contact');
    v_rel := nullif(trim(v_g->>'relationship'), '');
    insert into public.guests(lodge_id, full_name, phone, id_type, id_number,
        residence, nationality, purpose, email, id_issuing_country, residence_country,
        residence_region, residence_district, residence_council, residence_ward,
        guardian_contact, relationship_to_primary)
      values (v_room.lodge_id, trim(v_g->>'full_name'),
        nullif(trim(v_g->>'phone'), ''), v_g->>'id_type', trim(v_g->>'id_number'),
        (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'residence_iso'))),
        (select name from public.countries where iso_alpha2 = upper(trim(v_g->>'citizenship_iso'))),
        nullif(trim(v_g->>'purpose'), ''), nullif(trim(v_g->>'email'), ''),
        upper(trim(v_g->>'citizenship_iso')), upper(trim(v_g->>'residence_iso')),
        nullif(trim(v_g->>'region'), ''), nullif(trim(v_g->>'district'), ''),
        nullif(trim(v_g->>'council'), ''), nullif(trim(v_g->>'ward'), ''),
        nullif(trim(v_g->>'guardian_contact'), ''),
        v_rel)
      returning id into v_guest_id;
    insert into public.stay_guests(lodge_id, stay_id, guest_id, is_primary, relationship, checked_in_at, created_by)
      values (v_room.lodge_id, v_stay_id, v_guest_id, false, v_rel, now(), auth.uid());
  end loop;

  update public.rooms set status = 'Occupied' where id = v_room.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_room.lodge_id, auth.uid(), 'MULTI_GUEST_CHECK_IN', v_stay_id);

  if p_amount is not null and p_amount > 0 then
    if nullif(trim(p_method), '') is null then raise exception 'Payment method is required'; end if;
    v_payment_id := public.record_payment(v_stay_id, p_amount, p_method, p_payment_request);
  end if;
  return query select v_stay_id, v_payment_id;
end $$;

create or replace function public.guest_lodge_catalog(p_lodge uuid,p_nights integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare name text; enabled boolean; result jsonb;
begin
  select l.name,l.guest_self_service_enabled into name,enabled from public.lodges l where l.id=p_lodge and l.status='ACTIVE';
  if not found then raise exception 'Guest service unavailable for this lodge' using errcode='22023'; end if;
  if p_nights is null or p_nights not between 1 and 365 then raise exception 'Choose a valid stay duration'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'type',r.room_type,'rate',r.rate,'max_occupancy',r.max_occupancy,'additional_guest_charge',r.additional_guest_charge) order by r.number),'[]'::jsonb) into result
  from (select * from public.rooms rm where rm.lodge_id=p_lodge and rm.status='Available'
    and not exists(select 1 from public.stays s where s.room_id=rm.id and s.check_out is null)
    and not exists(select 1 from public.reservations b where b.room_id=rm.id and b.status='CONFIRMED' and b.check_in<now()+make_interval(days=>p_nights) and b.expected_out>now())
    order by rm.number limit 250) r where enabled;
  return jsonb_build_object('name',name,'enabled',enabled,'rooms',result);
end $$;

create or replace function public.guest_submit_checkin(p_lodge uuid,p_code uuid,p_room uuid,p_nights integer,p_rate bigint,p_details jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_room public.rooms; v_existing private.guest_self_requests; v_id uuid; v_phone bytea; v_companion jsonb; v_companion_rate bigint := 0;
begin
  if p_code is null or substring(p_code::text,15,1)<>'4' or substring(p_code::text,20,1) not in ('8','9','a','b') then
    raise exception 'Invalid guest ID';
  end if;
  -- Serialize submissions per lodge: limits and retry check are atomic.
  perform pg_advisory_xact_lock(hashtextextended(p_lodge::text,0));
  select * into v_existing from private.guest_self_requests where code_hash=private.guest_code_hash(p_code);
  if found then
    if v_existing.lodge_id=p_lodge and v_existing.room_id=p_room and v_existing.nights=p_nights and v_existing.quoted_rate=p_rate
       and (v_existing.details is null or v_existing.details=p_details) then return v_existing.id; end if;
    raise exception 'Guest ID already used';
  end if;
  if not exists(select 1 from public.lodges where id=p_lodge and status='ACTIVE' and guest_self_service_enabled) then raise exception 'Guest check-in is unavailable'; end if;
  if p_nights is null or p_nights not between 1 and 365 or p_details is null or jsonb_typeof(p_details)<>'object' or pg_column_size(p_details)>8192
     or coalesce(p_details->>'id_type','') not in ('NIDA','Voter ID','Passport','Driving License') then raise exception 'Invalid guest details'; end if;
  if coalesce(p_details->>'phone','') !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'A valid mobile number is required'; end if;
  perform private.validate_guest_payload(p_details->>'full_name',p_details->>'phone',p_details->>'id_type',p_details->>'id_number',
    p_details->>'citizenship_iso',p_details->>'residence_iso',p_details->>'region',p_details->>'district',p_details->>'council',p_details->>'ward',
    p_details->>'email',null);
  perform private.validate_checkin_identity(p_details);
  v_companion := nullif(p_details->'companion','null'::jsonb);
  if v_companion is not null then
    perform private.validate_simple_companion(v_companion);
    if jsonb_typeof(p_details->'companion_rate') is distinct from 'number'
       or (p_details->>'companion_rate') !~ '^[0-9]{1,15}$' then raise exception 'Invalid accompanying guest price'; end if;
    v_companion_rate := (p_details->>'companion_rate')::bigint;
  end if;
  v_phone := sha256(convert_to(p_details->>'phone','UTF8'));
  if (select count(*) from private.guest_self_requests where lodge_id=p_lodge and created_at>now()-interval '1 hour')>=60
    or (select count(*) from private.guest_self_requests where lodge_id=p_lodge and phone_hash=v_phone and created_at>now()-interval '1 hour')>=5 then
    raise exception 'Too many requests. Please contact reception.';
  end if;
  select * into v_room from public.rooms where id=p_room and lodge_id=p_lodge;
  if not found or v_room.status<>'Available' or v_room.rate is distinct from p_rate
    or exists(select 1 from public.stays where room_id=p_room and check_out is null)
    or exists(select 1 from public.reservations where room_id=p_room and status='CONFIRMED' and check_in<now()+make_interval(days=>p_nights) and expected_out>now()) then
    raise exception 'Room availability or price has changed. Select a room again.';
  end if;
  if v_companion is not null and (v_room.max_occupancy < 2 or v_room.additional_guest_charge is distinct from v_companion_rate) then
    raise exception 'Room capacity or accompanying guest price changed. Select a room again.';
  end if;
  insert into private.guest_self_requests(lodge_id,room_id,code_hash,phone_hash,details,nights,quoted_rate,quoted_companion_rate)
    values(p_lodge,p_room,private.guest_code_hash(p_code),v_phone,p_details,p_nights,p_rate,v_companion_rate) returning id into v_id;
  return v_id;
end $$;

create or replace function public.guest_stay_status(p_lodge uuid,p_code uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r private.guest_self_requests; s public.stays; v_paid bigint; v_booked bigint; v_status text; result jsonb;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  v_status:=case when r.status='PENDING' and r.expires_at<=now() then 'EXPIRED' else r.status end;
  if r.stay_id is null then return jsonb_build_object('status',v_status,'nights',r.nights,'booked',(r.quoted_rate+r.quoted_companion_rate)*r.nights,'paid',0,'balance',(r.quoted_rate+r.quoted_companion_rate)*r.nights,'checkout_requested',false,'payment_pending',false,'receipts','[]'::jsonb); end if;
  select * into s from public.stays where id=r.stay_id and lodge_id=p_lodge;
  if s.check_out is not null then v_status:='CHECKED_OUT'; end if;
  select coalesce(sum(amount),0) into v_paid from public.payments where stay_id=s.id;
  v_booked:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0);
  select coalesce(jsonb_agg(jsonb_build_object('code',rec.receipt_code,'date',rec.created_at,'amount',rec.amount_snapshot,'method',rec.method_snapshot,
      'guest',rec.guest_name_snapshot,'room',rec.room_number_snapshot,'paid',rec.total_paid_at_issuance,'balance',rec.outstanding_at_issuance) order by rec.created_at),'[]'::jsonb) into result
    from public.receipts rec join public.payments p on p.id=rec.payment_id where p.stay_id=s.id and rec.lodge_id=p_lodge and rec.classification='INTERNAL_ONLY' and rec.amount_snapshot is not null;
  return jsonb_build_object('status',v_status,'room',(select number from public.rooms where id=s.room_id),'nights',s.nights,'booked',v_booked,
    'paid',v_paid,'balance',greatest(v_booked-v_paid,0),'checkout_requested',r.checkout_requested_at is not null and s.check_out is null,
    'payment_pending',exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING'),'receipts',result, 'payment_instructions',(select guest_payment_instructions from public.lodges where id=p_lodge));
end $$;

create or replace function public.reception_guest_queue(p_lodge uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare checks jsonb; claims jsonb; outs jsonb;
begin
  if not private.allowed(p_lodge,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'created_at',q.created_at,'room',rm.number,'rate',q.quoted_rate,'companion_rate',q.quoted_companion_rate,'nights',q.nights,'details',q.details) order by q.created_at),'[]'::jsonb) into checks
  from private.guest_self_requests q join public.rooms rm on rm.id=q.room_id where q.lodge_id=p_lodge and q.status='PENDING' and q.expires_at>now();
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'created_at',c.created_at,'guest',g.full_name,'room',rm.number,'amount',c.amount,'method',c.method,'reference',c.reference) order by c.created_at),'[]'::jsonb) into claims
  from private.guest_payment_claims c join private.guest_self_requests q on q.id=c.request_id join public.stays s on s.id=q.stay_id join public.guests g on g.id=s.guest_id join public.rooms rm on rm.id=s.room_id
  where c.lodge_id=p_lodge and c.status='PENDING';
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'created_at',q.checkout_requested_at,'guest',g.full_name,'room',rm.number,'balance',
    greatest(s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id),0),
    'payment_pending',exists(select 1 from private.guest_payment_claims c where c.request_id=q.id and c.status='PENDING')) order by q.checkout_requested_at),'[]'::jsonb) into outs
  from private.guest_self_requests q join public.stays s on s.id=q.stay_id join public.guests g on g.id=s.guest_id join public.rooms rm on rm.id=s.room_id
  where q.lodge_id=p_lodge and q.checkout_requested_at is not null and s.check_out is null;
  return jsonb_build_object('checkins',checks,'payments',claims,'checkouts',outs);
end $$;

create or replace function public.reception_review_guest_checkin(p_request uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r private.guest_self_requests; v_stay uuid; room public.rooms; v_guests jsonb; v_companion jsonb;
begin
  select * into r from private.guest_self_requests where id=p_request for update;
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if p_approve is null then raise exception 'Choose approve or decline'; end if;
  if r.status<>'PENDING' then return; end if;
  if not p_approve then update private.guest_self_requests set status='DECLINED',details=null,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id; return; end if;
  if r.expires_at<=now() then raise exception 'Request expired'; end if;
  select * into room from public.rooms where id=r.room_id and lodge_id=r.lodge_id for update;
  if not found or room.rate<>r.quoted_rate then raise exception 'Room rate changed; ask guest to submit again'; end if;
  v_guests := jsonb_build_array(r.details - 'companion' - 'companion_rate');
  v_companion := nullif(r.details->'companion','null'::jsonb);
  if v_companion is not null then
    if room.max_occupancy<2 or room.additional_guest_charge is distinct from r.quoted_companion_rate then
      raise exception 'Room capacity or accompanying guest price changed; ask guest to submit again';
    end if;
    v_guests := v_guests || jsonb_build_array(v_companion || jsonb_build_object('simple_companion',true));
  end if;
  select stay_id into v_stay from public.check_in_multi_guest(r.room_id,r.nights,v_guests,0,null,r.id,null);
  if v_stay is null then raise exception 'Check-in not completed'; end if;
  update private.guest_self_requests set status='APPROVED',stay_id=v_stay,details=null,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
end $$;

create or replace function public.get_stay_guests(p_stay uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_stay public.stays;
begin
  select * into v_stay from public.stays where id = p_stay;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'stay_guest_id', sg.id, 'guest_id', g.id, 'full_name', g.full_name, 'phone', g.phone,
      'email', g.email, 'gender',g.gender, 'citizenship', g.nationality, 'residence_country', g.residence_country,
      'id_type', g.id_type, 'id_number', g.id_number, 'is_primary', sg.is_primary,
      'relationship', sg.relationship, 'checked_in_at', sg.checked_in_at,
      'checked_out_at', sg.checked_out_at
    ) order by sg.is_primary desc, sg.checked_in_at), '[]'::jsonb)
    from public.stay_guests sg
    join public.guests g on g.id = sg.guest_id and g.lodge_id = sg.lodge_id
    where sg.stay_id = p_stay);
end $$;

-- CREATE OR REPLACE preserves existing execute grants and role restrictions.
