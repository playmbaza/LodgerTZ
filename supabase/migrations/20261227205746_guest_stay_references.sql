-- Human-readable guest identifiers are references, NEVER bearer credentials.
-- Existing random UUID authorization stays unchanged; new clients derive the UUID
-- from a private, high-entropy access code and require the matching reference.
create table private.guest_reference_counters (
  base text primary key, last_number bigint not null check(last_number>0)
);
alter table private.guest_reference_counters enable row level security;
revoke all on private.guest_reference_counters from public,anon,authenticated,service_role;
alter table private.guest_self_requests add column guest_reference text unique;

create function private.allocate_guest_reference(p_lodge uuid,p_room uuid,p_created timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare v_prefix text; v_room text; v_base text; v_count bigint;
begin
  select coalesce(nullif(left(regexp_replace(upper(l.name),'[^A-Z]','','g'),1),''),'L'),
    coalesce(nullif(regexp_replace(upper(r.number),'[^A-Z0-9]','','g'),''),'ROOM')
    into v_prefix,v_room from public.lodges l join public.rooms r on r.lodge_id=l.id
    where l.id=p_lodge and r.id=p_room;
  if not found then raise exception 'Invalid lodge or room' using errcode='22023'; end if;
  if v_room ~ '^[0-9]+$' then v_room:=lpad(v_room,greatest(3,length(v_room)),'0'); end if;
  v_base:=v_prefix||to_char(p_created at time zone 'Africa/Dar_es_Salaam','YYYYMMDD')||'-R'||v_room;
  insert into private.guest_reference_counters(base,last_number) values(v_base,1)
    on conflict(base) do update set last_number=private.guest_reference_counters.last_number+1 returning last_number into v_count;
  return case when v_count=1 then v_base else v_base||'-'||lpad(v_count::text,greatest(2,length(v_count::text)),'0') end;
end $$;
revoke all on function private.allocate_guest_reference(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
create function private.assign_guest_reference_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.guest_reference:=private.allocate_guest_reference(new.lodge_id,new.room_id,new.created_at);
  return new;
end $$;
revoke all on function private.assign_guest_reference_trigger() from public,anon,authenticated,service_role;
create trigger assign_guest_reference before insert on private.guest_self_requests for each row execute function private.assign_guest_reference_trigger();
do $$ declare v_request record; begin
  for v_request in select q.id,q.lodge_id,q.room_id,q.created_at from private.guest_self_requests q order by q.created_at,q.id
  loop
    update private.guest_self_requests set guest_reference=private.allocate_guest_reference(v_request.lodge_id,v_request.room_id,v_request.created_at) where id=v_request.id;
  end loop;
end $$;
alter table private.guest_self_requests alter column guest_reference set not null;

create function public.guest_submit_checkin_v2(p_lodge uuid,p_code uuid,p_room uuid,p_nights integer,p_rate bigint,p_details jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_ref text;
begin
  v_id:=public.guest_submit_checkin(p_lodge,p_code,p_room,p_nights,p_rate,p_details);
  select q.guest_reference into v_ref from private.guest_self_requests q where q.id=v_id;
  return v_ref;
end $$;
revoke all on function public.guest_submit_checkin_v2(uuid,uuid,uuid,integer,bigint,jsonb) from public,service_role;
grant execute on function public.guest_submit_checkin_v2(uuid,uuid,uuid,integer,bigint,jsonb) to anon,authenticated;

create function public.guest_find_stay_lodge_v2(p_reference text,p_code uuid)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v_lodge uuid;
begin
  select q.lodge_id into v_lodge from private.guest_self_requests q
    where q.guest_reference=upper(trim(p_reference)) and q.code_hash=private.guest_code_hash(p_code);
  if not found then raise exception 'Guest ID or private access code is invalid or expired.' using errcode='22023'; end if;
  return public.guest_find_stay_lodge(p_code);
end $$;
revoke all on function public.guest_find_stay_lodge_v2(text,uuid) from public,service_role;
grant execute on function public.guest_find_stay_lodge_v2(text,uuid) to anon,authenticated;

create function public.guest_stay_status_v2(p_lodge uuid,p_code uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare q private.guest_self_requests;
begin
  q:=private.guest_request_for_code(p_lodge,p_code);
  return public.guest_stay_status(p_lodge,p_code)||jsonb_build_object('guest_reference',q.guest_reference);
end $$;
revoke all on function public.guest_stay_status_v2(uuid,uuid) from public,service_role;
grant execute on function public.guest_stay_status_v2(uuid,uuid) to anon,authenticated;

-- Staff see the reference but never the private access code.
create function public.reception_guest_queue_v2(p_lodge uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; checks jsonb;
begin
  result:=public.reception_guest_queue(p_lodge);
  select coalesce(jsonb_agg(x.item||jsonb_build_object('guest_reference',q.guest_reference) order by x.ord),'[]'::jsonb)
    into checks from jsonb_array_elements(result->'checkins') with ordinality x(item,ord)
    join private.guest_self_requests q on q.id=(x.item->>'id')::uuid and q.lodge_id=p_lodge;
  return result||jsonb_build_object('checkins',checks);
end $$;
revoke all on function public.reception_guest_queue_v2(uuid) from public,anon,service_role;
grant execute on function public.reception_guest_queue_v2(uuid) to authenticated;

-- Reception-assisted check-in uses the same guest ID system and approved stay,
-- atomically with the existing check-in/payment transaction.
create function public.check_in_multi_guest_v2(p_room uuid,p_nights integer,p_guests jsonb,p_amount bigint,p_method text,
  p_checkin_request uuid,p_payment_request uuid,p_guest_code uuid)
returns table(stay_id uuid,payment_id uuid,guest_reference text)
language plpgsql security definer set search_path='' as $$
declare v_result record; v_stay public.stays; v_request private.guest_self_requests; v_ref text;
begin
  if p_guest_code is null or substring(p_guest_code::text,15,1)<>'4' or substring(p_guest_code::text,20,1) not in ('8','9','a','b') then
    raise exception 'Invalid private guest access code' using errcode='22023';
  end if;
  select * into v_result from public.check_in_multi_guest(p_room,p_nights,p_guests,p_amount,p_method,p_checkin_request,p_payment_request);
  select * into v_stay from public.stays s where s.id=v_result.stay_id for update;
  if not found or not private.allowed(v_stay.lodge_id,array['RECEPTIONIST']::public.portal_role[]) then raise exception 'Forbidden' using errcode='42501'; end if;
  select * into v_request from private.guest_self_requests q where q.stay_id=v_stay.id;
  if found then
    if v_request.code_hash is distinct from private.guest_code_hash(p_guest_code) then
      raise exception 'Guest access was already issued for this stay' using errcode='23505'; end if;
    v_ref:=v_request.guest_reference;
  else
    insert into private.guest_self_requests(lodge_id,room_id,code_hash,phone_hash,details,nights,quoted_rate,status,stay_id,created_at,reviewed_by,reviewed_at)
      values(v_stay.lodge_id,v_stay.room_id,private.guest_code_hash(p_guest_code),
        sha256(convert_to(coalesce(p_guests->0->>'phone',''),'UTF8')),null,v_stay.nights,v_stay.rate,'APPROVED',v_stay.id,v_stay.check_in,auth.uid(),now())
      returning private.guest_self_requests.guest_reference into v_ref;
  end if;
  return query select v_result.stay_id,v_result.payment_id,v_ref;
end $$;
revoke all on function public.check_in_multi_guest_v2(uuid,integer,jsonb,bigint,text,uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.check_in_multi_guest_v2(uuid,integer,jsonb,bigint,text,uuid,uuid,uuid) to authenticated;
