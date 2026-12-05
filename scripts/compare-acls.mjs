// Compare table ACLs between PGlite replay of all local migrations and the remote DB.
// Usage: node scripts/compare-acls.mjs  (prints JSON of local ACLs)
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync, writeFileSync } from 'fs'

const db = new PGlite()
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create role service_role nologin bypassrls; create schema auth;
  create table auth.users(id uuid primary key, email text unique, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create schema storage;
  create table storage.buckets(id text primary key, name text unique, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key, bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  create schema if not exists cron;
  create table if not exists cron.job(jobid bigint primary key, jobname text unique, schedule text, command text, database text, username text, active boolean);
  create or replace function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language plpgsql as $$
  declare v_id bigint; begin
    select coalesce(max(jobid),0)+1 into v_id from cron.job;
    insert into cron.job(jobid,jobname,schedule,command,database,username,active) values (v_id,p_name,p_schedule,p_command,'postgres','postgres',true)
    on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command, active=true returning jobid into v_id;
    return v_id; end $$;
`)
for (const f of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
}
const res = await db.query(`
  select n.nspname, c.relname, coalesce(c.relacl::text,'(none)') as acl
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','private') and c.relkind='r' order by 1,2`)
writeFileSync('/home/z/my-project/scripts/local_acls.json', JSON.stringify(res.rows))
console.log(`exported ${res.rows.length} table ACLs`)
