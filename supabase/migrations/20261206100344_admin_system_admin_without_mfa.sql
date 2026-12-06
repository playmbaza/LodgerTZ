create or replace function private.is_active_system_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and p.role = 'SYSTEM_ADMIN'
      and p.account_status = 'ACTIVE'
  )
$$;