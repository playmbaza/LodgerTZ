import { test, expect } from '@playwright/test'
test.beforeEach(async ({page})=>{await page.addInitScript(()=>localStorage.setItem('ll-language','en'))})

test('the shared brand, credit footer, favicon and installable icons work across responsive public pages', async ({page,request}) => {
  await page.route('https://guest-test.supabase.co/rest/v1/rpc/guest_lodge_catalog', route => route.fulfill({
    json: {name:'Test Lodge',enabled:true,rooms:[]}
  }))
  for (const [route, heading] of [
    ['/', 'Welcome to LodgeLedger'],
    ['/login','Sign in'],
    ['/register','Create owner account'],
    ['/guest/10000000-0000-4000-8000-000000000001','Your details']
  ]) {
    await page.goto(route)
    await expect(page.getByRole('heading',{name:heading,exact:true})).toBeVisible()
    const logo=page.locator('.brand-mark')
    await expect.poll(()=>logo.evaluate((el: HTMLImageElement)=>el.complete&&el.naturalWidth>0)).toBe(true)
    await expect(page.getByText('David Mbaza',{exact:true})).toBeVisible()
    await expect(page.getByText('PlayGO Tanzania',{exact:true})).toBeVisible()
    for (const width of [320,390,768,1280]) {
      await page.setViewportSize({width,height:844})
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    if (route==='/' || route==='/login') {
      await page.setViewportSize({width:390,height:844})
      await page.screenshot({path:'test-results/brand-'+(route==='/'?'guest':'login')+'-mobile.png',fullPage:true})
      await page.setViewportSize({width:1280,height:900})
      await page.screenshot({path:'test-results/brand-'+(route==='/'?'guest':'login')+'-desktop.png',fullPage:true})
    }
  }
  for (const [path,type] of [
    ['/favicon.svg','image/svg+xml'], ['/favicon.ico','image/x-icon'], ['/favicon-32.png','image/png'],
    ['/apple-touch-icon.png','image/png'], ['/icon-192.png','image/png'], ['/icon-512.png','image/png']
  ]) {
    const response=await request.get(path)
    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain(type)
    expect((await response.body()).length).toBeGreaterThan(200)
  }
  const manifest=await (await request.get('/manifest.webmanifest')).json()
  expect(manifest.theme_color).toBe('#12365b')
  expect(manifest.icons.map((icon:{sizes:string})=>icon.sizes)).toEqual(['192x192','512x512'])
  await page.evaluate(()=>localStorage.setItem('ll-theme','dark'))
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass('dark')
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280)
  await page.screenshot({path:'test-results/brand-guest-dark.png',fullPage:true})
})
