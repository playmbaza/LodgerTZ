-- Two-role lodge management. Preserve historical data, but disable the legacy
-- platform, council and tax roles and their public entry points.
drop trigger if exists profiles_protect_last_admin on public.profiles;
update public.profiles set account_status = 'DISABLED', updated_at = now()
where role not in ('LODGE_OWNER','RECEPTIONIST') and account_status <> 'DISABLED';
alter table public.profiles add constraint supported_active_portal_roles
  check (role in ('LODGE_OWNER','RECEPTIONIST') or account_status = 'DISABLED');

-- No administrative approval, tax number, or licence document is required by
-- this internal lodge operations application. Existing records are untouched.
alter table public.lodges alter column tin drop not null;
alter table public.lodges alter column license_no drop not null;

create or replace function private.allowed(p_lodge uuid, p_roles public.portal_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    join public.lodge_memberships m on m.user_id=p.user_id and m.lodge_id=p_lodge
    join public.lodges l on l.id=m.lodge_id
    where p.user_id=auth.uid() and p.role in ('LODGE_OWNER','RECEPTIONIST')
      and p.role=any(p_roles) and p.account_status='ACTIVE'
      and m.membership_role=p.role::text and m.status='ACTIVE' and l.status='ACTIVE'
  )
$$;

create or replace function private.is_active_system_admin()
returns boolean language sql stable security definer set search_path = '' as $$ select false $$;
create or replace function private.has_permission(p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_permission='lodge.staff.manage' and exists (
    select 1 from public.profiles p where p.user_id=auth.uid()
      and p.role='LODGE_OWNER' and p.account_status='ACTIVE'
  )
$$;

-- Restrictive policies are ANDed with all existing permissive policies. This
-- closes legacy policies that might otherwise allow a retired account to read
-- its own old role, assignments or other data.
create function private.is_lodge_portal_account()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.user_id=auth.uid() and (
      (p.role='LODGE_OWNER' and p.account_status in ('ACTIVE','PENDING_APPROVAL','PENDING_VERIFICATION'))
      or (p.role='RECEPTIONIST' and p.account_status='ACTIVE' and private.allowed(p.lodge_id, array['RECEPTIONIST']::public.portal_role[]))
    )
  )
$$;
revoke all on function private.is_lodge_portal_account() from public, anon;
grant execute on function private.is_lodge_portal_account() to authenticated;

do $$
declare t record;
begin
  for t in select c.relname from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind='r' and c.relrowsecurity
  loop
    execute format('create policy lodge_portal_role_only on public.%I as restrictive for all to authenticated using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account())', t.relname);
  end loop;
  -- Archive government, tax, platform management and approval records.
  for t in select unnest(array[
    'government_institutions','government_officer_assignments','tra_offices','tra_officer_assignments',
    'statutory_rates','tax_configurations','municipal_levy_assessments','municipal_levy_collections',
    'returns','inspections','compliance_records','audit_notices','permissions','role_permissions','user_permissions',
    'owner_registration_applications','business_verification_documents','approval_history',
    'system_admin_grant_requests','account_suspension_history','application_settings','feature_flags',
    'platform_announcements','notification_templates','system_health_events','administrative_audit_logs','user_invitations'
  ]) as relname
  loop
    if to_regclass(format('public.%I', t.relname)) is not null then
      execute format('create policy retired_module_no_portal_access on public.%I as restrictive for all to authenticated using (false) with check (false)', t.relname);
    end if;
  end loop;
end $$;
create policy lodge_portal_storage_role_only on storage.objects as restrictive for all to authenticated
  using (private.is_lodge_portal_account()) with check (private.is_lodge_portal_account());

-- Revoke every old platform/government/tax RPC, including old bootstrap and
-- application review. Keep operational functions, their original return types,
-- and the service-owned reporting/receipt jobs intact.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (
      p.proname like 'admin\_%' escape '\' or p.proname in (
        'assert_admin_mfa','bootstrap_system_admin','register_lodge','submit_owner_application',
        'review_owner_application','register_business_document','update_application_setting','update_feature_flag',
        'create_platform_announcement','get_council_dashboard','get_tra_dashboard','get_registered_lodges',
        'get_taxpayer_summary','generate_council_report','generate_taxpayer_report','get_compliance_summary',
        'calculate_municipal_levy','record_levy_collection','create_inspection','update_inspection',
        'create_audit_notice','reconcile_declared_turnover','submit_return','review_return'
      )
    )
  loop execute format('revoke all on function %s from public, anon, authenticated, service_role', f.signature);
  end loop;
end $$;
update cron.job set active=false where jobname='lodgeledger-compliance-reminders';

-- The only way a new public signup receives a role is through this RPC, and
-- only after Supabase verifies their email. Never trust role or lodge IDs from
-- user-controlled auth metadata. A retired/suspended existing profile cannot
-- be replaced, and incomplete synthetic reception accounts cannot self-upgrade.
create function public.initialize_owner_profile()
returns uuid language plpgsql security definer set search_path = '' as $$
declare u auth.users%rowtype;
begin
  select * into u from auth.users where id=auth.uid() for update;
  if not found or u.email_confirmed_at is null or u.email is null
     or lower(u.email) like '%@lodgeledger.invalid'
     or (u.raw_user_meta_data ->> 'lodgeledger_owner_signup') is distinct from 'true' then
    raise exception 'A confirmed owner registration is required' using errcode='42501';
  end if;
  if exists (select 1 from public.profiles where user_id=u.id) then
    if exists (select 1 from public.profiles where user_id=u.id and role='LODGE_OWNER' and account_status in ('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE')) then return u.id; end if;
    raise exception 'This account does not have owner access' using errcode='42501';
  end if;
  insert into public.profiles(user_id, role, email, email_verified, account_status)
    values(u.id, 'LODGE_OWNER', lower(u.email), true, 'PENDING_APPROVAL');
  return u.id;
end $$;
revoke all on function public.initialize_owner_profile() from public, anon;
grant execute on function public.initialize_owner_profile() to authenticated;

-- A new owner can create their own first lodge only; not claim an existing
-- business or change another owner's account. The profile lock makes retries
-- safe and prevents concurrent setup from creating duplicates.
create function public.owner_setup_lodge(p_name text, p_owner_name text, p_phone text, p_ward uuid, p_street text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.profiles%rowtype; location record; lodge uuid;
begin
  select * into p from public.profiles where user_id=auth.uid() for update;
  if not found or p.role<>'LODGE_OWNER' or p.account_status not in ('PENDING_VERIFICATION','PENDING_APPROVAL','ACTIVE')
    or not exists(select 1 from auth.users u where u.id=p.user_id and u.email_confirmed_at is not null)
    then raise exception 'Confirmed owner access is required' using errcode='42501'; end if;
  if p.lodge_id is not null then
    if private.allowed(p.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then return p.lodge_id; end if;
    raise exception 'Existing lodge access is not active' using errcode='42501';
  end if;
  if coalesce(length(trim(p_name)),0) not between 2 and 200
     or coalesce(length(trim(p_owner_name)),0) not between 2 and 120
     or coalesce(length(trim(p_phone)),0) not between 5 and 32
     or length(trim(p_street))>200 then
    raise exception 'Valid lodge name, owner name and contact phone are required' using errcode='22023';
  end if;
  select * into location from private.lodge_registration_location(p_ward);
  if not found then raise exception 'Choose a valid lodge location' using errcode='22023'; end if;
  insert into public.lodges(name,owner_name,phone,region,district,council,ward,street,jurisdiction_id,status)
  values(trim(p_name),trim(p_owner_name),trim(p_phone),location.region,location.district,location.council,location.ward,
    nullif(trim(p_street),''),p_ward,'ACTIVE') returning id into lodge;
  update public.profiles set lodge_id=lodge, account_status='ACTIVE', email_verified=true,
    full_name=trim(p_owner_name), phone=trim(p_phone), updated_at=now() where user_id=p.user_id;
  insert into public.lodge_ownership(lodge_id,owner_user_id,status) values(lodge,p.user_id,'ACTIVE');
  insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values(lodge,p.user_id,'LODGE_OWNER',p.user_id);
  insert into public.audit_logs(lodge_id,actor,action,entity_id) values(lodge,p.user_id,'OWNER_LODGE_CREATED',lodge);
  return lodge;
end $$;
revoke all on function public.owner_setup_lodge(text,text,text,uuid,text) from public, anon;
grant execute on function public.owner_setup_lodge(text,text,text,uuid,text) to authenticated;

-- Owners may see the names and login IDs of their own reception staff, not
-- unrelated user profiles or private guest identities.
create function public.owner_staff_directory(p_lodge uuid)
returns table(id uuid,user_id uuid,full_name text,email text,job_title text,active boolean)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select s.id,s.user_id,p.full_name,p.email,s.job_title,
    (s.active and m.status='ACTIVE' and p.account_status='ACTIVE')
    from public.staff_members s
    join public.profiles p on p.user_id=s.user_id and p.role='RECEPTIONIST'
    join public.lodge_memberships m on m.lodge_id=s.lodge_id and m.user_id=s.user_id
    where s.lodge_id=p_lodge order by s.created_at desc;
end $$;
revoke all on function public.owner_staff_directory(uuid) from public, anon;
grant execute on function public.owner_staff_directory(uuid) to authenticated;

grant select (owner_name,phone,street) on public.lodges to authenticated;

-- Paginated owner ledger with complete per-stay payment aggregates (rather
-- than totals from the client's potentially truncated payments query).
create function public.owner_stay_ledger(p_lodge uuid, p_limit integer default 100)
returns table(stay_id uuid, room text, check_in timestamptz, check_out timestamptz, booked numeric, paid numeric)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select s.id,r.number,s.check_in,s.check_out,
    s.rate::numeric*s.nights + coalesce(s.additional_guest_charge_total,0),
    coalesce((select sum(p.amount) from public.payments p where p.stay_id=s.id),0)
    from public.stays s join public.rooms r on r.id=s.room_id and r.lodge_id=s.lodge_id
    where s.lodge_id=p_lodge order by s.check_in desc,s.id limit greatest(1,least(coalesce(p_limit,100),100));
end $$;
revoke all on function public.owner_stay_ledger(uuid,integer) from public, anon;
grant execute on function public.owner_stay_ledger(uuid,integer) to authenticated;

create or replace function public.dashboard(p_from timestamptz,p_to timestamptz)
returns table(lodge_id uuid,lodge_name text,rooms bigint,occupied bigint,booked_turnover numeric,cash_collected numeric,booked_nights bigint)
language sql stable security definer set search_path='' as $$
  select l.id,l.name,
    (select count(*) from public.rooms r where r.lodge_id=l.id),
    (select count(*) from public.stays s where s.lodge_id=l.id and s.check_out is null),
    coalesce((select sum(s.rate::numeric*s.nights + coalesce(s.additional_guest_charge_total,0)) from public.stays s where s.lodge_id=l.id and s.check_in>=p_from and s.check_in<p_to),0),
    coalesce((select sum(p.amount) from public.payments p where p.lodge_id=l.id and p.received_at>=p_from and p.received_at<p_to),0),
    (select coalesce(sum(s.nights),0) from public.stays s where s.lodge_id=l.id and s.check_in>=p_from and s.check_in<p_to)
  from public.lodges l where private.allowed(l.id,array['LODGE_OWNER']::public.portal_role[]) and p_from<p_to
$$;
