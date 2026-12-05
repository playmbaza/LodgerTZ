-- Security hardening: tighten default privileges for objects created in the future.
--
-- Problem found during the zero-drift audit: the project's default privileges for
-- role postgres in schema public granted anon/authenticated/service_role the
-- TRUNCATE/REFERENCES/TRIGGER/MAINTAIN privileges on every *future* table.
-- Row level security does not apply to TRUNCATE, so an automatically granted
-- TRUNCATE right is an unacceptable foot-gun for tables created later without
-- an explicit RLS policy.
--
-- Target state:
--   * anon          -> no automatic privileges at all
--   * authenticated -> no automatic privileges (the explicit per-table grant
--                      pattern used by every migration in this repo stays the rule)
--   * service_role  -> unchanged (trusted server-side role, metadata privileges kept)

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;

alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;

-- Defensive guard: keep guest identity data out of the realtime broadcast set.
-- (The publication currently exposes only rooms, stays, payments, reservations
-- and notifications; this block enforces that guests can never be added by
-- a future migration without an explicit, reviewed decision.)
do $$
begin
  if exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'guests'
  ) then
    alter publication supabase_realtime drop table public.guests;
  end if;
end $$;
