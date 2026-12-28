import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

// Acceptance coverage for the multi-guest + reception-completion migration
// (20261206180000_multi_guest_reception_completion.sql). Runs every migration
// in an ephemeral PostgreSQL-in-WASM database, then exercises the new RPCs and
// the redefined financial/guest workflows against the real SQL. Each test that
// needs a stay uses its own fresh room so payment/guest state never leaks
// between tests.

const ids = {
  lodgeOne: '10000000-0000-4000-8000-000000000001',
  lodgeTwo: '10000000-0000-4000-8000-000000000002',
  roomOne: '20000000-0000-4000-8000-000000000001',   // multi-guest 3 (max 3)
  roomTwo: '20000000-0000-4000-8000-000000000002',   // capacity reject
  roomThree: '20000000-0000-4000-8000-000000000003', // mobile reject
  roomFour: '20000000-0000-4000-8000-000000000004',  // international guest
  roomFive: '20000000-0000-4000-8000-000000000005',  // TZ hierarchy reject + transfer target
  roomSix: '20000000-0000-4000-8000-000000000006',   // add accompanying (max 2)
  roomSeven: '20000000-0000-4000-8000-000000000007', // payments
  roomEight: '20000000-0000-4000-8000-000000000008', // recover payment
  roomNine: '20000000-0000-4000-8000-000000000009',  // receipt immutable
  roomTen: '20000000-0000-4000-8000-000000000010',   // transfer source
  roomOtherLodge: '20000000-0000-4000-8000-000000000011', // lodgeTwo
  receptionist: '30000000-0000-4000-8000-000000000001',
  receptionistTwo: '30000000-0000-4000-8000-000000000010',
  owner: '30000000-0000-4000-8000-000000000002',
  region: '40000000-0000-4000-8000-000000000001',
  district: '40000000-0000-4000-8000-000000000002',
  council: '40000000-0000-4000-8000-000000000003',
  ward: '40000000-0000-4000-8000-000000000004'
}

async function actAs(db: PGlite, userId: string) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId])
}

// A single guest payload (object). Wrap in [ ] for check_in_multi_guest; pass
// directly for add_guest_to_stay.
function guest(extra: Record<string, string> = {}): Record<string, string> {
  return {
    full_name: 'Primary Guest',
    phone: '+255712100200',
    id_type: 'NIDA',
    id_number: 'NIDA-0001',
    citizenship_iso: 'TZ',
    residence_iso: 'TZ',
    region: 'Fixture Region',
    district: 'Fixture District',
    council: 'Fixture Council',
    ward: 'Fixture Ward',
    email: '',
    guardian_contact: '',
    relationship: '',
    ...extra
  }
}

const intl = (over: Record<string, string>) => guest({
  citizenship_iso: 'US', residence_iso: 'US',
  region: '', district: '', council: '', ward: '', ...over
})

async function checkInOne(db: PGlite, roomId: string, g: Record<string, string>, req: string) {
  const res = await db.query<{ stay_id: string }>(
    `select * from public.check_in_multi_guest($1, 2, $2::jsonb, 0, null, $3, null)`,
    [roomId, JSON.stringify([g]), req]
  )
  return res.rows[0].stay_id
}

describe('Multi-guest and reception-completion workflows', () => {
  let database: PGlite

  beforeAll(async () => {
    database = new PGlite()
    await database.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email varchar(255) unique, email_confirmed_at timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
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
      create table storage.buckets(id text primary key, name text unique not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null, owner_id uuid);
      alter table storage.objects enable row level security;
      grant select, insert, delete on storage.objects to authenticated;
      create function storage.foldername(p_name text) returns text[] language sql immutable as $$
        select regexp_split_to_array(p_name, '/')
      $$;
      create schema if not exists cron;
      create table if not exists cron.job(jobid bigint primary key, jobname text unique not null, schedule text, command text, database text, username text, active boolean);
      create or replace function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language plpgsql as $$
      declare v_id bigint;
      begin
        select coalesce(max(jobid), 0) + 1 into v_id from cron.job;
        insert into cron.job(jobid, jobname, schedule, command, database, username, active)
        values (v_id, p_name, p_schedule, p_command, 'postgres', 'postgres', true)
        on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command, active = true
        returning jobid into v_id;
        return v_id;
      end $$;
    `)

    const migrationFiles = (await readdir(join(process.cwd(), 'supabase', 'migrations')))
      .filter((file) => file.endsWith('.sql'))
      .sort()
    const fresh = process.env.TEST_FRESH_INSTALL === '1'
    for (const migration of fresh ? migrationFiles.slice(0,4) : migrationFiles) {
      if (migration === '20261226000100_owner_reception_only.sql') {
        await database.exec(`insert into auth.users(id,email,email_confirmed_at) values
          ('99999999-0000-4000-8000-000000000001','retired-admin@example.test',now()),
          ('99999999-0000-4000-8000-000000000002','retired-council@example.test',now()),
          ('99999999-0000-4000-8000-000000000003','retired-tax@example.test',now());
          insert into public.profiles(user_id,role,region,council,account_status) values
          ('99999999-0000-4000-8000-000000000001','SYSTEM_ADMIN',null,null,'ACTIVE'),
          ('99999999-0000-4000-8000-000000000002','COUNCIL_OFFICER','Fixture Region','Fixture Council','ACTIVE'),
          ('99999999-0000-4000-8000-000000000003','TRA_OFFICER','Fixture Region',null,'ACTIVE');`)
      }
      const source = await readFile(join(process.cwd(), 'supabase', 'migrations', migration), 'utf8')
      await database.exec(source)
    }

    if (fresh) {
      for (const file of (await readdir(join(process.cwd(),'supabase','fresh-install'))).filter(x=>x.endsWith('.sql')).sort())
        await database.exec(await readFile(join(process.cwd(),'supabase','fresh-install',file),'utf8'))
      for (const file of migrationFiles.filter(x=>x > '20261226130100_geography.sql'))
        await database.exec(await readFile(join(process.cwd(),'supabase','migrations',file),'utf8'))
    }
    await database.exec(`
      insert into public.lodges(id,name,owner_name,region,district,council,ward,tin,license_no) values
        ('${ids.lodgeOne}','Test Lodge','Test Owner','Test Region','Test District','Test Council','Central','900-111-001','TEST-001'),
        ('${ids.lodgeTwo}','Other Lodge','Other Owner','Other Region','Other District','Other Council','North','900-111-002','TEST-002');
      insert into public.rooms(id,lodge_id,number,room_type,rate) values
        ('${ids.roomOne}','${ids.lodgeOne}','101','Single',1000),
        ('${ids.roomTwo}','${ids.lodgeOne}','102','Single',1000),
        ('${ids.roomThree}','${ids.lodgeOne}','103','Single',1000),
        ('${ids.roomFour}','${ids.lodgeOne}','104','Single',1000),
        ('${ids.roomFive}','${ids.lodgeOne}','105','Single',1000),
        ('${ids.roomSix}','${ids.lodgeOne}','106','Single',1000),
        ('${ids.roomSeven}','${ids.lodgeOne}','107','Single',1000),
        ('${ids.roomEight}','${ids.lodgeOne}','108','Single',1000),
        ('${ids.roomNine}','${ids.lodgeOne}','109','Single',1000),
        ('${ids.roomTen}','${ids.lodgeOne}','110','Single',1000),
        ('${ids.roomOtherLodge}','${ids.lodgeTwo}','201','Single',1000);
      update public.rooms set max_occupancy = 3 where id = '${ids.roomOne}';
      insert into auth.users(id,email,email_confirmed_at) values
        ('${ids.receptionist}','reception@example.test',now()),
        ('${ids.receptionistTwo}','reception2@example.test',now()),
        ('${ids.owner}','owner@example.test',now());
      insert into public.profiles(user_id,role,lodge_id,email,email_verified) values
        ('${ids.receptionist}','RECEPTIONIST','${ids.lodgeOne}','reception@example.test',true),
        ('${ids.receptionistTwo}','RECEPTIONIST','${ids.lodgeTwo}','reception2@example.test',true),
        ('${ids.owner}','LODGE_OWNER','${ids.lodgeOne}','owner@example.test',true);
      insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values
        ('${ids.lodgeOne}','${ids.receptionist}','RECEPTIONIST','${ids.owner}'),
        ('${ids.lodgeTwo}','${ids.receptionistTwo}','RECEPTIONIST','${ids.owner}'),
        ('${ids.lodgeOne}','${ids.owner}','LODGE_OWNER','${ids.owner}');
      insert into public.geographic_jurisdictions(id,level,name,active) values ('${ids.region}','REGION','Fixture Region',true);
      insert into public.geographic_jurisdictions(id,parent_id,level,name,active) values
        ('${ids.district}','${ids.region}','DISTRICT','Fixture District',true),
        ('${ids.council}','${ids.district}','COUNCIL','Fixture Council',true),
        ('${ids.ward}','${ids.council}','WARD','Fixture Ward',true);
    `)
  }, 120000)

  afterAll(async () => { await database?.close() })

  it('disables all three retired roles and revokes their public RPCs', async () => {
    if (process.env.TEST_FRESH_INSTALL === '1') {
      const roles = await database.query<{role:string}>('select unnest(enum_range(null::public.portal_role))::text as role')
      expect(roles.rows.map(r=>r.role).sort()).toEqual(['LODGE_OWNER','RECEPTIONIST'])
      const admin = await database.query<{fn:null}>("select to_regprocedure('public.admin_dashboard()') as fn")
      expect(admin.rows[0].fn).toBeNull()
      return
    }
    const status = await database.query<{ account_status: string }>(`select account_status from public.profiles where role not in ('LODGE_OWNER','RECEPTIONIST')`)
    expect(status.rows).toHaveLength(3)
    expect(status.rows.every(row => row.account_status === 'DISABLED')).toBe(true)
    const perms = await database.query<{ allowed: boolean }>(`select has_function_privilege('authenticated', 'public.admin_dashboard()', 'EXECUTE') as allowed`)
    expect(perms.rows[0].allowed).toBe(false)
    for (const id of ['99999999-0000-4000-8000-000000000001','99999999-0000-4000-8000-000000000002','99999999-0000-4000-8000-000000000003']) {
      await actAs(database,id)
      await database.exec('set role authenticated')
      try {
        const data = await database.query('select id from public.lodges')
        expect(data.rows).toHaveLength(0)
        await expect(database.query('select public.initialize_owner_profile()')).rejects.toThrow(/confirmed owner/i)
      } finally { await database.exec('reset role') }
    }
  })

  it('allows an email-verified signup to create only its own lodge and create rooms', async () => {
    const owner = '99999999-0000-4000-8000-000000000004'
    await database.query(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values ($1,'signup@example.test',now(),'{"lodgeledger_owner_signup":true}')`,[owner])
    await actAs(database, owner)
    await database.exec('set role authenticated')
    try {
      await database.query('select public.initialize_owner_profile()')
      const result = await database.query<{ lodge_id: string }>('select public.owner_setup_lodge($1,$2,$3,$4,$5) as lodge_id', ['New Lodge','New Owner','+255712345678',ids.ward,null])
      const lodge = result.rows[0].lodge_id
      const retry = await database.query<{ lodge_id: string }>('select public.owner_setup_lodge($1,$2,$3,$4,$5) as lodge_id', ['New Lodge','New Owner','+255712345678',ids.ward,null])
      expect(retry.rows[0].lodge_id).toBe(lodge)
      const visible = await database.query<{ id: string }>('select id from public.lodges')
      expect(visible.rows.map(r=>r.id)).toEqual([lodge])
      await database.query('select public.create_room($1,$2,$3,$4,$5)', [lodge,'A1','Standard',20000,crypto.randomUUID()])
      await expect(database.query('select public.create_room($1,$2,$3,$4,$5)', [ids.lodgeOne,'A1','Standard',20000,crypto.randomUUID()])).rejects.toThrow(/forbidden/i)
      await expect(database.query('select * from public.owner_staff_directory($1)', [ids.lodgeOne])).rejects.toThrow(/owner access/i)
    } finally { await database.exec('reset role') }
  })

  it('rejects unverified signups and prevents receptionists creating lodges', async () => {
    const user = '99999999-0000-4000-8000-000000000005'
    await database.query(`insert into auth.users(id,email,raw_user_meta_data) values ($1,'unverified@example.test','{"lodgeledger_owner_signup":true}')`, [user])
    await actAs(database,user)
    await expect(database.query('select public.initialize_owner_profile()')).rejects.toThrow(/confirmed owner/i)
    await actAs(database,ids.receptionist)
    await expect(database.query('select public.owner_setup_lodge($1,$2,$3,$4,$5)', ['Fake','Staff','+255712345678',ids.ward,null])).rejects.toThrow(/confirmed owner/i)
  })

  it('provisions receptionist contact and private ID atomically and masks it for the owning lodge', async () => {
    const user='30000000-0000-4000-8000-000000000077'
    const login='reception-'+ '7'.repeat(32)+'@lodgeledger.invalid'
    const fingerprint='b'.repeat(64)
    const call='select public.finish_owner_receptionist_account_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as user_id'
    const args=[ids.owner,ids.lodgeOne,login,fingerprint,'New Receptionist','Receptionist','EMP-1','+255712345678','NIDA','IDENTITY-123456']
    await database.exec('set role authenticated')
    try { await expect(database.query(call,args)).rejects.toThrow(/permission denied/i) } finally { await database.exec('reset role') }
    await database.exec('set role service_role')
    try {
      await expect(database.query(call,[ids.receptionist,...args.slice(1)])).rejects.toThrow(/owner membership/i)
      await expect(database.query(call,[ids.owner,ids.lodgeTwo,...args.slice(2)])).rejects.toThrow(/owner membership/i)
      await expect(database.query(call,[...args.slice(0,7),'invalid','NIDA','IDENTITY-123456'])).rejects.toThrow(/details/i)
      expect((await database.query(call,args)).rows).toEqual([{user_id:null}])
    }finally{await database.exec('reset role')}
    await database.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),jsonb_build_object('owner_receptionist_fingerprint',$3::text))",[user,login,fingerprint])
    await database.exec('set role service_role')
    try {
      expect((await database.query(call,args)).rows).toEqual([{user_id:user}])
      expect((await database.query(call,args)).rows).toEqual([{user_id:user}])
      await expect(database.query(call,[...args.slice(0,9),'DIFFERENT-ID'])).rejects.toThrow(/different identification/i)
    }finally{await database.exec('reset role')}
    expect((await database.query('select phone from public.profiles where user_id=$1',[user])).rows).toEqual([{phone:'+255712345678'}])
    expect((await database.query('select id_type,id_number from private.receptionist_identity where user_id=$1',[user])).rows).toEqual([{id_type:'NIDA',id_number:'IDENTITY-123456'}])
    await actAs(database,ids.owner);await database.exec('set role authenticated')
    try{
      const rows=(await database.query<{user_id:string;phone:string;id_type:string;id_reference:string}>('select * from public.owner_staff_directory_v2($1)',[ids.lodgeOne])).rows
      expect(rows.find(r=>r.user_id===user)).toMatchObject({phone:'+255712345678',id_type:'NIDA',id_reference:'•••• 3456'})
      expect(JSON.stringify(rows)).not.toContain('IDENTITY-123456')
      await expect(database.query('select * from private.receptionist_identity')).rejects.toThrow(/permission denied/i)
      await expect(database.query('select * from public.owner_staff_directory_v2($1)',[ids.lodgeTwo])).rejects.toThrow(/owner access/i)
    }finally{await database.exec('reset role')}
    await actAs(database,ids.receptionist);await database.exec('set role authenticated')
    try{await expect(database.query('select * from public.owner_staff_directory_v2($1)',[ids.lodgeOne])).rejects.toThrow(/owner access/i)}finally{await database.exec('reset role')}
  })

  it('allows only the owner to edit, reset and permanently remove their receptionist', async () => {
    const user='30000000-0000-4000-8000-000000000078'
    const login='reception-'+'8'.repeat(32)+'@lodgeledger.invalid'
    const fingerprint='c'.repeat(64)
    await database.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),jsonb_build_object('owner_receptionist_fingerprint',$3::text))",[user,login,fingerprint])
    await database.query('select public.finish_owner_receptionist_account_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [ids.owner,ids.lodgeOne,login,fingerprint,'Edit Staff','Receptionist','EMP-2','+255712345678','NIDA','IDENTITY-123456'])
    const edit='select public.owner_update_staff_details($1,$2,$3,$4,$5,$6,$7,$8)'
    const args=[ids.lodgeOne,user,'Edited Staff','+255712345679','Front desk','EMP-3','NIDA','']
    const reset='select public.authorize_owner_staff_password_reset($1,$2,$3) as target'
    const remove='select public.owner_delete_staff($1,$2)'
    await actAs(database,ids.receptionist)
    await database.exec('set role authenticated')
    try {
      await expect(database.query(edit,args)).rejects.toMatchObject({code:'42501'})
      await expect(database.query(remove,[ids.lodgeOne,user])).rejects.toMatchObject({code:'42501'})
      await expect(database.query(reset,[ids.owner,ids.lodgeOne,user])).rejects.toMatchObject({code:'42501'})
    } finally {await database.exec('reset role')}
    await actAs(database,ids.owner)
    await database.exec('set role authenticated')
    try {
      await expect(database.query(edit,[ids.lodgeTwo,...args.slice(1)])).rejects.toMatchObject({code:'42501'})
      await expect(database.query(edit,[...args.slice(0,6),'Passport',''])).rejects.toMatchObject({code:'22023'})
      await database.query(edit,args)
      let rows=(await database.query('select * from public.owner_staff_directory_v3($1)',[ids.lodgeOne])).rows as Record<string,unknown>[]
      expect(rows.find(r=>r.user_id===user)).toMatchObject({full_name:'Edited Staff',phone:'+255712345679',employee_number:'EMP-3',job_title:'Front desk',id_reference:'•••• 3456'})
      await database.query(edit,[...args.slice(0,6),'Passport','PASSPORT-9876'])
      rows=(await database.query('select * from public.owner_staff_directory_v3($1)',[ids.lodgeOne])).rows as Record<string,unknown>[]
      expect(rows.find(r=>r.user_id===user)).toMatchObject({id_type:'Passport',id_reference:'•••• 9876'})
      expect(JSON.stringify(rows)).not.toContain('PASSPORT-9876')
    }finally{await database.exec('reset role')}
    await database.exec('set role service_role')
    try {
      await expect(database.query(reset,[ids.receptionist,ids.lodgeOne,user])).rejects.toMatchObject({code:'42501'})
      await expect(database.query(reset,[ids.owner,ids.lodgeTwo,user])).rejects.toMatchObject({code:'42501'})
      expect((await database.query(reset,[ids.owner,ids.lodgeOne,user])).rows).toEqual([{target:user}])
    }finally{await database.exec('reset role')}
    await database.exec('set role authenticated')
    try {
      await database.query(remove,[ids.lodgeOne,user])
      const rows=(await database.query('select * from public.owner_staff_directory_v3($1)',[ids.lodgeOne])).rows as Record<string,unknown>[]
      expect(rows.some(r=>r.user_id===user)).toBe(false)
      await expect(database.query('select public.owner_set_staff_access($1,$2,true,$3)',[ids.lodgeOne,user,'Restore'])).rejects.toMatchObject({code:'42501'})
      await expect(database.query(edit,args)).rejects.toMatchObject({code:'42501'})
      await actAs(database,user)
      expect((await database.query('select id from public.rooms')).rows).toHaveLength(0)
    }finally{await database.exec('reset role')}
    expect((await database.query('select account_status from public.profiles where user_id=$1',[user])).rows).toEqual([{account_status:'DISABLED'}])
    expect((await database.query('select status from public.lodge_memberships where user_id=$1',[user])).rows).toEqual([{status:'REVOKED'}])
    expect((await database.query('select id from auth.users where id=$1',[user])).rows).toEqual([{id:user}])
    await database.exec('set role service_role')
    try{await expect(database.query(reset,[ids.owner,ids.lodgeOne,user])).rejects.toMatchObject({code:'42501'})}finally{await database.exec('reset role')}
  })

  it('allocates unique short receptionist IDs, preserves them across retries, and resolves only active staff', async () => {
    const otherLodge='10000000-0000-4000-8000-000000000098'
    await database.query("insert into public.lodges(id,name,owner_name,region,district,council,ward,tin,license_no) values($1,'Tanzania Lodge','Owner','Fixture Region','Fixture District','Fixture Council','Fixture Ward','900-999-001','TEST-098')",[otherLodge])
    await database.query("insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values($1,$2,'LODGE_OWNER',$2)",[otherLodge,ids.owner])
    const provision='select public.finish_owner_receptionist_account_v3($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as code'
    const members=[{user:'30000000-0000-4000-8000-000000000091',lodge:ids.lodgeOne,n:'9'},{user:'30000000-0000-4000-8000-000000000092',lodge:otherLodge,n:'d'}]
    const codes:string[]=[]
    const emails:string[]=[]
    for(const member of members){
      const email='reception-'+member.n.repeat(32)+'@lodgeledger.invalid'
      emails.push(email)
      const fingerprint=member.n.repeat(64)
      const args=[ids.owner,member.lodge,email,fingerprint,'Short ID Staff','Receptionist','','+255712345678','NIDA','TEST-1234']
      expect((await database.query(provision,args)).rows).toEqual([{code:null}])
      await database.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),jsonb_build_object('owner_receptionist_fingerprint',$3::text))",[member.user,email,fingerprint])
      const row=(await database.query<{code:string}>(provision,args)).rows[0]
      expect(row.code).toMatch(/^T[0-9]{4}-R[0-9]{3,}$/)
      expect((await database.query(provision,args)).rows).toEqual([row])
      codes.push(row.code)
    }
    expect(codes[0]).not.toBe(codes[1])
    expect(Number(codes[1].split('-R')[1])).toBe(Number(codes[0].split('-R')[1])+1)
    const resolve='select * from public.resolve_receptionist_login($1,$2,$3)'
    const hash='e'.repeat(64), network='f'.repeat(64)
    await actAs(database,ids.owner); await database.exec('set role authenticated')
    try {
      const rows=(await database.query('select * from public.owner_staff_directory_v4($1)',[ids.lodgeOne])).rows as Record<string,unknown>[]
      expect(rows.some(r=>r.login_id===codes[0])).toBe(true)
      expect(rows.some(r=>r.login_id===codes[1])).toBe(false)
      expect(JSON.stringify(rows)).not.toContain('@lodgeledger.invalid')
      // Supabase Auth uses varchar(255), not text. Exercise v5's actual return type.
      const directory='select * from public.owner_staff_directory_v5($1)'
      const current=(await database.query(directory,[ids.lodgeOne])).rows as Record<string,unknown>[]
      expect(current.find(r=>r.user_id===members[0].user)).toMatchObject({login_id:codes[0],active:true,login_email:null})
      expect(current.some(r=>r.user_id===members[1].user)).toBe(false)
      expect(JSON.stringify(current)).not.toContain('@lodgeledger.invalid')
      const second=(await database.query(directory,[otherLodge])).rows
      expect(second).toEqual([expect.objectContaining({user_id:members[1].user,login_id:codes[1],login_email:null})])
      await expect(database.query(directory,[ids.lodgeTwo])).rejects.toMatchObject({code:'42501'})
      await actAs(database,ids.receptionist)
      await expect(database.query(directory,[ids.lodgeOne])).rejects.toMatchObject({code:'42501'})
      await actAs(database,ids.owner)
      await expect(database.query(resolve,[codes[0],hash,network])).rejects.toMatchObject({code:'42501'})
    } finally {await database.exec('reset role')}
    await database.exec('set role service_role')
    try{
      expect((await database.query(resolve,[codes[0],hash,network])).rows).toEqual([{allowed:true,login_email:emails[0]}])
      expect((await database.query(resolve,[codes[1],'f'.repeat(64),network])).rows).toEqual([{allowed:true,login_email:emails[1]}])
    }finally{await database.exec('reset role')}
    await database.query('select public.owner_set_staff_access($1,$2,false,$3)',[ids.lodgeOne,members[0].user,'Test suspension'])
    await database.exec('set role authenticated')
    try {
      expect((await database.query('select * from public.owner_staff_directory_v5($1)',[ids.lodgeOne])).rows).toContainEqual(expect.objectContaining({user_id:members[0].user,active:false,login_email:null}))
    }finally{await database.exec('reset role')}
    // The real-email branch must also be text. Simulate the Auth API email change.
    const realEmail='staff-real@example.test'
    await database.query('update auth.users set email=$1 where id=$2',[realEmail,members[1].user])
    await database.exec('set role authenticated')
    try {
      expect((await database.query('select * from public.owner_staff_directory_v5($1)',[otherLodge])).rows).toContainEqual(expect.objectContaining({user_id:members[1].user,login_id:codes[1],login_email:realEmail}))
    }finally{await database.exec('reset role')}
    expect((await database.query(resolve,[codes[0],hash,network])).rows).toEqual([{allowed:true,login_email:null}])
    await database.query('select public.owner_set_staff_access($1,$2,true,$3)',[ids.lodgeOne,members[0].user,'Test restore'])
    expect((await database.query(resolve,[codes[0],hash,network])).rows).toEqual([{allowed:true,login_email:emails[0]}])
    await database.query('select public.owner_delete_staff($1,$2)',[ids.lodgeOne,members[0].user])
    expect((await database.query(resolve,[codes[0],hash,network])).rows).toEqual([{allowed:true,login_email:null}])
    for(let n=0;n<8;n++)await database.query(resolve,[codes[0],hash,network])
    expect((await database.query(resolve,[codes[0],hash,network])).rows).toEqual([{allowed:false,login_email:null}])
  })

  it('processes guest QR check-in, verified payment, receipt and checkout without a guest account', async () => {
    const code=crypto.randomUUID();const payRequest=crypto.randomUUID()
    await actAs(database,ids.owner)
    const room=(await database.query<{id:string}>('select public.create_room($1,$2,$3,$4,$5) as id',[ids.lodgeOne,'Self-01','Standard',30000,crypto.randomUUID()])).rows[0].id
    await database.exec('set role authenticated')
    try {
      await database.query('select public.set_guest_access($1,true)',[ids.lodgeOne])
      await database.query('select public.set_guest_payment_instructions($1,$2)',[ids.lodgeOne,'Pay at reception'])
    } finally {await database.exec('reset role')}
    await actAs(database,'')
    await database.exec('set role anon')
    let request:string
    try {
      expect((await database.query<{removed:boolean}>("select to_regprocedure('public.guest_find_lodges(text)') is null as removed")).rows[0].removed).toBe(true)
      await expect(database.query('select public.guest_find_stay_lodge($1)',[crypto.randomUUID()])).rejects.toThrow(/not found or expired/i)
      const cat=(await database.query<{catalog:{enabled:boolean;rooms:{id:string}[]}}>('select public.guest_lodge_catalog($1,1) as catalog',[ids.lodgeOne])).rows[0].catalog
      expect(cat.enabled).toBe(true);expect(cat.rooms.some(r=>r.id===room)).toBe(true)
      const payload=JSON.stringify(intl({full_name:'Self Service Guest',phone:'+14155550123',id_type:'Passport',id_number:'SS-001'}))
      request=(await database.query<{id:string}>('select public.guest_submit_checkin($1,$2,$3,1,30000,$4::jsonb) as id',[ids.lodgeOne,code,room,payload])).rows[0].id
      const retry=(await database.query<{id:string}>('select public.guest_submit_checkin($1,$2,$3,1,30000,$4::jsonb) as id',[ids.lodgeOne,code,room,payload])).rows[0].id
      expect(retry).toBe(request)
      expect((await database.query<{id:string}>('select public.guest_find_stay_lodge($1) as id',[code])).rows[0].id).toBe(ids.lodgeOne)
      expect((await database.query<{status:{status:string}}>('select public.guest_stay_status($1,$2) as status',[ids.lodgeOne,code])).rows[0].status.status).toBe('PENDING')
      await expect(database.query('select public.guest_stay_status($1,$2)',[ids.lodgeTwo,code])).rejects.toThrow(/not found/i)
      await expect(database.query('select public.reception_review_guest_checkin($1,true)',[request])).rejects.toThrow(/permission denied/i)
      await expect(database.query('select public.guest_claim_payment($1,$2,$3,30000,$4,$5,false)',[ids.lodgeOne,code,payRequest,'M-Pesa','MPESA-123'])).rejects.toThrow(/approve/i)
    } finally { await database.exec('reset role') }
    const before=(await database.query<{status:string}>('select status from public.rooms where id=$1',[room])).rows[0]
    expect(before.status).toBe('Available')
    await actAs(database,ids.receptionistTwo)
    await database.exec('set role authenticated')
    try {await expect(database.query('select public.reception_review_guest_checkin($1,true)',[request!])).rejects.toThrow(/forbidden/i)} finally {await database.exec('reset role')}
    await actAs(database,ids.receptionist)
    await database.exec('set role authenticated')
    try {
      const queue=(await database.query<{q:{checkins:{id:string}[]}}>('select public.reception_guest_queue($1) as q',[ids.lodgeOne])).rows[0].q
      expect(queue.checkins.some(r=>r.id===request)).toBe(true)
      await database.query('select public.reception_review_guest_checkin($1,true)',[request!])
      await database.query('select public.reception_review_guest_checkin($1,true)',[request!])
    } finally {await database.exec('reset role')}
    await actAs(database,'');await database.exec('set role anon')
    let claim:string
    try{
      const approved=(await database.query<{s:{status:string;balance:number;payment_instructions:string}}>('select public.guest_stay_status($1,$2) as s',[ids.lodgeOne,code])).rows[0].s
      expect(approved.status).toBe('APPROVED');expect(approved.balance).toBe(30000);expect(approved.payment_instructions).toBe('Pay at reception')
      claim=(await database.query<{id:string}>('select public.guest_claim_payment($1,$2,$3,30000,$4,$5,true) as id',[ids.lodgeOne,code,payRequest,'M-Pesa','MPESA-123'])).rows[0].id
      const pending=(await database.query<{s:{payment_pending:boolean;paid:number;receipts:unknown[];checkout_requested:boolean}}>('select public.guest_stay_status($1,$2) as s',[ids.lodgeOne,code])).rows[0].s
      expect(pending.payment_pending).toBe(true);expect(pending.paid).toBe(0);expect(pending.receipts).toHaveLength(0);expect(pending.checkout_requested).toBe(true)
      await expect(database.query('select public.reception_review_guest_payment($1,true)',[claim])).rejects.toThrow(/permission denied/i)
    }finally{await database.exec('reset role')}
    const stay=(await database.query<{stay_id:string}>('select stay_id from private.guest_self_requests where id=$1',[request!])).rows[0].stay_id
    await actAs(database,ids.receptionist);await database.exec('set role authenticated')
    try{
      await expect(database.query('select public.reception_approve_guest_checkout($1)',[request!])).rejects.toThrow(/settle/i)
      await expect(database.query('select public.check_out($1)',[stay])).rejects.toThrow(/balance/i)
      await database.query('select public.reception_review_guest_payment($1,true)',[claim!])
      await database.query('select public.reception_review_guest_payment($1,true)',[claim!])
      await database.query('select public.reception_approve_guest_checkout($1)',[request!])
    }finally{await database.exec('reset role')}
    await actAs(database,'');await database.exec('set role anon')
    try{
      expect((await database.query<{id:string}>('select public.guest_find_stay_lodge($1) as id',[code])).rows[0].id).toBe(ids.lodgeOne)
      const final=(await database.query<{s:{status:string;paid:number;balance:number;receipts:{amount:number}[]}}>('select public.guest_stay_status($1,$2) as s',[ids.lodgeOne,code])).rows[0].s
      expect(final.status).toBe('CHECKED_OUT');expect(final.paid).toBe(30000);expect(final.balance).toBe(0);expect(final.receipts).toHaveLength(1);expect(final.receipts[0].amount).toBe(30000)
      await expect(database.query('select * from private.guest_self_requests')).rejects.toThrow(/permission denied/i)
    }finally{await database.exec('reset role')}
    expect((await database.query<{status:string}>('select status from public.rooms where id=$1',[room])).rows[0].status).toBe('Needs Cleaning')
  })

  it('registers a simple accompanying guest with capacity, quoted fees, and private details', async () => {
    const code=crypto.randomUUID()
    await actAs(database,ids.owner)
    const room=(await database.query<{id:string}>('select public.create_room($1,$2,$3,$4,$5) as id',[ids.lodgeOne,'Companion-01','Standard',30000,crypto.randomUUID()])).rows[0].id
    await database.query('select public.configure_room_capacity($1,1,5000)',[room])
    const primary={...intl({full_name:'Foreign Primary',phone:'+254700123456',id_type:'Passport',citizenship_iso:'KE',residence_iso:'KE',id_number:'PASSPORT-TEST',purpose:'Visit'}),foreigner:true}
    const companion={full_name:'Child Companion',phone:'',gender:'Female',citizenship_iso:'TZ',relationship:'Child'}
    const payload={...primary,companion,companion_rate:5000}
    const submit=(details:unknown,id=code)=>database.query<{id:string}>('select public.guest_submit_checkin($1,$2,$3,2,30000,$4::jsonb) as id',[ids.lodgeOne,id,room,JSON.stringify(details)])
    await actAs(database,'')
    await database.exec('set role anon')
    try {
      await expect(submit(payload)).rejects.toThrow(/capacity/i)
      await expect(submit({...payload,purpose:''})).rejects.toThrow(/purpose/i)
      await expect(submit({...payload,companion:{...companion,relationship:'Spouse'}})).rejects.toThrow(/mobile/i)
      await expect(database.query('select * from private.guest_self_requests')).rejects.toThrow(/permission denied/i)
    } finally {await database.exec('reset role')}
    await actAs(database,ids.owner)
    await database.query('select public.configure_room_capacity($1,2,5000)',[room])
    await actAs(database,'');await database.exec('set role anon')
    let request:string
    try{
      const catalog=(await database.query<{c:{rooms:{id:string;max_occupancy:number;additional_guest_charge:number}[]}}>('select public.guest_lodge_catalog($1,2) as c',[ids.lodgeOne])).rows[0].c
      expect(catalog.rooms.find(r=>r.id===room)).toMatchObject({max_occupancy:2,additional_guest_charge:5000})
      await expect(submit({...payload,companion_rate:0})).rejects.toThrow(/price/i)
      request=(await submit(payload)).rows[0].id
      expect((await submit(payload)).rows[0].id).toBe(request)
      const status=(await database.query<{s:{booked:number;balance:number;details?:unknown}}>('select public.guest_stay_status($1,$2) as s',[ids.lodgeOne,code])).rows[0].s
      expect(status).toMatchObject({booked:70000,balance:70000});expect(status.details).toBeUndefined()
    }finally{await database.exec('reset role')}
    await actAs(database,ids.receptionistTwo);await database.exec('set role authenticated')
    try {await expect(database.query('select public.reception_review_guest_checkin($1,true)',[request!])).rejects.toThrow(/forbidden/i)} finally {await database.exec('reset role')}
    await actAs(database,ids.receptionist);await database.exec('set role authenticated')
    try {
      const queue=(await database.query<{q:{checkins:{id:string;companion_rate:number;details:{companion:unknown}}[]}}>('select public.reception_guest_queue($1) as q',[ids.lodgeOne])).rows[0].q
      expect(queue.checkins.find(r=>r.id===request)).toMatchObject({companion_rate:5000,details:{companion}})
      await database.query('select public.reception_review_guest_checkin($1,true)',[request!])
      await database.query('select public.reception_review_guest_checkin($1,true)',[request!])
    }finally{await database.exec('reset role')}
    const stay=(await database.query<{stay_id:string;details:unknown}>('select stay_id,details from private.guest_self_requests where id=$1',[request!])).rows[0]
    expect(stay.details).toBeNull()
    const rows=(await database.query<{full_name:string;gender:string|null;id_number:string|null;relationship:string|null;guardian_contact:string|null}>('select g.full_name,g.gender,g.id_number,g.guardian_contact,sg.relationship from public.stay_guests sg join public.guests g on g.id=sg.guest_id where sg.stay_id=$1 order by sg.is_primary desc',[stay.stay_id])).rows
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({full_name:'Child Companion',gender:'Female',id_number:null,relationship:'Child',guardian_contact:'+254700123456'})
    const charge=(await database.query<{guest_count_at_checkin:number;additional_guest_charge_total:number}>('select guest_count_at_checkin,additional_guest_charge_total from public.stays where id=$1',[stay.stay_id])).rows[0]
    expect(charge).toMatchObject({guest_count_at_checkin:2,additional_guest_charge_total:10000})
    await actAs(database,'');await database.exec('set role anon')
    try {
      const status=(await database.query<{s:{status:string;booked:number;balance:number}}>('select public.guest_stay_status($1,$2) as s',[ids.lodgeOne,code])).rows[0].s
      expect(status).toMatchObject({status:'APPROVED',booked:70000,balance:70000})
    }finally{await database.exec('reset role')}
  })

  it('runs a multi-guest check-in with three guests and an initial payment', async () => {
    await actAs(database, ids.receptionist)
    const guests = JSON.stringify([
      guest({ full_name: 'Amina Primary', email: 'amina@example.test', id_number: 'A-1' }),
      intl({ full_name: 'Bwana Colleague', phone: '+255722111222', id_type: 'Passport', id_number: 'P-2', relationship: 'Colleague' }),
      intl({ full_name: 'Mtoto Dependant', phone: '', guardian_contact: '+255733444555', id_type: 'Passport', id_number: 'P-3', relationship: 'Child' })
    ])
    const res = await database.query<{ stay_id: string; payment_id: string }>(
      `select * from public.check_in_multi_guest($1, 2, $2::jsonb, 600, 'Cash', $3, $4)`,
      [ids.roomOne, guests, '11111111-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000002']
    )
    expect(res.rows[0].stay_id).toBeTruthy()
    expect(res.rows[0].payment_id).toBeTruthy()
    const active = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1 and checked_out_at is null`, [res.rows[0].stay_id])
    expect(Number(active.rows[0].count)).toBe(3)
    const primaries = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1 and is_primary and checked_out_at is null`, [res.rows[0].stay_id])
    expect(Number(primaries.rows[0].count)).toBe(1)
    const emailRow = await database.query<{ email: string | null }>(`select email from public.guests where full_name='Amina Primary' order by created_at desc limit 1`)
    expect(emailRow.rows[0].email).toBe('amina@example.test')
  })

  it('enforces room capacity at multi-guest check-in', async () => {
    await actAs(database, ids.receptionist)
    const four = JSON.stringify([guest({ id_number: 'C-1' }), guest({ id_number: 'C-2' }), guest({ id_number: 'C-3' }), guest({ id_number: 'C-4' })])
    await expect(database.query(`select * from public.check_in_multi_guest($1, 1, $2::jsonb, 0, null, $3, null)`, [ids.roomTwo, four, '22222222-0000-4000-8000-000000000001'])).rejects.toThrow(/capacity/i)
  })

  it('validates the mandatory mobile number (E.164)', async () => {
    await actAs(database, ids.receptionist)
    const bad = JSON.stringify([guest({ phone: '0700', id_number: 'M-1' })])
    await expect(database.query(`select * from public.check_in_multi_guest($1, 1, $2::jsonb, 0, null, $3, null)`, [ids.roomThree, bad, '22222222-0000-4000-8000-000000000002'])).rejects.toThrow(/mobile/i)
  })

  it('accepts an international guest without Tanzanian location fields', async () => {
    await actAs(database, ids.receptionist)
    const stay = await checkInOne(database, ids.roomFour, intl({ full_name: 'Foreign Visitor', phone: '+14155550100', id_type: 'Passport', id_number: 'US-9' }), '22222222-0000-4000-8000-000000000003')
    expect(stay).toBeTruthy()
  })

  it('rejects an invalid Tanzanian geographical hierarchy', async () => {
    await actAs(database, ids.receptionist)
    const badTz = JSON.stringify([guest({ id_number: 'T-1', district: 'Nonexistent District' })])
    await expect(database.query(`select * from public.check_in_multi_guest($1, 1, $2::jsonb, 0, null, $3, null)`, [ids.roomFive, badTz, '22222222-0000-4000-8000-000000000004'])).rejects.toThrow(/district/i)
  })

  it('blocks check-in into an occupied room', async () => {
    await actAs(database, ids.receptionist)
    const oneGuest = JSON.stringify([guest({ id_number: 'OCC-1' })])
    await expect(database.query(`select * from public.check_in_multi_guest($1, 1, $2::jsonb, 0, null, $3, null)`, [ids.roomOne, oneGuest, '33333333-0000-4000-8000-000000000001'])).rejects.toThrow(/check-in/i)
  })

  it('adds an accompanying guest to an existing stay and enforces capacity', async () => {
    await actAs(database, ids.receptionist)
    const stayId = await checkInOne(database, ids.roomSix, intl({ full_name: 'Solo Starter', phone: '+255700000001', id_number: 'SOLO-1' }), '44444444-0000-4000-8000-000000000001')
    const add = await database.query<{ add_guest_to_stay: string }>(
      `select public.add_guest_to_stay($1, $2::jsonb, $3)`,
      [stayId, JSON.stringify(intl({ full_name: 'Joining Guest', phone: '+255700000002', id_number: 'JOIN-1', relationship: 'Spouse' })), '44444444-0000-4000-8000-000000000002']
    )
    expect(add.rows[0].add_guest_to_stay).toBeTruthy()
    await expect(database.query(`select public.add_guest_to_stay($1, $2::jsonb, $3)`,
      [stayId, JSON.stringify(intl({ full_name: 'Third Guest', phone: '+255700000003', id_number: 'JOIN-2' })), '44444444-0000-4000-8000-000000000003']
    )).rejects.toThrow(/capacity/i)
  })

  it('checks out an accompanying guest independently and preserves history', async () => {
    await actAs(database, ids.receptionist)
    const stay = await database.query<{ id: string }>(`select id from public.stays where room_id=$1 and check_out is null`, [ids.roomSix])
    const accompanying = await database.query<{ id: string }>(`select id from public.stay_guests where stay_id=$1 and is_primary=false and checked_out_at is null limit 1`, [stay.rows[0].id])
    await database.query(`select public.checkout_guest($1)`, [accompanying.rows[0].id])
    const active = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1 and checked_out_at is null`, [stay.rows[0].id])
    expect(Number(active.rows[0].count)).toBe(1)
    const history = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1 and checked_out_at is not null`, [stay.rows[0].id])
    expect(Number(history.rows[0].count)).toBe(1)
  })

  it('refuses to check out the primary while other active guests remain', async () => {
    await actAs(database, ids.receptionist)
    const stay = await database.query<{ id: string }>(`select id from public.stays where room_id=$1 and check_out is null`, [ids.roomOne])
    const primary = await database.query<{ id: string }>(`select id from public.stay_guests where stay_id=$1 and is_primary and checked_out_at is null`, [stay.rows[0].id])
    await expect(database.query(`select public.checkout_guest($1)`, [primary.rows[0].id])).rejects.toThrow(/reassign/i)
  })

  it('reassigns the primary guest and keeps exactly one primary', async () => {
    await actAs(database, ids.receptionist)
    const stay = await database.query<{ id: string }>(`select id from public.stays where room_id=$1 and check_out is null`, [ids.roomOne])
    const accompanying = await database.query<{ guest_id: string }>(`select guest_id from public.stay_guests where stay_id=$1 and is_primary=false and checked_out_at is null limit 1`, [stay.rows[0].id])
    await database.query(`select public.reassign_primary_guest($1, $2)`, [stay.rows[0].id, accompanying.rows[0].guest_id])
    const primaries = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1 and is_primary and checked_out_at is null`, [stay.rows[0].id])
    expect(Number(primaries.rows[0].count)).toBe(1)
    const newPrimary = await database.query<{ guest_id: string }>(`select guest_id from public.stay_guests where stay_id=$1 and is_primary and checked_out_at is null`, [stay.rows[0].id])
    expect(newPrimary.rows[0].guest_id).toBe(accompanying.rows[0].guest_id)
  })

  it('records partial and full payments, blocks overpayment and duplicates', async () => {
    await actAs(database, ids.receptionist)
    const stayId = await checkInOne(database, ids.roomSeven, intl({ full_name: 'Payer', phone: '+255740000001', id_number: 'PAY-1' }), '55555555-0000-4000-8000-000000000001')
    const stay = await database.query<{ rate: string; nights: string }>(`select rate, nights from public.stays where id=$1`, [stayId])
    const booked = Number(stay.rows[0].rate) * Number(stay.rows[0].nights)
    const partial = await database.query<{ record_partial_payment: string }>(`select public.record_partial_payment($1, $2, 'Cash', $3)`, [stayId, Math.floor(booked / 2), '55555555-0000-4000-8000-000000000002'])
    expect(partial.rows[0].record_partial_payment).toBeTruthy()
    const full = await database.query<{ record_payment: string }>(`select public.record_payment($1, $2, 'M-Pesa', $3)`, [stayId, booked - Math.floor(booked / 2), '55555555-0000-4000-8000-000000000003'])
    expect(full.rows[0].record_payment).toBeTruthy()
    await expect(database.query(`select public.record_payment($1, 1, 'Cash', $2)`, [stayId, '55555555-0000-4000-8000-000000000004'])).rejects.toThrow(/amount/i)
    const before = await database.query<{ count: string }>(`select count(*) from public.payments where stay_id=$1`, [stayId])
    const dup = await database.query<{ record_payment: string }>(`select public.record_payment($1, $2, 'M-Pesa', $3)`, [stayId, booked - Math.floor(booked / 2), '55555555-0000-4000-8000-000000000003'])
    expect(dup.rows[0].record_payment).toBe(full.rows[0].record_payment)
    const after = await database.query<{ count: string }>(`select count(*) from public.payments where stay_id=$1`, [stayId])
    expect(Number(after.rows[0].count)).toBe(Number(before.rows[0].count))
  })

  it('recovers a payment after a lost response and rejects divergent retries', async () => {
    await actAs(database, ids.receptionist)
    const stayId = await checkInOne(database, ids.roomEight, intl({ full_name: 'Recover', phone: '+255740000002', id_number: 'REC-1' }), '66666666-0000-4000-8000-000000000001')
    const req = '77777777-0000-4000-8000-000000000001'
    const paid = await database.query<{ record_payment: string }>(`select public.record_payment($1, 50, 'Cash', $2)`, [stayId, req])
    const rec = await database.query<{ status: string; payment_id: string }>(`select * from public.recover_payment($1)`, [req])
    expect(rec.rows[0].status).toBe('SETTLED')
    expect(rec.rows[0].payment_id).toBe(paid.rows[0].record_payment)
    await expect(database.query(`select public.record_payment($1, 99, 'Cash', $2)`, [stayId, req])).rejects.toThrow(/already used/i)
  })

  it('issues an idempotent receipt with an immutable snapshot', async () => {
    await actAs(database, ids.receptionist)
    const stayId = await checkInOne(database, ids.roomNine, intl({ full_name: 'Receipt', phone: '+255740000003', id_number: 'RCP-1' }), '88888888-0000-4000-8000-000000000001')
    await database.query(`select public.record_payment($1, 100, 'Cash', $2)`, [stayId, '88888888-0000-4000-8000-000000000010'])
    const payment = await database.query<{ id: string }>(`select id from public.payments where stay_id=$1 order by received_at desc limit 1`, [stayId])
    const r1 = await database.query<{ create_internal_receipt: string }>(`select public.create_internal_receipt($1, $2)`, [payment.rows[0].id, '88888888-0000-4000-8000-000000000002'])
    const r2 = await database.query<{ create_internal_receipt: string }>(`select public.create_internal_receipt($1, $2)`, [payment.rows[0].id, '88888888-0000-4000-8000-000000000002'])
    expect(r2.rows[0].create_internal_receipt).toBe(r1.rows[0].create_internal_receipt)
    const receiptCount = await database.query<{ count: string }>(`select count(*) from public.receipts where payment_id=$1`, [payment.rows[0].id])
    expect(Number(receiptCount.rows[0].count)).toBe(1)
    const snap = await database.query<{ total_paid_at_issuance: string }>(`select total_paid_at_issuance from public.receipts where id=$1`, [r1.rows[0].create_internal_receipt])
    const issued = snap.rows[0].total_paid_at_issuance
    await database.query(`select public.record_payment($1, 50, 'Cash', $2)`, [stayId, '88888888-0000-4000-8000-000000000011'])
    const after = await database.query<{ total_paid_at_issuance: string }>(`select total_paid_at_issuance from public.receipts where id=$1`, [r1.rows[0].create_internal_receipt])
    expect(after.rows[0].total_paid_at_issuance).toBe(issued)
  })

  it('transfers a stay to another room preserving guests and payments', async () => {
    await actAs(database, ids.receptionist)
    const stayId = await checkInOne(database, ids.roomTen, intl({ full_name: 'Transfer', phone: '+255740000004', id_number: 'TRN-1' }), '99999999-0000-4000-8000-000000000001')
    await database.query(`select public.add_guest_to_stay($1, $2::jsonb, $3)`, [stayId, JSON.stringify(intl({ full_name: 'Transfer Two', phone: '+255740000005', id_number: 'TRN-2', relationship: 'Sibling' })), '99999999-0000-4000-8000-000000000002'])
    await database.query(`select public.record_payment($1, 50, 'Cash', $2)`, [stayId, '99999999-0000-4000-8000-000000000003'])
    const guestsBefore = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1`, [stayId])
    const paymentsBefore = await database.query<{ count: string }>(`select count(*) from public.payments where stay_id=$1`, [stayId])
    await database.query(`select public.transfer_room($1, $2, null, 'Upgraded room', $3)`, [stayId, ids.roomFive, '99999999-0000-4000-8000-000000000004'])
    const moved = await database.query<{ room_id: string }>(`select room_id from public.stays where id=$1`, [stayId])
    expect(moved.rows[0].room_id).toBe(ids.roomFive)
    const guestsAfter = await database.query<{ count: string }>(`select count(*) from public.stay_guests where stay_id=$1`, [stayId])
    const paymentsAfter = await database.query<{ count: string }>(`select count(*) from public.payments where stay_id=$1`, [stayId])
    expect(Number(guestsAfter.rows[0].count)).toBe(Number(guestsBefore.rows[0].count))
    expect(Number(paymentsAfter.rows[0].count)).toBe(Number(paymentsBefore.rows[0].count))
  })

  it('extends the transferred stay through the existing extend_stay RPC', async () => {
    await actAs(database, ids.receptionist)
    const stay = await database.query<{ id: string }>(`select id from public.stays where room_id=$1 and check_out is null`, [ids.roomFive])
    const newOut = new Date(Date.now() + 6 * 86400000).toISOString()
    await database.query(`select public.extend_stay($1, $2, $3)`, [stay.rows[0].id, newOut, 'aaaaaaaa-0000-4000-8000-000000000001'])
    const after = await database.query<{ nights: string }>(`select nights from public.stays where id=$1`, [stay.rows[0].id])
    expect(Number(after.rows[0].nights)).toBeGreaterThan(2)
  })

  it('runs the full refund workflow: request, authorize, settle, and reject', async () => {
    await actAs(database, ids.receptionist)
    const stay = await database.query<{ id: string }>(`select id from public.stays where room_id=$1`, [ids.roomSeven])
    const payment = await database.query<{ id: string }>(`select id from public.payments where stay_id=$1 order by received_at desc limit 1`, [stay.rows[0].id])
    // request both refunds as the receptionist (request_refund is RECEPTIONIST-scoped)
    const refund = await database.query<{ request_refund: string }>(`select public.request_refund($1, 10, 'GOODWILL', $2)`, [payment.rows[0].id, 'bbbbbbbb-0000-4000-8000-000000000001'])
    expect(refund.rows[0].request_refund).toBeTruthy()
    const r2 = await database.query<{ request_refund: string }>(`select public.request_refund($1, 5, 'OTHER', $2)`, [payment.rows[0].id, 'bbbbbbbb-0000-4000-8000-000000000003'])
    expect(r2.rows[0].request_refund).toBeTruthy()
    // authorize + settle + reject are LODGE_OWNER-scoped
    await actAs(database, ids.owner)
    await database.query(`select public.authorize_refund($1)`, [refund.rows[0].request_refund])
    await database.query(`select public.settle_refund($1, $2)`, [refund.rows[0].request_refund, 'bbbbbbbb-0000-4000-8000-000000000002'])
    const settled = await database.query<{ status: string }>(`select status from public.refunds where id=$1`, [refund.rows[0].request_refund])
    expect(settled.rows[0].status).toBe('SETTLED')
    await database.query(`select public.reject_refund($1, 'Not eligible')`, [r2.rows[0].request_refund])
    const rejected = await database.query<{ status: string }>(`select status from public.refunds where id=$1`, [r2.rows[0].request_refund])
    expect(rejected.rows[0].status).toBe('REJECTED')
  })

  it('opens and reconciles a staff shift', async () => {
    await actAs(database, ids.receptionist)
    const shift = await database.query<{ open_staff_shift: string }>(`select public.open_staff_shift(500, $1)`, ['cccccccc-0000-4000-8000-000000000001'])
    expect(shift.rows[0].open_staff_shift).toBeTruthy()
    const close = await database.query<{ difference: string }>(`select * from public.close_staff_shift($1, 600)`, [shift.rows[0].open_staff_shift])
    expect(close.rows[0].difference).toBeDefined()
  })

  it('rejects cross-lodge access by a receptionist of another lodge', async () => {
    await actAs(database, ids.receptionistTwo)
    const ci = await database.query<{ stay_id: string }>(
      `select * from public.check_in_multi_guest($1, 1, $2::jsonb, 0, null, $3, null)`,
      [ids.roomOtherLodge, JSON.stringify([intl({ full_name: 'Other Lodge Guest', phone: '+255760000001', id_number: 'OL-1' })]), 'dddddddd-0000-4000-8000-000000000001']
    )
    const otherStay = ci.rows[0].stay_id
    await actAs(database, ids.receptionist)
    await expect(database.query(`select public.add_guest_to_stay($1, $2::jsonb, $3)`,
      [otherStay, JSON.stringify(intl({ full_name: 'Intruder', phone: '+255760000002', id_number: 'OL-2' })), 'dddddddd-0000-4000-8000-000000000002']
    )).rejects.toThrow(/forbidden/i)
  })

  it('returns server-side aggregates from the reception dashboard', async () => {
    await actAs(database, ids.receptionist)
    const dash = await database.query<{ get_reception_dashboard: unknown }>(`select public.get_reception_dashboard()`)
    const json = dash.rows[0].get_reception_dashboard as Record<string, number | string | null>
    expect(typeof json.rooms).toBe('number')
    expect(typeof json.current_guests).toBe('number')
    expect(typeof json.outstanding_balances).toBe('number')
    expect(json.rooms as number).toBeGreaterThan(0)
  })
  it('keeps owner and receptionist IDs stable when changing lodges and blocks transfers during cash shifts', async () => {
    await actAs(database,ids.owner)
    const original=(await database.query<{code:string}>('select public.my_portal_login_id() as code')).rows[0].code
    expect(original).toMatch(/^T[0-9]{4}-OWN-[0-9]{3,}$/)
    const args=['Transfer Test Lodge','Fixture Owner','+255712345678',ids.ward,null,crypto.randomUUID()]
    const create='select public.owner_create_lodge($1,$2,$3,$4,$5,$6) as id'
    const target=(await database.query<{id:string}>(create,args)).rows[0].id
    expect((await database.query(create,args)).rows).toEqual([{id:target}])
    await database.query('select public.owner_select_lodge($1)',[target])
    expect((await database.query('select public.my_portal_login_id() as code')).rows).toEqual([{code:original}])
    const staff='30000000-0000-4000-8000-000000000097'
    const email='reception-'+'6'.repeat(32)+'@lodgeledger.invalid'
    const fingerprint='6'.repeat(64)
    await database.query("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),jsonb_build_object('owner_receptionist_fingerprint',$3::text))",[staff,email,fingerprint])
    const provision='select public.finish_owner_receptionist_account_v3($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as code'
    const staffArgs=[ids.owner,ids.lodgeOne,email,fingerprint,'Rotation Staff','Receptionist','','+255712345678','NIDA','TEST-9876']
    const alias=(await database.query<{code:string}>(provision,staffArgs)).rows[0].code
    await actAs(database,staff)
    const request=crypto.randomUUID()
    const shift=(await database.query<{id:string}>('select public.open_staff_shift_v2($1,0,$2) as id',[ids.lodgeOne,request])).rows[0].id
    await actAs(database,ids.owner)
    const transfer='select public.owner_transfer_receptionist($1,$2,$3)'
    await expect(database.query(transfer,[ids.lodgeOne,target,staff])).rejects.toThrow(/open cash shift/i)
    await actAs(database,staff)
    await database.query('select public.close_staff_shift($1,0)',[shift])
    await actAs(database,ids.owner)
    await database.query(transfer,[ids.lodgeOne,target,staff])
    await actAs(database,staff)
    expect((await database.query('select public.my_portal_login_id() as code')).rows).toEqual([{code:alias}])
    expect((await database.query("select private.allowed($1,array['RECEPTIONIST']::public.portal_role[]) as allowed",[ids.lodgeOne])).rows).toEqual([{allowed:false}])
    expect((await database.query("select private.allowed($1,array['RECEPTIONIST']::public.portal_role[]) as allowed",[target])).rows).toEqual([{allowed:true}])
    await expect(database.query('select public.open_staff_shift_v2($1,0,$2)',[ids.lodgeOne,crypto.randomUUID()])).rejects.toThrow(/assignment changed/i)
    await actAs(database,ids.owner)
    await database.query(transfer,[target,ids.lodgeOne,staff])
    await database.query('select public.owner_select_lodge($1)',[ids.lodgeOne])
    const realEmail='rotation-staff@example.test'
    await database.query('select public.authorize_owner_staff_email_change($1,$2,$3,$4)',[ids.owner,ids.lodgeOne,staff,realEmail])
    await database.query('update auth.users set email=$1 where id=$2',[realEmail,staff])
    await database.query('select public.sync_owner_staff_email($1,$2,$3,$4)',[ids.owner,ids.lodgeOne,staff,realEmail])
    expect((await database.query(provision,staffArgs)).rows).toEqual([{code:alias}])
    expect((await database.query('select * from public.resolve_receptionist_login($1,$2,$3)',[alias,'1'.repeat(64),'2'.repeat(64)])).rows).toEqual([{allowed:true,login_email:realEmail}])
    expect((await database.query('select * from public.resolve_receptionist_login($1,$2,$3)',[original,'3'.repeat(64),'4'.repeat(64)])).rows[0]).toMatchObject({allowed:true})
  })

  it('issues unique guest references and requires the matching private code for both check-in methods', async () => {
    await actAs(database,ids.owner)
    const newRoom=async(number:string)=>(await database.query<{id:string}>('select public.create_room($1,$2,$3,$4,$5) as id',[ids.lodgeOne,number,'Standard',30000,crypto.randomUUID()])).rows[0].id
    const room=await newRoom('801'),manual=await newRoom('802')
    await database.query('select public.set_guest_access($1,true)',[ids.lodgeOne])
    const first=crypto.randomUUID(),second=crypto.randomUUID(),third=crypto.randomUUID()
    const submit=async(code:string,phone:string,id:string)=>(await database.query<{ref:string}>('select public.guest_submit_checkin_v2($1,$2,$3,1,30000,$4::jsonb) as ref',[ids.lodgeOne,code,room,JSON.stringify(intl({phone,id_type:'Passport',id_number:id}))])).rows[0].ref
    await actAs(database,'');await database.exec('set role anon')
    try {
      const a=await submit(first,'+14155550801','REF-801A')
      expect(a).toMatch(/^T[0-9]{8}-R801$/)
      expect(await submit(first,'+14155550801','REF-801A')).toBe(a)
      const b=await submit(second,'+14155550802','REF-801B')
      expect(b).toBe(a+'-02')
      const find='select public.guest_find_stay_lodge_v2($1,$2) as id'
      expect((await database.query(find,[a,first])).rows).toEqual([{id:ids.lodgeOne}])
      await expect(database.query(find,[a,second])).rejects.toThrow(/invalid or expired/i)
      await expect(database.query(find,[a,third])).rejects.toThrow(/invalid or expired/i)
    } finally {await database.exec('reset role')}
    await actAs(database,ids.receptionist)
    const args=[manual,JSON.stringify([intl({phone:'+14155550803',id_type:'Passport',id_number:'REF-802'})]),crypto.randomUUID(),third]
    const checkin='select * from public.check_in_multi_guest_v2($1,1,$2::jsonb,0,null,$3,null,$4)'
    const result=(await database.query<{guest_reference:string}>(checkin,args)).rows[0]
    expect(result.guest_reference).toMatch(/^T[0-9]{8}-R802$/)
    expect((await database.query(checkin,args)).rows).toEqual([result])
    await actAs(database,'');await database.exec('set role anon')
    try {
      expect((await database.query('select public.guest_find_stay_lodge_v2($1,$2) as id',[result.guest_reference,third])).rows).toEqual([{id:ids.lodgeOne}])
      expect((await database.query('select public.guest_stay_status_v2($1,$2) as s',[ids.lodgeOne,third])).rows[0]).toMatchObject({s:{status:'APPROVED',guest_reference:result.guest_reference}})
    }finally{await database.exec('reset role')}
  })

  it('shows pending guest requests to the owner and staff, signals cross-client updates, and preserves lodge isolation', async () => {
    await actAs(database,ids.owner)
    const room=(await database.query<{id:string}>('select public.create_room($1,$2,$3,$4,$5) as id',[ids.lodgeOne,'901','Standard',30000,crypto.randomUUID()])).rows[0].id
    await database.query('select public.set_guest_access($1,true)',[ids.lodgeOne])
    const version=async() => Number((await database.query<{version:number}>('select version from public.lodge_sync_versions where lodge_id=$1',[ids.lodgeOne])).rows[0].version)
    const before=await version(), code=crypto.randomUUID()
    await actAs(database,'')
    await database.exec('set role anon')
    try {
      await database.query('select public.guest_submit_checkin_v2($1,$2,$3,1,30000,$4::jsonb)',[ids.lodgeOne,code,room,JSON.stringify(intl({full_name:'Owner Approved Guest',phone:'+14155550901',id_type:'Passport',id_number:'OWNER-LIVE-901'}))])
      await expect(database.query('select * from public.lodge_sync_versions')).rejects.toThrow(/permission denied/i)
    } finally {await database.exec('reset role')}
    expect(await version()).toBeGreaterThan(before)
    const request=(await database.query<{id:string}>('select id from private.guest_self_requests where room_id=$1',[room])).rows[0].id
    await actAs(database,ids.owner); await database.exec('set role authenticated')
    try {
      const inbox=(await database.query<{q:{checkins:{id:string}[]}}>('select public.reception_guest_queue_v2($1) as q',[ids.lodgeOne])).rows[0].q
      expect(inbox.checkins.some(x=>x.id===request)).toBe(true)
      const detailed=(await database.query<{q:{checkins:{id:string;details:{full_name:string;id_number:string}}[];history:unknown[]}}>('select public.reception_guest_inbox_v3($1,50) as q',[ids.lodgeOne])).rows[0].q
      expect(detailed.checkins.find(x=>x.id===request)?.details).toMatchObject({full_name:'Owner Approved Guest',id_number:'OWNER-LIVE-901'})
      await database.query('select public.reception_review_guest_checkin($1,true)',[request])
      const reviewed=(await database.query<{q:{checkins:{id:string}[];history:{id:string;kind:string;status:string;guest_reference:string;stay:{guest:string;phone:string;id_masked:string;booked:number;paid:number;balance:number}}[]}}>('select public.reception_guest_inbox_v3($1,50) as q',[ids.lodgeOne])).rows[0].q
      expect(reviewed.checkins.some(x=>x.id===request)).toBe(false)
      const recorded=reviewed.history.find(x=>x.id===request&&x.kind==='checkin')
      expect(recorded).toMatchObject({status:'APPROVED',stay:{guest:'Owner Approved Guest',phone:'+14155550901',id_masked:'•••• -901',booked:30000,paid:0,balance:30000}})
      expect(recorded?.guest_reference).toBeTruthy()
      expect(JSON.stringify(recorded)).not.toContain('OWNER-LIVE-901')
      expect(JSON.stringify(recorded)).not.toContain('code_hash')
    } finally {await database.exec('reset role')}
    const after=await version();expect(after).toBeGreaterThan(before)
    await actAs(database,ids.receptionistTwo); await database.exec('set role authenticated')
    try {
      expect((await database.query('select lodge_id from public.lodge_sync_versions where lodge_id=$1',[ids.lodgeOne])).rows).toHaveLength(0)
      await expect(database.query('select public.reception_guest_queue_v2($1)',[ids.lodgeOne])).rejects.toThrow(/forbidden/i)
      await expect(database.query('select public.reception_guest_inbox_v3($1,50)',[ids.lodgeOne])).rejects.toThrow(/forbidden/i)
      await expect(database.query('select private.guest_inbox_stay_summary($1,null)',[ids.lodgeOne])).rejects.toThrow(/permission denied/i)
      await expect(database.query('select public.reception_review_guest_checkin($1,true)',[request])).rejects.toThrow(/forbidden/i)
    } finally {await database.exec('reset role')}
    await actAs(database,ids.receptionist)
    expect((await database.query<{q:{checkins:{id:string}[]}}>('select public.reception_guest_queue_v2($1) as q',[ids.lodgeOne])).rows[0].q.checkins.some(x=>x.id===request)).toBe(false)
    const staffHistory=(await database.query<{q:{history:{id:string;status:string;stay:{guest:string}}[]}}>('select public.reception_guest_inbox_v3($1,50) as q',[ids.lodgeOne])).rows[0].q.history
    expect(staffHistory.find(x=>x.id===request)).toMatchObject({status:'APPROVED',stay:{guest:'Owner Approved Guest'}})
    await actAs(database,'')
    const claim=(await database.query<{id:string}>("select public.guest_claim_payment($1,$2,$3,30000,'M-Pesa','OWNER-LIVE-TXN',true) as id",[ids.lodgeOne,code,crypto.randomUUID()])).rows[0].id
    expect(await version()).toBeGreaterThan(after)
    await actAs(database,ids.owner)
    const paymentInbox=(await database.query<{q:{payments:{id:string;guest_reference:string;stay:{guest:string;balance:number}}[];checkouts:{id:string;stay:{guest:string}}[]}}>('select public.reception_guest_inbox_v3($1,50) as q',[ids.lodgeOne])).rows[0].q
    expect(paymentInbox.payments.find(x=>x.id===claim)).toMatchObject({stay:{guest:'Owner Approved Guest',balance:30000}})
    expect(paymentInbox.checkouts.find(x=>x.id===request)).toMatchObject({stay:{guest:'Owner Approved Guest'}})
    await database.query('select public.reception_review_guest_payment($1,true)',[claim])
    await database.query('select public.reception_approve_guest_checkout($1)',[request])
    const activity=(await database.query<{q:{history:{id:string;kind:string;status:string;receipt_code:string|null;stay:{paid:number;balance:number;check_out:string|null}}[]}}>('select public.reception_guest_inbox_v3($1,50) as q',[ids.lodgeOne])).rows[0].q.history
    expect(activity.find(x=>x.kind==='payment'&&x.id===claim)).toMatchObject({status:'APPROVED',stay:{paid:30000,balance:0}})
    expect(activity.find(x=>x.kind==='payment'&&x.id===claim)?.receipt_code).toBeTruthy()
    expect(activity.find(x=>x.kind==='checkout'&&x.id===request)?.stay.check_out).toBeTruthy()
    expect((await database.query<{q:{history:unknown[]}}>('select public.reception_guest_inbox_v3($1,1) as q',[ids.lodgeOne])).rows[0].q.history).toHaveLength(1)
    const ledger=(await database.query('select * from public.owner_stay_ledger_v2($1,100)',[ids.lodgeOne])).rows
    expect(ledger.some(r=>r.guest_name==='Owner Approved Guest'&&r.check_out!=null&&String(r.paid)==='30000')).toBe(true)
    await actAs(database,'')
    expect((await database.query('select public.guest_stay_status_v2($1,$2) as s',[ids.lodgeOne,code])).rows[0]).toMatchObject({s:{status:'CHECKED_OUT',balance:0,paid:30000}})
  })

  it('reports live scoped Tanzania date totals and rejects receptionist and foreign lodge access', async()=>{
    await actAs(database,ids.owner)
    const r=(await database.query<{data:{lodges:{lodge_id:string;staff:number;collected:number}[];daily:{day:string}[]}}>("select public.owner_period_report(null,'2026-12-01','2027-01-01') as data")).rows[0].data
    expect(r.lodges.some(l=>l.lodge_id===ids.lodgeOne)).toBe(true)
    expect(r.lodges.some(l=>l.lodge_id===ids.lodgeTwo)).toBe(false)
    expect(r.daily).toHaveLength(31)
    expect(r.daily[0].day).toBe('2026-12-01')
    const live=(await database.query<{data:{lodges:{lodge_id:string;collected:number;staff:number}[]}}>("select public.owner_period_report($1,(now() at time zone 'Africa/Dar_es_Salaam')::date,(now() at time zone 'Africa/Dar_es_Salaam')::date+1) as data",[ids.lodgeOne])).rows[0].data.lodges[0]
    const cash=(await database.query<{amount:number}>("select coalesce(sum(amount),0) amount from public.payments where lodge_id=$1 and (received_at at time zone 'Africa/Dar_es_Salaam')::date=(now() at time zone 'Africa/Dar_es_Salaam')::date",[ids.lodgeOne])).rows[0]
    expect(Number(live.collected)).toBe(Number(cash.amount))
    expect(Number(live.collected)).toBeGreaterThan(0)
    expect(Number(live.staff)).toBeGreaterThan(0)
    await expect(database.query("select public.owner_period_report($1,'2026-12-01','2027-01-01')",[ids.lodgeTwo])).rejects.toThrow(/owner access/)
    await expect(database.query("select public.owner_period_report(null,'2020-01-01','2027-01-01')")).rejects.toThrow(/date range/)
    await actAs(database,ids.receptionist)
    await expect(database.query("select public.owner_period_report(null,'2026-12-01','2027-01-01')")).rejects.toThrow(/owner access/)
  })
  it('archives only completed stays, keeps payments, and stores internal guest reports idempotently',async()=>{
    await actAs(database,ids.owner)
    const stay=(await database.query<{id:string}>("select s.id from public.stays s join public.guests g on g.id=s.guest_id where g.full_name='Owner Approved Guest' and s.lodge_id=$1",[ids.lodgeOne])).rows[0].id
    const active=(await database.query<{id:string}>("select id from public.stays where lodge_id=$1 and check_out is null limit 1",[ids.lodgeOne])).rows[0]?.id
    if(active)await expect(database.query('select public.owner_set_stay_archived($1,$2,true)',[ids.lodgeOne,active])).rejects.toThrow(/completed stays/)
    const request=crypto.randomUUID()
    for(let i=0;i<2;i++)await database.query('select public.owner_report_guest($1,$2,$3,$4)',[ids.lodgeOne,stay,'Internal test report',request])
    await database.query('select public.owner_set_stay_archived($1,$2,true)',[ids.lodgeOne,stay])
    const archived=(await database.query('select * from public.owner_stay_ledger_v3($1,true,100)',[ids.lodgeOne])).rows
    expect(archived.find(r=>r.stay_id===stay)).toMatchObject({latest_report:'Internal test report'})
    expect(Number(archived.find(r=>r.stay_id===stay)?.report_count)).toBe(1)
    expect(Number(archived.find(r=>r.stay_id===stay)?.paid)).toBe(30000)
    expect((await database.query('select * from public.owner_stay_ledger_v3($1,false,100)',[ids.lodgeOne])).rows.some(r=>r.stay_id===stay)).toBe(false)
    await database.query('select public.owner_set_stay_archived($1,$2,false)',[ids.lodgeOne,stay])
    expect((await database.query('select * from public.owner_stay_ledger_v3($1,false,100)',[ids.lodgeOne])).rows.some(r=>r.stay_id===stay)).toBe(true)
    await actAs(database,ids.receptionist)
    await expect(database.query('select public.owner_report_guest($1,$2,$3,$4)',[ids.lodgeOne,stay,'Forbidden report',crypto.randomUUID()])).rejects.toThrow(/owner access/)
  })
  it('edits and closes empty lodges without deleting them and blocks closure of an active lodge',async()=>{
    await actAs(database,ids.owner)
    await expect(database.query('select public.owner_archive_lodge($1)',[ids.lodgeOne])).rejects.toThrow(/active stays|receptionists/)
    const id=(await database.query<{id:string}>('select public.owner_create_lodge($1,$2,$3,$4,$5,$6) id',['Archive fixture','Owner Fixture','+255712345678',ids.ward,'Archive street',crypto.randomUUID()])).rows[0].id
    await database.query('select public.owner_update_lodge_details($1,$2,$3,$4,$5)',[id,'Updated archive lodge','Updated owner','+255712345678','New address'])
    await database.query('select public.owner_select_lodge($1)',[id])
    await database.query('select public.owner_archive_lodge($1)',[id])
    const archived=(await database.query('select name,status,guest_self_service_enabled from public.lodges where id=$1',[id])).rows[0]
    expect(archived).toMatchObject({name:'Updated archive lodge',status:'DISABLED',guest_self_service_enabled:false})
    await expect(database.query('select public.owner_select_lodge($1)',[id])).rejects.toThrow(/owner access/)
    const selected=(await database.query('select lodge_id from public.profiles where user_id=$1',[ids.owner])).rows[0].lodge_id
    expect(selected).not.toBe(id)
    await database.query('select public.owner_update_my_profile($1,$2)',['Updated owner profile','+255712345679'])
    expect((await database.query('select full_name,phone from public.profiles where user_id=$1',[ids.owner])).rows[0]).toMatchObject({full_name:'Updated owner profile',phone:'+255712345679'})
  })

  it('keeps declined and expired guest history without leaking their temporary identities',async()=>{
    await actAs(database,ids.owner)
    const room=(await database.query<{id:string}>('select public.create_room($1,$2,$3,$4,$5) as id',[ids.lodgeOne,'902','Standard',25000,crypto.randomUUID()])).rows[0].id
    await database.query('select public.set_guest_access($1,true)',[ids.lodgeOne])
    await actAs(database,'')
    const code=crypto.randomUUID()
    await database.query('select public.guest_submit_checkin_v2($1,$2,$3,1,25000,$4::jsonb)',[ids.lodgeOne,code,room,JSON.stringify(intl({full_name:'Decline private identity',phone:'+14155550902',id_type:'Passport',id_number:'PRIVATE-902'}))])
    const request=(await database.query<{id:string}>('select id from private.guest_self_requests where room_id=$1',[room])).rows[0].id
    await actAs(database,ids.owner)
    await database.query('select public.reception_review_guest_checkin($1,false)',[request])
    const reviewed=(await database.query<{q:{history:{id:string;kind:string;status:string;stay:unknown}[]}}>('select public.reception_guest_inbox_v3($1,100) as q',[ids.lodgeOne])).rows[0].q
    const declined=reviewed.history.find(x=>x.id===request)
    expect(declined).toMatchObject({status:'DECLINED',stay:null})
    expect(JSON.stringify(declined)).not.toContain('Decline private identity')
    expect(JSON.stringify(declined)).not.toContain('PRIVATE-902')
    await actAs(database,'')
    await database.query('select public.guest_submit_checkin_v2($1,$2,$3,1,25000,$4::jsonb)',[ids.lodgeOne,crypto.randomUUID(),room,JSON.stringify(intl({full_name:'Expired private identity',phone:'+14155550903',id_type:'Passport',id_number:'PRIVATE-903'}))])
    const expiry=(await database.query<{id:string}>("update private.guest_self_requests set expires_at=now()-interval '1 minute' where room_id=$1 and status='PENDING' returning id",[room])).rows[0].id
    await actAs(database,ids.owner)
    const expired=(await database.query<{q:{history:{id:string;status:string;stay:unknown}[]}}>('select public.reception_guest_inbox_v3($1,100) as q',[ids.lodgeOne])).rows[0].q.history.find(x=>x.id===expiry)
    expect(expired).toMatchObject({status:'EXPIRED',stay:null})
    expect(JSON.stringify(expired)).not.toContain('Expired private identity')
    await actAs(database,'');await database.exec('set role anon')
    try{await expect(database.query('select public.reception_guest_inbox_v3($1,50)',[ids.lodgeOne])).rejects.toThrow(/permission denied/i)}
    finally{await database.exec('reset role')}
  })

})
