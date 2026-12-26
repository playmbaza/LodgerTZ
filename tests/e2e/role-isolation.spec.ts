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
