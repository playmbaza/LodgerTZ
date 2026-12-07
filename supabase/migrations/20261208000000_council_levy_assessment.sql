-- Council officers save a municipal levy estimate for a lodge and period.
-- The amount comes from calculate_municipal_levy, so the verified statutory rate and its legal
-- source are used. Retries with the same request id return the same assessment. A second
-- estimate for the same period is refused unless it has the same turnover.

create or replace function public.create_levy_assessment(p_lodge uuid, p_period date, p_turnover bigint, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.municipal_levy_assessments;
  v_rate numeric;
  v_amount bigint;
  v_source text;
  v_id uuid;
begin
  if not private.allowed(p_lodge, array['COUNCIL_OFFICER']::public.portal_role[]) then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  if p_request is null then
    raise exception 'Request id is required';
  end if;

  select * into v_existing from public.municipal_levy_assessments where request_id = p_request;
  if found then
    if v_existing.lodge_id = p_lodge and v_existing.period_start = p_period and v_existing.declared_turnover = p_turnover then
      return v_existing.id;
    end if;
    raise exception 'Request id was already used';
  end if;

  select * into v_existing from public.municipal_levy_assessments where lodge_id = p_lodge and period_start = p_period;
  if found then
    if v_existing.declared_turnover = p_turnover then
      return v_existing.id;
    end if;
    raise exception 'An assessment with a different turnover already exists for this period';
  end if;

  select r.applied_rate, r.calculated_amount, r.legal_source
    into v_rate, v_amount, v_source
  from public.calculate_municipal_levy(p_lodge, p_period, p_turnover) r;

  insert into public.municipal_levy_assessments(
    lodge_id, period_start, declared_turnover, applied_rate, calculated_amount, legal_source, status, created_by, request_id
  ) values (
    p_lodge, p_period, p_turnover, v_rate, v_amount, v_source, 'INTERNAL_ESTIMATE', auth.uid(), p_request
  ) returning id into v_id;

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  values (p_lodge, auth.uid(), 'LEVY_ASSESSMENT_CREATED_INTERNAL', v_id);
  return v_id;
end
$$;

revoke all on function public.create_levy_assessment(uuid, date, bigint, uuid) from public, anon, authenticated;
grant execute on function public.create_levy_assessment(uuid, date, bigint, uuid) to authenticated;
