create function public.admin_create_owner_lodge_application(
  p_invitation uuid, p_phone text, p_lodge_name text, p_region uuid, p_district uuid,
  p_council uuid, p_ward uuid, p_street text, p_tin text, p_license_no text, p_reason text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation public.user_invitations%rowtype;
  v_owner public.profiles%rowtype;
  v_location record;
  v_application public.owner_registration_applications%rowtype;
  v_application_id uuid;
begin
  perform private.require_lodge_registration_admin();
  if p_invitation is null
     or coalesce(length(trim(p_phone)), 0) not between 5 and 32
     or coalesce(length(trim(p_lodge_name)), 0) not between 2 and 200
     or coalesce(p_tin, '') !~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}$'
     or coalesce(length(trim(p_license_no)), 0) not between 2 and 100
     or coalesce(length(trim(p_street)), 0) > 200
     or coalesce(length(trim(p_reason)), 0) not between 3 and 500 then
    raise exception 'Valid owner, lodge details, TIN, licence number and audit reason are required'
      using errcode = '22023';
  end if;

  select * into v_invitation
  from public.user_invitations
  where id = p_invitation
    and created_by = auth.uid()
    and intended_role = 'LODGE_OWNER'
    and status in ('PENDING', 'ACCEPTED')
    and expires_at > now()
  for share;
  if not found or v_invitation.auth_user_id is null then
    raise exception 'A valid owner invitation created by this administrator is required'
      using errcode = '22023';
  end if;

  select * into v_owner from public.profiles
  where user_id = v_invitation.auth_user_id
    and role = 'LODGE_OWNER'
    and account_status in ('PENDING_VERIFICATION', 'PENDING_APPROVAL')
    and lower(email) = lower(v_invitation.email)
    and coalesce(length(trim(full_name)), 0) between 2 and 200
  for share;
  if not found then
    raise exception 'The invited owner must complete email verification and onboarding before activation'
      using errcode = '22023';
  end if;

  select * into v_location from private.lodge_registration_location(p_ward);
  if not found or v_location.region_id is distinct from p_region
     or v_location.district_id is distinct from p_district
     or v_location.council_id is distinct from p_council then
    raise exception 'Select a complete, active Region, District, Council and Ward hierarchy'
      using errcode = '22023';
  end if;

  select * into v_application from public.owner_registration_applications
  where applicant_id = v_owner.user_id
  for update;
  if found then
    if v_application.request_id = v_invitation.idempotency_key
       and v_application.owner_name = trim(v_owner.full_name)
       and v_application.email = lower(v_invitation.email)
       and v_application.phone = trim(p_phone)
       and v_application.lodge_name = trim(p_lodge_name)
       and v_application.region = v_location.region
       and v_application.district = v_location.district
       and v_application.council = v_location.council
       and v_application.ward = v_location.ward
       and v_application.street is not distinct from nullif(trim(p_street), '')
       and v_application.tin = trim(p_tin)
       and v_application.license_no = trim(p_license_no) then
      return v_application.id;
    end if;
    raise exception 'An owner application already exists for this account; the owner must continue that application'
      using errcode = '22023';
  end if;

  insert into public.owner_registration_applications(
    applicant_id, owner_name, email, phone, lodge_name, region, district, council,
    ward, street, tin, license_no, status, request_id
  ) values (
    v_owner.user_id, trim(v_owner.full_name), lower(v_invitation.email), trim(p_phone),
    trim(p_lodge_name), v_location.region, v_location.district, v_location.council,
    v_location.ward, nullif(trim(p_street), ''), trim(p_tin), trim(p_license_no),
    'PENDING_VERIFICATION', v_invitation.idempotency_key
  ) returning id into v_application_id;

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'OWNER_LODGE_APPLICATION_PREPARED', 'owner_application', v_application_id::text,
    trim(p_reason), jsonb_build_object(
      'owner_user_id', v_owner.user_id,
      'invitation_id', v_invitation.id,
      'lodge_name', trim(p_lodge_name),
      'status', 'PENDING_VERIFICATION'
    )
  );
  return v_application_id;
end
$$;

revoke all on function public.admin_create_owner_lodge_application(uuid,text,text,uuid,uuid,uuid,uuid,text,text,text,text)
  from public, anon;
grant execute on function public.admin_create_owner_lodge_application(uuid,text,text,uuid,uuid,uuid,uuid,text,text,text,text)
  to authenticated;