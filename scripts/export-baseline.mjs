// Replay the 6 local migrations in PGlite, export the same metadata JSON shape
// as scripts/export_remote_metadata.py, for drift diffing.
import { readFile, writeFile } from 'node:fs/promises'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const MIGRATIONS_DIR = 'supabase/migrations'

async function main() {
  const db = new PGlite()
  // Mock Supabase environment (same as tests/db/supabase-migrations.test.ts)
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(
      id uuid primary key,
      email text unique,
      email_confirmed_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb
    $$;
    create schema storage;
    create table storage.buckets(
      id text primary key,
      name text unique,
      public boolean default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table storage.objects(
      id uuid primary key,
      bucket_id text,
      name text,
      owner uuid,
      metadata jsonb,
      created_at timestamptz default now()
    );
    create function storage.foldername(name text) returns text[] language sql immutable as $$
      select string_to_array(name, '/')
    $$;
    create schema if not exists cron;
    create table if not exists cron.job(
      jobid bigint primary key,
      jobname text unique,
      schedule text,
      command text,
      database text,
      username text,
      active boolean
    );
    create or replace function cron.schedule(p_name text, p_schedule text, p_command text)
    returns bigint language plpgsql as $$
    declare v_id bigint;
    begin
      select coalesce(max(jobid), 0) + 1 into v_id from cron.job;
      insert into cron.job(jobid, jobname, schedule, command, database, username, active)
      values (v_id, p_name, p_schedule, p_command, 'postgres', 'postgres', true)
      on conflict (jobname) do update
        set schedule = excluded.schedule, command = excluded.command, active = true
      returning jobid into v_id;
      return v_id;
    end $$;
    grant usage on schema cron to postgres;
  `)

  const files = (await readdir(MIGRATIONS_DIR)).filter(f => f.endsWith('.sql')).sort()
  for (const f of files) {
    const sql = await readFile(join(MIGRATIONS_DIR, f), 'utf8')
    try {
      await db.exec(sql)
      console.log(`replayed ${f}`)
    } catch (err) {
      console.error(`FAILED ${f}: ${String(err).slice(0, 300)}`)
      process.exit(1)
    }
  }

  const q = async (sql) => {
    const res = await db.query(sql)
    return res.rows
  }

  const out = {}
  out.enums = await q(`
    select n.nspname as schema, t.typname as name,
           array_agg(e.enumlabel order by e.enumsortorder)::text[] as labels
    from pg_type t join pg_enum e on e.enumtypid=t.oid
    join pg_namespace n on n.oid=t.typnamespace
    where n.nspname in ('public','private')
    group by n.nspname, t.typname order by t.typname`)

  out.tables = await q(`
    select n.nspname as schema, c.relname as name, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','private') and c.relkind in ('r','p')
    order by n.nspname, c.relname`)

  out.columns = await q(`
    select n.nspname as schema, c.relname as table_name, a.attname as name,
           pg_catalog.format_type(a.atttypid, a.atttypmod) as coltype,
           a.attnotnull as not_null, pg_get_expr(ad.adbin, ad.adrelid) as default_expr,
           a.attidentity as identity, a.attgenerated as generated, a.attnum as pos
    from pg_attribute a
    join pg_class c on c.oid=a.attrelid
    join pg_namespace n on n.oid=c.relnamespace
    left join pg_attrdef ad on ad.adrelid=a.attrelid and ad.adnum=a.attnum
    where n.nspname in ('public','private') and c.relkind in ('r','p')
      and a.attnum>0 and not a.attisdropped
    order by n.nspname, c.relname, a.attnum`)

  out.constraints = await q(`
    select n.nspname as schema, cl.relname as table_name, con.conname as name,
           pg_get_constraintdef(con.oid) as def, con.contype as type
    from pg_constraint con
    join pg_class cl on cl.oid=con.conrelid
    join pg_namespace n on n.oid=cl.relnamespace
    where n.nspname in ('public','private')
    order by n.nspname, cl.relname, con.conname`)

  out.indexes = await q(`
    select i.schemaname as schema, i.tablename as table_name, i.indexname as name,
           i.indexdef as def
    from pg_indexes i
    where i.schemaname in ('public','private')
      and not exists (
        select 1 from pg_constraint con
        join pg_class ci on ci.oid=con.conindid
        where ci.relname=i.indexname and con.connamespace=i.schemaname::regnamespace
      )
    order by i.schemaname, i.tablename, i.indexname`)

  out.functions = await q(`
    select n.nspname as schema, p.proname as name,
           pg_get_function_identity_arguments(p.oid) as args,
           pg_get_functiondef(p.oid) as def
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private')
    order by n.nspname, p.proname`)

  out.policies = await q(`
    select schemaname as schema, tablename as table_name, policyname as name,
           permissive, roles::text as roles, cmd, qual, with_check
    from pg_policies where schemaname in ('public','private')
    order by schemaname, tablename, policyname`)

  out.triggers = await q(`
    select n.nspname as schema, c.relname as table_name, t.tgname as name,
           pg_get_triggerdef(t.oid) as def
    from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','private') and not t.tgisinternal
    order by n.nspname, c.relname, t.tgname`)

  out.grants_tables = await q(`
    select grantee, table_schema as schema, table_name, privilege_type
    from information_schema.role_table_grants
    where table_schema in ('public','private')
      and grantee in ('authenticated','anon','service_role') and is_grantable='NO'
    order by grantee, table_schema, table_name, privilege_type`)

  out.grants_functions = await q(`
    select r.grantee, n.nspname as schema, p.proname as function_name,
           pg_get_function_identity_arguments(p.oid) as args, r.privilege_type
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as r
    where n.nspname in ('public','private')
      and r.grantee::regrole::text in ('authenticated','anon','service_role')
    order by r.grantee, n.nspname, p.proname`)

  out.grants_schemas = await q(`
    select grantee, object_schema as schema, privilege_type
    from information_schema.usage_privileges
    where object_type='SCHEMA' and object_schema in ('public','private')
      and grantee in ('authenticated','anon','service_role')
    order by grantee, object_schema`)

  out.cron_jobs = await q(`
    select jobid::text as jobid, jobname, schedule, command, 'postgres' as database, active
    from cron.job order by jobid`)
  out.buckets = await q('select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id')
  out.storage_policies = await q(`
    select policyname as name, cmd, qual, with_check, roles::text as roles
    from pg_policies where schemaname='storage' and tablename='objects'
    order by policyname`)

  out.seed_permissions = await q('select permission_key, description from public.permissions order by permission_key')
  out.seed_role_permissions = await q('select role, permission_key from public.role_permissions order by role, permission_key')
  out.seed_app_settings = await q('select setting_key, setting_value, updated_by, updated_at from public.application_settings order by setting_key')

  await writeFile('/home/z/my-project/scripts/local_baseline.json', JSON.stringify(out, null, 1))
  console.log(`enums=${out.enums.length} tables=${out.tables.length} columns=${out.columns.length} constraints=${out.constraints.length} indexes=${out.indexes.length} functions=${out.functions.length} policies=${out.policies.length} triggers=${out.triggers.length} storage_policies=${out.storage_policies.length}`)
}

main().catch(e => { console.error(e); process.exit(1) })
