-- Supabase Auth stores email as varchar(255); the directory RPC returns text.
-- An explicit cast is required even when the CASE returns NULL.
create or replace function public.owner_staff_directory_v5(p_lodge uuid)
returns table(id uuid,user_id uuid,full_name text,login_id text,job_title text,active boolean,phone text,id_type text,id_reference text,employee_number text,login_email text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.allowed(p_lodge,array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Lodge owner access is required' using errcode='42501';
  end if;
  return query select d.id,d.user_id,d.full_name,d.login_id,d.job_title,d.active,d.phone,d.id_type,d.id_reference,d.employee_number,
    case when u.email like '%@lodgeledger.invalid' then null::text else u.email::text end
    from public.owner_staff_directory_v4(p_lodge) d join auth.users u on u.id=d.user_id;
end $$;
revoke all on function public.owner_staff_directory_v5(uuid) from public,anon,service_role;
grant execute on function public.owner_staff_directory_v5(uuid) to authenticated;
