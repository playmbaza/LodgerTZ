-- Allow an authenticated lodge owner to process guest requests for their own active lodge.
-- All existing row locks, idempotency, money verification and audit logic are retained.


create or replace function public.reception_guest_queue(p_lodge uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare checks jsonb; claims jsonb; outs jsonb;
begin
  if not private.allowed(p_lodge,array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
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
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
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
  if not found or not private.allowed(v_room.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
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

create or replace function public.record_payment(p_stay uuid, p_amount bigint, p_method text, p_request uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_stay public.stays;
  v_payment_id uuid;
  v_paid bigint;
  v_booked bigint;
  v_attempt public.payment_attempts;
  v_fingerprint text;
begin
  if p_request is null then raise exception 'Payment request id is required'; end if;
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or not private.allowed(v_stay.lodge_id, array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  v_fingerprint := md5(v_stay.id::text || ':' || coalesce(p_amount, 0)::text || ':' || coalesce(p_method, ''));
  v_booked := v_stay.rate * v_stay.nights + coalesce(v_stay.additional_guest_charge_total, 0);

  select * into v_attempt from public.payment_attempts where request_id = p_request;
  if found then
    if v_attempt.lodge_id <> v_stay.lodge_id or v_attempt.stay_id <> v_stay.id
       or v_attempt.amount <> p_amount or v_attempt.fingerprint <> v_fingerprint then
      raise exception 'Request id was already used with different parameters';
    end if;
    if v_attempt.status = 'SETTLED' then return v_attempt.payment_id; end if;
    if v_attempt.status = 'REJECTED' then
      raise exception 'A previous attempt with this request id was rejected; use a new request id';
    end if;
    select id into v_payment_id from public.payments where request_id = p_request;
    if v_payment_id is not null then
      update public.payment_attempts set status = 'SETTLED', payment_id = v_payment_id, settled_at = now()
        where request_id = p_request;
      return v_payment_id;
    end if;
  else
    insert into public.payment_attempts(request_id, lodge_id, stay_id, amount, method, fingerprint, status, created_by)
      values (p_request, v_stay.lodge_id, v_stay.id, p_amount, p_method, v_fingerprint, 'PENDING', auth.uid());
  end if;

  select id into v_payment_id from public.payments where request_id = p_request;
  if v_payment_id is not null then
    update public.payment_attempts set status = 'SETTLED', payment_id = v_payment_id, settled_at = now()
      where request_id = p_request;
    return v_payment_id;
  end if;

  if p_amount is null or p_amount <= 0 then raise exception 'Invalid payment amount'; end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where stay_id = v_stay.id;
  if v_paid + p_amount > v_booked then raise exception 'Invalid payment amount'; end if;

  insert into public.payments(lodge_id, stay_id, amount, method, received_by, request_id)
    values (v_stay.lodge_id, v_stay.id, p_amount, p_method, auth.uid(), p_request)
    returning id into v_payment_id;
  update public.payment_attempts set status = 'SETTLED', payment_id = v_payment_id, settled_at = now()
    where request_id = p_request;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
    values (v_stay.lodge_id, auth.uid(), 'PAYMENT', v_payment_id);
  return v_payment_id;
end $$;

create or replace function public.reception_review_guest_payment(p_claim uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare c private.guest_payment_claims; r private.guest_self_requests; s public.stays; p uuid; receipt uuid;
begin
  select * into c from private.guest_payment_claims where id=p_claim;
  if not found or not private.allowed(c.lodge_id,array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  select * into r from private.guest_self_requests where id=c.request_id for update;
  select * into c from private.guest_payment_claims where id=p_claim for update;
  if p_approve is null then raise exception 'Choose approve or decline'; end if;
  if c.status<>'PENDING' then return; end if;
  if not p_approve then update private.guest_payment_claims set status='DECLINED',reviewed_by=auth.uid(),reviewed_at=now() where id=c.id; return; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then raise exception 'Stay already checked out'; end if;
  p:=public.record_payment(s.id,c.amount,c.method,c.id);
  receipt:=public.create_internal_receipt(p,c.id);
  update private.guest_payment_claims set status='APPROVED',payment_id=p,receipt_id=receipt,reviewed_by=auth.uid(),reviewed_at=now() where id=c.id;
end $$;

create or replace function public.reception_approve_guest_checkout(p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r private.guest_self_requests; s public.stays; balance bigint;
begin
  select * into r from private.guest_self_requests where id=p_request for update;
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if r.checkout_requested_at is null or r.stay_id is null then raise exception 'No checkout requested'; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then return; end if;
  balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
  if balance>0 or exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'Verify all payments and settle the outstanding balance first'; end if;
  perform public.check_out(s.id);
  update private.guest_self_requests set checkout_reviewed_at=now() where id=r.id;
end $$;

create or replace function public.check_out(p_stay uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s public.stays; r private.guest_self_requests; balance bigint;
begin
  select * into s from public.stays where id=p_stay for update;
  if not found or not private.allowed(s.lodge_id,array['RECEPTIONIST','LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if s.check_out is not null then return; end if;
  select * into r from private.guest_self_requests where stay_id=s.id;
  if found then
    balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
    if balance>0 or exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'Guest balance and payment verification must be settled before checkout'; end if;
  end if;
  update public.stay_guests set checked_out_at=now() where stay_id=s.id and checked_out_at is null;
  update public.stays set check_out=now() where id=s.id;
  update public.rooms set status='Needs Cleaning' where id=s.room_id;
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(s.lodge_id,auth.uid(),'CHECK_OUT',s.id);
end $$;

-- A minimal, RLS-protected change signal: no personal details, payment amounts,
-- guest codes, or credentials are ever broadcast. The browser refetches authorized RPCs.
create table public.lodge_sync_versions (
  lodge_id uuid primary key references public.lodges(id) on delete cascade,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.lodge_sync_versions enable row level security;
revoke all on public.lodge_sync_versions from public,anon,authenticated;
grant select on public.lodge_sync_versions to authenticated;
create policy lodge_sync_read on public.lodge_sync_versions for select to authenticated
  using(private.allowed(lodge_id,array['LODGE_OWNER','RECEPTIONIST']::public.portal_role[]));
insert into public.lodge_sync_versions(lodge_id) select id from public.lodges on conflict do nothing;

create function private.signal_lodge_change() returns trigger language plpgsql security definer set search_path='' as $$
declare current_lodge uuid; old_lodge uuid;
begin
  if TG_OP <> 'DELETE' then
    current_lodge := case when TG_TABLE_NAME='lodges' then (to_jsonb(NEW)->>'id')::uuid else (to_jsonb(NEW)->>'lodge_id')::uuid end;
  end if;
  if TG_OP <> 'INSERT' then
    old_lodge := case when TG_TABLE_NAME='lodges' then (to_jsonb(OLD)->>'id')::uuid else (to_jsonb(OLD)->>'lodge_id')::uuid end;
  end if;
  if current_lodge is not null then
    insert into public.lodge_sync_versions(lodge_id,version,updated_at) values(current_lodge,1,now())
      on conflict(lodge_id) do update set version=public.lodge_sync_versions.version+1,updated_at=now();
  end if;
  if old_lodge is not null and old_lodge is distinct from current_lodge and exists(select 1 from public.lodges where id=old_lodge) then
    insert into public.lodge_sync_versions(lodge_id,version,updated_at) values(old_lodge,1,now())
      on conflict(lodge_id) do update set version=public.lodge_sync_versions.version+1,updated_at=now();
  end if;
  return null;
end $$;
revoke all on function private.signal_lodge_change() from public,anon,authenticated,service_role;
do $$ declare t text; begin
  foreach t in array array['rooms','stays','stay_guests','guests','payments','receipts','staff_shifts','reservations','reservation_contacts','lodge_memberships','staff_members','monthly_lodge_summaries','room_categories','lodges'] loop
    execute format('create trigger lodge_sync_signal after insert or update or delete on public.%I for each row execute function private.signal_lodge_change()',t);
  end loop;
end $$;
create trigger lodge_sync_signal after insert or update or delete on private.guest_self_requests for each row execute function private.signal_lodge_change();
create trigger lodge_sync_signal after insert or update or delete on private.guest_payment_claims for each row execute function private.signal_lodge_change();
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='lodge_sync_versions') then
    alter publication supabase_realtime add table public.lodge_sync_versions;
  end if;
end $$;

-- Owner's ledger displays the actual guest and public reference, not only room totals.
create function public.owner_stay_ledger_v2(p_lodge uuid,p_limit integer default 100)
returns table(stay_id uuid,room text,guest_name text,guest_reference text,check_in timestamptz,check_out timestamptz,booked numeric,paid numeric)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select s.id,r.number,g.full_name,q.guest_reference,s.check_in,s.check_out,
    s.rate::numeric*s.nights+coalesce(s.additional_guest_charge_total,0),
    coalesce((select sum(p.amount) from public.payments p where p.stay_id=s.id),0)
    from public.stays s join public.rooms r on r.id=s.room_id and r.lodge_id=s.lodge_id
    join public.guests g on g.id=s.guest_id and g.lodge_id=s.lodge_id
    left join lateral(select gs.guest_reference from private.guest_self_requests gs where gs.stay_id=s.id and gs.lodge_id=s.lodge_id order by gs.created_at limit 1) q on true
    where s.lodge_id=p_lodge order by s.check_in desc,s.id limit greatest(1,least(coalesce(p_limit,100),100));
end $$;
revoke all on function public.owner_stay_ledger_v2(uuid,integer) from public,anon,service_role;
grant execute on function public.owner_stay_ledger_v2(uuid,integer) to authenticated;
