create function public.finish_owner_receptionist_account(
  p_actor uuid, p_lodge uuid, p_login text, p_fingerprint text,
  p_full_name text, p_job_title text, p_employee_number text
) returns uuid language plpgsql security definer set search_path = '' as $$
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

  select * into v_user from auth.users where email = p_login for update;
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
$$;

revoke all on function public.finish_owner_receptionist_account(uuid,uuid,text,text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.finish_owner_receptionist_account(uuid,uuid,text,text,text,text,text)
  to service_role;
