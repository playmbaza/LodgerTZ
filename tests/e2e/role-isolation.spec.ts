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
  await expect(page.getByRole('heading',{name:'Welcome'})).toBeVisible()
  await expect(page.getByRole('button',{name:/Check in/})).toBeVisible()
  await expect(page.getByRole('button',{name:/Checkout, payment & receipts/})).toBeVisible()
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
    if (path === '/rest/v1/profiles') return route.fulfill({ json: { role: 'LODGE_OWNER', lodge_id: null, account_status: 'PENDING_APPROVAL' } })
    if (path === '/rest/v1/geographic_jurisdictions') return route.fulfill({ json: [] })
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
})

test('homepage is guest-first and staff login is separate', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Welcome to LodgeLedger' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Check In Enter/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Check Out \/ Payment/ })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: /Login Owner and reception only/ }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to guest home' }).click()
  await expect(page).toHaveURL(/\/$/)
})
