-- Keep staff identification separate from profiles and guest identity data.
-- Full ID numbers are never returned by the staff directory.
create table private.receptionist_identity (
  lodge_id uuid not null,
  user_id uuid not null,
  id_type text not null check(id_type in ('NIDA','Passport','Voter ID','Driving License')),
  id_number text not null check(length(trim(id_number)) between 2 and 100),
  created_at timestamptz not null default now(),
  primary key(lodge_id,user_id),
  foreign key(lodge_id,user_id) references public.staff_members(lodge_id,user_id) on delete cascade
);
alter table private.receptionist_identity enable row level security;
revoke all on private.receptionist_identity from public, anon, authenticated;

-- The original service-only function establishes the owner membership, validates
-- the server-issued request fingerprint, and atomically assigns the account.
-- This wrapper validates and attaches contact/ID data in the SAME transaction.
create function public.finish_owner_receptionist_account_v2(
  p_actor uuid, p_lodge uuid, p_login text, p_fingerprint text,
  p_full_name text, p_job_title text, p_employee_number text,
  p_phone text, p_id_type text, p_id_number text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid;
begin
  if coalesce(p_phone,'') !~ '^\+[1-9][0-9]{6,14}$'
    or coalesce(p_id_type,'') not in ('NIDA','Passport','Voter ID','Driving License')
    or coalesce(length(trim(p_id_number)),0) not between 2 and 100 then
    raise exception 'Valid receptionist mobile and identification details are required' using errcode='22023';
  end if;
  v_user := public.finish_owner_receptionist_account(p_actor,p_lodge,p_login,p_fingerprint,p_full_name,p_job_title,p_employee_number);
  if v_user is null then return null; end if;

  if not exists(select 1 from public.staff_members s join public.profiles p on p.user_id=s.user_id
    where s.lodge_id=p_lodge and s.user_id=v_user and p.role='RECEPTIONIST' and p.lodge_id=p_lodge) then
    raise exception 'Receptionist is not attached to this lodge' using errcode='42501';
  end if;

  if exists(select 1 from private.receptionist_identity i where i.lodge_id=p_lodge and i.user_id=v_user
    and (i.id_type is distinct from p_id_type or i.id_number is distinct from trim(p_id_number))) then
    raise exception 'Receptionist request already has different identification details' using errcode='23505';
  end if;
  if exists(select 1 from public.profiles p where p.user_id=v_user and p.phone is not null and p.phone is distinct from p_phone) then
    raise exception 'Receptionist request already has different contact details' using errcode='23505';
  end if;

  update public.profiles set phone=p_phone where user_id=v_user and phone is distinct from p_phone;
  insert into private.receptionist_identity(lodge_id,user_id,id_type,id_number)
    values(p_lodge,v_user,p_id_type,trim(p_id_number))
    on conflict(lodge_id,user_id) do nothing;
  return v_user;
end $$;
revoke all on function public.finish_owner_receptionist_account_v2(uuid,uuid,text,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.finish_owner_receptionist_account_v2(uuid,uuid,text,text,text,text,text,text,text,text) to service_role;

-- Only authorized owners can see their staff contact information and masked
-- identity references; existing staff without an ID record are retained.
create function public.owner_staff_directory_v2(p_lodge uuid)
returns table(id uuid,user_id uuid,full_name text,email text,job_title text,active boolean,phone text,id_type text,id_reference text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select s.id,s.user_id,p.full_name,p.email,s.job_title,
    (s.active and m.status='ACTIVE' and p.account_status='ACTIVE'),
    p.phone,i.id_type,case when i.id_number is null then null
      when length(i.id_number)<=4 then '••••' else '•••• '||right(i.id_number,4) end
    from public.staff_members s
    join public.profiles p on p.user_id=s.user_id and p.role='RECEPTIONIST'
    join public.lodge_memberships m on m.lodge_id=s.lodge_id and m.user_id=s.user_id
    left join private.receptionist_identity i on i.lodge_id=s.lodge_id and i.user_id=s.user_id
    where s.lodge_id=p_lodge order by s.created_at desc;
end $$;
revoke all on function public.owner_staff_directory_v2(uuid) from public,anon;
grant execute on function public.owner_staff_directory_v2(uuid) to authenticated;
