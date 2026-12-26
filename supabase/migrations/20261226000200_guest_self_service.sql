-- Public, lodge-scoped self-service. Guests are not staff accounts.
-- All guest writes are requests; only active receptionists can create stays,
-- record money, issue receipts, or actually release a room.
alter table public.lodges add column if not exists guest_self_service_enabled boolean not null default false;
alter table public.lodges add column if not exists guest_payment_instructions text check(length(guest_payment_instructions)<=500);

create table private.guest_self_requests (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges(id),
  room_id uuid not null references public.rooms(id),
  code_hash bytea unique not null,
  phone_hash bytea not null,
  details jsonb,
  nights integer not null check (nights between 1 and 365),
  quoted_rate bigint not null,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','DECLINED','EXPIRED')),
  stay_id uuid unique references public.stays(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '2 hours',
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  checkout_requested_at timestamptz,
  checkout_reviewed_at timestamptz
);
create index guest_self_pending on private.guest_self_requests(lodge_id,status,created_at);
create index guest_self_phone on private.guest_self_requests(lodge_id,phone_hash,created_at);
create table private.guest_payment_claims (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references private.guest_self_requests(id),
  client_request uuid not null,
  lodge_id uuid not null references public.lodges(id),
  amount bigint not null check(amount > 0),
  method text not null,
  reference text,
  status text not null default 'PENDING' check(status in ('PENDING','APPROVED','DECLINED')),
  payment_id uuid unique references public.payments(id),
  receipt_id uuid references public.receipts(id),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  unique(request_id,client_request)
);
create unique index guest_one_pending_claim on private.guest_payment_claims(request_id) where status='PENDING';
create unique index guest_unique_accepted_reference on private.guest_payment_claims(lodge_id,lower(method),lower(reference)) where reference is not null and status='APPROVED';
alter table private.guest_self_requests enable row level security;
alter table private.guest_payment_claims enable row level security;
revoke all on private.guest_self_requests, private.guest_payment_claims from public, anon, authenticated;

create function private.guest_code_hash(p_code uuid) returns bytea
language sql immutable strict set search_path='' as $$ select sha256(convert_to(p_code::text,'UTF8')) $$;
revoke all on function private.guest_code_hash(uuid) from public, anon, authenticated;
create function private.guest_request_for_code(p_lodge uuid,p_code uuid)
returns private.guest_self_requests language plpgsql stable security definer set search_path='' as $$
declare r private.guest_self_requests; closed timestamptz;
begin
  select * into r from private.guest_self_requests where lodge_id=p_lodge and code_hash=private.guest_code_hash(p_code);
  if not found then raise exception 'Guest ID not found for this lodge' using errcode='22023'; end if;
  if r.stay_id is not null then
    select check_out into closed from public.stays where id=r.stay_id;
    if closed is not null and closed < now()-interval '90 days' then raise exception 'Guest ID expired; contact reception' using errcode='22023'; end if;
  elsif r.created_at < now()-interval '7 days' then
    raise exception 'Guest ID expired; contact reception' using errcode='22023';
  end if;
  return r;
end $$;
revoke all on function private.guest_request_for_code(uuid,uuid) from public,anon,authenticated;

create function public.guest_access_settings(p_lodge uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER','RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  return (select jsonb_build_object('enabled',guest_self_service_enabled,'name',name,'payment_instructions',guest_payment_instructions) from public.lodges where id=p_lodge);
end $$;
create function public.set_guest_access(p_lodge uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  update public.lodges set guest_self_service_enabled=p_enabled where id=p_lodge;
end $$;

create function public.set_guest_payment_instructions(p_lodge uuid,p_instructions text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if length(trim(p_instructions))>500 then raise exception 'Payment instructions must be at most 500 characters'; end if;
  update public.lodges set guest_payment_instructions=nullif(trim(p_instructions),'') where id=p_lodge;
end $$;

create function public.guest_lodge_catalog(p_lodge uuid,p_nights integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare name text; enabled boolean; result jsonb;
begin
  select l.name,l.guest_self_service_enabled into name,enabled from public.lodges l where l.id=p_lodge and l.status='ACTIVE';
  if not found then raise exception 'Guest service unavailable for this lodge' using errcode='22023'; end if;
  if p_nights is null or p_nights not between 1 and 365 then raise exception 'Choose a valid stay duration'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'type',r.room_type,'rate',r.rate) order by r.number),'[]'::jsonb) into result
  from (select * from public.rooms rm where rm.lodge_id=p_lodge and rm.status='Available'
    and not exists(select 1 from public.stays s where s.room_id=rm.id and s.check_out is null)
    and not exists(select 1 from public.reservations b where b.room_id=rm.id and b.status='CONFIRMED' and b.check_in<now()+make_interval(days=>p_nights) and b.expected_out>now())
    order by rm.number limit 250) r where enabled;
  return jsonb_build_object('name',name,'enabled',enabled,'rooms',result);
end $$;
create function public.guest_location_options(p_parent uuid,p_level text)
returns table(id uuid,name text) language sql stable security definer set search_path='' as $$
  select j.id,j.name from public.geographic_jurisdictions j
  where j.active and j.level=p_level and p_level in ('REGION','DISTRICT','COUNCIL','WARD')
    and j.parent_id is not distinct from p_parent order by j.name limit 1000
$$;

create function public.guest_submit_checkin(p_lodge uuid,p_code uuid,p_room uuid,p_nights integer,p_rate bigint,p_details jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_room public.rooms; v_existing private.guest_self_requests; v_id uuid; v_phone bytea;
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
  insert into private.guest_self_requests(lodge_id,room_id,code_hash,phone_hash,details,nights,quoted_rate)
    values(p_lodge,p_room,private.guest_code_hash(p_code),v_phone,p_details,p_nights,p_rate) returning id into v_id;
  return v_id;
end $$;

create function public.guest_stay_status(p_lodge uuid,p_code uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r private.guest_self_requests; s public.stays; v_paid bigint; v_booked bigint; v_status text; result jsonb;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  v_status:=case when r.status='PENDING' and r.expires_at<=now() then 'EXPIRED' else r.status end;
  if r.stay_id is null then return jsonb_build_object('status',v_status,'nights',r.nights,'booked',r.quoted_rate*r.nights,'paid',0,'balance',r.quoted_rate*r.nights,'checkout_requested',false,'payment_pending',false,'receipts','[]'::jsonb); end if;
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

create function public.guest_claim_payment(p_lodge uuid,p_code uuid,p_client_request uuid,p_amount bigint,p_method text,p_reference text,p_checkout boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare r private.guest_self_requests; s public.stays; c private.guest_payment_claims; v_balance bigint; v_ref text; v_id uuid;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  select * into r from private.guest_self_requests where id=r.id for update;
  if r.status<>'APPROVED' or r.stay_id is null then raise exception 'Reception must approve your check-in first'; end if;
  if p_client_request is null or p_amount is null or p_amount<=0 or p_method not in ('Cash','M-Pesa','Mixx by Yas','Airtel Money','HaloPesa','Bank transfer','Card') or p_method is null or p_checkout is null then raise exception 'Invalid payment details'; end if;
  v_ref:=nullif(trim(p_reference),'');
  if p_method<>'Cash' and (v_ref is null or length(v_ref)<3 or length(v_ref)>120) then raise exception 'Enter the actual transaction reference'; end if;
  if p_method='Cash' then v_ref:=null; end if;
  select * into c from private.guest_payment_claims where request_id=r.id and client_request=p_client_request;
  if found then
    if c.amount=p_amount and c.method=p_method and c.reference is not distinct from v_ref then
      if p_checkout then update private.guest_self_requests set checkout_requested_at=coalesce(checkout_requested_at,now()) where id=r.id; end if;
      return c.id;
    end if;
    raise exception 'Payment request already used';
  end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then raise exception 'Stay already checked out'; end if;
  v_balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
  if p_amount>v_balance then raise exception 'Amount exceeds the outstanding balance'; end if;
  if exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'A payment is already waiting for reception'; end if;
  if v_ref is not null and exists(select 1 from private.guest_payment_claims where lodge_id=p_lodge and lower(method)=lower(p_method) and lower(reference)=lower(v_ref) and status in ('PENDING','APPROVED')) then raise exception 'Transaction reference is already submitted'; end if;
  insert into private.guest_payment_claims(request_id,client_request,lodge_id,amount,method,reference)
    values(r.id,p_client_request,p_lodge,p_amount,p_method,v_ref) returning id into v_id;
  if p_checkout then update private.guest_self_requests set checkout_requested_at=coalesce(checkout_requested_at,now()) where id=r.id; end if;
  return v_id;
end $$;
create function public.guest_request_checkout(p_lodge uuid,p_code uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r private.guest_self_requests; s public.stays;
begin
  r:=private.guest_request_for_code(p_lodge,p_code);
  select * into r from private.guest_self_requests where id=r.id for update;
  if r.status<>'APPROVED' then raise exception 'Reception must approve your check-in first'; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then return; end if;
  update private.guest_self_requests set checkout_requested_at=coalesce(checkout_requested_at,now()) where id=r.id;
end $$;

create function public.reception_guest_queue(p_lodge uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare checks jsonb; claims jsonb; outs jsonb;
begin
  if not private.allowed(p_lodge,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'created_at',q.created_at,'room',rm.number,'rate',q.quoted_rate,'nights',q.nights,'details',q.details) order by q.created_at),'[]'::jsonb) into checks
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

create function public.reception_review_guest_checkin(p_request uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare r private.guest_self_requests; v_stay uuid; room public.rooms;
begin
  select * into r from private.guest_self_requests where id=p_request for update;
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if p_approve is null then raise exception 'Choose approve or decline'; end if;
  if r.status<>'PENDING' then return; end if;
  if not p_approve then update private.guest_self_requests set status='DECLINED',details=null,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id; return; end if;
  if r.expires_at<=now() then raise exception 'Request expired'; end if;
  select * into room from public.rooms where id=r.room_id and lodge_id=r.lodge_id for update;
  if not found or room.rate<>r.quoted_rate then raise exception 'Room rate changed; ask guest to submit again'; end if;
  select stay_id into v_stay from public.check_in_multi_guest(r.room_id,r.nights,jsonb_build_array(r.details),0,null,r.id,null);
  if v_stay is null then raise exception 'Check-in not completed'; end if;
  update private.guest_self_requests set status='APPROVED',stay_id=v_stay,details=null,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
end $$;

create function public.reception_review_guest_payment(p_claim uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare c private.guest_payment_claims; r private.guest_self_requests; s public.stays; p uuid; receipt uuid;
begin
  select * into c from private.guest_payment_claims where id=p_claim;
  if not found or not private.allowed(c.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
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
create function public.reception_approve_guest_checkout(p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r private.guest_self_requests; s public.stays; balance bigint;
begin
  select * into r from private.guest_self_requests where id=p_request for update;
  if not found or not private.allowed(r.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  if r.checkout_requested_at is null or r.stay_id is null then raise exception 'No checkout requested'; end if;
  select * into s from public.stays where id=r.stay_id for update;
  if s.check_out is not null then return; end if;
  balance:=s.rate*s.nights+coalesce(s.additional_guest_charge_total,0)-(select coalesce(sum(amount),0) from public.payments where stay_id=s.id);
  if balance>0 or exists(select 1 from private.guest_payment_claims where request_id=r.id and status='PENDING') then raise exception 'Verify all payments and settle the outstanding balance first'; end if;
  perform public.check_out(s.id);
  update private.guest_self_requests set checkout_reviewed_at=now() where id=r.id;
end $$;

-- Staff room-board checkout cannot bypass a guest-linked stay's pending claim or balance.
create or replace function public.check_out(p_stay uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s public.stays; r private.guest_self_requests; balance bigint;
begin
  select * into s from public.stays where id=p_stay for update;
  if not found or not private.allowed(s.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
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

-- Remove expired request PII; the real operational guest ledger remains intact.
create function private.expire_guest_intake() returns void language sql security definer set search_path='' as $$
  update private.guest_self_requests set status='EXPIRED',details=null where status='PENDING' and expires_at<=now()
$$;
revoke all on function private.expire_guest_intake() from public,anon,authenticated;
select cron.schedule('lodgeledger-guest-intake-expiry','*/10 * * * *','select private.expire_guest_intake()');

-- Never rely on default function grants. Public guest RPCs expose only safe
-- catalog choices or a single request protected by the unguessable guest ID.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature,p.proname from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname in ('guest_access_settings','set_guest_access','set_guest_payment_instructions','guest_lodge_catalog','guest_location_options','guest_submit_checkin','guest_stay_status','guest_claim_payment','guest_request_checkout','reception_guest_queue','reception_review_guest_checkin','reception_review_guest_payment','reception_approve_guest_checkout')
  loop
    execute format('revoke all on function %s from public,anon,authenticated',f.signature);
    execute format('grant execute on function %s to authenticated',f.signature);
    if f.proname in ('guest_lodge_catalog','guest_location_options','guest_submit_checkin','guest_stay_status','guest_claim_payment','guest_request_checkout') then execute format('grant execute on function %s to anon',f.signature); end if;
  end loop;
end $$;
