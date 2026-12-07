create function private.lodge_registration_location(p_ward uuid)
returns table (region text, district text, council text, ward text,
  region_id uuid, district_id uuid, council_id uuid)
language sql set search_path = '' as $$
  select r.name, d.name, c.name, w.name, r.id, d.id, c.id
  from public.geographic_jurisdictions w
  join public.geographic_jurisdictions c on c.id = w.parent_id and c.level = 'COUNCIL' and c.active
  join public.geographic_jurisdictions d on d.id = c.parent_id and d.level = 'DISTRICT' and d.active
  join public.geographic_jurisdictions r on r.id = d.parent_id and r.level = 'REGION' and r.active
  where w.id = p_ward and w.level = 'WARD' and w.active and r.parent_id is null
  for share of r, d, c, w
$$;
revoke all on function private.lodge_registration_location(uuid) from public, anon, authenticated;

create function private.require_lodge_registration_admin()
returns void language plpgsql set search_path = '' as $$
begin
  if not private.is_active_system_admin() or (auth.jwt() ->> 'aal') is distinct from 'aal2' then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
end
$$;
revoke all on function private.require_lodge_registration_admin() from public, anon, authenticated;

create function public.admin_register_lodge(
  p_name text, p_owner uuid, p_region uuid, p_district uuid, p_council uuid, p_ward uuid,
  p_street text, p_tin text, p_license_no text, p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_lodge uuid;
  v_location record;
  v_owner public.profiles%rowtype;
begin
  perform private.require_lodge_registration_admin();
  if coalesce(length(trim(p_name)), 0) not between 2 and 200
     or coalesce(p_tin, '') !~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}$'
     or coalesce(length(trim(p_license_no)), 0) not between 1 and 100
     or length(trim(p_street)) > 200
     or coalesce(length(trim(p_reason)), 0) not between 3 and 500 then
    raise exception 'Valid lodge details, TIN, licence number and audit reason are required' using errcode = '22023';
  end if;

  select * into v_owner from public.profiles
  where user_id = p_owner and role = 'LODGE_OWNER' and account_status = 'ACTIVE' and email_verified
  for share;
  if not found then
    raise exception 'Select an active, email-verified lodge owner' using errcode = '22023';
  end if;

  select * into v_location from private.lodge_registration_location(p_ward);
  if not found or v_location.region_id is distinct from p_region
     or v_location.district_id is distinct from p_district
     or v_location.council_id is distinct from p_council then
    raise exception 'Select a complete, active Region, District, Council and Ward hierarchy' using errcode = '22023';
  end if;

  insert into public.lodges (
    name, owner_name, phone, region, district, council, ward, street, tin, license_no, status, jurisdiction_id
  ) values (
    trim(p_name), coalesce(nullif(trim(v_owner.full_name), ''), v_owner.email, 'Lodge owner'),
    v_owner.phone, v_location.region, v_location.district, v_location.council, v_location.ward,
    nullif(trim(p_street), ''), p_tin, trim(p_license_no), 'PENDING_APPROVAL', p_ward
  ) returning id into v_lodge;

  insert into public.lodge_ownership (lodge_id, owner_user_id, status)
  values (v_lodge, p_owner, 'PENDING');

  insert into public.administrative_audit_logs (actor_id, action, target_type, target_id, reason, details)
  values (auth.uid(), 'LODGE_REGISTERED', 'lodge', v_lodge::text, trim(p_reason),
    jsonb_build_object('owner_user_id', p_owner, 'jurisdiction_id', p_ward, 'status', 'PENDING_APPROVAL'));
  return v_lodge;
end
$$;

create function public.admin_approve_lodge(p_lodge uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_lodge public.lodges%rowtype;
  v_owner uuid;
  v_location record;
begin
  perform private.require_lodge_registration_admin();
  if coalesce(length(trim(p_reason)), 0) not between 3 and 500 then
    raise exception 'An audit reason is required' using errcode = '22023';
  end if;
  select * into v_lodge from public.lodges where id = p_lodge for update;
  if not found or v_lodge.status <> 'PENDING_APPROVAL' then
    raise exception 'Lodge is not pending approval' using errcode = '22023';
  end if;

  select owner_user_id into v_owner from public.lodge_ownership
  where lodge_id = p_lodge and status = 'PENDING'
  for update;
  if not found then
    raise exception 'Lodge has no pending owner assignment' using errcode = '22023';
  end if;
  perform 1 from public.profiles
  where user_id = v_owner and role = 'LODGE_OWNER' and account_status = 'ACTIVE' and email_verified
  for update;
  if not found then
    raise exception 'The selected owner must still be active and email-verified' using errcode = '22023';
  end if;

  select * into v_location from private.lodge_registration_location(v_lodge.jurisdiction_id);
  if not found then
    raise exception 'The lodge location must still be an active hierarchy' using errcode = '22023';
  end if;

  update public.lodge_ownership
  set status = 'ACTIVE', verified_by = auth.uid(), verified_at = now()
  where lodge_id = p_lodge and owner_user_id = v_owner;
  insert into public.lodge_memberships (lodge_id, user_id, membership_role, assigned_by)
  values (p_lodge, v_owner, 'LODGE_OWNER', auth.uid());
  update public.profiles set lodge_id = p_lodge, updated_at = now()
  where user_id = v_owner and lodge_id is null;
  update public.lodges set status = 'ACTIVE', region = v_location.region, district = v_location.district,
    council = v_location.council, ward = v_location.ward
  where id = p_lodge;

  insert into public.administrative_audit_logs (actor_id, action, target_type, target_id, reason, details)
  values (auth.uid(), 'LODGE_APPROVED', 'lodge', p_lodge::text, trim(p_reason),
    jsonb_build_object('owner_user_id', v_owner, 'jurisdiction_id', v_lodge.jurisdiction_id,
      'old_status', 'PENDING_APPROVAL', 'new_status', 'ACTIVE'));
  return p_lodge;
end
$$;

revoke all on function public.admin_register_lodge(text,uuid,uuid,uuid,uuid,uuid,text,text,text,text) from public, anon;
revoke all on function public.admin_approve_lodge(uuid,text) from public, anon;
grant execute on function public.admin_register_lodge(text,uuid,uuid,uuid,uuid,uuid,text,text,text,text) to authenticated;
grant execute on function public.admin_approve_lodge(uuid,text) to authenticated;
