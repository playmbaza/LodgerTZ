import { test, expect } from '@playwright/test'

test('login has no demo accounts or fictional business records', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Receptionist', exact: true })).toHaveCount(0)
  await expect(page.getByText('Quick demo login')).toHaveCount(0)
  await expect(page.getByText(/Mlimani View Lodge|Amina Said|DEMO-NIDA/)).toHaveCount(0)
})

test('an unauthenticated user cannot open a role portal directly', async ({ page }) => {
  await page.goto('/tra/dashboard')
  await expect(page).toHaveURL(/\/login/)
})

test('legacy persisted demo state is deleted and cannot authorize a portal', async ({ page }) => {
  await page.goto('/login')
  await page.evaluate(() => {
    localStorage.setItem('lodgeledger-demo', JSON.stringify({
      state: {
        role: 'TRA_OFFICER',
        lodgeId: 'mlimani',
        lodges: [{ name: 'Mlimani View Lodge' }],
        stays: [{ guestName: 'Amina Said' }]
      },
      version: 0
    }))
    localStorage.setItem('ll-data', JSON.stringify({ guests: [{ name: 'Amina Said' }] }))
    sessionStorage.setItem('ll-role', 'tra')
  })

  await page.goto('/tra/dashboard')

  await expect(page).toHaveURL(/\/login/)
  expect(await page.evaluate(() => localStorage.getItem('lodgeledger-demo'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('ll-data'))).toBeNull()
  expect(await page.evaluate(() => sessionStorage.getItem('ll-role'))).toBeNull()
  await expect(page.getByText(/Mlimani View Lodge|Amina Said/)).toHaveCount(0)
})

test('owner signup replaces the old invitation workflow', async ({ page }) => {
  await page.goto('/login')
  await expect(page.getByRole('link', { name: 'Create your account' })).toBeVisible()
  await page.getByRole('link', { name: 'Create your account' }).click()
  await expect(page.getByRole('heading', { name: 'Create owner account' })).toBeVisible()
  await expect(page.getByLabel('Email address')).toBeVisible()
})

test('all retired portal URLs redirect to sign in', async ({ page }) => {
  for (const route of ['/admin/dashboard', '/council/dashboard', '/tra/dashboard']) {
    await page.goto(route)
    await expect(page).toHaveURL(/\/login/)
  }
})

test('public lodge QR route opens the guest flow without a staff dashboard', async ({page})=>{
  await page.route('https://guest-test.supabase.co/rest/v1/rpc/guest_lodge_catalog',route=>route.fulfill({json:{name:'Test Lodge',enabled:true,rooms:[]}}))
  await page.goto('/guest/10000000-0000-4000-8000-000000000001')
  await expect(page.getByRole('heading',{name:'Your details'})).toBeVisible()
  await expect(page.getByLabel('Full name')).toBeVisible()
  await expect(page.getByLabel('Lodge name or location')).toHaveCount(0)
  await expect(page.getByText('Authenticated workspace')).toHaveCount(0)
})

test('new owner registers and signs in immediately without an email confirmation', async ({ page }) => {
  const user = {
    id: '10000000-0000-4000-8000-000000000001',
    email: 'owner@example.com',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'email' },
    user_metadata: { lodgeledger_owner_signup: true },
    created_at: '2026-12-26T00:00:00Z',
  }
  const jwt = [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: user.id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'),
    'test-signature',
  ].join('.')
  const calls: string[] = []
  const region = '10000000-0000-4000-8000-000000000011'
  const district = '10000000-0000-4000-8000-000000000012'
  const council = '10000000-0000-4000-8000-000000000013'
  const ward = '10000000-0000-4000-8000-000000000014'
  const lodge = '10000000-0000-4000-8000-000000000015'
  const locationRequests: string[] = []
  let lodgeCreated = false
  let regionFailed = false
  await page.route('https://guest-test.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/functions/v1/register-owner') {
      calls.push('register')
      expect(route.request().postDataJSON()).toEqual({ email: user.email, password: 'SecureExample123!' })
      return route.fulfill({ status: 201, json: { ok: true } })
    }
    if (path === '/auth/v1/token') {
      calls.push('sign-in')
      return route.fulfill({ json: { access_token: jwt, token_type: 'bearer', expires_in: 3600, refresh_token: 'test-refresh-token', user } })
    }
    if (path === '/auth/v1/signup') {
      calls.push('email-signup')
      return route.fulfill({ status: 400, json: { message: 'Email confirmation required' } })
    }
    if (path === '/auth/v1/user') return route.fulfill({ json: user })
    if (path === '/rest/v1/profiles') return route.fulfill({ json: { role: 'LODGE_OWNER', lodge_id: lodgeCreated ? lodge : null, account_status: lodgeCreated ? 'ACTIVE' : 'PENDING_APPROVAL' } })
    if (path === '/rest/v1/geographic_jurisdictions') throw new Error('Onboarding must not download the complete location table.')
    if (path === '/rest/v1/rpc/guest_location_options') {
      const { p_level, p_parent } = route.request().postDataJSON()
      locationRequests.push(p_level)
      if (p_level === 'REGION') {
        expect(p_parent).toBeNull()
        if (!regionFailed) {
          regionFailed = true
          return route.fulfill({ status: 503, json: { message: 'Temporary network error' } })
        }
        return route.fulfill({ json: [{ id: region, name: 'Test Region' }] })
      }
      if (p_level === 'DISTRICT') {
        expect(p_parent).toBe(region)
        return route.fulfill({ json: [{ id: district, name: 'Test District' }] })
      }
      if (p_level === 'COUNCIL') {
        expect(p_parent).toBe(district)
        return route.fulfill({ json: [{ id: council, name: 'Test Council' }] })
      }
      if (p_level === 'WARD') {
        expect(p_parent).toBe(council)
        return route.fulfill({ json: [{ id: ward, name: 'Test Ward' }] })
      }
      throw new Error('Unexpected location level: ' + p_level)
    }
    if (path === '/rest/v1/rpc/owner_setup_lodge') {
      expect(route.request().postDataJSON()).toEqual({
        p_name: 'Test Lodge', p_owner_name: 'Test Owner', p_phone: '0700000000',
        p_ward: ward, p_street: null
      })
      lodgeCreated = true
      return route.fulfill({ json: lodge })
    }
    return route.fulfill({ json: [] })
  })
  await page.goto('/register')
  await page.getByLabel('Email address').fill(user.email)
  await page.locator('input[name="password"]').fill('SecureExample123!')
  await page.locator('input[name="confirm"]').fill('SecureExample123!')
  await page.getByRole('button', { name: 'Create owner account' }).click()
  await expect(page).toHaveURL(/\/owner\/onboarding/)
  await expect(page.getByRole('heading', { name: 'Set up your lodge' })).toBeVisible()
  expect(calls).toEqual(['register', 'sign-in'])
  await expect(page.getByText(/check your email for a confirmation link/i)).toHaveCount(0)
  await page.getByLabel('Lodge name').fill('Test Lodge')
  await page.getByLabel('Owner name').fill('Test Owner')
  await page.getByLabel('Contact phone').fill('0700000000')
  await expect(page.getByLabel('Region', { exact: true })).toBeVisible()
  await expect(page.getByLabel('District', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('Council', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('Ward', { exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Open my lodge' })).toBeDisabled()
  await expect(page.getByText('Could not load region.')).toBeVisible()
  expect(locationRequests).toEqual(['REGION'])
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByLabel('Lodge name')).toHaveValue('Test Lodge')
  await page.getByLabel('Region', { exact: true }).selectOption(region)
  await page.getByLabel('District', { exact: true }).selectOption(district)
  await page.getByLabel('Council', { exact: true }).selectOption(council)
  await page.getByLabel('Ward', { exact: true }).selectOption(ward)
  expect(locationRequests).toEqual(['REGION', 'REGION', 'DISTRICT', 'COUNCIL', 'WARD'])
  await expect(page.getByRole('button', { name: 'Open my lodge' })).toBeEnabled()
  await page.getByRole('button', { name: 'Open my lodge' }).click()
  await expect(page).toHaveURL(/\/owner\/dashboard/)
  expect(lodgeCreated).toBe(true)
})

test('homepage is guest-first and staff login is separate', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Welcome to LodgeLedger' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Check In Scan lodge QR code/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Check Out \/ Payment/ })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: /Login Owner and reception only/ }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to guest home' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('reception can check in a foreign visitor and optional companion', async ({ page }) => {
  const lodge='10000000-0000-4000-8000-000000000001'
  const room='20000000-0000-4000-8000-000000000001'
  const user={id:'30000000-0000-4000-8000-000000000001',email:'staff@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-12-26T00:00:00Z'}
  const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'test-signature'].join('.')
  let submitted=false
  await page.route('https://guest-test.supabase.co/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/auth/v1/token')return route.fulfill({json:{access_token:jwt,token_type:'bearer',expires_in:3600,refresh_token:'test-refresh-token',user}})
    if(path==='/auth/v1/user')return route.fulfill({json:user})
    if(path==='/rest/v1/profiles')return route.fulfill({json:{role:'RECEPTIONIST',lodge_id:lodge,account_status:'ACTIVE'}})
    if(path==='/rest/v1/rpc/get_reception_dashboard')return route.fulfill({json:{rooms:1,available:1,occupied:0,cleaning:0,maintenance:0,reserved:0,active_stays:0,current_guests:0,arrivals_today:0,departures_today:0,booked_revenue_today:0,payments_collected_today:0,outstanding_balances:0,shift:null}})
    if(path==='/rest/v1/rpc/reception_guest_queue')return route.fulfill({json:{checkins:[],payments:[],checkouts:[]}})
    if(path==='/rest/v1/rooms')return route.fulfill({json:[{id:room,lodge_id:lodge,number:'101',room_type:'Double',rate:30000,status:'Available',max_occupancy:2,additional_guest_charge:5000}]})
    if(path==='/rest/v1/rpc/check_in_multi_guest'){
      const data=route.request().postDataJSON()
      expect(data.p_guests).toEqual([
        expect.objectContaining({foreigner:true,full_name:'Foreign Guest',citizenship_iso:'KE',id_type:'Passport',id_number:'PASS-TEST',purpose:'Visit'}),
        {simple_companion:true,full_name:'Other Guest',phone:'+255712345678',gender:'Male',citizenship_iso:'TZ',relationship:'Partner'}
      ])
      submitted=true
      return route.fulfill({json:[{stay_id:'40000000-0000-4000-8000-000000000001',payment_id:null}]})
    }
    return route.fulfill({json:[]})
  })
  // Restore the mocked authenticated staff session, as on a receptionist's return visit.
  await page.addInitScript(session=>{
    localStorage.setItem('sb-guest-test-auth-token',JSON.stringify(session))
  },{access_token:jwt,token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,refresh_token:'test-refresh-token',user})
  await page.goto('/reception/rooms')
  await page.getByRole('button',{name:'Check in',exact:true}).click()
  await expect(page.getByLabel('Passport number')).toHaveCount(0)
  await page.getByLabel('Full name',{exact:true}).fill('Foreign Guest')
  await page.getByLabel('Mobile number',{exact:true}).fill('+254700123456')
  await page.getByLabel('Foreigner (non-Tanzanian)').check()
  await page.getByLabel('Country of origin').selectOption('KE')
  await page.getByLabel('Passport number').fill('PASS-TEST')
  await page.getByLabel('Purpose of visit').fill('Visit')
  await page.getByRole('button',{name:'Add accompanying guest'}).click()
  await page.getByLabel('Companion full name').fill('Other Guest')
  await page.getByLabel('Relationship',{exact:true}).selectOption('Partner')
  await page.getByLabel('Companion mobile number').fill('0712345678')
  await page.getByLabel('Gender',{exact:true}).selectOption('Male')
  await page.getByLabel('Nationality',{exact:true}).selectOption('TZ')
  await expect(page.getByText('Guests: 2 / 2 · Booked value')).toBeVisible()
  await page.getByRole('button',{name:'Confirm check-in'}).click()
  await expect(page.getByRole('button',{name:'Check in',exact:true})).toBeVisible()
  expect(submitted).toBe(true)
})
