-- Public entry points for the guest-first homepage, without widening table access.
-- The lodge directory lists only active, explicitly guest-enabled businesses.
create or replace function public.guest_find_lodges(p_search text)
returns table(id uuid, name text, region text, district text)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.name, l.region, l.district
  from public.lodges l
  where l.status = 'ACTIVE' and l.guest_self_service_enabled
    and char_length(btrim(p_search)) between 2 and 100
    and (strpos(lower(l.name), lower(btrim(p_search))) > 0
      or strpos(lower(l.district), lower(btrim(p_search))) > 0
      or strpos(lower(l.region), lower(btrim(p_search))) > 0)
  order by (lower(l.name) = lower(btrim(p_search))) desc, l.name, l.region, l.id
  limit 20
$$;
revoke all on function public.guest_find_lodges(text) from public, anon, authenticated, service_role;
grant execute on function public.guest_find_lodges(text) to anon, authenticated;

-- A random, high-entropy guest ID is the existing bearer credential.
-- Resolve only the lodge ID; reuse the existing expiry/validity checks.
create or replace function public.guest_find_stay_lodge(p_code uuid)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare v_lodge uuid;
begin
  if p_code is null or substring(p_code::text,15,1)<>'4'
     or substring(p_code::text,20,1) not in ('8','9','a','b') then
    raise exception 'Guest ID not found or expired. Contact reception.' using errcode='22023';
  end if;
  select r.lodge_id into v_lodge
  from private.guest_self_requests r
  where r.code_hash=private.guest_code_hash(p_code);
  if not found then
    raise exception 'Guest ID not found or expired. Contact reception.' using errcode='22023';
  end if;
  begin
    perform private.guest_request_for_code(v_lodge,p_code);
  exception when sqlstate '22023' then
    raise exception 'Guest ID not found or expired. Contact reception.' using errcode='22023';
  end;
  return v_lodge;
end
$$;
revoke all on function public.guest_find_stay_lodge(uuid) from public, anon, authenticated, service_role;
grant execute on function public.guest_find_stay_lodge(uuid) to anon, authenticated;
