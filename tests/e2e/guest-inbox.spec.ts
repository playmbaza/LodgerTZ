import {test,expect} from '@playwright/test'

const lodge='10000000-0000-4000-8000-000000000001'
const requestId='50000000-0000-4000-8000-000000000001'
const created='2026-12-28T11:54:00Z'
const reference='M20261228-R001'
const guest={full_name:'Test Guest',phone:'+255712345678',id_type:'NIDA',id_number:'TEST-12345678',citizenship_iso:'TZ',residence_iso:'TZ',region:'Iringa',district:'Iringa',council:'Iringa',ward:'Mtwivila',purpose:'Business',companion:{full_name:'Test Companion',phone:'+255712345679',gender:'Male',citizenship_iso:'TZ',relationship:'Partner'}}
const stay={guest:guest.full_name,phone:guest.phone,id_type:guest.id_type,id_masked:'•••• 5678',citizenship_iso:'TZ',residence_iso:'TZ',region:'Iringa',district:'Iringa',council:'Iringa',ward:'Mtwivila',purpose:'Business',room:'101',nights:2,rate:30000,guest_count:2,check_in:created,expected_out:'2026-12-30T11:54:00Z',check_out:null,booked:70000,paid:0,balance:70000,companions:[guest.companion]}

for(const role of ['LODGE_OWNER','RECEPTIONIST'] as const){
  test(`${role} sees detailed live requests and the approved guest remains in history`,async({page})=>{
    const user={id:'30000000-0000-4000-8000-000000000001',email:'fixture@example.test',aud:'authenticated',role:'authenticated',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-12-26T00:00:00Z'}
    const expiresAt=Math.floor(Date.now()/1000)+3600
    const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,role:'authenticated',exp:expiresAt})).toString('base64url'),'test-signature'].join('.')
    const session={access_token:jwt,token_type:'bearer',expires_at:expiresAt,expires_in:3600,refresh_token:'test-refresh-token',user}
    let approved=false
    let accessEnabled=true
    let paymentInstructions='Pay at reception'
    await page.route('https://guest-test.supabase.co/**',async route=>{
      const path=new URL(route.request().url()).pathname
      if(path==='/auth/v1/user')return route.fulfill({json:user})
      if(path==='/auth/v1/token')return route.fulfill({json:session})
      if(path==='/rest/v1/profiles')return route.fulfill({json:{role,lodge_id:lodge,account_status:'ACTIVE'}})
      if(path==='/rest/v1/lodges')return route.fulfill({json:[{id:lodge,name:'Fixture Lodge'}]})
      if(path==='/rest/v1/rpc/my_portal_login_id')return route.fulfill({json:role==='LODGE_OWNER'?'F2026-OWN-001':'F2026-R001'})
      if(path==='/rest/v1/rpc/guest_access_settings'){
        expect(route.request().postDataJSON()).toEqual({p_lodge:lodge})
        return route.fulfill({json:{enabled:accessEnabled,name:'Fixture Lodge',payment_instructions:paymentInstructions}})
      }
      if(path==='/rest/v1/rpc/set_guest_access'){
        expect(role).toBe('LODGE_OWNER')
        const args=route.request().postDataJSON()
        expect(args.p_lodge).toBe(lodge)
        accessEnabled=args.p_enabled
        return route.fulfill({json:null})
      }
      if(path==='/rest/v1/rpc/set_guest_payment_instructions'){
        expect(role).toBe('LODGE_OWNER')
        const args=route.request().postDataJSON()
        expect(args.p_lodge).toBe(lodge)
        paymentInstructions=args.p_instructions
        return route.fulfill({json:null})
      }
      if(path==='/rest/v1/rpc/reception_guest_inbox_v3'){
        expect(route.request().postDataJSON()).toEqual({p_lodge:lodge,p_limit:50})
        return route.fulfill({json:{
          checkins:approved?[]:[{id:requestId,guest_reference:reference,created_at:created,room:'101',rate:30000,companion_rate:5000,nights:2,details:guest}],
          payments:[],checkouts:[],
          history:approved?[{id:requestId,kind:'checkin',status:'APPROVED',created_at:created,reviewed_at:created,guest_reference:reference,room:'101',amount:null,method:null,reference:null,receipt_code:null,stay}]:[]
        }})
      }
      if(path==='/rest/v1/rpc/reception_review_guest_checkin'){
        expect(route.request().postDataJSON()).toEqual({p_request:requestId,p_approve:true})
        approved=true
        return route.fulfill({json:null})
      }
      return route.fulfill({json:[]})
    })
    await page.addInitScript(value=>{localStorage.setItem('sb-guest-test-auth-token',JSON.stringify(value));localStorage.setItem('ll-language','sw')},session)
    await page.setViewportSize({width:1280,height:900})
    const base=role==='LODGE_OWNER'?'/owner':'/reception'
    await page.goto(base+'/guest-requests')
    await expect(page.getByRole('heading',{name:'Test Guest',exact:true})).toBeVisible()
    const navigation=page.getByRole('navigation')
    await expect(navigation.getByRole('button',{name:'Maombi ya wageni',exact:true})).toHaveCount(1)
    await expect(navigation.getByRole('button',{name:'QR ya wageni',exact:true})).toHaveCount(0)
    await expect(page.locator('.guest-qr-panel')).toHaveCount(0)
    await page.getByRole('button',{name:'QR ya wageni',exact:true}).click()
    await expect(page).toHaveURL(base+'/guest-requests?qr=1')
    const qr=page.locator('.guest-qr-panel')
    await expect(qr).toBeVisible()
    await expect(qr.locator('img')).toHaveAttribute('src',/^data:image\/png;base64,/)
    await expect(qr.getByRole('link',{name:'Fungua',exact:true})).toHaveAttribute('href','http://127.0.0.1:8091/guest/'+lodge)
    await expect(qr.getByRole('link',{name:'Msimbo wa QR'})).toHaveAttribute('download','LodgeLedger-guest-QR.png')
    await expect(page.getByRole('heading',{name:'Test Guest',exact:true})).toBeVisible()
    if(role==='LODGE_OWNER'){
      await qr.getByRole('button',{name:'Sitisha maombi mapya'}).click()
      await expect(qr.getByRole('button',{name:'Ruhusu wageni kujisajili'})).toBeVisible()
      await qr.getByRole('button',{name:'Ruhusu wageni kujisajili'}).click()
      await expect(qr.getByRole('button',{name:'Sitisha maombi mapya'})).toBeVisible()
      await qr.getByRole('textbox',{name:'Maelekezo ya malipo kwa wageni'}).fill('Cash at reception')
      await qr.getByRole('button',{name:'Hifadhi maelekezo ya malipo'}).click()
      await expect(qr.getByRole('button',{name:'Hifadhi maelekezo ya malipo'})).toBeDisabled()
      expect(paymentInstructions).toBe('Cash at reception')
    }else{
      await expect(qr.getByRole('button',{name:'Sitisha maombi mapya'})).toHaveCount(0)
      await expect(qr.getByRole('textbox',{name:'Maelekezo ya malipo kwa wageni'})).toHaveCount(0)
    }
    for(const width of [320,390,768,1280]){
      await page.setViewportSize({width,height:900})
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await page.getByRole('button',{name:'Ficha QR ya wageni'}).click()
    await expect(page).toHaveURL(base+'/guest-requests')
    await expect(qr).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Test Guest',exact:true})).toBeVisible()
    await expect(page.getByText('TEST-12345678',{exact:true})).toBeVisible()
    await expect(page.getByText('Test Companion',{exact:true})).toBeVisible()
    await expect(page.getByText(reference,{exact:true})).toBeVisible()
    for(const width of [320,390,768,1280]){
      await page.setViewportSize({width,height:900})
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await page.getByRole('searchbox',{name:'Tafuta maombi ya wageni'}).fill('nonexistent')
    await expect(page.getByText('Hakuna mgeni aliyepatikana')).toBeVisible()
    await page.getByRole('button',{name:'Futa utafutaji'}).click()
    page.on('dialog',d=>void d.accept())
    await page.locator('.inbox-actions button.primary').click()
    await expect(page.getByRole('status').filter({hasText:'Mgeni ameingia.'})).toBeVisible()
    await expect(page.getByRole('heading',{name:'Test Guest',exact:true})).toBeVisible()
    await expect(page.getByText('•••• 5678',{exact:true})).toBeVisible()
    await expect(page.getByText('TEST-12345678',{exact:true})).toHaveCount(0)
    await expect(page.getByText('Test Companion',{exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Ficha taarifa za mgeni'}).click()
    await expect(page.getByText('Test Companion',{exact:true})).toHaveCount(0)
    await page.getByRole('button',{name:'Ona taarifa za mgeni'}).click()
    await expect(page.getByText('Test Companion',{exact:true})).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading',{name:'Test Guest',exact:true})).toBeVisible()
    await expect(page.getByText('•••• 5678',{exact:true})).toBeVisible()
    // Older QR bookmarks still land on the merged page with QR expanded.
    await page.goto(base+'/guest-qr')
    await expect(page).toHaveURL(base+'/guest-requests?qr=1')
    await expect(qr).toBeVisible()
    await expect(page.getByRole('heading',{name:'Test Guest',exact:true})).toBeVisible()
    expect(approved).toBe(true)
  })
}
