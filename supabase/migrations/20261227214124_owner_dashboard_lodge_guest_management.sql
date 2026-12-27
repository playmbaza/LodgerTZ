-- Owner analytics are live, tenant-scoped, and use Tanzania calendar dates.
create function public.owner_period_report(p_lodge uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; start_at timestamptz; end_at timestamptz;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where user_id=auth.uid() and role='LODGE_OWNER' and account_status='ACTIVE') then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  if p_lodge is not null and not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or p_to<=p_from or p_to-p_from>366 then
    raise exception 'Choose a valid date range of up to 366 days' using errcode='22023';
  end if;
  start_at:=p_from::timestamp at time zone 'Africa/Dar_es_Salaam';
  end_at:=p_to::timestamp at time zone 'Africa/Dar_es_Salaam';
  with owned as materialized(select l.id,l.name from public.lodges l where private.allowed(l.id,array['LODGE_OWNER']::public.portal_role[]) and (p_lodge is null or l.id=p_lodge)),
  rows as (
    select l.id lodge_id,l.name lodge_name,
      (select count(*) from public.rooms r where r.lodge_id=l.id) rooms,
      (select count(*) from public.stays s where s.lodge_id=l.id and s.check_out is null) occupied,
      (select count(*) from public.lodge_memberships m join public.profiles p on p.user_id=m.user_id and p.lodge_id=m.lodge_id where m.lodge_id=l.id and m.membership_role='RECEPTIONIST' and m.status in ('ACTIVE','SUSPENDED') and p.account_status in ('ACTIVE','SUSPENDED')) staff,
      (select count(*) from private.guest_self_requests q where q.lodge_id=l.id and q.status='PENDING' and q.expires_at>now()) pending,
      (select count(*) from private.guest_payment_claims q where q.lodge_id=l.id and q.status='PENDING') pending_payments,
      (select count(*) from private.guest_self_requests q join public.stays s on s.id=q.stay_id where q.lodge_id=l.id and q.checkout_requested_at is not null and q.checkout_reviewed_at is null and s.check_out is null) pending_checkouts,
      (select count(*) from public.stays s where s.lodge_id=l.id and s.check_in>=start_at and s.check_in<end_at) stays,
      coalesce((select sum(s.guest_count_at_checkin) from public.stays s where s.lodge_id=l.id and s.check_in>=start_at and s.check_in<end_at),0) guests,
      coalesce((select sum(s.nights) from public.stays s where s.lodge_id=l.id and s.check_in>=start_at and s.check_in<end_at),0) nights,
      coalesce((select sum(s.rate::numeric*s.nights+coalesce(s.additional_guest_charge_total,0)) from public.stays s where s.lodge_id=l.id and s.check_in>=start_at and s.check_in<end_at),0) booked,
      coalesce((select sum(p.amount) from public.payments p where p.lodge_id=l.id and p.received_at>=start_at and p.received_at<end_at),0) collected,
      coalesce((select sum(f.amount) from public.refunds f where f.lodge_id=l.id and f.status='SETTLED' and f.updated_at>=start_at and f.updated_at<end_at),0) refunded,
      coalesce((select sum(e.amount) from public.expenses e where e.lodge_id=l.id and e.incurred_on>=p_from and e.incurred_on<p_to),0) expenses
    from owned l
  ), daily as (
    select (p.received_at at time zone 'Africa/Dar_es_Salaam')::date as report_day,sum(p.amount) collected
    from public.payments p join owned l on l.id=p.lodge_id where p.received_at>=start_at and p.received_at<end_at group by 1
  ), shifts as (
    select s.id,l.name lodge_name,s.opened_at,s.closed_at,s.expected_cash,s.counted_cash,s.difference
    from public.staff_shifts s join owned l on l.id=s.lodge_id where s.opened_at>=start_at and s.opened_at<end_at order by s.opened_at desc limit 100
  )
  select jsonb_build_object('lodges',coalesce((select jsonb_agg(to_jsonb(r) order by r.lodge_name) from rows r),'[]'::jsonb),
    'daily',coalesce((select jsonb_agg(jsonb_build_object('day',p_from+d.i,'collected',coalesce(a.collected,0)) order by d.i)
      from generate_series(0,p_to-p_from-1) d(i) left join daily a on a.report_day=p_from+d.i),'[]'::jsonb),
    'shifts',coalesce((select jsonb_agg(to_jsonb(s) order by s.opened_at desc) from shifts s),'[]'::jsonb)) into result;
  return result;
end $$;

create function public.owner_update_lodge_details(p_lodge uuid,p_name text,p_owner_name text,p_phone text,p_street text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.update_lodge(p_lodge,p_name,p_phone,p_street);
  if coalesce(length(trim(p_owner_name)),0) not between 2 and 120 then raise exception 'Valid owner name is required' using errcode='22023'; end if;
  update public.lodges set owner_name=trim(p_owner_name) where id=p_lodge;
end $$;

-- Closing a lodge never deletes historical stays, receipts, payments or audit logs.
-- Serialize new operational records against closure.
create function private.require_operating_lodge() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if TG_TABLE_NAME='lodge_memberships' and to_jsonb(NEW)->>'status' not in ('ACTIVE','SUSPENDED') then return NEW; end if;
  perform 1 from public.lodges where id=NEW.lodge_id and status='ACTIVE' for share;
  if not found then raise exception 'This lodge is closed' using errcode='22023'; end if;
  return NEW;
end $$;
revoke all on function private.require_operating_lodge() from public,anon,authenticated,service_role;
do $$ declare t text; begin
  foreach t in array array['stays','reservations','staff_shifts'] loop
    execute format('create trigger require_operating_lodge before insert on public.%I for each row execute function private.require_operating_lodge()',t);
  end loop;
end $$;
create trigger require_operating_lodge before insert or update of lodge_id,status on public.lodge_memberships for each row execute function private.require_operating_lodge();
create trigger require_operating_lodge before insert on private.guest_self_requests for each row execute function private.require_operating_lodge();
create trigger require_operating_lodge before insert on private.guest_payment_claims for each row execute function private.require_operating_lodge();

create function public.owner_archive_lodge(p_lodge uuid) returns void language plpgsql security definer set search_path='' as $$
declare next_lodge uuid; actor uuid:=auth.uid();
begin
  perform 1 from public.profiles where user_id=actor and role='LODGE_OWNER' for update;
  perform 1 from public.lodges where id=p_lodge for update;
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access is required' using errcode='42501'; end if;
  if exists(select 1 from public.lodge_memberships where lodge_id=p_lodge and membership_role='LODGE_OWNER' and user_id<>actor and status='ACTIVE') then raise exception 'Lodge has another active owner' using errcode='22023'; end if;
  if exists(select 1 from public.stays where lodge_id=p_lodge and check_out is null)
    or exists(select 1 from private.guest_self_requests where lodge_id=p_lodge and status='PENDING' and expires_at>now())
    or exists(select 1 from private.guest_payment_claims where lodge_id=p_lodge and status='PENDING')
    or exists(select 1 from public.reservations where lodge_id=p_lodge and status='CONFIRMED' and expected_out>now())
    or exists(select 1 from public.staff_shifts where lodge_id=p_lodge and closed_at is null)
  then raise exception 'Resolve active stays, pending requests, reservations and open shifts before closing this lodge' using errcode='22023'; end if;
  if exists(select 1 from public.lodge_memberships where lodge_id=p_lodge and membership_role='RECEPTIONIST' and status in ('ACTIVE','SUSPENDED'))
  then raise exception 'Transfer or remove receptionists before closing this lodge' using errcode='22023'; end if;
  update public.lodges set status='DISABLED',guest_self_service_enabled=false where id=p_lodge;
  update public.lodge_memberships set status='REVOKED',updated_at=now() where lodge_id=p_lodge and membership_role='LODGE_OWNER';
  update public.lodge_ownership set status='REVOKED' where lodge_id=p_lodge;
  select l.id into next_lodge from public.lodges l where private.allowed(l.id,array['LODGE_OWNER']::public.portal_role[]) order by l.name,l.id limit 1;
  update public.profiles set lodge_id=next_lodge,account_status=case when next_lodge is null then 'PENDING_APPROVAL' else 'ACTIVE' end,updated_at=now() where user_id=actor and lodge_id=p_lodge;
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(p_lodge,actor,'OWNER_LODGE_ARCHIVED',p_lodge);
end $$;

create table private.owner_stay_archive (
  stay_id uuid primary key references public.stays(id),lodge_id uuid not null references public.lodges(id),
  archived_at timestamptz not null default now(),actor uuid not null references auth.users(id)
);
create table private.owner_guest_reports (
  id uuid primary key,lodge_id uuid not null references public.lodges(id),stay_id uuid not null references public.stays(id),
  actor uuid not null references auth.users(id),reason text not null check(length(reason) between 3 and 500),created_at timestamptz not null default now()
);
create index owner_guest_reports_stay on private.owner_guest_reports(stay_id,created_at desc);
alter table private.owner_stay_archive enable row level security;
alter table private.owner_guest_reports enable row level security;
revoke all on private.owner_stay_archive,private.owner_guest_reports from public,anon,authenticated;
create trigger lodge_sync_signal after insert or update or delete on private.owner_stay_archive for each row execute function private.signal_lodge_change();
create trigger lodge_sync_signal after insert or update or delete on private.owner_guest_reports for each row execute function private.signal_lodge_change();
create trigger lodge_sync_signal after insert or update or delete on public.refunds for each row execute function private.signal_lodge_change();
create trigger lodge_sync_signal after insert or update or delete on public.expenses for each row execute function private.signal_lodge_change();

create function public.owner_stay_ledger_v3(p_lodge uuid,p_archived boolean,p_limit integer default 100)
returns table(stay_id uuid,room text,guest_name text,guest_reference text,check_in timestamptz,check_out timestamptz,booked numeric,paid numeric,report_count bigint,latest_report text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access is required' using errcode='42501'; end if;
  return query select s.id,r.number,g.full_name,q.guest_reference,s.check_in,s.check_out,
    s.rate::numeric*s.nights+coalesce(s.additional_guest_charge_total,0),
    coalesce((select sum(p.amount) from public.payments p where p.stay_id=s.id),0),
    (select count(*) from private.owner_guest_reports t where t.stay_id=s.id),
    (select t.reason from private.owner_guest_reports t where t.stay_id=s.id order by t.created_at desc,t.id limit 1)
    from public.stays s join public.rooms r on r.id=s.room_id and r.lodge_id=s.lodge_id
    join public.guests g on g.id=s.guest_id and g.lodge_id=s.lodge_id
    left join lateral(select gs.guest_reference from private.guest_self_requests gs where gs.stay_id=s.id and gs.lodge_id=s.lodge_id order by gs.created_at limit 1) q on true
    where s.lodge_id=p_lodge and (exists(select 1 from private.owner_stay_archive a where a.stay_id=s.id))=p_archived
    order by s.check_in desc,s.id limit greatest(1,least(coalesce(p_limit,100),100));
end $$;

create function public.owner_set_stay_archived(p_lodge uuid,p_stay uuid,p_archived boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access is required' using errcode='42501'; end if;
  perform 1 from public.stays where id=p_stay and lodge_id=p_lodge and check_out is not null for update;
  if not found then raise exception 'Only completed stays can be removed from the active ledger' using errcode='22023'; end if;
  if p_archived then
    insert into private.owner_stay_archive(stay_id,lodge_id,actor) values(p_stay,p_lodge,auth.uid()) on conflict(stay_id) do nothing;
  else delete from private.owner_stay_archive where stay_id=p_stay and lodge_id=p_lodge;
  end if;
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(p_lodge,auth.uid(),case when p_archived then 'OWNER_STAY_ARCHIVED' else 'OWNER_STAY_RESTORED' end,p_stay);
end $$;

create function public.owner_report_guest(p_lodge uuid,p_stay uuid,p_reason text,p_request uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access is required' using errcode='42501'; end if;
  if not exists(select 1 from public.stays where id=p_stay and lodge_id=p_lodge) or p_request is null or coalesce(length(trim(p_reason)),0) not between 3 and 500 then
    raise exception 'Enter a valid guest report reason' using errcode='22023';
  end if;
  insert into private.owner_guest_reports(id,lodge_id,stay_id,actor,reason) values(p_request,p_lodge,p_stay,auth.uid(),trim(p_reason)) on conflict(id) do nothing;
  if found then insert into public.audit_logs(lodge_id,actor,action,entity_id) values(p_lodge,auth.uid(),'OWNER_GUEST_REPORTED',p_stay);
  elsif not exists(select 1 from private.owner_guest_reports where id=p_request and stay_id=p_stay and lodge_id=p_lodge and actor=auth.uid() and reason=trim(p_reason)) then
    raise exception 'Report request already used' using errcode='23505';
  end if;
end $$;

create function public.owner_update_my_profile(p_name text,p_phone text) returns void
language plpgsql security definer set search_path='' as $$
declare v_lodge uuid;
begin
  select lodge_id into v_lodge from public.profiles where user_id=auth.uid() and role='LODGE_OWNER' and account_status='ACTIVE' for update;
  if not found or not private.allowed(v_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access is required' using errcode='42501'; end if;
  if coalesce(length(trim(p_name)),0) not between 2 and 120 or (p_phone is not null and length(trim(p_phone)) not between 5 and 32) then
    raise exception 'Enter a valid name and contact phone' using errcode='22023';
  end if;
  update public.profiles set full_name=trim(p_name),phone=nullif(trim(p_phone),''),updated_at=now() where user_id=auth.uid();
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(v_lodge,auth.uid(),'OWNER_PROFILE_UPDATED',auth.uid());
end $$;

do $$ declare signature text; begin
  foreach signature in array array['owner_update_my_profile(text,text)','owner_period_report(uuid,date,date)','owner_update_lodge_details(uuid,text,text,text,text)','owner_archive_lodge(uuid)','owner_stay_ledger_v3(uuid,boolean,integer)','owner_set_stay_archived(uuid,uuid,boolean)','owner_report_guest(uuid,uuid,text,uuid)'] loop
    execute 'revoke all on function public.'||signature||' from public,anon,service_role';
    execute 'grant execute on function public.'||signature||' to authenticated';
  end loop;
end $$;
