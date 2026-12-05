import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

const ids = {
  lodgeOne: '10000000-0000-4000-8000-000000000001',
  lodgeTwo: '10000000-0000-4000-8000-000000000002',
  roomOne: '20000000-0000-4000-8000-000000000001',
  roomTwo: '20000000-0000-4000-8000-000000000002',
  roomThree: '20000000-0000-4000-8000-000000000003',
  receptionist: '30000000-0000-4000-8000-000000000001',
  owner: '30000000-0000-4000-8000-000000000002',
  council: '30000000-0000-4000-8000-000000000003',
  tra: '30000000-0000-4000-8000-000000000004',
  admin: '30000000-0000-4000-8000-000000000005',
  ownerTwo: '30000000-0000-4000-8000-000000000006'
}

async function bootstrap(): Promise<PGlite> {
  const database = new PGlite()
  await database.exec(`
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

  const migrations = [
    '20261205000100_core.sql',
    '20261205000200_security.sql',
    '20261205000300_operations.sql',
    '20261205171600_lodging_operations.sql',
    '20261205174654_system_admin_role.sql',
    '20261205174719_system_admin_platform.sql',
    '20261206000100_backend_gap_tables.sql',
    '20261206000200_operational_rpcs_reception.sql',
    '20261206000300_operational_rpcs_admin.sql',
    '20261206000400_automation.sql',
    '20261206000500_storage_completion.sql'
  ]
  for (const migration of migrations) {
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
      ('${ids.roomThree}','${ids.lodgeOne}','103','Single',1000);
    insert into auth.users(id,email,email_confirmed_at) values
      ('${ids.receptionist}','reception@example.test',now()),
      ('${ids.owner}','owner@example.test',now()),
      ('${ids.council}','council@example.test',now()),
      ('${ids.tra}','tra@example.test',now()),
      ('${ids.admin}','admin@example.test',now());
    insert into public.profiles(user_id,role,lodge_id,email,email_verified) values
      ('${ids.receptionist}','RECEPTIONIST','${ids.lodgeOne}','reception@example.test',true),
      ('${ids.owner}','LODGE_OWNER','${ids.lodgeOne}','owner@example.test',true);
    insert into public.profiles(user_id,role,region,council,email,email_verified) values
      ('${ids.council}','COUNCIL_OFFICER','Test Region','Test Council','council@example.test',true);
    insert into public.profiles(user_id,role,region,email,email_verified) values
      ('${ids.tra}','TRA_OFFICER','Test Region','tra@example.test',true);
    insert into public.lodge_memberships(lodge_id,user_id,membership_role,assigned_by) values
      ('${ids.lodgeOne}','${ids.receptionist}','RECEPTIONIST','${ids.owner}'),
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
      ('60000000-0000-4000-8000-000000000009','60000000-0000-4000-8000-000000000004','WARD','North');
    update public.lodges set jurisdiction_id = '60000000-0000-4000-8000-000000000007'
      where id = '${ids.lodgeOne}';
    update public.lodges set jurisdiction_id = '60000000-0000-4000-8000-000000000009'
      where id = '${ids.lodgeTwo}';
    insert into public.government_institutions(id,name,institution_type,verified,active) values
      ('70000000-0000-4000-8000-000000000001','Test Council Office','COUNCIL',true,true);
    insert into public.government_officer_assignments(
      user_id,institution_id,jurisdiction_id,employee_number,job_title,active
    ) values (
      '${ids.council}','70000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000003','EMP-1','Council Officer',true
    );
    insert into public.tra_offices(id,name,region,active) values
      ('80000000-0000-4000-8000-000000000001','Test TRA Office','Test Region',true);
    insert into public.tra_officer_assignments(
      user_id,office_id,jurisdiction_id,employee_number,job_title,active
    ) values (
      '${ids.tra}','80000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000001','TRA-1','Tax Officer',true
    );
    insert into public.statutory_rates(council,rate,effective_from,legal_source,verified)
    values ('Test Council', 0.1, '2020-01-01', 'Test Council bylaw (test fixture)', true);
  `)
  return database
}

async function asUser(database: PGlite, userId: string, claims?: Record<string, unknown>) {
  await database.exec('reset role')
  await database.exec('set role authenticated')
  await database.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId])
  await database.query(`select set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify(claims ?? { sub: userId, aal: 'aal1' })
  ])
}

async function expectSqlError(database: PGlite, sql: string, message: string) {
  let errorMessage = ''
  try {
    await database.query(sql)
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error)
  }
  expect(errorMessage).toContain(message)
}

describe('Backend completion: RPCs, automation and security', () => {
  let database: PGlite

  beforeAll(async () => {
    database = await bootstrap()
  }, 60_000)

  afterAll(async () => {
    await database.close()
  })

  it('keeps anonymous and ungranted access away from every new RPC', async () => {
    const anonymous = await database.query<{
      room_status: boolean
      adjust_payment: boolean
      registered_lodges: boolean
      taxpayer_summary: boolean
      review_return: boolean
      tax_rate: boolean
      dashboards: boolean
    }>(`
      select
        has_function_privilege('anon','public.update_room_status(uuid,text)','EXECUTE') as room_status,
        has_function_privilege('anon','public.adjust_payment(uuid,bigint,text,uuid)','EXECUTE') as adjust_payment,
        has_function_privilege('anon','public.get_registered_lodges(text)','EXECUTE') as registered_lodges,
        has_function_privilege('anon','public.get_taxpayer_summary(uuid)','EXECUTE') as taxpayer_summary,
        has_function_privilege('anon','public.review_return(uuid,text,text)','EXECUTE') as review_return,
        has_function_privilege('anon','public.admin_configure_tax_rate(text,uuid,numeric,date,date,text,boolean,text)','EXECUTE') as tax_rate,
        has_function_privilege('anon','public.get_lodge_dashboard(timestamptz,timestamptz)','EXECUTE') as dashboards
    `)
    expect(anonymous.rows[0]).toEqual({
      room_status: false,
      adjust_payment: false,
      registered_lodges: false,
      taxpayer_summary: false,
      review_return: false,
      tax_rate: false,
      dashboards: false
    })
  })

  it('manages reservations, room status and partial payments with validation', async () => {
    await asUser(database, ids.receptionist)
    const reservationIn = new Date(Date.now() + 10 * 86_400_000).toISOString()
    const reservationOut = new Date(Date.now() + 12 * 86_400_000).toISOString()
    const reservation = await database.query<{ id: string }>(`
      select public.create_reservation('${ids.roomOne}', 'Reservation Guest', '+255700000001',
        '${reservationIn}', '${reservationOut}', '40000000-0000-4000-8000-000000000001') as id
    `)
    const movedIn = new Date(Date.now() + 11 * 86_400_000).toISOString()
    const movedOut = new Date(Date.now() + 13 * 86_400_000).toISOString()
    await database.query(`
      select public.update_reservation('${reservation.rows[0].id}', 'Renamed Guest', '+255700000002',
        '${movedIn}', '${movedOut}')
    `)
    const updatedContact = await database.query<{ guest_name: string }>(`
      select guest_name from public.reservation_contacts
      where reservation_id = '${reservation.rows[0].id}'
    `)
    expect(updatedContact.rows[0].guest_name).toBe('Renamed Guest')
    const laterIn = new Date(Date.now() + 14 * 86_400_000).toISOString()
    const laterOut = new Date(Date.now() + 16 * 86_400_000).toISOString()
    const laterReservation = await database.query<{ id: string }>(`
      select public.create_reservation('${ids.roomOne}', 'Later Guest', null,
        '${laterIn}', '${laterOut}', '40000000-0000-4000-8000-000000000009') as id
    `)
    await expectSqlError(database, `
      select public.update_reservation('${laterReservation.rows[0].id}', 'Later Guest', null,
        '${movedIn}', '${new Date(Date.now() + 14 * 86_400_000).toISOString()}')
    `, 'already reserved')
    await database.query(`select public.cancel_reservation('${laterReservation.rows[0].id}')`)
    await database.query(`select public.cancel_reservation('${reservation.rows[0].id}')`)

    await database.query(`select public.update_room_status('${ids.roomThree}', 'Maintenance')`)
    const maintenanceRoom = await database.query<{ status: string }>(`
      select status from public.rooms where id = '${ids.roomThree}'
    `)
    expect(maintenanceRoom.rows[0].status).toBe('Maintenance')
    await database.query(`select public.update_room_status('${ids.roomThree}', 'Available')`)
    await expectSqlError(database, `
      select public.update_room_status('${ids.roomThree}', 'Occupied')
    `, 'Rooms become Occupied only through check-in')

    const checkIn = await database.query<{ stay_id: string }>(`
      select * from public.check_in_with_payment(
        '${ids.roomTwo}', 'Partial Guest', null, 'NIDA', 'PARTIAL-1', null, 'TZ', null, 2,
        '40000000-0000-4000-8000-000000000002', 800, 'Cash',
        '40000000-0000-4000-8000-000000000003'
      )
    `)
    const partial = await database.query<{ id: string }>(`
      select public.record_partial_payment(
        '${checkIn.rows[0].stay_id}', 200, 'Cash', '40000000-0000-4000-8000-000000000004') as id
    `)
    expect(partial.rows[0].id).toBeTruthy()
    await expectSqlError(database, `
      select public.record_partial_payment(
        '${checkIn.rows[0].stay_id}', 5000, 'Cash', '40000000-0000-4000-8000-000000000005')
    `, 'Invalid payment amount')
    const outstanding = await database.query<{ balance: number }>(`
      select public.calculate_outstanding_balance('${checkIn.rows[0].stay_id}') as balance
    `)
    expect(Number(outstanding.rows[0].balance)).toBe(1000)

    await expectSqlError(database, `
      select public.update_room_status('${ids.roomTwo}', 'Available')
    `, 'Invalid room status transition')
    await database.query(`select public.check_out('${checkIn.rows[0].stay_id}')`)
    await database.query(`select public.mark_clean('${ids.roomTwo}')`)
  })

  it('requires owner authorization for financial adjustment and reconciliation', async () => {
    await asUser(database, ids.receptionist)
    const payment = await database.query<{ id: string }>(`
      select id from public.payments order by received_at limit 1
    `)
    const adjustment = await database.query<{ id: string }>(`
      select public.adjust_payment('${payment.rows[0].id}', -100, 'RATE_CORRECTION',
        '40000000-0000-4000-8000-000000000006') as id
    `)
    const repeatedAdjustment = await database.query<{ id: string }>(`
      select public.adjust_payment('${payment.rows[0].id}', -100, 'RATE_CORRECTION',
        '40000000-0000-4000-8000-000000000006') as id
    `)
    expect(repeatedAdjustment.rows[0].id).toBe(adjustment.rows[0].id)
    await expectSqlError(database, `
      select public.review_payment_adjustment('${adjustment.rows[0].id}', true, 'Owner approval')
    `, 'Forbidden')

    await asUser(database, ids.owner)
    await database.query(`
      select public.review_payment_adjustment('${adjustment.rows[0].id}', true, 'Owner approval')
    `)
    const adjustedPayment = await database.query<{ amount: number }>(`
      select amount from public.payments where id = '${payment.rows[0].id}'
    `)
    expect(Number(adjustedPayment.rows[0].amount)).toBe(700)
    const reconciliation = await database.query<{ report: { payments_total: number; ledger_matches_payments: boolean } }>(`
      select public.reconcile_payments('${ids.lodgeOne}', '2020-01-01T00:00:00Z', now()) as report
    `)
    expect(Number(reconciliation.rows[0].report.payments_total)).toBe(900)
    expect(reconciliation.rows[0].report.ledger_matches_payments).toBe(true)

    const daily = await database.query<{ report: { collected_total: number } }>(`
      select public.calculate_daily_revenue('${ids.lodgeOne}', current_date) as report
    `)
    expect(Number(daily.rows[0].report.collected_total)).toBe(900)

    const monthlyPeriod = new Date()
    monthlyPeriod.setDate(1)
    const monthly = await database.query<{ report: { booked_turnover: number; collected_total: number } }>(`
      select public.calculate_monthly_revenue('${ids.lodgeOne}', '${monthlyPeriod.toISOString().slice(0, 10)}') as report
    `)
    expect(Number(monthly.rows[0].report.booked_turnover)).toBe(2000)
    expect(Number(monthly.rows[0].report.collected_total)).toBe(900)

    const occupancy = await database.query<{ report: { rooms: number } }>(`
      select public.calculate_occupancy('${ids.lodgeOne}', now() - interval '30 days', now()) as report
    `)
    expect(Number(occupancy.rows[0].report.rooms)).toBe(3)
  })

  it('enforces owner-only lodge, room and staff administration', async () => {
    await asUser(database, ids.receptionist)
    await expectSqlError(database, `
      select public.create_room('${ids.lodgeOne}', '104', 'Single', 1500, '40000000-0000-4000-8000-000000000007')
    `, 'Forbidden')
    await expectSqlError(database, `
      select public.update_lodge('${ids.lodgeOne}', 'Hacked Lodge', null, null)
    `, 'Forbidden')

    await asUser(database, ids.owner)
    await database.exec('reset role')
    await database.exec(`
      insert into public.room_categories(lodge_id, name, default_rate)
      values ('${ids.lodgeOne}', 'Single', 1000), ('${ids.lodgeOne}', 'Deluxe', 2500)
    `)
    await asUser(database, ids.owner)
    const createdRoom = await database.query<{ id: string }>(`
      select public.create_room('${ids.lodgeOne}', '104', 'Single', 1500, '40000000-0000-4000-8000-000000000007') as id
    `)
    const repeatedRoom = await database.query<{ id: string }>(`
      select public.create_room('${ids.lodgeOne}', '104', 'Single', 1500, '40000000-0000-4000-8000-000000000008') as id
    `)
    expect(repeatedRoom.rows[0].id).toBe(createdRoom.rows[0].id)
    await expectSqlError(database, `
      select public.create_room('${ids.lodgeOne}', '105', 'Presidential', 5000, '40000000-0000-4000-8000-000000000009')
    `, 'active room category')
    await database.query(`
      select public.update_room('${createdRoom.rows[0].id}', '104', 'Deluxe', 2500)
    `)
    await database.query(`
      select public.update_lodge('${ids.lodgeOne}', 'Test Lodge Updated', '+255711000111', 'Mori Street')
    `)
    await database.exec('reset role')
    const lodge = await database.query<{ name: string; phone: string }>(`
      select name, phone from public.lodges where id = '${ids.lodgeOne}'
    `)
    expect(lodge.rows[0]).toEqual({ name: 'Test Lodge Updated', phone: '+255711000111' })

    await database.query(`
      select public.assign_staff('${ids.lodgeOne}', '${ids.receptionist}', 'Senior Receptionist', 'Assign for testing')
    `)
    const staff = await database.query<{ active: boolean; job_title: string }>(`
      select active, job_title from public.staff_members
      where lodge_id = '${ids.lodgeOne}' and user_id = '${ids.receptionist}'
    `)
    expect(staff.rows[0]).toEqual({ active: true, job_title: 'Senior Receptionist' })
    await database.query(`
      select public.suspend_staff('${ids.lodgeOne}', '${ids.receptionist}', 'Suspend for testing')
    `)
    const suspended = await database.query<{ status: string }>(`
      select status from public.lodge_memberships
      where lodge_id = '${ids.lodgeOne}' and user_id = '${ids.receptionist}'
    `)
    expect(suspended.rows[0].status).toBe('SUSPENDED')
    await database.exec('reset role')
    await database.exec(`
      update public.lodge_memberships set status = 'ACTIVE'
      where lodge_id = '${ids.lodgeOne}' and user_id = '${ids.receptionist}'
    `)
    await database.exec(`
      update public.staff_members set active = true
      where lodge_id = '${ids.lodgeOne}' and user_id = '${ids.receptionist}'
    `)

    const ownerDashboard = await database.query<{ report: { lodges: Array<{ lodge_id: string }> } }>(`
      select public.get_lodge_dashboard('2020-01-01T00:00:00Z', now()) as report
    `)
    expect(ownerDashboard.rows[0].report.lodges.map((l) => l.lodge_id)).toEqual([ids.lodgeOne])
    await asUser(database, ids.council)
    await expectSqlError(database, `
      select public.get_lodge_dashboard('2020-01-01T00:00:00Z', now())
    `, 'Forbidden')
  })

  it('scopes council operations to the assigned jurisdiction', async () => {
    await asUser(database, ids.receptionist)
    await expectSqlError(database, `
      select public.get_council_dashboard('2020-01-01T00:00:00Z', now())
    `, 'Forbidden')

    await asUser(database, ids.council)
    const councilDashboard = await database.query<{ report: { lodges: Array<{ lodge_id: string; levy_outstanding: number }> } }>(`
      select public.get_council_dashboard('2020-01-01T00:00:00Z', now()) as report
    `)
    expect(councilDashboard.rows[0].report.lodges.map((l) => l.lodge_id)).toEqual([ids.lodgeOne])

    const registered = await database.query<{ lodge_id: string; owner_name: string }>(`
      select * from public.get_registered_lodges(null)
    `)
    expect(registered.rows.map((r) => r.lodge_id)).toEqual([ids.lodgeOne])
    expect(registered.rows[0].owner_name).toBe('Test Owner')

    const inspection = await database.query<{ id: string }>(`
      select public.create_inspection('${ids.lodgeOne}', 'Routine fictional inspection') as id
    `)
    await database.query(`select public.update_inspection('${inspection.rows[0].id}', 'Updated notes')`)
    const inspectionState = await database.query<{ notes: string }>(`
      select notes from public.inspections where id = '${inspection.rows[0].id}'
    `)
    expect(inspectionState.rows[0].notes).toBe('Updated notes')

    const councilReport = await database.query<{ report: { lodges: unknown[] } }>(`
      select public.generate_council_report('2020-01-01T00:00:00Z', now()) as report
    `)
    expect(councilReport.rows[0].report.lodges.length).toBe(1)

    await asUser(database, ids.tra)
    await expectSqlError(database, `
      select public.get_council_dashboard('2020-01-01T00:00:00Z', now())
    `, 'Forbidden')
    await expectSqlError(database, `
      select public.record_levy_collection('00000000-0000-4000-8000-000000000000', 1, 'REF', '40000000-0000-4000-8000-000000000010')
    `, 'Forbidden')
  })

  it('records municipal levy collections without over-collection', async () => {
    await database.exec('reset role')
    await database.exec(`
      insert into public.municipal_levy_assessments(
        id, lodge_id, period_start, declared_turnover, applied_rate, calculated_amount,
        legal_source, created_by, request_id
      ) values (
        '90000000-0000-4000-8000-000000000001', '${ids.lodgeOne}', '2026-11-01', 10000, 0.1, 1000,
        'Test Council bylaw (test fixture)', '${ids.council}', '90000000-0000-4000-8000-000000000002'
      );
    `)
    await asUser(database, ids.council)
    const collection = await database.query<{ id: string }>(`
      select public.record_levy_collection(
        '90000000-0000-4000-8000-000000000001', 600, 'LEVY-REF-1', '90000000-0000-4000-8000-000000000003') as id
    `)
    expect(collection.rows[0].id).toBeTruthy()
    const repeated = await database.query<{ id: string }>(`
      select public.record_levy_collection(
        '90000000-0000-4000-8000-000000000001', 600, 'LEVY-REF-1', '90000000-0000-4000-8000-000000000003') as id
    `)
    expect(repeated.rows[0].id).toBe(collection.rows[0].id)
    await expectSqlError(database, `
      select public.record_levy_collection(
        '90000000-0000-4000-8000-000000000001', 500, 'LEVY-REF-2', '90000000-0000-4000-8000-000000000004')
    `, 'outstanding levy balance')
  })

  it('scopes TRA operations and reviews returns without inventing taxes', async () => {
    await asUser(database, ids.owner)
    const period = new Date()
    period.setDate(1)
    const periodText = period.toISOString().slice(0, 8) + '01'
    const submitted = await database.query<{ id: string }>(`
      select public.submit_return('${ids.lodgeOne}', '${periodText}', 1800) as id
    `)
    expect(submitted.rows[0].id).toBeTruthy()

    await asUser(database, ids.receptionist)
    await expectSqlError(database, `
      select public.get_tra_dashboard('2020-01-01T00:00:00Z', now())
    `, 'Forbidden')
    await expectSqlError(database, `
      select public.get_taxpayer_summary('${ids.lodgeOne}')
    `, 'Forbidden')

    await asUser(database, ids.tra)
    const traDashboard = await database.query<{ report: { lodges: Array<{ lodge_id: string; current_period_return: { status: string } | null }> } }>(`
      select public.get_tra_dashboard('2020-01-01T00:00:00Z', now()) as report
    `)
    expect(traDashboard.rows[0].report.lodges.map((l) => l.lodge_id)).toEqual([ids.lodgeOne])
    expect(traDashboard.rows[0].report.lodges[0].current_period_return?.status).toBe('submitted_internal')

    const reconciliation = await database.query<{ report: { status: string } }>(`
      select public.reconcile_declared_turnover('${ids.lodgeOne}', '${periodText}') as report
    `)
    expect(reconciliation.rows[0].report.status).toBe('VARIANCE')

    await database.query(`
      select public.review_return('${submitted.rows[0].id}', 'accepted_internal', 'Matches internal records')
    `)
    const reviewed = await database.query<{ status: string }>(`
      select status from public.returns where id = '${submitted.rows[0].id}'
    `)
    expect(reviewed.rows[0].status).toBe('accepted_internal')

    const summary = await database.query<{ report: { submitted_periods: number } }>(`
      select public.get_compliance_summary('${ids.lodgeOne}') as report
    `)
    expect(Number(summary.rows[0].report.submitted_periods)).toBe(1)

    const taxpayer = await database.query<{ report: { lodge: { tin: string } } }>(`
      select public.get_taxpayer_summary('${ids.lodgeOne}') as report
    `)
    expect(taxpayer.rows[0].report.lodge.tin).toBe('900-111-001')

    const report = await database.query<{ report: { stays: { count: number } } }>(`
      select public.generate_taxpayer_report('${ids.lodgeOne}', '2020-01-01T00:00:00Z', now()) as report
    `)
    expect(Number(report.rows[0].report.stays.count)).toBeGreaterThan(0)

    const traGuests = await database.query<{ count: number }>(`
      select count(*)::int as count from public.guests
    `)
    expect(traGuests.rows[0].count).toBe(0)
  })

  it('protects administrative permission and tax configuration behind MFA', async () => {
    await database.exec('reset role')
    await database.exec('set role service_role')
    await database.query(`select public.bootstrap_system_admin('${ids.admin}', 'admin@example.test', 'Test Administrator')`)
    await database.exec('reset role')

    await asUser(database, ids.admin, { sub: ids.admin, aal: 'aal1' })
    await expectSqlError(database, `
      select public.admin_grant_user_permission('${ids.receptionist}', 'admin.settings.manage', 'No MFA attempt')
    `, 'MFA')

    await asUser(database, ids.admin, { sub: ids.admin, aal: 'aal2' })
    await database.query(`
      select public.admin_grant_user_permission('${ids.receptionist}', 'admin.settings.manage', 'Grant for testing')
    `)
    const granted = await database.query<{ count: number }>(`
      select count(*)::int as count from public.user_permissions
      where user_id = '${ids.receptionist}' and permission_key = 'admin.settings.manage'
    `)
    expect(granted.rows[0].count).toBe(1)
    await database.query(`
      select public.admin_revoke_user_permission('${ids.receptionist}', 'admin.settings.manage', 'Revoke for testing')
    `)
    const revoked = await database.query<{ count: number }>(`
      select count(*)::int as count from public.user_permissions
      where user_id = '${ids.receptionist}' and permission_key = 'admin.settings.manage'
    `)
    expect(revoked.rows[0].count).toBe(0)

    await database.query(`
      select public.admin_configure_tax_rate(
        'SERVICE_LEVY', '60000000-0000-4000-8000-000000000003', 0.03,
        '2026-01-01', null, 'Test council bylaw reference (fixture only)', false, 'Configure for testing')
    `)
    const taxRows = await database.query<{ count: number }>(`
      select count(*)::int as count from public.tax_configurations
    `)
    expect(taxRows.rows[0].count).toBe(1)

    await asUser(database, ids.tra)
    const traTaxConfig = await database.query<{ count: number }>(`
      select count(*)::int as count from public.tax_configurations
    `)
    expect(traTaxConfig.rows[0].count).toBe(1)
    await asUser(database, ids.receptionist)
    const receptionistTaxConfig = await database.query<{ count: number }>(`
      select count(*)::int as count from public.tax_configurations
    `)
    expect(receptionistTaxConfig.rows[0].count).toBe(0)
  })

  it('runs idempotent scheduled maintenance processes', async () => {
    await database.exec('reset role')
    await database.exec(`
      insert into public.reservations(id, lodge_id, room_id, check_in, expected_out, rate, status, created_by, request_id)
      values ('50000000-0000-4000-8000-000000000010', '${ids.lodgeOne}', '${ids.roomThree}',
        now() - interval '5 days', now() - interval '3 days', 1000, 'CONFIRMED',
        '${ids.receptionist}', '50000000-0000-4000-8000-000000000011');
      with g as (
        insert into public.guests(lodge_id, full_name, id_type, id_number)
        values ('${ids.lodgeOne}', 'Overdue Guest', 'NIDA', 'OVERDUE-1') returning id
      )
      insert into public.stays(id, lodge_id, room_id, guest_id, check_in, expected_out, rate, nights, created_by, request_id)
      select '50000000-0000-4000-8000-000000000012', '${ids.lodgeOne}', '${ids.roomOne}', g.id,
        now() - interval '3 days', now() - interval '2 days', 1000, 1,
        '${ids.receptionist}', '50000000-0000-4000-8000-000000000013'
      from g;
      insert into public.integration_events(id, lodge_id, provider, status, created_at)
      values ('50000000-0000-4000-8000-000000000014', '${ids.lodgeOne}', 'M-Pesa', 'Failed',
        now() - interval '2 hours');
    `)

    const expired = await database.query<{ count: number }>(`
      select private.expire_stale_reservations() as count
    `)
    expect(Number(expired.rows[0].count)).toBe(1)
    const expiredAgain = await database.query<{ count: number }>(`
      select private.expire_stale_reservations() as count
    `)
    expect(Number(expiredAgain.rows[0].count)).toBe(0)

    const flagged = await database.query<{ count: number }>(`
      select private.flag_overdue_checkouts() as count
    `)
    expect(Number(flagged.rows[0].count)).toBe(1)
    const flaggedAgain = await database.query<{ count: number }>(`
      select private.flag_overdue_checkouts() as count
    `)
    expect(Number(flaggedAgain.rows[0].count)).toBe(0)
    const overdueNotifications = await database.query<{ count: number }>(`
      select count(*)::int as count from public.notifications where title = 'Overdue checkout'
    `)
    expect(overdueNotifications.rows[0].count).toBe(2)

    const summaries = await database.query<{ count: number }>(`
      select private.prepare_monthly_summaries('2026-11-01') as count
    `)
    expect(Number(summaries.rows[0].count)).toBe(2)
    const summariesAgain = await database.query<{ count: number }>(`
      select private.prepare_monthly_summaries('2026-11-01') as count
    `)
    expect(Number(summariesAgain.rows[0].count)).toBe(2)
    const summaryRows = await database.query<{ count: number }>(`
      select count(*)::int as count from public.monthly_lodge_summaries
    `)
    expect(summaryRows.rows[0].count).toBe(2)

    const reminders = await database.query<{ count: number }>(`
      select private.send_compliance_reminders('2026-11-01') as count
    `)
    expect(Number(reminders.rows[0].count)).toBe(1)
    const remindersAgain = await database.query<{ count: number }>(`
      select private.send_compliance_reminders('2026-11-01') as count
    `)
    expect(Number(remindersAgain.rows[0].count)).toBe(0)

    const recovered = await database.query<{ count: number }>(`
      select private.recover_failed_integrations() as count
    `)
    expect(Number(recovered.rows[0].count)).toBe(1)
    const retryState = await database.query<{ status: string }>(`
      select status from public.integration_events where id = '50000000-0000-4000-8000-000000000014'
    `)
    expect(retryState.rows[0].status).toBe('Retry Scheduled')

    await database.exec(`
      update public.notifications set read_at = now() - interval '91 days';
    `)
    const pruned = await database.query<{ count: number }>(`
      select private.prune_read_notifications() as count
    `)
    expect(Number(pruned.rows[0].count)).toBe(4)
  })

  it('keeps new tables isolated and new buckets private with scoped storage policies', async () => {
    const rlsTables = await database.query<{ count: number }>(`
      select count(*)::int as count
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname in ('room_categories', 'tax_configurations', 'monthly_lodge_summaries')
        and c.relrowsecurity
    `)
    expect(rlsTables.rows[0].count).toBe(3)

    const privateBuckets = await database.query<{ count: number }>(`
      select count(*)::int as count from storage.buckets where not public
    `)
    expect(privateBuckets.rows[0].count).toBe(8)

    await asUser(database, ids.receptionist)
    const categories = await database.query<{ count: number }>(`
      select count(*)::int as count from public.room_categories where lodge_id = '${ids.lodgeOne}'
    `)
    expect(categories.rows[0].count).toBe(2)
    const statutoryRates = await database.query<{ count: number }>(`
      select count(*)::int as count from public.statutory_rates
    `)
    expect(statutoryRates.rows[0].count).toBe(0)

    await asUser(database, ids.council)
    const councilRates = await database.query<{ count: number }>(`
      select count(*)::int as count from public.statutory_rates where council = 'Test Council'
    `)
    expect(councilRates.rows[0].count).toBe(1)

    await asUser(database, ids.owner)
    await database.query(`
      insert into storage.objects(bucket_id, name)
      values ('business-licenses', '${ids.lodgeOne}/license.pdf')
    `)
    await expectSqlError(database, `
      insert into storage.objects(bucket_id, name)
      values ('business-licenses', '${ids.lodgeTwo}/license.pdf')
    `, 'row-level security')

    await asUser(database, ids.council)
    await expectSqlError(database, `
      insert into storage.objects(bucket_id, name)
      values ('business-licenses', '${ids.lodgeOne}/license.pdf')
    `, 'row-level security')

    await asUser(database, ids.tra)
    await database.query(`
      insert into storage.objects(bucket_id, name)
      values ('audit-attachments', '${ids.lodgeOne}/notice.pdf')
    `)
    await expectSqlError(database, `
      insert into storage.objects(bucket_id, name)
      values ('audit-attachments', '${ids.lodgeTwo}/notice.pdf')
    `, 'row-level security')
  })
})
