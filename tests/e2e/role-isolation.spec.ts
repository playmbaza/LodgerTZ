import { test, expect } from '@playwright/test'
test.beforeEach(async ({page})=>{await page.addInitScript(()=>localStorage.setItem('ll-language','en'))})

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
    if(path==='/rest/v1/rpc/reception_guest_queue_v2')return route.fulfill({json:{checkins:[],payments:[],checkouts:[]}})
    if(path==='/rest/v1/rooms')return route.fulfill({json:[{id:room,lodge_id:lodge,number:'101',room_type:'Double',rate:30000,status:'Available',max_occupancy:2,additional_guest_charge:5000}]})
    if(path==='/rest/v1/rpc/check_in_multi_guest_v2'){
      const data=route.request().postDataJSON()
      expect(data.p_guests).toEqual([
        expect.objectContaining({foreigner:true,full_name:'Foreign Guest',citizenship_iso:'KE',id_type:'Passport',id_number:'PASS-TEST',purpose:'Visit'}),
        {simple_companion:true,full_name:'Other Guest',phone:'+255712345678',gender:'Male',citizenship_iso:'TZ',relationship:'Partner'}
      ])
      submitted=true
      return route.fulfill({json:[{stay_id:'40000000-0000-4000-8000-000000000001',payment_id:null,guest_reference:'T20261227-R101'}]})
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
  await expect(page.getByText('T20261227-R101',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Done',exact:true}).click()
  await expect(page.getByRole('button',{name:'Check in',exact:true})).toBeVisible()
  expect(submitted).toBe(true)
})

test('owner creates receptionist with contact and ID even after first session token expires, and selects room type',async({page})=>{
  const lodge='10000000-0000-4000-8000-000000000001'
  const staff='30000000-0000-4000-8000-000000000002'
  const room='20000000-0000-4000-8000-000000000001'
  const user={id:'30000000-0000-4000-8000-000000000001',email:'owner@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-12-26T00:00:00Z'}
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const jwt=(version:number)=>[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,role:'authenticated',exp:expiresAt,version})).toString('base64url'),'test-signature'].join('.')
  const session=(version:number)=>({access_token:jwt(version),token_type:'bearer',expires_at:expiresAt,expires_in:3600,refresh_token:'test-refresh-token',user})
  let calls=0;let refreshes=0;let requestId:string|undefined;let created=false;let savedRoom=false;let active=true;let name='Test Receptionist';let phone='+255712345678';let reset=false
  const login='M2026-R001'
  await page.route('https://guest-test.supabase.co/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/auth/v1/user')return route.fulfill({json:user})
    if(path==='/auth/v1/token'){
      refreshes++
      expect(route.request().postDataJSON()).toMatchObject({refresh_token:'test-refresh-token'})
      return route.fulfill({json:session(2)})
    }
    if(path==='/rest/v1/profiles')return route.fulfill({json:{role:'LODGE_OWNER',lodge_id:lodge,account_status:'ACTIVE'}})
    if(path==='/rest/v1/lodges')return route.fulfill({json:[{id:lodge,name:'Test Lodge',ward:'Test Ward'}]})
    if(path==='/rest/v1/rpc/owner_staff_directory_v5')return route.fulfill({json:created?[{id:'staff-record',user_id:staff,full_name:name,login_id:login,login_email:null,job_title:'Receptionist',active,phone,id_type:'NIDA',id_reference:'•••• 3456',employee_number:'EMP-1'}]:[]})
    if(path==='/rest/v1/rpc/owner_set_staff_access'){
      const body=route.request().postDataJSON()
      expect(body).toMatchObject({p_lodge:lodge,p_user:staff,p_reason:'Access test'})
      active=body.p_active;return route.fulfill({json:null})
    }
    if(path==='/rest/v1/rpc/owner_update_staff_details'){
      const body=route.request().postDataJSON()
      expect(body).toMatchObject({p_lodge:lodge,p_user:staff,p_full_name:'Updated Receptionist',p_phone:'+255712345679',p_id_number:''})
      name=body.p_full_name;phone=body.p_phone;return route.fulfill({json:null})
    }
    if(path==='/rest/v1/rpc/owner_delete_staff'){
      expect(route.request().postDataJSON()).toEqual({p_lodge:lodge,p_user:staff})
      created=false;return route.fulfill({json:null})
    }
    if(path==='/functions/v1/create-receptionist'){
      const body=route.request().postDataJSON()
      if(body.action==='resetPassword'){
        expect(body).toEqual({action:'resetPassword',lodgeId:lodge,userId:staff,password:'Example8'})
        reset=true;return route.fulfill({json:{success:true}})
      }
      calls++
      expect(body).toMatchObject({fullName:'Test Receptionist',phone:'+255712345678',idType:'NIDA',idNumber:'TEST-ID-123456',lodgeId:lodge,password:'StrongExample123!',jobTitle:'Receptionist'})
      if(calls===1){
        requestId=body.idempotencyKey
        expect(route.request().headers().authorization).toBe('Bearer '+jwt(1))
        return route.fulfill({status:401,json:{error:'Session expired'}})
      }
      expect(body.idempotencyKey).toBe(requestId)
      expect(route.request().headers().authorization).toBe('Bearer '+jwt(2))
      created=true;return route.fulfill({status:201,json:{loginId:login}})
    }
    if(path==='/rest/v1/room_categories')return route.fulfill({json:[]})
    if(path==='/rest/v1/rooms')return route.fulfill({json:savedRoom?[{id:room,lodge_id:lodge,number:'101',room_type:'Double',rate:30000,status:'Available',max_occupancy:2,additional_guest_charge:5000}]:[]})
    if(path==='/rest/v1/rpc/create_room'){
      expect(route.request().postDataJSON()).toMatchObject({p_lodge:lodge,p_number:'101',p_room_type:'Double',p_rate:30000})
      savedRoom=true;return route.fulfill({json:room})
    }
    if(path==='/rest/v1/rpc/configure_room_capacity'){
      expect(route.request().postDataJSON()).toEqual({p_room:room,p_max_occupancy:2,p_additional_guest_charge:5000})
      return route.fulfill({json:null})
    }
    return route.fulfill({json:[]})
  })
  await page.addInitScript(value=>localStorage.setItem('sb-guest-test-auth-token',JSON.stringify(value)),session(1))
  await page.setViewportSize({width:390,height:844})
  await page.goto('/owner/staff')
  await expect(page.getByText('David Mbaza',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Open navigation'}).click()
  await expect(page.getByRole('navigation',{name:'Workspace navigation'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Receptionists',exact:true})).toHaveAttribute('aria-current','page')
  await page.getByRole('button',{name:'Close navigation menu'}).click()
  await expect(page.getByLabel('Full name',{exact:true})).toHaveCount(0)
  await page.getByRole('button',{name:'Add receptionist',exact:true}).click()
  await page.getByLabel('Full name',{exact:true}).fill('Test Receptionist')
  await page.getByLabel('Mobile number',{exact:true}).fill('0712345678')
  await page.getByLabel('ID type',{exact:true}).selectOption('NIDA')
  await page.getByLabel('ID number',{exact:true}).fill('TEST-ID-123456')
  await page.getByLabel('Initial password').fill('StrongExample123!')
  await page.getByRole('button',{name:'Create access'}).click()
  const success=page.getByRole('region',{name:'Receptionist created'})
  const staffCard=page.getByRole('article',{name:'Test Receptionist'})
  await expect(success).toBeVisible()
  await expect(success.getByText(login,{exact:true})).toBeVisible()
  await expect(success.getByText('Active',{exact:true})).toBeVisible()
  await expect(staffCard.getByText('Active',{exact:true})).toBeVisible()
  await expect(staffCard.getByText('+255712345678',{exact:true})).toBeVisible()
  await expect(staffCard.getByText('NIDA •••• 3456',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Full name',{exact:true})).toHaveCount(0)
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:844})
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    for(const section of [success,staffCard]){
      await expect.poll(()=>section.evaluate(el=>{
        const code=el.querySelector('.staff-login-value')!
        return code.scrollWidth<=code.clientWidth && code.getBoundingClientRect().right<=el.getBoundingClientRect().right
      })).toBe(true)
    }
  }
  await page.setViewportSize({width:1280,height:900})
  await page.screenshot({path:'test-results/receptionist-created-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  await page.context().grantPermissions(['clipboard-read','clipboard-write'])
  await success.getByRole('button',{name:'Copy login ID'}).click()
  await expect(success.getByRole('button',{name:'Copied'})).toBeVisible()
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(login)
  await page.screenshot({path:'test-results/receptionist-created-mobile.png',fullPage:true})
  expect(calls).toBe(2);expect(refreshes).toBe(1)
  await success.getByRole('button',{name:'Add another receptionist'}).click()
  await expect(page.getByLabel('Full name',{exact:true})).toBeEmpty()
  await expect(success).toHaveCount(0)
  await page.reload()
  await expect(staffCard.getByText('Active',{exact:true})).toBeVisible()
  await staffCard.getByRole('button',{name:'Copy login ID'}).click()
  await expect(staffCard.getByRole('button',{name:'Copied'})).toBeVisible()
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(login)
  await page.getByLabel('Reason for access changes').fill('Access test')
  await staffCard.getByRole('button',{name:'Suspend access'}).click()
  await expect(staffCard.getByText('Suspended',{exact:true})).toBeVisible()
  await page.getByLabel('Reason for access changes').fill('Access test')
  await staffCard.getByRole('button',{name:'Restore access'}).click()
  await expect(staffCard.getByText('Active',{exact:true})).toBeVisible()
  await staffCard.getByRole('button',{name:'Edit details'}).click()
  await staffCard.getByLabel('Full name',{exact:true}).fill('Updated Receptionist')
  await staffCard.getByLabel('Mobile number',{exact:true}).fill('0712345679')
  await staffCard.getByRole('button',{name:'Save changes'}).click()
  const edited=page.getByRole('article',{name:'Updated Receptionist'})
  await expect(edited).toBeVisible()
  await expect(edited.getByText('+255712345679')).toBeVisible()
  await edited.getByRole('button',{name:'Change password'}).click()
  await edited.getByLabel('New password',{exact:true}).fill('Example8')
  await edited.getByLabel('Confirm new password',{exact:true}).fill('Mismatch8')
  await edited.getByRole('button',{name:'Save password'}).click()
  await expect(edited.getByText('Passwords do not match.')).toBeVisible()
  await edited.getByLabel('Confirm new password',{exact:true}).fill('Example8')
  await edited.getByRole('button',{name:'Save password'}).click()
  await expect(page.getByText('Password changed. Share the new password privately.')).toBeVisible()
  expect(reset).toBe(true)
  await edited.getByRole('button',{name:'Delete',exact:true}).click()
  await edited.getByRole('button',{name:'Cancel'}).click()
  await expect(edited).toBeVisible()
  await edited.getByRole('button',{name:'Delete',exact:true}).click()
  await edited.getByRole('button',{name:'Confirm delete'}).click()
  await expect(edited).toHaveCount(0)
  await expect(page.getByText('Receptionist removed. Historical records are retained.')).toBeVisible()
  await page.goto('/owner/rooms')
  await expect(page.getByLabel('Room number')).toHaveCount(0)
  await page.getByRole('button',{name:'Add room',exact:true}).click()
  const types=page.getByRole('combobox',{name:'Room type',exact:true})
  await expect(types).toBeEnabled()
  await types.selectOption('Double')
  await page.getByLabel('Room number').fill('101')
  await page.getByLabel('Nightly rate (TZS)').fill('30000')
  await page.getByLabel('Maximum guests').fill('2')
  await page.getByLabel('Extra guest charge (TZS)').fill('5000')
  await page.getByRole('button',{name:'Add room',exact:true}).click()
  await expect(page.getByText('Room saved.')).toBeVisible()
  await expect(page.getByRole('cell',{name:'Double',exact:true})).toBeVisible()
  expect(savedRoom).toBe(true)
})

test('receptionist signs in with a case-insensitive short login ID and receives a regular Auth session',async({page})=>{
  const lodge='10000000-0000-4000-8000-000000000001'
  const user={id:'30000000-0000-4000-8000-000000000002',email:'reception-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa@lodgeledger.invalid',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-12-26T00:00:00Z'}
  const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'test-signature'].join('.')
  let loginCalls=0
  await page.route('https://guest-test.supabase.co/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/functions/v1/receptionist-login'){
      loginCalls++
      expect(route.request().postDataJSON()).toEqual({loginId:'M2026-R001',password:'Example8'})
      return route.fulfill({json:{access_token:jwt,refresh_token:'test-refresh-token'}})
    }
    if(path==='/auth/v1/token')throw new Error('Short ID must not be sent to Auth as a phone number.')
    if(path==='/auth/v1/user')return route.fulfill({json:user})
    if(path==='/rest/v1/profiles')return route.fulfill({json:{role:'RECEPTIONIST',lodge_id:lodge,account_status:'ACTIVE'}})
    return route.fulfill({json:[]})
  })
  await page.goto('/login')
  await page.getByLabel('Email, login ID or phone').fill('m2026-r001')
  await page.getByLabel('Password',{exact:true}).fill('Example8')
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect(page).toHaveURL(/\/reception\/dashboard/)
  expect(loginCalls).toBe(1)
})
