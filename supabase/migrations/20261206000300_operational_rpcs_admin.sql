-- LodgeLedger TZ backend completion: lodge administration, council, TRA and
-- administrative permission RPCs.

-- ============================================================
-- Lodge administration
-- ============================================================

-- Contract-compatible alias for the owner self-registration application flow.
create function public.register_lodge(
  p_owner_name text,
  p_phone text,
  p_lodge_name text,
  p_region text,
  p_district text,
  p_council text,
  p_ward text,
  p_street text,
  p_tin text,
  p_license_no text,
  p_request uuid
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return public.submit_owner_application(
    p_owner_name, p_phone, p_lodge_name, p_region, p_district,
    p_council, p_ward, p_street, p_tin, p_license_no, p_request
  );
end
$$;

create function public.update_lodge(p_lodge uuid, p_name text, p_phone text, p_street text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lodge public.lodges;
begin
  select * into v_lodge from public.lodges where id = p_lodge for update;
  if not found or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_name), '') is null or length(trim(p_name)) > 200
     or (p_phone is not null and length(trim(p_phone)) > 32)
     or (p_street is not null and length(trim(p_street)) > 200) then
    raise exception 'Invalid lodge details';
  end if;

  update public.lodges
  set name = trim(p_name),
      phone = nullif(trim(p_phone), ''),
      street = nullif(trim(p_street), '')
  where id = p_lodge;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'LODGE_UPDATED', p_lodge);
end
$$;

create function public.create_room(
  p_lodge uuid,
  p_number text,
  p_room_type text,
  p_rate bigint,
  p_request uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room_id uuid;
  v_categories_exist boolean;
begin
  if not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_number), '') is null or length(trim(p_number)) > 20
     or nullif(trim(p_room_type), '') is null or length(trim(p_room_type)) > 80
     or p_rate is null or p_rate <= 0 or p_request is null then
    raise exception 'Invalid room details';
  end if;

  select exists (
    select 1 from public.room_categories
    where lodge_id = p_lodge and active
  ) into v_categories_exist;
  if v_categories_exist and not exists (
    select 1 from public.room_categories
    where lodge_id = p_lodge and active and name = trim(p_room_type)
  ) then
    raise exception 'Room type must match an active room category for this lodge';
  end if;

  select id into v_room_id from public.rooms
  where lodge_id = p_lodge and number = trim(p_number);
  if found then
    select id into v_room_id from public.rooms
    where lodge_id = p_lodge and number = trim(p_number)
      and room_type = trim(p_room_type) and rate = p_rate;
    if found then
      return v_room_id;
    end if;
    raise exception 'Room number already exists with different details';
  end if;

  insert into public.rooms(lodge_id, number, room_type, rate)
  values (p_lodge, trim(p_number), trim(p_room_type), p_rate)
  returning id into v_room_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'ROOM_CREATED', v_room_id);
  return v_room_id;
end
$$;

create function public.update_room(
  p_room uuid,
  p_number text,
  p_room_type text,
  p_rate bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.rooms;
  v_categories_exist boolean;
begin
  select * into v_room from public.rooms where id = p_room for update;
  if not found or not private.allowed(v_room.lodge_id, array['LODGE_OWNER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_number), '') is null or length(trim(p_number)) > 20
     or nullif(trim(p_room_type), '') is null or length(trim(p_room_type)) > 80
     or p_rate is null or p_rate <= 0 then
    raise exception 'Invalid room details';
  end if;

  if exists (
    select 1 from public.rooms r
    where r.lodge_id = v_room.lodge_id and r.number = trim(p_number) and r.id <> v_room.id
  ) then
    raise exception 'Room number already exists';
  end if;

  select exists (
    select 1 from public.room_categories
    where lodge_id = v_room.lodge_id and active
  ) into v_categories_exist;
  if v_categories_exist and not exists (
    select 1 from public.room_categories
    where lodge_id = v_room.lodge_id and active and name = trim(p_room_type)
  ) then
    raise exception 'Room type must match an active room category for this lodge';
  end if;

  update public.rooms
  set number = trim(p_number), room_type = trim(p_room_type), rate = p_rate
  where id = v_room.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_room.lodge_id, auth.uid(), 'ROOM_UPDATED', v_room.id);
end
$$;

create function public.assign_staff(p_lodge uuid, p_user uuid, p_job_title text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_receptionist boolean;
begin
  if auth.uid() is null
     or not private.allowed(p_lodge, array['LODGE_OWNER']::public.portal_role[])
     or not private.has_permission('lodge.staff.manage') then
    raise exception 'Authorized lodge-owner permission is required' using errcode = '42501';
  end if;
  if nullif(trim(p_job_title), '') is null or length(trim(p_job_title)) > 120
     or nullif(trim(p_reason), '') is null then
    raise exception 'A job title and audit reason are required';
  end if;
  select p.role = 'RECEPTIONIST' and p.account_status = 'ACTIVE' into v_is_receptionist
  from public.profiles p where p.user_id = p_user;
  if not coalesce(v_is_receptionist, false) then
    raise exception 'Only active receptionist accounts can be assigned to a lodge';
  end if;

  insert into public.lodge_memberships(lodge_id, user_id, membership_role, status, assigned_by)
  values (p_lodge, p_user, 'RECEPTIONIST', 'ACTIVE', auth.uid())
  on conflict (lodge_id, user_id) do update
  set status = 'ACTIVE', assigned_by = auth.uid(), updated_at = now();

  insert into public.staff_members(lodge_id, user_id, job_title, active)
  values (p_lodge, p_user, trim(p_job_title), true)
  on conflict (lodge_id, user_id) do update
  set job_title = trim(p_job_title), active = true, updated_at = now();

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'OWNER_STAFF_ASSIGNED', 'profile', p_user::text, trim(p_reason),
    jsonb_build_object('lodge_id', p_lodge, 'job_title', trim(p_job_title))
  );
end
$$;

create function public.suspend_staff(p_lodge uuid, p_user uuid, p_reason text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.owner_set_staff_access(p_lodge, p_user, false, p_reason);
  update public.staff_members set active = false, updated_at = now()
  where lodge_id = p_lodge and user_id = p_user;
end
$$;

create function public.get_lodge_dashboard(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'LODGE_OWNER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'occupied', d.occupied,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'booked_nights', d.booked_nights,
    'outstanding_balance', (
      select coalesce(sum(x.due - x.paid), 0) from (
        select s.rate * s.nights as due,
          (select coalesce(sum(p.amount), 0) from public.payments p where p.stay_id = s.id) as paid
        from public.stays s
        where s.lodge_id = d.lodge_id and s.check_out is null
      ) x
    ),
    'pending_adjustments', (
      select count(*) from public.payment_adjustments a
      where a.lodge_id = d.lodge_id and a.status = 'REQUESTED'
    ),
    'requested_refunds', (
      select count(*) from public.refunds r
      where r.lodge_id = d.lodge_id and r.status = 'REQUESTED'
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal management dashboard; not an official financial statement.'
  );
end
$$;

-- ============================================================
-- Council operations
-- ============================================================

create function public.get_council_dashboard(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'COUNCIL_OFFICER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'occupied', d.occupied,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'booked_nights', d.booked_nights,
    'levy_outstanding', (
      select coalesce(sum(
        a.calculated_amount - coalesce((
          select sum(c.amount) from public.municipal_levy_collections c where c.assessment_id = a.id
        ), 0)
      ), 0)
      from public.municipal_levy_assessments a
      where a.lodge_id = d.lodge_id and a.status in ('INTERNAL_ESTIMATE', 'UNDER_REVIEW')
    ),
    'inspections_in_window', (
      select count(*) from public.inspections i
      where i.lodge_id = d.lodge_id and i.created_at >= p_from and i.created_at < p_to
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal council dashboard; not an official municipal statement.'
  );
end
$$;

create function public.get_registered_lodges(p_search text default null)
returns table (
  lodge_id uuid,
  lodge_name text,
  owner_name text,
  region text,
  district text,
  council text,
  ward text,
  tin text,
  vrn text,
  license_no text,
  lodge_status text,
  rooms bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.account_status = 'ACTIVE'
      and p.role in ('COUNCIL_OFFICER', 'TRA_OFFICER')
  ) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select l.id,
         l.name,
         l.owner_name,
         l.region,
         l.district,
         l.council,
         l.ward,
         l.tin,
         l.vrn,
         l.license_no,
         l.status,
         (select count(*) from public.rooms r where r.lodge_id = l.id)
  from public.lodges l
  where private.allowed(l.id, array['COUNCIL_OFFICER', 'TRA_OFFICER']::public.portal_role[])
    and (
      p_search is null
      or nullif(trim(p_search), '') is null
      or l.name ilike '%' || trim(p_search) || '%'
      or l.tin ilike '%' || trim(p_search) || '%'
      or l.license_no ilike '%' || trim(p_search) || '%'
    )
  order by l.name;
end
$$;

create function public.record_levy_collection(
  p_assessment uuid,
  p_amount bigint,
  p_reference text,
  p_request uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assessment public.municipal_levy_assessments;
  v_existing public.municipal_levy_collections;
  v_collected bigint;
  v_collection_id uuid;
begin
  select * into v_assessment from public.municipal_levy_assessments where id = p_assessment for update;
  if not found or not private.allowed(v_assessment.lodge_id, array['COUNCIL_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_request is null
     or nullif(trim(p_reference), '') is null or length(trim(p_reference)) > 120 then
    raise exception 'Invalid levy collection details';
  end if;

  select * into v_existing from public.municipal_levy_collections where request_id = p_request;
  if found then
    if v_existing.assessment_id = v_assessment.id and v_existing.amount = p_amount
       and v_existing.recorded_by = auth.uid() then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  select coalesce(sum(amount), 0) into v_collected
  from public.municipal_levy_collections where assessment_id = v_assessment.id;
  if p_amount > v_assessment.calculated_amount - v_collected then
    raise exception 'Collection exceeds the outstanding levy balance';
  end if;

  insert into public.municipal_levy_collections(
    lodge_id, assessment_id, amount, reference, recorded_by, request_id
  ) values (
    v_assessment.lodge_id, v_assessment.id, p_amount, trim(p_reference), auth.uid(), p_request
  ) returning id into v_collection_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_assessment.lodge_id, auth.uid(), 'LEVY_COLLECTION_RECORDED_INTERNAL', v_collection_id);
  return v_collection_id;
end
$$;

create function public.update_inspection(p_inspection uuid, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inspection public.inspections;
begin
  select * into v_inspection from public.inspections where id = p_inspection for update;
  if not found or v_inspection.officer <> auth.uid()
     or not private.allowed(v_inspection.lodge_id, array['COUNCIL_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if nullif(trim(p_notes), '') is null or length(p_notes) > 4000 then
    raise exception 'Invalid inspection notes';
  end if;

  update public.inspections set notes = trim(p_notes) where id = v_inspection.id;
  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_inspection.lodge_id, auth.uid(), 'INSPECTION_UPDATED_INTERNAL', v_inspection.id);
end
$$;

create function public.generate_council_report(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.portal_role;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid reporting window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'COUNCIL_OFFICER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'rooms', d.rooms,
    'booked_nights', d.booked_nights,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'levy_assessments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'period_start', a.period_start,
        'calculated_amount', a.calculated_amount,
        'collected', coalesce((
          select sum(c.amount) from public.municipal_levy_collections c where c.assessment_id = a.id
        ), 0)
      ) order by a.period_start), '[]'::jsonb)
      from public.municipal_levy_assessments a
      where a.lodge_id = d.lodge_id
        and a.created_at >= p_from and a.created_at < p_to
    ),
    'inspections', (
      select count(*) from public.inspections i
      where i.lodge_id = d.lodge_id and i.created_at >= p_from and i.created_at < p_to
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal council management report; not an official municipal statement.'
  );
end
$$;

-- ============================================================
-- TRA operations
-- ============================================================

create function public.get_tra_dashboard(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.portal_role;
  v_period date := date_trunc('month', now())::date;
  v_lodges jsonb;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid dashboard window is required';
  end if;
  select role into v_role from public.profiles
  where user_id = auth.uid() and account_status = 'ACTIVE';
  if v_role is distinct from 'TRA_OFFICER' then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'lodge_id', d.lodge_id,
    'lodge_name', d.lodge_name,
    'booked_turnover', d.booked_turnover,
    'cash_collected', d.cash_collected,
    'current_period_return', (
      select jsonb_build_object(
        'status', r.status,
        'declared_turnover', r.declared_turnover,
        'submitted_at', r.submitted_at
      )
      from public.returns r
      where r.lodge_id = d.lodge_id and r.period = v_period
    ),
    'open_notices', (
      select count(*) from public.audit_notices n
      where n.lodge_id = d.lodge_id and n.status <> 'CLOSED'
    )
  ) order by d.lodge_id), '[]'::jsonb)
  into v_lodges
  from public.dashboard(p_from, p_to) d;

  return jsonb_build_object(
    'current_period', v_period,
    'lodges', v_lodges,
    'generated_at', now(),
    'disclaimer', 'Internal TRA dashboard; not an official tax assessment.'
  );
end
$$;

create function public.get_taxpayer_summary(p_lodge uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lodge public.lodges;
  v_recent_period date := (date_trunc('month', now()) - interval '1 month')::date;
begin
  select * into v_lodge from public.lodges where id = p_lodge;
  if not found or not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge', jsonb_build_object(
      'id', v_lodge.id,
      'name', v_lodge.name,
      'owner_name', v_lodge.owner_name,
      'region', v_lodge.region,
      'district', v_lodge.district,
      'council', v_lodge.council,
      'ward', v_lodge.ward,
      'tin', v_lodge.tin,
      'vrn', v_lodge.vrn,
      'license_no', v_lodge.license_no,
      'status', v_lodge.status
    ),
    'rooms', (select count(*) from public.rooms where lodge_id = p_lodge),
    'monthly_summaries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', m.period,
        'booked_turnover', m.booked_turnover,
        'collected', m.collected,
        'refunded', m.refunded,
        'expenses', m.expenses,
        'occupied_nights', m.occupied_nights,
        'declared_turnover', m.declared_turnover
      ) order by m.period desc)
      from (
        select * from public.monthly_lodge_summaries
        where lodge_id = p_lodge
        order by period desc limit 12
      ) m
    ), '[]'::jsonb),
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', r.period,
        'declared_turnover', r.declared_turnover,
        'status', r.status,
        'submitted_at', r.submitted_at,
        'reviewed_at', r.reviewed_at,
        'review_notes', r.review_notes
      ) order by r.period desc)
      from (
        select * from public.returns
        where lodge_id = p_lodge
        order by period desc limit 12
      ) r
    ), '[]'::jsonb),
    'open_audit_notices', (
      select count(*) from public.audit_notices
      where lodge_id = p_lodge and status <> 'CLOSED'
    ),
    'recent_period', v_recent_period,
    'disclaimer', 'Internal taxpayer overview; not an official tax assessment.'
  );
end
$$;

create function public.reconcile_declared_turnover(p_lodge uuid, p_period date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_declared bigint;
  v_booked numeric;
  v_collected bigint;
  v_return public.returns;
begin
  if p_period is null or extract(day from p_period) <> 1 then
    raise exception 'Provide the first day of the month';
  end if;
  if not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select * into v_return from public.returns
  where lodge_id = p_lodge and period = p_period;
  v_declared := v_return.declared_turnover;

  select coalesce(sum(rate::numeric * nights), 0) into v_booked
  from public.stays
  where lodge_id = p_lodge
    and check_in >= p_period and check_in < p_period + interval '1 month';
  select coalesce(sum(amount), 0) into v_collected
  from public.payments
  where lodge_id = p_lodge
    and received_at >= p_period and received_at < p_period + interval '1 month';

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'period', p_period,
    'declared_turnover', v_declared,
    'booked_turnover', v_booked,
    'collected_total', v_collected,
    'variance_declared_vs_booked', case when v_declared is null then null
      else v_declared - v_booked end,
    'status', case
      when v_return.id is null then 'NO_RETURN'
      when v_return.status = 'draft' then 'NOT_SUBMITTED'
      when abs(coalesce(v_declared, 0) - v_booked) <= 1 then 'CONSISTENT'
      else 'VARIANCE' end,
    'disclaimer', 'Internal reconciliation; statutory determinations remain with authorized TRA processes.'
  );
end
$$;

create function public.review_return(p_return uuid, p_decision text, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_return public.returns;
begin
  select * into v_return from public.returns where id = p_return for update;
  if not found or not private.allowed(v_return.lodge_id, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('under_review', 'accepted_internal', 'queried')
     or nullif(trim(p_notes), '') is null or length(trim(p_notes)) > 2000 then
    raise exception 'A valid review decision and notes are required';
  end if;
  if v_return.status not in ('submitted_internal', 'under_review', 'queried') then
    raise exception 'Return cannot be reviewed in its current state';
  end if;

  update public.returns
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_notes = trim(p_notes)
  where id = v_return.id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (v_return.lodge_id, auth.uid(), 'RETURN_REVIEWED_INTERNAL', v_return.id);
end
$$;

create function public.get_compliance_summary(p_lodge uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_expected_periods int;
  v_submitted int;
  v_accepted int;
  v_queried int;
  v_first_return date;
  v_last_return date;
begin
  if not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  select count(distinct period) into v_submitted from public.returns
  where lodge_id = p_lodge and status <> 'draft';
  select count(*) into v_accepted from public.returns
  where lodge_id = p_lodge and status = 'accepted_internal';
  select count(*) into v_queried from public.returns
  where lodge_id = p_lodge and status = 'queried';
  select min(period), max(period) into v_first_return, v_last_return
  from public.returns where lodge_id = p_lodge;

  v_expected_periods := case when v_first_return is null then 0 else
    greatest(0, (
      extract(year from age(date_trunc('month', now())::date, v_first_return)) * 12
      + extract(month from age(date_trunc('month', now())::date, v_first_return))
    )::int)
  end;

  return jsonb_build_object(
    'lodge_id', p_lodge,
    'expected_periods_since_first_return', v_expected_periods,
    'submitted_periods', v_submitted,
    'accepted_periods', v_accepted,
    'queried_periods', v_queried,
    'first_return_period', v_first_return,
    'latest_return_period', v_last_return,
    'open_audit_notices', (
      select count(*) from public.audit_notices
      where lodge_id = p_lodge and status <> 'CLOSED'
    ),
    'disclaimer', 'Internal compliance overview; not an official compliance determination.'
  );
end
$$;

create function public.generate_taxpayer_report(p_lodge uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lodge public.lodges;
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'A valid reporting window is required';
  end if;
  select * into v_lodge from public.lodges where id = p_lodge;
  if not found or not private.allowed(p_lodge, array['TRA_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'lodge', jsonb_build_object(
      'id', v_lodge.id, 'name', v_lodge.name, 'owner_name', v_lodge.owner_name,
      'tin', v_lodge.tin, 'vrn', v_lodge.vrn, 'license_no', v_lodge.license_no,
      'region', v_lodge.region, 'council', v_lodge.council
    ),
    'window_from', p_from,
    'window_to', p_to,
    'stays', jsonb_build_object(
      'count', (
        select count(*) from public.stays
        where lodge_id = p_lodge and check_in >= p_from and check_in < p_to
      ),
      'nights', (
        select coalesce(sum(nights), 0) from public.stays
        where lodge_id = p_lodge and check_in >= p_from and check_in < p_to
      ),
      'booked_turnover', (
        select coalesce(sum(rate::numeric * nights), 0) from public.stays
        where lodge_id = p_lodge and check_in >= p_from and check_in < p_to
      )
    ),
    'payments', jsonb_build_object(
      'count', (
        select count(*) from public.payments
        where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
      ),
      'total', (
        select coalesce(sum(amount), 0) from public.payments
        where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
      ),
      'by_method', coalesce((
        select jsonb_object_agg(method, total) from (
          select method, sum(amount) as total
          from public.payments
          where lodge_id = p_lodge and received_at >= p_from and received_at < p_to
          group by method
        ) m
      ), '{}'::jsonb)
    ),
    'refunds_total', (
      select coalesce(sum(amount), 0) from public.refunds
      where lodge_id = p_lodge and status in ('AUTHORIZED', 'SETTLED')
        and authorized_at >= p_from and authorized_at < p_to
    ),
    'returns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'period', r.period, 'declared_turnover', r.declared_turnover,
        'status', r.status, 'submitted_at', r.submitted_at, 'reviewed_at', r.reviewed_at
      ) order by r.period)
      from public.returns r
      where r.lodge_id = p_lodge
        and r.submitted_at >= p_from and r.submitted_at < p_to
    ), '[]'::jsonb),
    'audit_notices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reference', n.reference, 'notice_type', n.notice_type,
        'reason_code', n.reason_code, 'status', n.status, 'created_at', n.created_at
      ) order by n.created_at)
      from public.audit_notices n
      where n.lodge_id = p_lodge and n.created_at >= p_from and n.created_at < p_to
    ), '[]'::jsonb),
    'generated_at', now(),
    'disclaimer', 'Internal taxpayer report; not an official tax assessment or notice.'
  );
end
$$;

-- ============================================================
-- Administrative permission and tax configuration management
-- ============================================================

create function public.admin_grant_user_permission(
  p_user_id uuid,
  p_permission_key text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_active_system_admin()
     or not private.has_permission('admin.users.manage') then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'An audit reason is required';
  end if;
  if not exists (select 1 from public.permissions where permission_key = p_permission_key) then
    raise exception 'Unknown permission key';
  end if;
  if not exists (select 1 from public.profiles where user_id = p_user_id) then
    raise exception 'User not found';
  end if;

  insert into public.user_permissions(user_id, permission_key, granted_by, reason)
  values (p_user_id, p_permission_key, auth.uid(), trim(p_reason))
  on conflict (user_id, permission_key) do update
  set granted_by = auth.uid(), reason = trim(p_reason);

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'USER_PERMISSION_GRANTED', 'profile', p_user_id::text, trim(p_reason),
    jsonb_build_object('permission_key', p_permission_key)
  );
end
$$;

create function public.admin_revoke_user_permission(
  p_user_id uuid,
  p_permission_key text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_active_system_admin()
     or not private.has_permission('admin.users.manage') then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'An audit reason is required';
  end if;

  delete from public.user_permissions
  where user_id = p_user_id and permission_key = p_permission_key;
  if not found then
    raise exception 'Permission was not granted to this user';
  end if;

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'USER_PERMISSION_REVOKED', 'profile', p_user_id::text, trim(p_reason),
    jsonb_build_object('permission_key', p_permission_key)
  );
end
$$;

create function public.admin_configure_tax_rate(
  p_tax_type text,
  p_jurisdiction_id uuid,
  p_rate numeric,
  p_effective_from date,
  p_effective_to date,
  p_legal_source text,
  p_verified boolean,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_active_system_admin()
     or not private.has_permission('admin.settings.manage') then
    raise exception 'Active system administrator with MFA is required' using errcode = '42501';
  end if;
  if p_tax_type not in ('SERVICE_LEVY', 'SKILLS_DEVELOPMENT_LEVY', 'VAT', 'CIT', 'PRESUMPTIVE_INCOME_TAX', 'OTHER')
     or p_rate is null or p_rate < 0 or p_rate > 1
     or p_effective_from is null
     or (p_effective_to is not null and p_effective_to < p_effective_from)
     or nullif(trim(p_legal_source), '') is null or length(trim(p_legal_source)) > 500
     or p_verified is null or nullif(trim(p_reason), '') is null then
    raise exception 'Valid tax configuration details and an audit reason are required';
  end if;
  if p_jurisdiction_id is not null and not exists (
    select 1 from public.geographic_jurisdictions
    where id = p_jurisdiction_id and active
  ) then
    raise exception 'Jurisdiction not found or inactive';
  end if;

  insert into public.tax_configurations(
    tax_type, jurisdiction_id, rate, effective_from, effective_to,
    legal_source, verified, created_by
  ) values (
    p_tax_type, p_jurisdiction_id, p_rate, p_effective_from, p_effective_to,
    trim(p_legal_source), p_verified, auth.uid()
  )
  on conflict (tax_type, jurisdiction_id, effective_from) do update
  set rate = p_rate,
      effective_to = p_effective_to,
      legal_source = trim(p_legal_source),
      verified = p_verified,
      updated_at = now()
  returning id into v_id;

  insert into public.administrative_audit_logs(actor_id, action, target_type, target_id, reason, details)
  values (
    auth.uid(), 'TAX_CONFIGURATION_UPDATED', 'tax_configuration', v_id::text, trim(p_reason),
    jsonb_build_object(
      'tax_type', p_tax_type, 'jurisdiction_id', p_jurisdiction_id,
      'rate', p_rate, 'effective_from', p_effective_from, 'verified', p_verified
    )
  );
  return v_id;
end
$$;

revoke all on function public.register_lodge(text, text, text, text, text, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.register_lodge(text, text, text, text, text, text, text, text, text, text, uuid) to authenticated;
revoke all on function public.update_lodge(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.update_lodge(uuid, text, text, text) to authenticated;
revoke all on function public.create_room(uuid, text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.create_room(uuid, text, text, bigint, uuid) to authenticated;
revoke all on function public.update_room(uuid, text, text, bigint) from public, anon, authenticated;
grant execute on function public.update_room(uuid, text, text, bigint) to authenticated;
revoke all on function public.assign_staff(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.assign_staff(uuid, uuid, text, text) to authenticated;
revoke all on function public.suspend_staff(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.suspend_staff(uuid, uuid, text) to authenticated;
revoke all on function public.get_lodge_dashboard(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_lodge_dashboard(timestamptz, timestamptz) to authenticated;
revoke all on function public.get_council_dashboard(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_council_dashboard(timestamptz, timestamptz) to authenticated;
revoke all on function public.get_registered_lodges(text) from public, anon, authenticated;
grant execute on function public.get_registered_lodges(text) to authenticated;
revoke all on function public.record_levy_collection(uuid, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.record_levy_collection(uuid, bigint, text, uuid) to authenticated;
revoke all on function public.update_inspection(uuid, text) from public, anon, authenticated;
grant execute on function public.update_inspection(uuid, text) to authenticated;
revoke all on function public.generate_council_report(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.generate_council_report(timestamptz, timestamptz) to authenticated;
revoke all on function public.get_tra_dashboard(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_tra_dashboard(timestamptz, timestamptz) to authenticated;
revoke all on function public.get_taxpayer_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_taxpayer_summary(uuid) to authenticated;
revoke all on function public.reconcile_declared_turnover(uuid, date) from public, anon, authenticated;
grant execute on function public.reconcile_declared_turnover(uuid, date) to authenticated;
revoke all on function public.review_return(uuid, text, text) from public, anon, authenticated;
grant execute on function public.review_return(uuid, text, text) to authenticated;
revoke all on function public.get_compliance_summary(uuid) from public, anon, authenticated;
grant execute on function public.get_compliance_summary(uuid) to authenticated;
revoke all on function public.generate_taxpayer_report(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.generate_taxpayer_report(uuid, timestamptz, timestamptz) to authenticated;
revoke all on function public.admin_grant_user_permission(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_grant_user_permission(uuid, text, text) to authenticated;
revoke all on function public.admin_revoke_user_permission(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_revoke_user_permission(uuid, text, text) to authenticated;
revoke all on function public.admin_configure_tax_rate(text, uuid, numeric, date, date, text, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_configure_tax_rate(text, uuid, numeric, date, date, text, boolean, text) to authenticated;
