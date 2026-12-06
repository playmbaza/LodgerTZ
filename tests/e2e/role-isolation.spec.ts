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
