import { test, expect } from '@playwright/test'
test.beforeEach(async ({page})=>{await page.addInitScript(()=>localStorage.setItem('ll-language','en'))})
import { stat } from 'node:fs/promises'
import QRCode from 'qrcode'

test('mobile guest flow: submit, find via ID, confirm payment, download receipt',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  const lodge='10000000-0000-4000-8000-000000000001'
  let code:string | undefined
  let state:'PENDING'|'APPROVED'|'CHECKED_OUT'='PENDING'
  let checkout=false
  let paymentPending=false
  let verified=false
  await page.route('https://guest-test.supabase.co/**',async route=>{
    const req=route.request()
    const rpc=req.url().split('/').pop()
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,GET,OPTIONS'}
    if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers});return}
    let response:unknown
    if(rpc==='guest_find_stay_lodge_v2'){expect(req.postDataJSON().p_code).toBe(code);response=lodge}
    else if(rpc==='guest_lodge_catalog')response={name:'Test Lodge',enabled:true,rooms:[{id:'20000000-0000-4000-8000-000000000001',number:'101',type:'Standard',rate:30000}]}
    else if(rpc==='guest_submit_checkin_v2'){const body=req.postDataJSON();code=body.p_code;expect(body.p_details.full_name).toBe('Guest Tester');expect(body.p_details).toMatchObject({foreigner:true,citizenship_iso:'US',id_type:'Passport',id_number:'ID-123',purpose:'Holiday'});expect(body.p_details.companion).toBeUndefined();response='T20261227-R101'}
    else if(rpc==='guest_stay_status_v2'){
      expect(req.postDataJSON().p_code).toBe(code)
      response={guest_reference:'T20261227-R101',status:state,room:'101',nights:1,booked:30000,paid:verified?30000:0,balance:verified?0:30000,checkout_requested:checkout,payment_pending:paymentPending,payment_instructions:'Pay at reception',receipts:verified?[{code:'INTERNAL-TEST-01',date:'2026-12-26T12:00:00Z',amount:30000,method:'M-Pesa',guest:'Guest Tester',room:'101',paid:30000,balance:0}]:[]}
    }else if(rpc==='guest_claim_payment'){
      const body=req.postDataJSON();expect(body.p_code).toBe(code);expect(body.p_checkout).toBe(true);expect(body.p_amount).toBe(30000);expect(body.p_reference).toBe('TXN-001');checkout=true;paymentPending=true;response='40000000-0000-4000-8000-000000000001'
    }else{await route.fulfill({status:404,headers,json:{message:'Unknown mock route'}});return}
    await route.fulfill({headers,json:response})
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => { throw new DOMException('Test camera denied', 'NotAllowedError') },
    })
  })
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Welcome to LodgeLedger'})).toBeVisible()
  await page.getByRole('link',{name:/Check In Scan lodge QR code/}).click()
  await expect(page.getByRole('heading',{name:'Scan lodge QR'})).toBeVisible()
  await expect(page.getByLabel('Lodge name or location')).toHaveCount(0)
  await expect(page.getByText(/Camera access was denied/)).toBeVisible()
  const invalid=await QRCode.toBuffer('https://example.com/guest/'+lodge,{width:400})
  await page.locator('input[type=file]').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:invalid})
  await expect(page.getByRole('alert')).toContainText('This is not a LodgeLedger lodge QR code.')
  const qr=await QRCode.toBuffer('https://lodgeledger-tz.vercel.app/guest/'+lodge,{width:400})
  await page.locator('input[type=file]').setInputFiles({name:'lodge.png',mimeType:'image/png',buffer:qr})
  await expect(page).toHaveURL(new RegExp('/guest/'+lodge))
  await expect(page.getByRole('heading',{name:'Your details'})).toBeVisible()
  await expect(page.getByText('Test Lodge',{exact:true})).toBeVisible()
  await page.getByLabel('Full name').fill('Guest Tester')
  await page.getByLabel('Mobile number').fill('+14155550123')
  await expect(page.getByLabel('Country of origin')).toHaveCount(0)
  await page.getByLabel('Foreigner (non-Tanzanian)').check()
  await page.getByLabel('Country of origin').selectOption('US')
  await page.getByLabel('Passport number').fill('ID-123')
  await page.getByLabel('Purpose of visit').fill('Holiday')
  await expect(page.getByLabel('Country of residence')).toHaveValue('US')
  await page.getByRole('checkbox',{name:/I confirm the information/}).check()
  await page.getByRole('button',{name:'Continue to rooms'}).click()
  await page.getByRole('button',{name:/Room 101/}).click()
  await page.getByRole('button',{name:'Complete check-in request'}).click()
  await expect(page.getByText('Waiting for reception')).toBeVisible()
  expect(code).toMatch(/^[0-9a-f-]{36}$/)
  await expect(page.getByText('T20261227-R101',{exact:true})).toBeVisible()
  const access=(await page.locator('.guest-id-box code').nth(1).textContent())!
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
  state='APPROVED'
  await page.getByRole('button',{name:'Refresh status'}).click()
  await expect(page.getByText('Check-in approved')).toBeVisible()
  // Guest leaves the initial screen and returns with their ID.
  await page.goto('/')
  await page.getByRole('link',{name:/Check Out \/ Payment/}).click()
  await page.getByLabel('Guest ID',{exact:true}).fill('T20261227-R101')
  await page.getByLabel('Private access code',{exact:true}).fill(access)
  await page.getByRole('button',{name:'Find my stay'}).click()
  await expect(page).toHaveURL(/\/guest\/find-stay$/)
  expect(page.url()).not.toContain(code!)
  await page.getByRole('button',{name:/Check out Confirm your remaining payment/}).click()
  await page.getByLabel('Payment method').selectOption('M-Pesa')
  await page.getByLabel('Transaction reference').fill('TXN-001')
  await page.getByRole('checkbox').check()
  await page.getByRole('button',{name:'Send payment & checkout'}).click()
  await expect(page.getByText('Your payment is awaiting reception verification.',{exact:false})).toBeVisible()
  await expect(page.getByRole('button',{name:'PDF'})).toHaveCount(0)
  verified=true;paymentPending=false;state='CHECKED_OUT'
  await page.getByRole('button',{name:'Refresh status'}).click()
  await expect(page.getByText('Checkout confirmed by reception.')).toBeVisible()
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:'PDF'}).click()
  const pdf=await download
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/)
  expect((await stat((await pdf.path())!)).size).toBeGreaterThan(500)
})


test('camera scans the QR, opens the correct lodge, and releases the camera',async({page})=>{
  const lodge='10000000-0000-4000-8000-000000000002'
  const qr=await QRCode.toDataURL('https://lodgeledger-tz.vercel.app/guest/'+lodge,{width:420})
  await page.addInitScript((imageUrl:string)=>{
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{
      configurable:true,
      value:async()=>{
        const canvas=document.createElement('canvas')
        canvas.width=640;canvas.height=480
        const ctx=canvas.getContext('2d')!
        const image=new Image()
        await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error('QR image failed'));image.src=imageUrl})
        const draw=()=>{ctx.fillStyle='#fff';ctx.fillRect(0,0,640,480);ctx.drawImage(image,110,30,420,420)}
        draw()
        const stream=canvas.captureStream(15)
        const track=stream.getVideoTracks()[0]
        const timer=window.setInterval(draw,40)
        const originalStop=track.stop.bind(track)
        track.stop=()=>{window.clearInterval(timer);originalStop();document.body.dataset.qrCameraStopped='true'}
        return stream
      }
    })
  },qr)
  await page.route('https://guest-test.supabase.co/rest/v1/rpc/guest_lodge_catalog',route=>{
    expect(route.request().postDataJSON().p_lodge).toBe(lodge)
    return route.fulfill({json:{name:'Scanned Lodge',enabled:true,rooms:[]}})
  })
  await page.goto('/')
  await page.getByRole('link',{name:/Check In Scan lodge QR code/}).click()
  await expect(page).toHaveURL(new RegExp('/guest/'+lodge+'$'))
  await expect(page.getByRole('heading',{name:'Your details'})).toBeVisible()
  await expect(page.getByText('Scanned Lodge',{exact:true})).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-qr-camera-stopped','true')
})

test('conditional companion fields are removed when unchecked; room capacity and extra fee apply',async({page})=>{
  const lodge='10000000-0000-4000-8000-000000000001'
  const suitable='20000000-0000-4000-8000-000000000002'
  let submitted=false
  await page.setViewportSize({width:390,height:844})
  await page.route('https://guest-test.supabase.co/**',async route=>{
    const rpc=route.request().url().split('/').pop()
    if(rpc==='guest_lodge_catalog') return route.fulfill({json:{name:'Test Lodge',enabled:true,rooms:[
      {id:'20000000-0000-4000-8000-000000000001',number:'101',type:'Single',rate:25000,max_occupancy:1,additional_guest_charge:0},
      {id:suitable,number:'102',type:'Double',rate:30000,max_occupancy:2,additional_guest_charge:5000}
    ]}})
    if(rpc==='guest_location_options') return route.fulfill({json:[]})
    if(rpc==='guest_submit_checkin_v2'){
      const body=route.request().postDataJSON()
      expect(body.p_room).toBe(suitable);expect(body.p_rate).toBe(30000)
      expect(body.p_details).toMatchObject({foreigner:true,companion_rate:5000,companion:{full_name:'Dependent Guest',phone:'',gender:'Female',citizenship_iso:'TZ',relationship:'Child'}})
      submitted=true
      return route.fulfill({json:'T20261227-R101'})
    }
    if(rpc==='guest_stay_status_v2') return route.fulfill({json:{status:'PENDING',nights:1,booked:35000,paid:0,balance:35000,checkout_requested:false,payment_pending:false,receipts:[]}})
    return route.fulfill({status:404,json:{message:'Unknown mock'}})
  })
  await page.goto('/guest/'+lodge)
  await expect(page.getByLabel('ID number',{exact:true})).toBeVisible()
  await expect(page.getByLabel('Passport number')).toHaveCount(0)
  await expect(page.getByLabel('Companion full name')).toHaveCount(0)
  await page.getByLabel('Full name',{exact:true}).fill('Primary Guest')
  await page.getByLabel('Mobile number',{exact:true}).fill('+254700123456')
  await page.getByLabel('Foreigner (non-Tanzanian)').check()
  await page.getByLabel('Country of origin').selectOption('KE')
  await page.getByLabel('Passport number').fill('PASS-1234')
  await page.getByLabel('Purpose of visit').fill('Family visit')
  await expect(page.getByLabel('Region',{exact:true})).toHaveCount(0)
  await page.getByLabel('Staying with another person').check()
  await page.getByLabel('Companion full name').fill('Discarded Name')
  await page.getByLabel('Staying with another person').uncheck()
  await expect(page.getByLabel('Companion full name')).toHaveCount(0)
  await page.getByLabel('Staying with another person').check()
  await expect(page.getByLabel('Companion full name')).toHaveValue('')
  await page.getByLabel('Companion full name').fill('Dependent Guest')
  await page.getByLabel('Relationship',{exact:true}).selectOption('Child')
  await page.getByLabel('Gender',{exact:true}).selectOption('Female')
  await page.getByLabel('Nationality',{exact:true}).selectOption('TZ')
  await expect(page.getByLabel('Companion mobile (optional)')).toBeVisible()
  await page.getByRole('checkbox',{name:/I confirm the information/}).check()
  await page.getByRole('button',{name:'Continue to rooms'}).click()
  await expect(page.getByRole('button',{name:/Room 101/})).toHaveCount(0)
  await page.getByRole('button',{name:/Room 102/}).click()
  await expect(page.getByText('Estimated total · 2 guests · 1 night')).toBeVisible()
  await expect(page.getByText(/35,000/).last()).toBeVisible()
  await page.getByRole('button',{name:'Complete check-in request'}).click()
  await expect(page.getByText('Waiting for reception')).toBeVisible()
  expect(submitted).toBe(true)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
})

test('Tanzanian guest can check in with an adult companion without foreigner fields',async({page})=>{
  const lodge='10000000-0000-4000-8000-000000000001'
  let submitted=false
  const locationOptions={REGION:{id:'region',name:'Fixture Region'},DISTRICT:{id:'district',name:'Fixture District'},COUNCIL:{id:'council',name:'Fixture Council'},WARD:{id:'ward',name:'Fixture Ward'}}
  await page.route('https://guest-test.supabase.co/**',async route=>{
    const rpc=route.request().url().split('/').pop()
    if(rpc==='guest_lodge_catalog') return route.fulfill({json:{name:'Test Lodge',enabled:true,rooms:[{id:'room',number:'101',type:'Double',rate:25000,max_occupancy:2,additional_guest_charge:0}]}})
    if(rpc==='guest_location_options'){
      const level=route.request().postDataJSON().p_level as keyof typeof locationOptions
      return route.fulfill({json:[locationOptions[level]]})
    }
    if(rpc==='guest_submit_checkin_v2'){
      expect(route.request().postDataJSON().p_details).toMatchObject({foreigner:false,citizenship_iso:'TZ',id_type:'NIDA',id_number:'ID-TEST',purpose:'',region:'Fixture Region',district:'Fixture District',council:'Fixture Council',companion:{full_name:'Another Guest',phone:'+255712345678',gender:'Male',citizenship_iso:'KE',relationship:'Spouse'},companion_rate:0})
      submitted=true
      return route.fulfill({json:'T20261227-R101'})
    }
    if(rpc==='guest_stay_status_v2') return route.fulfill({json:{status:'PENDING',nights:1,booked:25000,paid:0,balance:25000,checkout_requested:false,payment_pending:false,receipts:[]}})
    return route.fulfill({status:404,json:{message:'Unknown mock'}})
  })
  await page.goto('/guest/'+lodge)
  await page.getByLabel('Full name',{exact:true}).fill('Tanzanian Guest')
  await page.getByLabel('Mobile number',{exact:true}).fill('0786000000')
  await expect(page.getByLabel('Foreigner (non-Tanzanian)')).not.toBeChecked()
  await expect(page.getByLabel('Purpose of visit')).toHaveCount(0)
  await page.getByLabel('ID number',{exact:true}).fill('ID-TEST')
  await page.getByRole('combobox',{name:'Region',exact:true}).selectOption('region')
  await page.getByRole('combobox',{name:'District',exact:true}).selectOption('district')
  await page.getByRole('combobox',{name:'Council',exact:true}).selectOption('council')
  await page.getByRole('combobox',{name:'Ward',exact:true}).selectOption('ward')
  await page.getByLabel('Staying with another person').check()
  await page.getByLabel('Companion full name').fill('Another Guest')
  await page.getByLabel('Relationship',{exact:true}).selectOption('Spouse')
  await page.getByLabel('Companion mobile number').fill('0712345678')
  await page.getByLabel('Gender',{exact:true}).selectOption('Male')
  await page.getByLabel('Nationality',{exact:true}).selectOption('KE')
  await page.getByRole('checkbox',{name:/I confirm the information/}).check()
  await page.getByRole('button',{name:'Continue to rooms'}).click()
  await page.getByRole('button',{name:/Room 101/}).click()
  await page.getByRole('button',{name:'Complete check-in request'}).click()
  await expect(page.getByText('Waiting for reception')).toBeVisible()
  expect(submitted).toBe(true)
})
