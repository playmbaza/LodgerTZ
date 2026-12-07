alter table public.government_institutions
  add column jurisdiction_id uuid references public.geographic_jurisdictions(id);
create index government_institutions_jurisdiction_idx on public.government_institutions(jurisdiction_id);

create function public.admin_create_government_institution_scoped(
  p_name text, p_type text, p_reason text, p_jurisdiction uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_level text;
begin
  if not private.is_active_system_admin() then
    raise exception 'Active system administrator required' using errcode = '42501';
  end if;
  v_level := case p_type when 'REGIONAL' then 'REGION' when 'DISTRICT' then 'DISTRICT'
    when 'COUNCIL' then 'COUNCIL' when 'WARD' then 'WARD' when 'OTHER' then 'REGION' end;
  if v_level is null or not exists (
    select 1 from public.geographic_jurisdictions j
    where j.id = p_jurisdiction and j.active and j.level = v_level
  ) then raise exception 'Valid institution jurisdiction required'; end if;
  if exists (
    with recursive ancestors as (
      select id, parent_id, active from public.geographic_jurisdictions where id = p_jurisdiction
      union
      select j.id, j.parent_id, j.active from public.geographic_jurisdictions j
      join ancestors a on a.parent_id = j.id
    ) select 1 from ancestors where not active
  ) then raise exception 'Institution jurisdiction has an inactive ancestor'; end if;
  v_id := public.admin_create_government_institution(p_name, p_type, p_reason);
  update public.government_institutions set jurisdiction_id = p_jurisdiction where id = v_id;
  return v_id;
end $$;
revoke all on function public.admin_create_government_institution_scoped(text,text,text,uuid) from public, anon;
grant execute on function public.admin_create_government_institution_scoped(text,text,text,uuid) to authenticated;
-- Registration does not activate institutions or grant officer access.
