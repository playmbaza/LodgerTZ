// Disposable local database smoke check for LodgeLedger TZ.
// Applies every migration to a fresh PGlite instance with a Supabase-compatible
// auth/storage stub. Usage: node scripts/db-smoke.mjs
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

const migrationsDir = join(process.cwd(), 'supabase', 'migrations')

const db = new PGlite()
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
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant execute on function auth.jwt() to anon, authenticated;
  create schema storage;
  grant usage on schema storage to authenticated;
  create table storage.buckets(
    id text primary key,
    name text unique not null,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects(
    id uuid primary key default gen_random_uuid(),
    bucket_id text not null,
    name text not null,
    owner_id uuid
  );
  alter table storage.objects enable row level security;
  grant select, insert, delete on storage.objects to authenticated;
  create function storage.foldername(p_name text) returns text[]
    language sql immutable as $$
    select regexp_split_to_array(p_name, '/')
  $$;
`)

const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort()
for (const file of files) {
  const source = await readFile(join(migrationsDir, file), 'utf8')
  try {
    await db.exec(source)
    console.log(`OK   ${file}`)
  } catch (error) {
    console.error(`FAIL ${file}: ${error.message}`)
    process.exitCode = 1
    break
  }
}

if (process.exitCode !== 1) {
  const stats = await db.query(`
    select
      (select count(*)::int from pg_tables where schemaname = 'public') as tables,
      (select count(*)::int from pg_policies where schemaname in ('public', 'storage')) as policies,
      (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public') as public_functions,
      (select count(*)::int from storage.buckets where not public) as private_buckets
  `)
  console.log('stats:', JSON.stringify(stats.rows[0]))
}
await db.close()
