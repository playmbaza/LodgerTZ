-- Owner-managed staff details, password reset authorization, and permanent access removal.
-- Never delete referenced staff/profile/auth rows: they identify historical stays and payments.
create function private.lock_managed_receptionist(p_actor uuid, p_lodge uuid, p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.profiles p
    join public.lodge_memberships m on m.user_id=p.user_id
    join public.lodges l on l.id=m.lodge_id
    where p.user_id=p_actor and p.role='LODGE_OWNER' and p.account_status='ACTIVE'
      and m.lodge_id=p_lodge and m.membership_role='LODGE_OWNER' and m.status='ACTIVE'
      and l.status='ACTIVE' for share of p,m,l;
  if not found then raise exception 'Active lodge owner access is required' using errcode='42501'; end if;
  perform 1 from public.profiles p
    join public.lodge_memberships m on m.user_id=p.user_id and m.lodge_id=p.lodge_id
    join public.staff_members s on s.user_id=p.user_id and s.lodge_id=m.lodge_id
    where p.user_id=p_user and p.role='RECEPTIONIST' and p.lodge_id=p_lodge
      and p.account_status in ('ACTIVE','SUSPENDED')
      and m.membership_role='RECEPTIONIST' and m.status in ('ACTIVE','SUSPENDED')
    for update of p,m,s;
  if not found then raise exception 'Receptionist is not available at this lodge' using errcode='42501'; end if;
end $$;
revoke all on function private.lock_managed_receptionist(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.owner_staff_directory_v3(p_lodge uuid)
returns table(id uuid,user_id uuid,full_name text,email text,job_title text,active boolean,phone text,id_type text,id_reference text,employee_number text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select d.id,d.user_id,d.full_name,d.email,d.job_title,d.active,d.phone,d.id_type,d.id_reference,p.employee_number
    from public.owner_staff_directory_v2(p_lodge) d join public.profiles p on p.user_id=d.user_id
    join public.lodge_memberships m on m.user_id=d.user_id and m.lodge_id=p_lodge
    where p.lodge_id=p_lodge and p.account_status in ('ACTIVE','SUSPENDED')
      and m.status in ('ACTIVE','SUSPENDED');
end $$;
revoke all on function public.owner_staff_directory_v3(uuid) from public,anon,service_role;
grant execute on function public.owner_staff_directory_v3(uuid) to authenticated;

create function public.owner_update_staff_details(p_lodge uuid,p_user uuid,p_full_name text,p_phone text,
  p_job_title text,p_employee_number text,p_id_type text,p_id_number text)
returns void language plpgsql security definer set search_path='' as $$
declare v_old_id_type text;
begin
  perform private.lock_managed_receptionist(auth.uid(),p_lodge,p_user);
  if coalesce(length(trim(p_full_name)),0) not between 2 and 120
    or coalesce(p_phone,'') !~ '^\+[1-9][0-9]{6,14}$'
    or coalesce(length(trim(p_job_title)),0) not between 1 and 120
    or length(trim(coalesce(p_employee_number,'')))>80 then
    raise exception 'Enter valid receptionist details' using errcode='22023';
  end if;
  select i.id_type into v_old_id_type from private.receptionist_identity i where i.lodge_id=p_lodge and i.user_id=p_user;
  if nullif(trim(p_id_number),'') is not null then
    if coalesce(p_id_type,'') not in ('NIDA','Passport','Voter ID','Driving License')
      or length(trim(p_id_number)) not between 2 and 100 then
      raise exception 'Enter valid identification details' using errcode='22023';
    end if;
    insert into private.receptionist_identity(lodge_id,user_id,id_type,id_number)
      values(p_lodge,p_user,p_id_type,trim(p_id_number))
      on conflict(lodge_id,user_id) do update set id_type=excluded.id_type,id_number=excluded.id_number;
  elsif v_old_id_type is not null and p_id_type is distinct from v_old_id_type then
    raise exception 'Enter a new ID number to change ID type' using errcode='22023';
  end if;
  update public.profiles set full_name=trim(p_full_name),phone=p_phone,employee_number=nullif(trim(p_employee_number),''),
    updated_at=now() where user_id=p_user;
  update public.staff_members set job_title=trim(p_job_title),updated_at=now()
    where user_id=p_user and lodge_id=p_lodge;
  insert into public.administrative_audit_logs(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'OWNER_STAFF_DETAILS_UPDATED','profile',p_user::text,'Owner updated receptionist details',jsonb_build_object('lodge_id',p_lodge));
end $$;
revoke all on function public.owner_update_staff_details(uuid,uuid,text,text,text,text,text,text) from public,anon,service_role;
grant execute on function public.owner_update_staff_details(uuid,uuid,text,text,text,text,text,text) to authenticated;

create function public.owner_delete_staff(p_lodge uuid,p_user uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.lock_managed_receptionist(auth.uid(),p_lodge,p_user);
  update public.profiles set account_status='DISABLED',updated_at=now() where user_id=p_user;
  update public.lodge_memberships set status='REVOKED',updated_at=now() where user_id=p_user and lodge_id=p_lodge;
  update public.staff_members set active=false,updated_at=now() where user_id=p_user and lodge_id=p_lodge;
  insert into public.administrative_audit_logs(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'OWNER_STAFF_REMOVED','profile',p_user::text,'Owner permanently removed receptionist access',jsonb_build_object('lodge_id',p_lodge));
end $$;
revoke all on function public.owner_delete_staff(uuid,uuid) from public,anon,service_role;
grant execute on function public.owner_delete_staff(uuid,uuid) to authenticated;

-- Only the verified server-side Auth handler can pass an explicit actor.
-- Record authorization, not a successful password change until Auth confirms the update.
create function public.authorize_owner_staff_password_reset(p_actor uuid,p_lodge uuid,p_user uuid)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  perform private.lock_managed_receptionist(p_actor,p_lodge,p_user);
  insert into public.administrative_audit_logs(actor_id,action,target_type,target_id,reason,details)
    values(p_actor,'OWNER_STAFF_PASSWORD_RESET_AUTHORIZED','profile',p_user::text,'Owner requested password reset',jsonb_build_object('lodge_id',p_lodge));
  return p_user;
end $$;
revoke all on function public.authorize_owner_staff_password_reset(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.authorize_owner_staff_password_reset(uuid,uuid,uuid) to service_role;

-- Prevent legacy suspend/restore callers from reactivating a removed membership.
create or replace function public.owner_set_staff_access(p_lodge uuid,p_user uuid,p_active boolean,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[])
    or not private.has_permission('lodge.staff.manage') then
    raise exception 'Authorized lodge-owner permission is required' using errcode='42501';
  end if;
  if p_active is null or nullif(trim(p_reason),'') is null then
    raise exception 'Staff access status and audit reason are required';
  end if;
  -- Match the legacy membership-only workflow, but lock the same profile as removal.
  perform 1 from public.profiles where user_id=p_user and role='RECEPTIONIST'
    and lodge_id=p_lodge and account_status in ('ACTIVE','SUSPENDED') for update;
  if not found then raise exception 'Receptionist is not available at this lodge' using errcode='42501'; end if;
  update public.lodge_memberships set status=case when p_active then 'ACTIVE' else 'SUSPENDED' end,updated_at=now()
    where lodge_id=p_lodge and user_id=p_user and membership_role='RECEPTIONIST' and status in ('ACTIVE','SUSPENDED');
  if not found then raise exception 'Receptionist membership not found' using errcode='42501'; end if;
  update public.staff_members set active=p_active,updated_at=now() where lodge_id=p_lodge and user_id=p_user;
  insert into public.administrative_audit_logs(actor_id,action,target_type,target_id,reason,details)
    values(auth.uid(),'OWNER_STAFF_ACCESS_CHANGED','profile',p_user::text,trim(p_reason),jsonb_build_object('lodge_id',p_lodge,'active',p_active));
end $$;
