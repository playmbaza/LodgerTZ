-- Stable owner IDs, independent of whichever lodge is currently selected.
create table private.owner_login_counters (
  prefix text primary key check(prefix ~ '^[A-Z][0-9]{4}$'),
  last_number bigint not null check(last_number>0)
);
create table private.owner_login_ids (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  login_id text unique not null check(login_id ~ '^[A-Z][0-9]{4}-OWN-[0-9]{3,19}$')
);
alter table private.owner_login_counters enable row level security;
alter table private.owner_login_ids enable row level security;
revoke all on private.owner_login_counters,private.owner_login_ids from public,anon,authenticated,service_role;
create function private.assign_owner_login_id(p_user uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_prefix text; v_number bigint; v_code text;
begin
  select a.login_id into v_code from private.owner_login_ids a where a.user_id=p_user;
  if found then return v_code; end if;
  select coalesce(nullif(left(regexp_replace(upper(l.name),'[^A-Z]','','g'),1),''),'L')
    || to_char(p.created_at at time zone 'Africa/Dar_es_Salaam','YYYY')
    into v_prefix from public.profiles p join public.lodges l on l.id=p.lodge_id
    where p.user_id=p_user and p.role='LODGE_OWNER';
  if v_prefix is null then return null; end if;
  insert into private.owner_login_counters(prefix,last_number) values(v_prefix,1)
    on conflict(prefix) do update set last_number=private.owner_login_counters.last_number+1 returning last_number into v_number;
  v_code:=v_prefix||'-OWN-'||lpad(v_number::text,greatest(3,length(v_number::text)),'0');
  insert into private.owner_login_ids(user_id,login_id) values(p_user,v_code) on conflict(user_id) do nothing;
  select a.login_id into v_code from private.owner_login_ids a where a.user_id=p_user;
  return v_code;
end $$;
revoke all on function private.assign_owner_login_id(uuid) from public,anon,authenticated,service_role;
create function private.assign_owner_login_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.role='LODGE_OWNER' and new.lodge_id is not null then perform private.assign_owner_login_id(new.user_id); end if;
  return new;
end $$;
revoke all on function private.assign_owner_login_trigger() from public,anon,authenticated,service_role;
create trigger assign_owner_login_after_profile after insert or update of lodge_id on public.profiles for each row execute function private.assign_owner_login_trigger();
do $$ declare v_owner record; begin
  for v_owner in select p.user_id from public.profiles p where p.role='LODGE_OWNER' and p.lodge_id is not null order by p.created_at,p.user_id
  loop perform private.assign_owner_login_id(v_owner.user_id); end loop;
end $$;

create function public.my_portal_login_id() returns text language sql stable security definer set search_path='' as $$
  select coalesce(o.login_id,r.login_id) from public.profiles p
  left join private.owner_login_ids o on o.user_id=p.user_id and p.role='LODGE_OWNER'
  left join private.receptionist_login_ids r on r.user_id=p.user_id and p.role='RECEPTIONIST'
  where p.user_id=auth.uid() and p.account_status='ACTIVE'
$$;
revoke all on function public.my_portal_login_id() from public,anon,service_role;
grant execute on function public.my_portal_login_id() to authenticated;

-- Multiple lodges, created only by a confirmed owner. Retries cannot create duplicate lodges.
create table private.owner_lodge_creation_requests (
  owner_id uuid not null references public.profiles(user_id),
  request_id uuid not null,
  lodge_id uuid not null references public.lodges(id),
  primary key(owner_id,request_id)
);
alter table private.owner_lodge_creation_requests enable row level security;
revoke all on private.owner_lodge_creation_requests from public,anon,authenticated,service_role;
create function public.owner_create_lodge(p_name text,p_owner_name text,p_phone text,p_ward uuid,p_street text,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare p public.profiles%rowtype; location record; v_lodge uuid;
begin
  select * into p from public.profiles where user_id=auth.uid() for update;
  if not found or p.role<>'LODGE_OWNER' or p.account_status<>'ACTIVE'
    or not exists(select 1 from auth.users u where u.id=p.user_id and u.email_confirmed_at is not null)
    then raise exception 'Confirmed owner access is required' using errcode='42501'; end if;
  if p_request is null or coalesce(length(trim(p_name)),0) not between 2 and 200
    or coalesce(length(trim(p_owner_name)),0) not between 2 and 120
    or coalesce(length(trim(p_phone)),0) not between 5 and 32 or length(trim(p_street))>200
    then raise exception 'Valid lodge details and request ID are required' using errcode='22023'; end if;
  select r.lodge_id into v_lodge from private.owner_lodge_creation_requests r where r.owner_id=p.user_id and r.request_id=p_request;
  if found then
    if not exists(select 1 from public.lodges l where l.id=v_lodge and l.name=trim(p_name) and l.owner_name=trim(p_owner_name)
      and l.phone=trim(p_phone) and l.jurisdiction_id=p_ward and l.street is not distinct from nullif(trim(p_street),''))
      then raise exception 'Lodge creation request already used' using errcode='23505'; end if;
    return v_lodge;
  end if;
  select * into location from private.lodge_registration_location(p_ward);
  if not found then raise exception 'Choose a valid lodge location' using errcode='22023'; end if;
  if exists(select 1 from public.lodges l join public.lodge_memberships m on m.lodge_id=l.id
    where m.user_id=p.user_id and m.membership_role='LODGE_OWNER' and m.status='ACTIVE'
      and lower(l.name)=lower(trim(p_name)) and l.jurisdiction_id=p_ward and l.street is not distinct from nullif(trim(p_street),''))
    then raise exception 'You already manage a lodge with this name and location' using errcode='23505'; end if;
  insert into public.lodges(name,owner_name,phone,region,district,council,ward,street,jurisdiction_id,status)
    values(trim(p_name),trim(p_owner_name),trim(p_phone),location.region,location.district,location.council,location.ward,nullif(trim(p_street),''),p_ward,'ACTIVE')
    returning id into v_lodge;
  insert into public.lodge_ownership(lodge_id,owner_user_id,status) values(v_lodge,p.user_id,'ACTIVE');
  insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values(v_lodge,p.user_id,'LODGE_OWNER',p.user_id);
  insert into private.owner_lodge_creation_requests(owner_id,request_id,lodge_id) values(p.user_id,p_request,v_lodge);
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(v_lodge,p.user_id,'OWNER_LODGE_CREATED',v_lodge);
  return v_lodge;
end $$;
revoke all on function public.owner_create_lodge(text,text,text,uuid,text,uuid) from public,anon,service_role;
grant execute on function public.owner_create_lodge(text,text,text,uuid,text,uuid) to authenticated;

create function public.owner_select_lodge(p_lodge uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access required' using errcode='42501'; end if;
  update public.profiles set lodge_id=p_lodge,updated_at=now() where user_id=auth.uid() and role='LODGE_OWNER';
end $$;
revoke all on function public.owner_select_lodge(uuid) from public,anon,service_role;
grant execute on function public.owner_select_lodge(uuid) to authenticated;

-- The active receptionist lodge is exclusive. Historical membership rows never grant access.
create or replace function private.allowed(p_lodge uuid,p_roles public.portal_role[])
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.profiles p join public.lodge_memberships m on m.user_id=p.user_id and m.lodge_id=p_lodge
    join public.lodges l on l.id=m.lodge_id where p.user_id=auth.uid()
      and p.role in ('LODGE_OWNER','RECEPTIONIST') and p.role=any(p_roles) and p.account_status='ACTIVE'
      and m.membership_role=p.role::text and m.status='ACTIVE' and l.status='ACTIVE'
      and (p.role='LODGE_OWNER' or p.lodge_id=p_lodge)
  )
$$;

-- Moves one account, not historical stays/payments/shifts. A receptionist can rotate between
-- the same owner's lodges after closing their current cash shift.
create function public.owner_transfer_receptionist(p_from uuid,p_to uuid,p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_staff public.staff_members%rowtype; v_status text;
begin
  if p_from=p_to or not private.allowed(p_to,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Choose another lodge that you manage' using errcode='42501';
  end if;
  perform private.lock_managed_receptionist(auth.uid(),p_from,p_user);
  if exists(select 1 from public.staff_shifts s where s.user_id=p_user and s.closed_at is null) then
    raise exception 'Close the receptionist’s open cash shift before changing lodges' using errcode='22023';
  end if;
  select * into v_staff from public.staff_members where lodge_id=p_from and user_id=p_user;
  select status into v_status from public.lodge_memberships where lodge_id=p_from and user_id=p_user;
  update public.lodge_memberships set status='REVOKED',updated_at=now() where lodge_id=p_from and user_id=p_user;
  update public.staff_members set active=false,updated_at=now() where lodge_id=p_from and user_id=p_user;
  update public.profiles set lodge_id=p_to,updated_at=now() where user_id=p_user;
  insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by,status)
    values(p_to,p_user,'RECEPTIONIST',auth.uid(),v_status)
    on conflict(lodge_id,user_id) do update set status=excluded.status,assigned_by=excluded.assigned_by,updated_at=now();
  insert into public.staff_members(lodge_id,user_id,job_title,active)
    values(p_to,p_user,v_staff.job_title,v_status='ACTIVE' and v_staff.active)
    on conflict(lodge_id,user_id) do update set job_title=excluded.job_title,active=excluded.active,updated_at=now();
  insert into private.receptionist_identity(lodge_id,user_id,id_type,id_number)
    select p_to,user_id,id_type,id_number from private.receptionist_identity where lodge_id=p_from and user_id=p_user
    on conflict(lodge_id,user_id) do update set id_type=excluded.id_type,id_number=excluded.id_number;
  update private.receptionist_login_ids set lodge_id=p_to where user_id=p_user and lodge_id=p_from;
  insert into public.administrative_audit_logs(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'OWNER_RECEPTIONIST_TRANSFERRED','profile',p_user::text,'Owner changed receptionist lodge',jsonb_build_object('from_lodge',p_from,'to_lodge',p_to));
end $$;
revoke all on function public.owner_transfer_receptionist(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.owner_transfer_receptionist(uuid,uuid,uuid) to authenticated;

-- Serialize opening a cash shift with transfer and validate the client's selected lodge.
create function public.open_staff_shift_v2(p_lodge uuid,p_opening_cash bigint,p_request uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_lodge uuid;
begin
  select lodge_id into v_lodge from public.profiles where user_id=auth.uid() and role='RECEPTIONIST' for update;
  if v_lodge is distinct from p_lodge or not private.allowed(p_lodge,array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Your lodge assignment changed. Refresh before opening a shift.' using errcode='42501';
  end if;
  return public.open_staff_shift(p_opening_cash,p_request);
end $$;
revoke all on function public.open_staff_shift_v2(uuid,bigint,uuid) from public,anon,service_role;
grant execute on function public.open_staff_shift_v2(uuid,bigint,uuid) to authenticated;

-- Owner and receptionist login IDs share the same private, rate-limited resolver.
create or replace function public.resolve_receptionist_login(p_code text,p_code_hash text,p_network_hash text)
returns table(allowed boolean,login_email text) language plpgsql security definer set search_path='' as $$
declare v_email text;
begin
  if coalesce(p_code,'') !~ '^[A-Z][0-9]{4}-(R[0-9]{3,19}|OWN-[0-9]{3,19})$'
    or coalesce(p_code_hash,'') !~ '^[0-9a-f]{64}$' or coalesce(p_network_hash,'') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid login request' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('reception-login-code:'||p_code_hash));
  perform pg_advisory_xact_lock(hashtext('reception-login-network:'||p_network_hash));
  delete from private.receptionist_login_attempts where attempted_at<now()-interval '10 minutes';
  if (select count(*) from private.receptionist_login_attempts where code_hash=p_code_hash and attempted_at>now()-interval '5 minutes')>=12
    or (select count(*) from private.receptionist_login_attempts where network_hash=p_network_hash and attempted_at>now()-interval '5 minutes')>=80 then
    return query select false,null::text; return;
  end if;
  insert into private.receptionist_login_attempts(code_hash,network_hash) values(p_code_hash,p_network_hash);
  if p_code like '%-OWN-%' then
    select u.email into v_email from private.owner_login_ids a join public.profiles p on p.user_id=a.user_id
      join auth.users u on u.id=p.user_id where a.login_id=p_code and p.role='LODGE_OWNER' and p.account_status='ACTIVE'
        and exists(select 1 from public.lodge_memberships m join public.lodges l on l.id=m.lodge_id where m.user_id=p.user_id
        and m.membership_role='LODGE_OWNER' and m.status='ACTIVE' and l.status='ACTIVE');
  else
    select u.email into v_email from private.receptionist_login_ids a
      join public.profiles p on p.user_id=a.user_id and p.lodge_id=a.lodge_id
      join public.lodge_memberships m on m.user_id=p.user_id and m.lodge_id=p.lodge_id
      join public.staff_members s on s.user_id=p.user_id and s.lodge_id=p.lodge_id
      join public.lodges l on l.id=a.lodge_id join auth.users u on u.id=p.user_id
      where a.login_id=p_code and p.role='RECEPTIONIST' and p.account_status='ACTIVE'
        and m.membership_role='RECEPTIONIST' and m.status='ACTIVE' and s.active and l.status='ACTIVE';
  end if;
  return query select true,v_email;
end $$;

-- Keep the original generated credential reserved even after an owner sets a real email.
alter table private.receptionist_login_ids add column original_auth_login text unique;
update private.receptionist_login_ids a set original_auth_login=p.email from public.profiles p where p.user_id=a.user_id;
create function private.remember_receptionist_original_login() returns trigger language plpgsql security definer set search_path='' as $$
begin
  select p.email into new.original_auth_login from public.profiles p where p.user_id=new.user_id;
  return new;
end $$;
revoke all on function private.remember_receptionist_original_login() from public,anon,authenticated,service_role;
create trigger remember_receptionist_original_login before insert on private.receptionist_login_ids
  for each row execute function private.remember_receptionist_original_login();

create function public.owner_staff_directory_v5(p_lodge uuid)
returns table(id uuid,user_id uuid,full_name text,login_id text,job_title text,active boolean,phone text,id_type text,id_reference text,employee_number text,login_email text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then raise exception 'Lodge owner access is required' using errcode='42501'; end if;
  return query select d.id,d.user_id,d.full_name,d.login_id,d.job_title,d.active,d.phone,d.id_type,d.id_reference,d.employee_number,
    case when u.email like '%@lodgeledger.invalid' then null else u.email end
    from public.owner_staff_directory_v4(p_lodge) d join auth.users u on u.id=d.user_id;
end $$;
revoke all on function public.owner_staff_directory_v5(uuid) from public,anon,service_role;
grant execute on function public.owner_staff_directory_v5(uuid) to authenticated;

create function public.authorize_owner_staff_email_change(p_actor uuid,p_lodge uuid,p_user uuid,p_email text)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  perform private.lock_managed_receptionist(p_actor,p_lodge,p_user);
  if coalesce(length(p_email),0) not between 5 and 254 or coalesce(p_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or p_email like '%.invalid'
    then raise exception 'Enter a valid login email' using errcode='22023'; end if;
  if exists(select 1 from auth.users u where lower(u.email)=p_email and u.id<>p_user)
     or exists(select 1 from public.profiles p where lower(p.email)=p_email and p.user_id<>p_user)
    then raise exception 'Email already in use' using errcode='23505'; end if;
  return p_user;
end $$;
revoke all on function public.authorize_owner_staff_email_change(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.authorize_owner_staff_email_change(uuid,uuid,uuid,text) to service_role;
create function public.sync_owner_staff_email(p_actor uuid,p_lodge uuid,p_user uuid,p_email text)
returns void language plpgsql security definer set search_path='' as $$
begin
  -- The Auth API already changed the account; only accept its exact current email.
  perform private.lock_managed_receptionist(p_actor,p_lodge,p_user);
  if not exists(select 1 from auth.users u where u.id=p_user and lower(u.email)=p_email) then
    raise exception 'Auth email update not confirmed' using errcode='42501'; end if;
  update public.profiles set email=p_email,updated_at=now() where user_id=p_user;
  insert into public.administrative_audit_logs(actor_id,action,target_type,target_id,reason,details)
    values(p_actor,'OWNER_STAFF_LOGIN_EMAIL_UPDATED','profile',p_user::text,'Owner updated receptionist login email',jsonb_build_object('lodge_id',p_lodge));
end $$;
revoke all on function public.sync_owner_staff_email(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.sync_owner_staff_email(uuid,uuid,uuid,text) to service_role;

CREATE OR REPLACE FUNCTION public.finish_owner_receptionist_account(p_actor uuid, p_lodge uuid, p_login text, p_fingerprint text, p_full_name text, p_job_title text, p_employee_number text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user auth.users%rowtype;
begin
  perform 1 from public.profiles p
  join public.lodge_memberships m on m.user_id = p.user_id
  join public.lodges l on l.id = m.lodge_id
  where p.user_id = p_actor and p.role = 'LODGE_OWNER' and p.account_status = 'ACTIVE'
    and m.lodge_id = p_lodge and m.membership_role = 'LODGE_OWNER' and m.status = 'ACTIVE'
    and l.status = 'ACTIVE'
  for share of p, m, l;
  if not found then
    raise exception 'Active lodge owner membership is required' using errcode = '42501';
  end if;
  if coalesce(p_login, '') !~ '^reception-[0-9a-f]{32}@lodgeledger[.]invalid$'
     or coalesce(p_fingerprint, '') !~ '^[0-9a-f]{64}$'
     or coalesce(length(trim(p_full_name)), 0) not between 2 and 120
     or coalesce(length(trim(p_job_title)), 0) not between 1 and 120
     or length(trim(p_employee_number)) > 80 then
    raise exception 'Invalid receptionist account details' using errcode = '22023';
  end if;

  select u.* into v_user from auth.users u join private.receptionist_login_ids a on a.user_id=u.id
  where a.original_auth_login=p_login for update of u;
  if not found then
    select * into v_user from auth.users where email=p_login for update;
  end if;
  if not found then return null; end if;
  if v_user.email_confirmed_at is null
     or (v_user.raw_app_meta_data ->> 'owner_receptionist_fingerprint') is distinct from p_fingerprint then
    raise exception 'Login belongs to another account or request' using errcode = '23505';
  end if;

  if exists (select 1 from public.administrative_audit_logs
    where actor_id = p_actor and action = 'RECEPTIONIST_ACCOUNT_CREATED'
      and target_type = 'profile' and target_id = v_user.id::text) then
    return v_user.id;
  end if;

  insert into public.profiles (user_id, role, lodge_id, email, full_name, account_status,
    email_verified, employee_number, created_by)
  values (v_user.id, 'RECEPTIONIST', p_lodge, p_login, trim(p_full_name), 'ACTIVE',
    true, nullif(trim(p_employee_number), ''), p_actor);
  insert into public.lodge_memberships (lodge_id, user_id, membership_role, assigned_by)
  values (p_lodge, v_user.id, 'RECEPTIONIST', p_actor);
  insert into public.staff_members (lodge_id, user_id, job_title)
  values (p_lodge, v_user.id, trim(p_job_title));
  insert into public.administrative_audit_logs (actor_id, action, target_type, target_id, reason, details)
  values (p_actor, 'RECEPTIONIST_ACCOUNT_CREATED', 'profile', v_user.id::text,
    'Owner created receptionist login', jsonb_build_object('lodge_id', p_lodge));
  return v_user.id;
end
$function$;
CREATE OR REPLACE FUNCTION public.open_staff_shift(p_opening_cash bigint, p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lodge_id uuid;
  v_shift_id uuid;
  v_existing public.staff_shifts;
begin
  select lodge_id into v_lodge_id
  from public.profiles
  where user_id = auth.uid() and role = 'RECEPTIONIST' for update;
  if v_lodge_id is null or not private.allowed(v_lodge_id, array['RECEPTIONIST']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_request is null then
    raise exception 'Invalid shift details';
  end if;

  select * into v_existing from public.staff_shifts where request_id = p_request;
  if found then
    if v_existing.user_id = auth.uid() and v_existing.lodge_id = v_lodge_id
       and v_existing.opening_cash = p_opening_cash then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  if exists(select 1 from public.staff_shifts s where s.user_id=auth.uid() and s.closed_at is null) then
    raise exception 'Close the current cash shift first' using errcode='22023';
  end if;
  insert into public.staff_shifts(lodge_id, user_id, opening_cash, request_id)
  values (v_lodge_id, auth.uid(), p_opening_cash, p_request)
  returning id into v_shift_id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_lodge_id, auth.uid(), 'STAFF_SHIFT_OPENED', v_shift_id);
  return v_shift_id;
end
$function$;
