import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

const ids = {
  lodgeOne: '10000000-0000-4000-8000-000000000001',
  lodgeTwo: '10000000-0000-4000-8000-000000000002',
  roomOne: '20000000-0000-4000-8000-000000000001',
  roomTwo: '20000000-0000-4000-8000-000000000002',
  roomOtherLodge: '20000000-0000-4000-8000-000000000003',
  roomAtomicFailure: '20000000-0000-4000-8000-000000000004',
  receptionist: '30000000-0000-4000-8000-000000000001',
  owner: '30000000-0000-4000-8000-000000000002',
  council: '30000000-0000-4000-8000-000000000003',
  tra: '30000000-0000-4000-8000-000000000004',
  admin: '30000000-0000-4000-8000-000000000005',
  ownerApplicant: '30000000-0000-4000-8000-000000000006',
  assignedCouncil: '30000000-0000-4000-8000-000000000007',
  invitedOfficer: '30000000-0000-4000-8000-000000000008',
  unverifiedOwner: '30000000-0000-4000-8000-000000000009'
}

describe('Historical platform migration compatibility (before owner/reception cutover)', () => {
  let database: PGlite

  beforeAll(async () => {
    database = new PGlite()
    await database.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create table auth.users(
        id uuid primary key,
        email text unique,
        email_confirmed_at timestamptz,
        raw_app_meta_data jsonb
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
      create schema if not exists cron;
      create table if not exists cron.job(
        jobid bigint primary key,
        jobname text unique not null,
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
          set schedule = excluded.schedule,
              command = excluded.command,
              active = true
        returning jobid into v_id;
        return v_id;
      end $$;
    `)

    const migrationFiles = (await readdir(join(process.cwd(), 'supabase', 'migrations')))
      .filter(file => file.endsWith('.sql') && file < '20261226000100_owner_reception_only.sql')
      .sort()
    for (const migration of migrationFiles) {
      const source = await readFile(join(process.cwd(), 'supabase', 'migrations', migration), 'utf8')
      await database.exec(source)
    }

    await database.exec(`
      insert into public.lodges(id,name,owner_name,region,district,council,ward,tin,license_no) values
        ('${ids.lodgeOne}','Test Lodge','Test Owner','Test Region','Test District','Test Council','Central','900-111-001','TEST-001'),
        ('${ids.lodgeTwo}','Other Lodge','Other Owner','Other Region','Other District','Other Council','North','900-111-002','TEST-002');
      insert into public.rooms(id,lodge_id,number,room_type,rate) values
        ('${ids.roomOne}','${ids.lodgeOne}','101','Single',1000),
        ('${ids.roomTwo}','${ids.lodgeOne}','102','Double',1000),
        ('${ids.roomOtherLodge}','${ids.lodgeTwo}','101','Single',1000),
        ('${ids.roomAtomicFailure}','${ids.lodgeOne}','103','Single',1000);
      insert into auth.users(id,email,email_confirmed_at) values
        ('${ids.receptionist}','reception@example.test',now()),
        ('${ids.owner}','owner@example.test',now()),
        ('${ids.council}','council@example.test',now()),
        ('${ids.tra}','tra@example.test',now()),
        ('${ids.admin}','admin@example.test',now()),
        ('${ids.ownerApplicant}','pending@example.test',now()),
        ('${ids.assignedCouncil}','assigned-council@example.test',now());
      insert into public.profiles(user_id,role,lodge_id,email,email_verified) values
        ('${ids.receptionist}','RECEPTIONIST','${ids.lodgeOne}','reception@example.test',true),
        ('${ids.owner}','LODGE_OWNER','${ids.lodgeOne}','owner@example.test',true);
      insert into public.profiles(user_id,role,region,council,email,email_verified) values
        ('${ids.council}','COUNCIL_OFFICER','Test Region','Test Council','council@example.test',true);
      insert into public.profiles(user_id,role,region,email,email_verified) values
        ('${ids.tra}','TRA_OFFICER','Test Region','tra@example.test',true);
      insert into public.profiles(user_id,role,lodge_id,account_status,email,email_verified,full_name) values
        ('${ids.ownerApplicant}','LODGE_OWNER',null,'PENDING_APPROVAL','pending@example.test',true,'Pending Owner');
      insert into public.profiles(user_id,role,region,council,district) values
        ('${ids.assignedCouncil}','COUNCIL_OFFICER','Test Region','Test Council','Test District');
      insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values
        ('${ids.lodgeOne}','${ids.receptionist}','RECEPTIONIST','${ids.receptionist}'),
        ('${ids.lodgeOne}','${ids.owner}','LODGE_OWNER','${ids.owner}');
      insert into public.geographic_jurisdictions(id,level,name) values
        ('60000000-0000-4000-8000-000000000001','REGION','Test Region'),
        ('60000000-0000-4000-8000-000000000002','REGION','Other Region');
      insert into public.geographic_jurisdictions(id,parent_id,level,name) values
        ('60000000-0000-4000-8000-000000000005','60000000-0000-4000-8000-000000000001','DISTRICT','Test District'),
        ('60000000-0000-4000-8000-000000000006','60000000-0000-4000-8000-000000000002','DISTRICT','Other District');
      insert into public.geographic_jurisdictions(id,parent_id,level,name) values
        ('60000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000005','COUNCIL','Test Council'),
        ('60000000-0000-4000-8000-000000000004','60000000-0000-4000-8000-000000000006','COUNCIL','Other Council');
      insert into public.geographic_jurisdictions(id,parent_id,level,name) values
        ('60000000-0000-4000-8000-000000000007','60000000-0000-4000-8000-000000000003','WARD','Central'),
        ('60000000-0000-4000-8000-000000000008','60000000-0000-4000-8000-000000000004','WARD','North');
      update public.lodges set jurisdiction_id = '60000000-0000-4000-8000-000000000007'
      where id = '${ids.lodgeOne}';
      update public.lodges set jurisdiction_id = '60000000-0000-4000-8000-000000000008'
      where id = '${ids.lodgeTwo}';
      insert into public.government_institutions(id,name,institution_type,verified) values
        ('70000000-0000-4000-8000-000000000001','Test Council Office','COUNCIL',true);
      insert into public.government_officer_assignments(
        user_id,institution_id,jurisdiction_id,employee_number,job_title,active
      ) values (
        '${ids.council}','70000000-0000-4000-8000-000000000001',
        '60000000-0000-4000-8000-000000000003','EMP-1','Council Officer',true
      );
      insert into public.tra_offices(id,name,region) values
        ('80000000-0000-4000-8000-000000000001','Test TRA Office','Test Region');
      insert into public.tra_officer_assignments(
        user_id,office_id,jurisdiction_id,employee_number,job_title,active
      ) values (
        '${ids.tra}','80000000-0000-4000-8000-000000000001',
        '60000000-0000-4000-8000-000000000001','TRA-1','Tax Officer',true
      );
      insert into auth.users(id,email) values
        ('${ids.invitedOfficer}','invited-officer@example.test');
      insert into public.profiles(user_id,role,region,account_status,email,full_name,created_by) values
        ('${ids.invitedOfficer}','TRA_OFFICER','Test Region','PENDING_VERIFICATION',
          'invited-officer@example.test','Invited Officer','${ids.owner}');
      insert into public.user_invitations(
        auth_user_id,email,intended_role,created_by,idempotency_key,request_fingerprint,expires_at
      ) values (
        '${ids.invitedOfficer}','invited-officer@example.test','TRA_OFFICER','${ids.owner}',
        '90000000-0000-4000-8000-000000000001',repeat('a',64),now() + interval '7 days'
      );
      update auth.users set email_confirmed_at = now() where id = '${ids.invitedOfficer}';
      insert into auth.users(id,email) values
        ('${ids.unverifiedOwner}','new-owner@example.test');
      insert into public.profiles(user_id,role,account_status,email,full_name,created_by) values
        ('${ids.unverifiedOwner}','LODGE_OWNER','PENDING_VERIFICATION',
          'new-owner@example.test','New Owner','${ids.owner}');
      update auth.users set email_confirmed_at = now() where id = '${ids.unverifiedOwner}';
    `)
  }, 120_000)

  afterAll(async () => {
    await database.close()
  })

  it('enforces tenant boundaries and makes core financial workflows idempotent', async () => {
    const privileges = await database.query<{
      anon_read: boolean
      authenticated_write: boolean
      anon_rpc: boolean
      owner_name: boolean
      lodge_phone: boolean
    }>(`
      select
        has_table_privilege('anon','public.reservations','SELECT') as anon_read,
        has_table_privilege('authenticated','public.reservations','INSERT') as authenticated_write,
        has_function_privilege('anon','public.create_reservation(uuid,text,text,timestamptz,timestamptz,uuid)','EXECUTE') as anon_rpc,
        has_column_privilege('authenticated','public.lodges','owner_name','SELECT') as owner_name,
        has_column_privilege('authenticated','public.lodges','phone','SELECT') as lodge_phone
    `)
    expect(privileges.rows[0]).toEqual({
      anon_read: false,
      authenticated_write: false,
      anon_rpc: false,
      owner_name: false,
      lodge_phone: false
    })

    await database.exec('set role service_role')
    const bootstrapped = await database.query<{ user_id: string }>(`
      select public.bootstrap_system_admin(
        '${ids.admin}', 'admin@example.test', 'Test Administrator'
      ) as user_id
    `)
    expect(bootstrapped.rows[0].user_id).toBe(ids.admin)
    await database.exec('reset role')
    const bootstrapAccess = await database.query<{ authenticated_can_bootstrap: boolean }>(`
      select has_function_privilege(
        'authenticated',
        'public.bootstrap_system_admin(uuid,text,text)',
        'EXECUTE'
      ) as authenticated_can_bootstrap
    `)
    expect(bootstrapAccess.rows[0].authenticated_can_bootstrap).toBe(false)

    const rls = await database.query<{ count: number }>(`
      select count(*)::int as count
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in (
          'staff_members','reservations','reservation_contacts','stay_extensions','room_tasks',
          'payment_adjustments','refunds','receipts','staff_shifts','expenses','revenue_ledger',
          'municipal_levy_assessments','municipal_levy_collections','compliance_records',
          'audit_notices','notifications','lodge_documents'
        )
        and c.relrowsecurity
    `)
    expect(rls.rows[0].count).toBe(17)
    const adminRls = await database.query<{ count: number }>(`
      select count(*)::int as count
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in (
          'geographic_jurisdictions','government_institutions','government_officer_assignments',
          'tra_offices','tra_officer_assignments','lodge_ownership','lodge_memberships',
          'permissions','role_permissions','user_permissions','user_invitations',
          'owner_registration_applications','business_verification_documents','approval_history',
          'account_suspension_history','application_settings','feature_flags','platform_announcements',
          'notification_templates','system_health_events','administrative_audit_logs',
          'system_admin_grant_requests','bootstrap_records'
        )
        and c.relrowsecurity
    `)
    expect(adminRls.rows[0].count).toBe(23)

    const publicBuckets = await database.query<{ count: number }>(`
      select count(*)::int as count from storage.buckets where public
    `)
    expect(publicBuckets.rows[0].count).toBe(0)
    const registrationBucket = await database.query<{
      public: boolean
      file_size_limit: string
      allowed_mime_types: string[]
    }>(`
      select public, file_size_limit::text, allowed_mime_types
      from storage.buckets where id = 'owner-registration-documents'
    `)
    expect(registrationBucket.rows[0]).toEqual({
      public: false,
      file_size_limit: '10485760',
      allowed_mime_types: ['application/pdf', 'image/png', 'image/jpeg']
    })
    const verifiedInvite = await database.query<{
      account_status: string
      email_verified: boolean
      invitation_status: string
    }>(`
      select p.account_status, p.email_verified, i.status as invitation_status
      from public.profiles p
      join public.user_invitations i on i.auth_user_id = p.user_id
      where p.user_id = $1
    `, [ids.invitedOfficer])
    expect(verifiedInvite.rows[0]).toEqual({
      account_status: 'ACTIVE',
      email_verified: true,
      invitation_status: 'ACCEPTED'
    })
    const verifiedOwner = await database.query<{
      account_status: string
      email_verified: boolean
    }>(`
      select account_status, email_verified from public.profiles where user_id = $1
    `, [ids.unverifiedOwner])
    expect(verifiedOwner.rows[0]).toEqual({
      account_status: 'PENDING_APPROVAL',
      email_verified: true
    })

    await database.exec('set role authenticated')
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.receptionist])
    const shift = await database.query<{ id: string }>(`
      select public.open_staff_shift(100, '40000000-0000-4000-8000-000000000001') as id
    `)

    const reservationIn = new Date(Date.now() + 30 * 86_400_000).toISOString()
    const reservationOut = new Date(Date.now() + 33 * 86_400_000).toISOString()
    const reservationSql = `
      select public.create_reservation(
        '${ids.roomOne}', 'Fictional Guest', '+255700000001',
        '${reservationIn}', '${reservationOut}', '40000000-0000-4000-8000-000000000002'
      ) as id
    `
    const reservation = await database.query<{ id: string }>(reservationSql)
    const repeatedReservation = await database.query<{ id: string }>(reservationSql)
    expect(repeatedReservation.rows[0].id).toBe(reservation.rows[0].id)
    const contactCount = await database.query<{ count: number }>(`
      select count(*)::int as count from public.reservation_contacts
    `)
    expect(contactCount.rows[0].count).toBe(1)

    await expectSqlError(database, `
      select public.create_reservation(
        '${ids.roomOne}', 'Another Guest', null, '${reservationIn}', '${reservationOut}',
        '40000000-0000-4000-8000-000000000003'
      )
    `, 'already reserved')
    await expectSqlError(database, `
      select public.create_reservation(
        '${ids.roomOtherLodge}', 'Cross Tenant', null, '${reservationIn}', '${reservationOut}',
        '40000000-0000-4000-8000-000000000004'
      )
    `, 'Forbidden')

    await expectSqlError(database, `
      select * from public.check_in_with_payment(
        '${ids.roomOne}', 'Blocked Guest', null, 'NIDA', 'ID-1', null, 'TZ', null, 45,
        '40000000-0000-4000-8000-000000000005', 100, 'Cash',
        '40000000-0000-4000-8000-000000000006'
      )
    `, 'reserved')
    const failedCheckIn = await database.query<{
      guests: number
      stays: number
      room_status: string
    }>(`
      select
        (select count(*)::int from public.guests) as guests,
        (select count(*)::int from public.stays) as stays,
        (select status from public.rooms where id = '${ids.roomOne}') as room_status
    `)
    expect(failedCheckIn.rows[0]).toEqual({ guests: 0, stays: 0, room_status: 'Available' })

    await expectSqlError(database, `
      select public.create_internal_receipt(
        '00000000-0000-4000-8000-000000000000',
        '40000000-0000-4000-8000-000000000012'
      )
    `, 'Forbidden')

    await expectSqlError(database, `
      select * from public.check_in_with_payment(
        '${ids.roomAtomicFailure}', 'Rollback Guest', null, 'NIDA', 'ROLLBACK-ID',
        null, 'Tanzania', null, 1, '40000000-0000-4000-8000-000000000013',
        5000, 'Cash', '40000000-0000-4000-8000-000000000014'
      )
    `, 'Invalid payment amount')
    const atomicRollback = await database.query<{
      guests: number
      stays: number
      payments: number
      room_status: string
    }>(`
      select
        (select count(*)::int from public.guests) as guests,
        (select count(*)::int from public.stays) as stays,
        (select count(*)::int from public.payments) as payments,
        (select status from public.rooms where id = '${ids.roomAtomicFailure}') as room_status
    `)
    expect(atomicRollback.rows[0]).toEqual({
      guests: 0,
      stays: 0,
      payments: 0,
      room_status: 'Available'
    })

    const checkInSql = `
      select * from public.check_in_with_payment(
        '${ids.roomTwo}', 'Fictional Guest', '+255700000002', 'NIDA', 'TEST-ID-002',
        'Dar es Salaam', 'Tanzania', 'Business', 2, '40000000-0000-4000-8000-000000000007',
        1000, 'Cash', '40000000-0000-4000-8000-000000000008'
      )
    `
    const checkIn = await database.query<{ stay_id: string; payment_id: string }>(checkInSql)
    const repeatedCheckIn = await database.query<{ stay_id: string; payment_id: string }>(checkInSql)
    expect(repeatedCheckIn.rows[0]).toEqual(checkIn.rows[0])

    const collectionStayId = checkIn.rows[0].stay_id
    const balanceRow = await database.query<{ balance: number }>(`
      select (s.rate * s.nights - coalesce((select sum(p.amount) from public.payments p where p.stay_id = s.id), 0))::int as balance
      from public.stays s where s.id = $1
    `, [collectionStayId])
    const balanceDue = balanceRow.rows[0].balance
    expect(balanceDue).toBeGreaterThan(1)
    const partialSql = `select public.record_partial_payment('${collectionStayId}', 1, 'M-Pesa', '40000000-0000-4000-8000-000000000021') as id`
    const partialPayment = await database.query<{ id: string }>(partialSql)
    const retriedPartial = await database.query<{ id: string }>(partialSql)
    expect(retriedPartial.rows[0].id).toBe(partialPayment.rows[0].id)
    const settlingSql = `select public.record_partial_payment('${collectionStayId}', ${balanceDue - 1}, 'Bank transfer', '40000000-0000-4000-8000-000000000022') as id`
    const settlingPayment = await database.query<{ id: string }>(settlingSql)
    const retriedSettling = await database.query<{ id: string }>(settlingSql)
    expect(retriedSettling.rows[0].id).toBe(settlingPayment.rows[0].id)
    await expectSqlError(database, `
      select public.record_partial_payment('${collectionStayId}', 1, 'M-Pesa', '40000000-0000-4000-8000-000000000023')
    `, 'no outstanding balance')
    await expectSqlError(database, `
      select public.record_partial_payment('${collectionStayId}', 2, 'Bank transfer', '40000000-0000-4000-8000-000000000022')
    `, 'Request id was already used')

    const receiptSql = `select public.create_internal_receipt('${checkIn.rows[0].payment_id}', '40000000-0000-4000-8000-000000000024') as id`
    const collectionReceipt = await database.query<{ id: string }>(receiptSql)
    const retriedCollectionReceipt = await database.query<{ id: string }>(receiptSql)
    expect(retriedCollectionReceipt.rows[0].id).toBe(collectionReceipt.rows[0].id)
    const receiptCode = await database.query<{ receipt_code: string }>(`
      select receipt_code from public.receipts where id = $1
    `, [collectionReceipt.rows[0].id])
    expect(receiptCode.rows[0].receipt_code).toMatch(/^INTERNAL-[0-9A-F]{10}$/)

    const stay = await database.query<{ expected_out: Date }>(`
      select expected_out from public.stays where id = $1
    `, [checkIn.rows[0].stay_id])
    const extendedOut = new Date(stay.rows[0].expected_out.getTime() + 86_400_000).toISOString()
    const extendStaySql = `
      select public.extend_stay(
        '${checkIn.rows[0].stay_id}', '${extendedOut}',
        '40000000-0000-4000-8000-000000000015'
      ) as id
    `
    const extension = await database.query<{ id: string }>(extendStaySql)
    const repeatedExtension = await database.query<{ id: string }>(extendStaySql)
    expect(repeatedExtension.rows[0].id).toBe(extension.rows[0].id)
    await expectSqlError(database, `
      select public.create_reservation(
        '${ids.roomTwo}', 'Overlapping Guest', null, '${stay.rows[0].expected_out.toISOString()}',
        '${new Date(Date.parse(extendedOut) + 86_400_000).toISOString()}',
        '40000000-0000-4000-8000-000000000016'
      )
    `, 'already reserved')

    const paymentId = checkIn.rows[0].payment_id
    const refund = await database.query<{ id: string }>(`
      select public.request_refund(
        '${paymentId}', 500, 'GOODWILL', '40000000-0000-4000-8000-000000000009'
      ) as id
    `)
    await expectSqlError(database, `
      select public.request_refund(
        '${paymentId}', 600, 'OTHER', '40000000-0000-4000-8000-000000000010'
      )
    `, 'refundable balance')
    await expectSqlError(database, `
      select public.authorize_refund('${refund.rows[0].id}')
    `, 'Forbidden')

    const shiftClose = await database.query<{
      expected_cash: number
      difference: number
    }>(`select * from public.close_staff_shift('${shift.rows[0].id}', 1100)`)
    expect(Number(shiftClose.rows[0].expected_cash)).toBe(1100)
    expect(Number(shiftClose.rows[0].difference)).toBe(0)

    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.owner])
    const ownerContacts = await database.query<{ count: number }>(`
      select count(*)::int as count from public.reservation_contacts
    `)
    expect(ownerContacts.rows[0].count).toBe(0)
    const ownerGuests = await database.query<{ count: number }>(`
      select count(*)::int as count from public.guests
    `)
    expect(ownerGuests.rows[0].count).toBe(0)
    const ownerOtherLodge = await database.query<{ count: number }>(`
      select count(*)::int as count from public.rooms where lodge_id = $1
    `, [ids.lodgeTwo])
    expect(ownerOtherLodge.rows[0].count).toBe(0)
    await database.query(`select public.authorize_refund($1)`, [refund.rows[0].id])
    const authorizedRefund = await database.query<{ status: string }>(`
      select status from public.refunds where id = $1
    `, [refund.rows[0].id])
    expect(authorizedRefund.rows[0].status).toBe('AUTHORIZED')
    await database.query(`
      select public.record_expense(
        250, 'SUPPLIES', 'Fictional test expense', current_date,
        '40000000-0000-4000-8000-000000000011'
      )
    `)
    const financialLedger = await database.query<{ entry_type: string; amount: number }>(`
      select entry_type, amount from public.revenue_ledger order by entry_type
    `)
    const paymentsTotal = await database.query<{ total: number }>(`
      select coalesce(sum(amount), 0)::int as total from public.payments
    `)
    const ledgerPaymentTotal = financialLedger.rows
      .filter((row) => row.entry_type === 'PAYMENT')
      .reduce((sum, row) => sum + Number(row.amount), 0)
    expect(financialLedger.rows.filter((row) => row.entry_type === 'EXPENSE').map((row) => Number(row.amount))).toEqual([-250])
    expect(ledgerPaymentTotal).toBe(paymentsTotal.rows[0].total)
    await database.query(`
      insert into storage.objects(bucket_id, name)
      values ('lodge-documents', '${ids.lodgeOne}/test-document.pdf')
    `)
    await expectSqlError(database, `
      insert into storage.objects(bucket_id, name)
      values ('lodge-documents', '${ids.lodgeTwo}/cross-tenant.pdf')
    `, 'row-level security')
    const receipt = await database.query<{ id: string }>(`
      select public.create_internal_receipt(
        '${paymentId}', '40000000-0000-4000-8000-000000000012'
      ) as id
    `)
    const receiptState = await database.query<{ status: string; internal: boolean }>(`
      select status, receipt_code like 'INTERNAL-%' as internal
      from public.receipts where id = $1
    `, [receipt.rows[0].id])
    expect(receiptState.rows[0]).toEqual({ status: 'INTERNAL_ONLY', internal: true })

    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.owner])
    await database.query(`
      select public.owner_set_staff_access('${ids.lodgeOne}', '${ids.receptionist}', false, 'Security test revocation')
    `)
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.receptionist])
    const revokedStaffRooms = await database.query<{ count: number }>(`
      select count(*)::int as count from public.rooms
    `)
    expect(revokedStaffRooms.rows[0].count).toBe(0)
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.owner])
    await database.query(`
      select public.owner_set_staff_access('${ids.lodgeOne}', '${ids.receptionist}', true, 'Security test restoration')
    `)

    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.council])
    await database.query(`select public.create_inspection($1, 'Routine fictional inspection')`, [ids.lodgeOne])
    const councilGuests = await database.query<{ count: number }>(`
      select count(*)::int as count from public.guests
    `)
    expect(councilGuests.rows[0].count).toBe(0)
    const councilLodges = await database.query<{ id: string }>(`
      select id from public.lodges
    `)
    expect(councilLodges.rows.map((row) => row.id)).toEqual([ids.lodgeOne])
    const councilDashboard = await database.query<{ lodge_id: string }>(`
      select lodge_id from public.dashboard('2020-01-01T00:00:00Z', '2035-01-01T00:00:00Z')
    `)
    expect(councilDashboard.rows.map((row) => row.lodge_id)).toEqual([ids.lodgeOne])
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.assignedCouncil])
    const unassignedCouncilLodges = await database.query<{ id: string }>(`
      select id from public.lodges
    `)
    expect(unassignedCouncilLodges.rows).toEqual([])
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.council])
    await expectSqlError(database, `
      insert into storage.objects(bucket_id, name)
      values ('inspection-documents', '${ids.lodgeTwo}/cross-tenant.pdf')
    `, 'row-level security')
    await expectSqlError(database, `
      select * from public.calculate_municipal_levy('${ids.lodgeOne}', date_trunc('month', current_date)::date, 1000)
    `, 'No verified statutory rate')

    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.tra])
    await database.query(`
      select public.create_audit_notice('${ids.lodgeOne}', 'TURNOVER_REVIEW', 'AUD-0001', 'MISSING_RETURN')
    `)
    const traGuests = await database.query<{ count: number }>(`
      select count(*)::int as count from public.guests
    `)
    expect(traGuests.rows[0].count).toBe(0)
    const traLodges = await database.query<{ id: string }>(`
      select id from public.lodges
    `)
    expect(traLodges.rows.map((row) => row.id)).toEqual([ids.lodgeOne])

    await database.exec('reset role')
    const anonymousFunction = await database.query<{ can_execute: boolean }>(`
      select has_function_privilege('anon','public.create_audit_notice(uuid,text,text,text)','EXECUTE') as can_execute
    `)
    expect(anonymousFunction.rows[0].can_execute).toBe(false)

    await database.exec('set role authenticated')
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.admin])
    await database.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub: ids.admin, aal: 'aal1' })
    ])
    const aal1Dashboard = await database.query<{ value: Record<string, unknown> }>(`
      select public.admin_dashboard() as value
    `)
    expect(aal1Dashboard.rows[0].value.total_users).toBe(9)
    await database.query(`
      select public.admin_create_government_institution(
        'Password-only Admin Office', 'COUNCIL', 'Verify administrator access without MFA'
      )
    `)

    await database.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub: ids.admin, aal: 'aal2' })
    ])
    const dashboard = await database.query<{ value: Record<string, unknown> }>(`
      select public.admin_dashboard() as value
    `)
    expect(dashboard.rows[0].value.total_users).toBe(9)
    expect(dashboard.rows[0].value.government_accounts).toBe(2)
    expect(dashboard.rows[0].value.database_health).toBe('ok')
    const adminGuestRows = await database.query<{ count: number }>(`
      select count(*)::int as count from public.guests
    `)
    const adminPaymentRows = await database.query<{ count: number }>(`
      select count(*)::int as count from public.payments
    `)
    expect(adminGuestRows.rows[0].count).toBe(0)
    expect(adminPaymentRows.rows[0].count).toBe(0)
    const newInstitution = await database.query<{ id: string }>(`
      select public.admin_create_government_institution(
        'Unverified Office', 'COUNCIL', 'Create pending institution for verification'
      ) as id
    `)
    const institutionBeforeVerification = await database.query<{ verified: boolean; active: boolean }>(`
      select verified, active from public.government_institutions where id = $1
    `, [newInstitution.rows[0].id])
    expect(institutionBeforeVerification.rows[0]).toEqual({ verified: false, active: false })
    await database.query(`
      select public.admin_verify_government_institution($1, true, true, 'Verified by authorized administrator')
    `, [newInstitution.rows[0].id])
    const institutionAfterVerification = await database.query<{ verified: boolean; active: boolean }>(`
      select verified, active from public.government_institutions where id = $1
    `, [newInstitution.rows[0].id])
    expect(institutionAfterVerification.rows[0]).toEqual({ verified: true, active: true })
    await expectSqlError(database, `
      select public.admin_create_jurisdiction(
        '60000000-0000-4000-8000-000000000003', 'DISTRICT', 'Invalid District', null, 'Invalid parent test'
      )
    `, 'parent level is invalid')
    const newRegion = await database.query<{ id: string }>(`
      select public.admin_create_jurisdiction(
        null, 'REGION', 'New Test Region', 'NEW-TEST', 'Create test region'
      ) as id
    `)
    const newRegionState = await database.query<{ level: string; name: string; active: boolean }>(`
      select level, name, active from public.geographic_jurisdictions where id = $1
    `, [newRegion.rows[0].id])
    expect(newRegionState.rows[0]).toEqual({ level: 'REGION', name: 'New Test Region', active: true })
    await expectSqlError(database, `
      select public.admin_assign_lodge_jurisdiction(
        '${ids.lodgeTwo}', '60000000-0000-4000-8000-000000000007', 'Mismatched ward assignment'
      )
    `, 'must match an active configured ward')
    await database.query(`
      select public.admin_assign_lodge_jurisdiction(
        '${ids.lodgeTwo}', '60000000-0000-4000-8000-000000000008', 'Verified matching ward assignment'
      )
    `)

    const applicationId = '50000000-0000-4000-8000-000000000001'
    await database.exec('reset role')
    await database.exec(`
      insert into public.owner_registration_applications(
        id, applicant_id, owner_name, email, phone, lodge_name, region, district,
        council, ward, tin, license_no, status, request_id
      ) values (
        '${applicationId}', '${ids.ownerApplicant}', 'Pending Owner', 'pending@example.test',
        '+255700000009', 'Approved Test Lodge', 'Test Region', 'Test District',
        'Test Council', 'Central', '900-111-003', 'TEST-003', 'PENDING_APPROVAL',
        '50000000-0000-4000-8000-000000000002'
      );
      insert into public.business_verification_documents(
        application_id, applicant_id, document_kind, object_name, verification_status, request_id
      ) values
        ('${applicationId}', '${ids.ownerApplicant}', 'BUSINESS_LICENSE', '${ids.ownerApplicant}/license.pdf', 'VERIFIED', '50000000-0000-4000-8000-000000000003'),
        ('${applicationId}', '${ids.ownerApplicant}', 'TIN_CERTIFICATE', '${ids.ownerApplicant}/tin.pdf', 'VERIFIED', '50000000-0000-4000-8000-000000000004');
      insert into storage.objects(bucket_id,name) values
        ('owner-registration-documents','${ids.ownerApplicant}/unregistered.pdf'),
        ('owner-registration-documents','${ids.ownerApplicant}/license.pdf');
    `)
    await database.exec('set role authenticated')
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.ownerApplicant])
    const removableObject = await database.query<{ name: string }>(`
      delete from storage.objects
      where name = '${ids.ownerApplicant}/unregistered.pdf'
      returning name
    `)
    expect(removableObject.rows.map((row) => row.name)).toEqual([`${ids.ownerApplicant}/unregistered.pdf`])
    const retainedDocument = await database.query<{ name: string }>(`
      delete from storage.objects
      where name = '${ids.ownerApplicant}/license.pdf'
      returning name
    `)
    expect(retainedDocument.rows).toEqual([])
    await database.exec('set role authenticated')
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.admin])
    await database.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub: ids.admin, aal: 'aal2' })
    ])
    const approvedApplication = await database.query<{ lodge_id: string }>(`
      select public.review_owner_application('${applicationId}', 'APPROVE', 'Verified documents') as lodge_id
    `)
    const ownerApproval = await database.query<{ status: string; lodge_id: string | null; jurisdiction_id: string | null }>(`
      select p.account_status as status, p.lodge_id, l.jurisdiction_id
      from public.profiles p left join public.lodges l on l.id = p.lodge_id
      where p.user_id = $1
    `, [ids.ownerApplicant])
    expect(ownerApproval.rows[0]).toEqual({
      status: 'ACTIVE',
      lodge_id: approvedApplication.rows[0].lodge_id,
      jurisdiction_id: '60000000-0000-4000-8000-000000000007'
    })
    const ownerMembership = await database.query<{ count: number }>(`
      select count(*)::int as count from public.lodge_memberships
      where user_id = $1 and lodge_id = $2 and membership_role = 'LODGE_OWNER'
    `, [ids.ownerApplicant, approvedApplication.rows[0].lodge_id])
    expect(ownerMembership.rows[0].count).toBe(1)

    await database.query(`
      select public.admin_set_account_status($1, 'SUSPENDED', 'Security test suspension')
    `, [ids.receptionist])
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.receptionist])
    await database.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub: ids.receptionist, aal: 'aal1' })
    ])
    const suspendedRoomAccess = await database.query<{ count: number }>(`
      select count(*)::int as count from public.rooms
    `)
    expect(suspendedRoomAccess.rows[0].count).toBe(0)
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.admin])
    await database.query(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub: ids.admin, aal: 'aal2' })
    ])
    await database.query(`
      select public.admin_set_account_status($1, 'ACTIVE', 'Restore after access test')
    `, [ids.receptionist])
    await expectSqlError(database, `
      select public.admin_set_account_status('${ids.admin}', 'SUSPENDED', 'Last admin protection')
    `, 'last active system administrator')
  }, 120_000)
  it('registers and approves lodges only through audited MFA administrator actions', async () => {
    const geo = (suffix: string) => '60000000-0000-4000-8000-0000000000' + suffix
    const admin = '30000000-0000-4000-8000-000000000020'
    const tin = '911-222-333'
    const registration = (owner = ids.owner, district = geo('05'), license = 'ADMIN-LODGE-001') => `
      select public.admin_register_lodge(
        'Registered Lodge', '${owner}', '${geo('01')}', '${district}', '${geo('03')}', '${geo('07')}',
        'Market Street', '${tin}', '${license}', 'Reviewed registration paperwork'
      ) as lodge_id
    `
    const actAs = async (user: string, aal = 'aal2') => {
      await database.query(`select set_config('request.jwt.claim.sub', $1, false),
        set_config('request.jwt.claims', $2, false)`, [user, JSON.stringify({ sub: user, aal })])
    }

    await database.exec('reset role')
    try {
      await database.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'registration-admin@example.test',now())", [admin])
      await database.query("insert into public.profiles(user_id,role) values ($1,'SYSTEM_ADMIN')", [admin])

      await database.exec('set role anon')
      await expectSqlError(database, registration(), 'permission denied')
      await expectSqlError(database, `select public.admin_approve_lodge('${ids.lodgeOne}', 'Review')`, 'permission denied')
      await database.exec('set role authenticated')
      await actAs(ids.owner)
      await expectSqlError(database, registration(), 'Active system administrator with MFA')
      await actAs(admin, 'aal1')
      await expectSqlError(database, registration(), 'Active system administrator with MFA')
      await actAs(admin)
      await expectSqlError(database, registration(ids.receptionist), 'active, email-verified lodge owner')
      await expectSqlError(database, registration(ids.owner, geo('06')), 'active Region, District, Council and Ward')

      const { rows: [{ lodge_id: lodgeId }] } = await database.query<{ lodge_id: string }>(registration())
      const approve = `select public.admin_approve_lodge('${lodgeId}', 'Confirmed business records')`
      await expectSqlError(database, registration(ids.owner, geo('05'), 'OTHER-LICENCE'), 'lodges_tin_key')
      const pending = await database.query(`
        select l.status, l.region, l.district, l.council, l.ward, l.jurisdiction_id,
               o.status as ownership, m.status as membership
        from public.lodges l join public.lodge_ownership o on o.lodge_id = l.id
        left join public.lodge_memberships m on m.lodge_id = l.id and m.user_id = o.owner_user_id
        where l.id = $1`, [lodgeId])
      expect(pending.rows).toEqual([{
        status: 'PENDING_APPROVAL', region: 'Test Region', district: 'Test District', council: 'Test Council',
        ward: 'Central', jurisdiction_id: geo('07'), ownership: 'PENDING', membership: null
      }])

      await actAs(ids.owner)
      expect((await database.query('select id from public.lodges where id = $1', [lodgeId])).rows).toEqual([])
      await expectSqlError(database, approve, 'Active system administrator with MFA')
      await actAs(admin, 'aal1')
      await expectSqlError(database, approve, 'Active system administrator with MFA')
      await actAs(admin)
      await database.query("select public.admin_set_jurisdiction_active($1, false, 'Test inactive ward')", [geo('07')])
      await expectSqlError(database, approve, 'must still be an active hierarchy')
      await database.query("select public.admin_set_jurisdiction_active($1, true, 'Restore ward')", [geo('07')])
      await database.query("select public.admin_set_account_status($1, 'SUSPENDED', 'Test suspended owner')", [ids.owner])
      await expectSqlError(database, approve, 'must still be active and email-verified')
      await database.query("select public.admin_set_account_status($1, 'ACTIVE', 'Restore owner')", [ids.owner])

      await database.query(approve)
      await expectSqlError(database, approve, 'Lodge is not pending approval')
      const active = await database.query(`
        select l.status, o.status as ownership, o.verified_by, m.status as membership, p.lodge_id as primary_lodge
        from public.lodges l join public.lodge_ownership o on o.lodge_id = l.id
        join public.lodge_memberships m on m.lodge_id = l.id and m.user_id = o.owner_user_id
        join public.profiles p on p.user_id = o.owner_user_id where l.id = $1`, [lodgeId])
      expect(active.rows).toEqual([{
        status: 'ACTIVE', ownership: 'ACTIVE', verified_by: admin, membership: 'ACTIVE', primary_lodge: ids.lodgeOne
      }])
      const audit = await database.query(`
        select actor_id, action, reason from public.administrative_audit_logs
        where target_id = $1 order by id`, [lodgeId])
      expect(audit.rows).toEqual([
        { actor_id: admin, action: 'LODGE_REGISTERED', reason: 'Reviewed registration paperwork' },
        { actor_id: admin, action: 'LODGE_APPROVED', reason: 'Confirmed business records' }
      ])
      await actAs(ids.owner)
      expect((await database.query('select id from public.lodges where id = $1', [lodgeId])).rows).toEqual([{ id: lodgeId }])
    } finally {
      await database.exec('reset role')
    }
  })

  it('creates a pending owner application with a lodge and lets the verified owner complete it', async () => {
    const admin = '30000000-0000-4000-8000-000000000025'
    const owner = '30000000-0000-4000-8000-000000000026'
    const invitation = '91000000-0000-4000-8000-000000000001'
    const invitationKey = '91000000-0000-4000-8000-000000000002'
    const ownerRequest = '91000000-0000-4000-8000-000000000003'
    const tin = '922-333-444'
    const args = [
      invitation, '255712345678', 'New Owner Lodge',
      '60000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000005',
      '60000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000007',
      'Market Street', tin, 'NEW-OWNER-001', 'New owner lodge registration'
    ]
    const createDraft = `select public.admin_create_owner_lodge_application(
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
    ) as application_id`
    const actAs = async (user: string, aal = 'aal2') => {
      await database.query(`select set_config('request.jwt.claim.sub', $1, false),
        set_config('request.jwt.claims', $2, false)`, [user, JSON.stringify({ sub: user, aal })])
    }

    await database.exec('reset role')
    try {
      await database.query("insert into auth.users(id,email,email_confirmed_at) values ($1,'combined-admin@example.test',now())", [admin])
      await database.query("insert into public.profiles(user_id,role) values ($1,'SYSTEM_ADMIN')", [admin])
      await database.query("insert into auth.users(id,email) values ($1,'combined-owner@example.test')", [owner])
      await database.query(`
        insert into public.profiles(user_id,role,account_status,email,email_verified,full_name,created_by)
        values ($1,'LODGE_OWNER','PENDING_VERIFICATION','combined-owner@example.test',false,'Combined Owner',$2)
      `, [owner, admin])
      await database.query(`
        insert into public.user_invitations(
          id,auth_user_id,email,intended_role,created_by,idempotency_key,request_fingerprint,expires_at
        ) values ($1,$2,'combined-owner@example.test','LODGE_OWNER',$3,$4,repeat('b',64),now()+interval '7 days')
      `, [invitation, owner, admin, invitationKey])

      await database.exec('set role authenticated')
      await actAs(admin, 'aal1')
      await expectSqlError(database, createDraft, 'Active system administrator with MFA', args)
      await actAs(admin)
      await expectSqlError(database, createDraft, 'active Region, District, Council and Ward', [
        ...args.slice(0, 4), '60000000-0000-4000-8000-000000000006', ...args.slice(5)
      ])

      const firstDraft = await database.query<{ application_id: string }>(createDraft, args)
      const retryDraft = await database.query<{ application_id: string }>(createDraft, args)
      expect(retryDraft.rows[0].application_id).toBe(firstDraft.rows[0].application_id)
      await expectSqlError(database, createDraft, 'already exists for this account', [
        ...args.slice(0, 2), 'Different Lodge', ...args.slice(3)
      ])
      expect((await database.query('select id from public.lodges where tin = $1', [tin])).rows).toEqual([])
      expect((await database.query(`
        select status from public.owner_registration_applications where id = $1
      `, [firstDraft.rows[0].application_id])).rows).toEqual([{ status: 'PENDING_VERIFICATION' }])

      await database.exec('reset role')
      await database.query("update auth.users set email_confirmed_at = now() where id = $1", [owner])
      await database.exec('set role authenticated')
      await actAs(owner, 'aal1')
      await database.query(`
        select public.submit_owner_application(
          'Combined Owner','255712345678','New Owner Lodge','Test Region','Test District',
          'Test Council','Central','Market Street',$1,'NEW-OWNER-001',$2
        )
      `, [tin, ownerRequest])
      expect((await database.query(`
        select status from public.owner_registration_applications where id = $1
      `, [firstDraft.rows[0].application_id])).rows).toEqual([{ status: 'PENDING_APPROVAL' }])
      expect((await database.query('select id from public.lodges where tin = $1', [tin])).rows).toEqual([])
    } finally {
      await database.exec('reset role')
    }
  })

  it('creates two direct receptionist logins at one lodge and enforces owner scope', async () => {
    const fingerprint = 'a'.repeat(64)
    const users = [
      { id: '30000000-0000-4000-8000-000000000021', login: `reception-${'1'.repeat(32)}@lodgeledger.invalid` },
      { id: '30000000-0000-4000-8000-000000000022', login: `reception-${'2'.repeat(32)}@lodgeledger.invalid` }
    ]
    const call = 'select public.finish_owner_receptionist_account($1,$2,$3,$4,$5,$6,$7) as user_id'
    const args = (login: string, lodge = ids.lodgeOne, actor = ids.owner) =>
      [actor, lodge, login, fingerprint, 'Reception team', 'Receptionist', null]
    await database.exec('reset role')
    try {
      await database.exec('set role authenticated')
      await expect(database.query(call, args(users[0].login))).rejects.toMatchObject({ code: '42501' })
      await database.exec('set role service_role')
      await expect(database.query(call, args(users[0].login, ids.lodgeTwo))).rejects.toMatchObject({ code: '42501' })
      await expect(database.query(call, args(users[0].login, ids.lodgeOne, ids.receptionist))).rejects.toMatchObject({ code: '42501' })
      expect((await database.query(call, args(users[0].login))).rows).toEqual([{ user_id: null }])

      await database.exec('reset role')
      for (const user of users) {
        await database.query(`
          insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
          values ($1,$2,now(),jsonb_build_object('owner_receptionist_fingerprint',$3::text))
        `, [user.id, user.login, fingerprint])
      }
      await database.exec('set role service_role')
      for (const user of users) {
        expect((await database.query(call, args(user.login))).rows).toEqual([{ user_id: user.id }])
      }
      expect((await database.query(call, args(users[0].login))).rows).toEqual([{ user_id: users[0].id }])
      await database.exec('reset role')
      const records = await database.query(`
        select p.user_id, p.lodge_id, p.account_status, m.membership_role, s.active,
          (select count(*)::int from public.administrative_audit_logs a
            where a.target_id = p.user_id::text and a.action = 'RECEPTIONIST_ACCOUNT_CREATED') as audits,
          (select count(*)::int from public.user_invitations i where i.auth_user_id = p.user_id) as invitations
        from public.profiles p
        join public.lodge_memberships m on m.user_id = p.user_id and m.lodge_id = p.lodge_id
        join public.staff_members s on s.user_id = p.user_id and s.lodge_id = p.lodge_id
        where p.user_id in ($1,$2) order by p.user_id
      `, users.map(user => user.id))
      expect(records.rows).toEqual(users.map(user => ({
        user_id: user.id, lodge_id: ids.lodgeOne, account_status: 'ACTIVE',
        membership_role: 'RECEPTIONIST', active: true, audits: 1, invitations: 0
      })))
    } finally {
      await database.exec('reset role')
    }
  })


  it('lets council officers save levy estimates and record collections without over-collecting', async () => {
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.council])
    await database.query(`
      insert into public.statutory_rates(council, rate, effective_from, legal_source, verified)
      values ('Test Council', 0.005, '2026-01-01', 'Fictional test levy order', true)
    `)
    const estimateRequest = '40000000-0000-4000-8000-000000000031'
    const estimateSql = (request: string, turnover: number) =>
      `select public.create_levy_assessment('${ids.lodgeOne}', '2026-12-01', ${turnover}, '${request}') as id`
    const estimate = await database.query<{ id: string }>(estimateSql(estimateRequest, 1000000))
    expect((await database.query<{ id: string }>(estimateSql(estimateRequest, 1000000))).rows[0].id).toBe(estimate.rows[0].id)
    expect((await database.query<{ id: string }>(estimateSql('40000000-0000-4000-8000-000000000032', 1000000))).rows[0].id).toBe(estimate.rows[0].id)
    const amount = await database.query<{ calculated_amount: number; legal_source: string }>(`
      select calculated_amount, legal_source from public.municipal_levy_assessments where id = $1
    `, [estimate.rows[0].id])
    expect(Number(amount.rows[0].calculated_amount)).toBe(5000)
    expect(amount.rows[0].legal_source).toBe('Fictional test levy order')
    await expectSqlError(database, estimateSql('40000000-0000-4000-8000-000000000033', 2000000), 'different turnover')

    const collectSql = (request: string, value: number) =>
      `select public.record_levy_collection('${estimate.rows[0].id}', ${value}, 'Fictional receipt 1', '${request}') as id`
    const firstCollection = await database.query<{ id: string }>(collectSql('40000000-0000-4000-8000-000000000034', 3000))
    expect((await database.query<{ id: string }>(collectSql('40000000-0000-4000-8000-000000000034', 3000))).rows[0].id).toBe(firstCollection.rows[0].id)
    await expectSqlError(database, collectSql('40000000-0000-4000-8000-000000000035', 2001), 'exceeds the outstanding levy balance')
    await database.query(collectSql('40000000-0000-4000-8000-000000000036', 2000))
    await expectSqlError(database, collectSql('40000000-0000-4000-8000-000000000037', 1), 'exceeds the outstanding levy balance')

    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.owner])
    await expectSqlError(database, `
      select public.create_levy_assessment('${ids.lodgeOne}', '2027-01-01', 1000, '40000000-0000-4000-8000-000000000038')
    `, 'Forbidden')
    await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [ids.council])
  })
})

async function expectSqlError(database: PGlite, sql: string, message: string, params?: unknown[]) {
  let errorMessage = ''
  try {
    await database.query(sql, params)
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error)
  }
  expect(errorMessage).toContain(message)
}
