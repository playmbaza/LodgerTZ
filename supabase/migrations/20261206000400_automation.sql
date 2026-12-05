-- LodgeLedger TZ backend completion: automation and scheduled processes.
-- All jobs are idempotent, observable and safe to retry.
-- pg_cron and the realtime publication steps are guarded so the same
-- migration runs on hosted Supabase and in disposable test databases.

-- ============================================================
-- Scheduled maintenance functions (private, invoked by pg_cron)
-- ============================================================

create function private.expire_stale_reservations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired integer;
begin
  drop table if exists pg_temp._expired_reservations;
  create temporary table _expired_reservations(lodge_id uuid, reservation_id uuid) on commit drop;

  insert into pg_temp._expired_reservations(lodge_id, reservation_id)
  select r.lodge_id, r.id
  from public.reservations r
  where r.status = 'CONFIRMED' and r.expected_out <= now();

  update public.reservations r
  set status = 'EXPIRED', updated_at = now()
  where r.id in (select reservation_id from pg_temp._expired_reservations);

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  select lodge_id, null, 'RESERVATION_EXPIRED', reservation_id
  from pg_temp._expired_reservations;

  select count(*) into v_expired from pg_temp._expired_reservations;
  return v_expired;
end
$$;

create function private.flag_overdue_checkouts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_flagged integer;
begin
  drop table if exists pg_temp._overdue_stays;
  create temporary table _overdue_stays(lodge_id uuid, stay_id uuid, room_id uuid) on commit drop;

  insert into pg_temp._overdue_stays(lodge_id, stay_id, room_id)
  select s.lodge_id, s.id, s.room_id
  from public.stays s
  where s.check_out is null
    and s.expected_out < now() - interval '12 hours'
    and s.overdue_flagged_at is null;

  update public.stays s
  set overdue_flagged_at = now()
  where s.id in (select stay_id from pg_temp._overdue_stays);

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  select lodge_id, null, 'OVERDUE_CHECKOUT_FLAGGED', stay_id
  from pg_temp._overdue_stays;

  insert into public.notifications(user_id, lodge_id, title, body)
  select m.user_id, o.lodge_id,
         'Overdue checkout',
         'Stay ' || o.stay_id || ' in room ' || o.room_id ||
         ' has passed its expected checkout time. Follow up with the guest.'
  from pg_temp._overdue_stays o
  join public.lodge_memberships m
    on m.lodge_id = o.lodge_id and m.status = 'ACTIVE'
  join public.profiles p
    on p.user_id = m.user_id and p.account_status = 'ACTIVE';

  select count(*) into v_flagged from pg_temp._overdue_stays;
  return v_flagged;
end
$$;

create function private.prepare_monthly_summaries(p_period date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date := coalesce(p_period, (date_trunc('month', now()) - interval '1 month')::date);
  v_rows integer;
begin
  insert into public.monthly_lodge_summaries(
    lodge_id, period, rooms, booked_turnover, collected, refunded, expenses,
    occupied_nights, declared_turnover, generated_at, updated_at
  )
  select l.id,
         v_period,
         (select count(*) from public.rooms r where r.lodge_id = l.id),
         coalesce((
           select sum(s.rate::numeric * s.nights)::bigint from public.stays s
           where s.lodge_id = l.id
             and s.check_in >= v_period and s.check_in < v_period + interval '1 month'
         ), 0),
         coalesce((
           select sum(pay.amount) from public.payments pay
           where pay.lodge_id = l.id
             and pay.received_at >= v_period and pay.received_at < v_period + interval '1 month'
         ), 0),
         coalesce((
           select sum(rf.amount) from public.refunds rf
           where rf.lodge_id = l.id and rf.status in ('AUTHORIZED', 'SETTLED')
             and rf.authorized_at >= v_period and rf.authorized_at < v_period + interval '1 month'
         ), 0),
         coalesce((
           select sum(e.amount) from public.expenses e
           where e.lodge_id = l.id
             and e.incurred_on >= v_period and e.incurred_on < (v_period + interval '1 month')::date
         ), 0),
         coalesce((
           select sum(s.nights) from public.stays s
           where s.lodge_id = l.id
             and s.check_in >= v_period and s.check_in < v_period + interval '1 month'
         ), 0),
         (select rt.declared_turnover from public.returns rt
          where rt.lodge_id = l.id and rt.period = v_period),
         now(),
         now()
  from public.lodges l
  where l.status = 'ACTIVE'
  on conflict (lodge_id, period) do update
  set rooms = excluded.rooms,
      booked_turnover = excluded.booked_turnover,
      collected = excluded.collected,
      refunded = excluded.refunded,
      expenses = excluded.expenses,
      occupied_nights = excluded.occupied_nights,
      declared_turnover = excluded.declared_turnover,
      generated_at = now(),
      updated_at = now();

  select count(*) into v_rows from public.monthly_lodge_summaries where period = v_period;
  return v_rows;
end
$$;

create function private.send_compliance_reminders(p_period date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date := coalesce(p_period, (date_trunc('month', now()) - interval '1 month')::date);
  v_title text := 'Monthly return reminder ' || to_char(v_period, 'YYYY-MM');
  v_sent integer;
begin
  insert into public.notifications(user_id, lodge_id, title, body)
  select m.user_id, l.id, v_title,
         'No monthly return was recorded for ' || to_char(v_period, 'YYYY-MM') ||
         ' for ' || l.name || '. Submit the internal monthly return from the lodge portal.'
  from public.lodges l
  join public.lodge_memberships m
    on m.lodge_id = l.id and m.membership_role = 'LODGE_OWNER' and m.status = 'ACTIVE'
  join public.profiles p
    on p.user_id = m.user_id and p.account_status = 'ACTIVE'
  where l.status = 'ACTIVE'
    and not exists (
      select 1 from public.returns r
      where r.lodge_id = l.id and r.period = v_period and r.status <> 'draft'
    )
    and not exists (
      select 1 from public.notifications n
      where n.user_id = m.user_id and n.title = v_title
    );

  get diagnostics v_sent = row_count;
  return v_sent;
end
$$;

create function private.recover_failed_integrations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recovered integer;
begin
  drop table if exists pg_temp._retry_events;
  create temporary table _retry_events(lodge_id uuid, event_id uuid, provider text) on commit drop;

  insert into pg_temp._retry_events(lodge_id, event_id, provider)
  select e.lodge_id, e.id, e.provider
  from public.integration_events e
  where e.status = 'Failed' and e.created_at < now() - interval '1 hour';

  update public.integration_events e
  set status = 'Retry Scheduled'
  where e.id in (select event_id from pg_temp._retry_events);

  insert into public.audit_logs(lodge_id, actor, action, entity_id)
  select lodge_id, null, 'INTEGRATION_RETRY_SCHEDULED', event_id
  from pg_temp._retry_events;

  insert into public.notifications(user_id, lodge_id, title, body)
  select distinct m.user_id, e.lodge_id,
         'Integration retry scheduled',
         'The ' || e.provider || ' integration event ' || e.event_id ||
         ' failed and has been scheduled for retry.'
  from pg_temp._retry_events e
  join public.lodge_memberships m
    on m.lodge_id = e.lodge_id and m.membership_role = 'LODGE_OWNER' and m.status = 'ACTIVE'
  join public.profiles p
    on p.user_id = m.user_id and p.account_status = 'ACTIVE';

  select count(*) into v_recovered from pg_temp._retry_events;
  return v_recovered;
end
$$;

create function private.prune_read_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pruned integer;
begin
  delete from public.notifications
  where read_at is not null and read_at < now() - interval '90 days';
  get diagnostics v_pruned = row_count;
  return v_pruned;
end
$$;

revoke all on function private.expire_stale_reservations() from public, anon, authenticated;
revoke all on function private.flag_overdue_checkouts() from public, anon, authenticated;
revoke all on function private.prepare_monthly_summaries(date) from public, anon, authenticated;
revoke all on function private.send_compliance_reminders(date) from public, anon, authenticated;
revoke all on function private.recover_failed_integrations() from public, anon, authenticated;
revoke all on function private.prune_read_notifications() from public, anon, authenticated;

-- ============================================================
-- pg_cron scheduling (hosted Supabase; skipped where unavailable)
-- ============================================================

do $schedule$
declare
  v_can_schedule boolean;
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and not exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      execute 'create extension pg_cron';
    exception when others then
      insert into private.system_settings(key, value)
      values ('automation.pg_cron_error', jsonb_build_object('error', sqlerrm, 'occurred_at', now()))
      on conflict (key) do update set value = excluded.value, updated_at = now();
      raise warning 'pg_cron could not be installed: %', sqlerrm;
    end;
  end if;

  select exists (
    select 1 from pg_proc pr
    join pg_namespace ns on ns.oid = pr.pronamespace
    where ns.nspname = 'cron' and pr.proname = 'schedule'
  ) into v_can_schedule;

  if v_can_schedule then
    perform cron.schedule('lodgeledger-maintenance', '*/5 * * * *',
      $job$ select private.expire_stale_reservations(); select private.flag_overdue_checkouts(); $job$);
    perform cron.schedule('lodgeledger-integration-recovery', '0 * * * *',
      $job$ select private.recover_failed_integrations(); $job$);
    perform cron.schedule('lodgeledger-compliance-reminders', '10 2 * * *',
      $job$ select private.send_compliance_reminders(); $job$);
    perform cron.schedule('lodgeledger-monthly-summaries', '30 1 1 * *',
      $job$ select private.prepare_monthly_summaries(); $job$);
    perform cron.schedule('lodgeledger-notification-pruning', '20 3 * * *',
      $job$ select private.prune_read_notifications(); $job$);

    insert into private.system_settings(key, value)
    values ('automation.scheduled_jobs', jsonb_build_object(
      'lodgeledger-maintenance', '*/5 * * * *',
      'lodgeledger-integration-recovery', '0 * * * *',
      'lodgeledger-compliance-reminders', '10 2 * * *',
      'lodgeledger-monthly-summaries', '30 1 1 * *',
      'lodgeledger-notification-pruning', '20 3 * * *',
      'configured_at', now()
    ))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  else
    raise warning 'pg_cron is not available; scheduled jobs were not registered';
  end if;
end
$schedule$;

-- ============================================================
-- Realtime publication for authorized, non-sensitive streams.
-- Guest identity tables are deliberately NOT published.
-- ============================================================

do $realtime$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array[
      'public.rooms', 'public.reservations', 'public.stays',
      'public.payments', 'public.notifications'
    ]
    loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = split_part(v_table, '.', 1)
          and tablename = split_part(v_table, '.', 2)
      ) then
        execute format('alter publication supabase_realtime add table %s', v_table);
      end if;
    end loop;
  end if;
end
$realtime$;
