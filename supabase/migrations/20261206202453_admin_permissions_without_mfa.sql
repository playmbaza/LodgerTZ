create or replace function private.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = auth.uid()
      and p.account_status = 'ACTIVE'
      and (
        exists (
          select 1
          from public.role_permissions rp
          where rp.role = p.role
            and rp.permission_key = p_permission
        )
        or exists (
          select 1
          from public.user_permissions up
          where up.user_id = p.user_id
            and up.permission_key = p_permission
        )
      )
  )
$$;

revoke all on function private.has_permission(text) from public, anon;
grant execute on function private.has_permission(text) to authenticated;