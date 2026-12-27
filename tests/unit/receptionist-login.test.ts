import { describe,expect,it,vi } from 'vitest'
import { receptionistLoginHandler } from '../../supabase/functions/receptionist-login/handler'
const code='M2026-R001'
const synthetic='reception-'+ 'a'.repeat(32)+'@lodgeledger.invalid'
function setup(){
  const resolve=vi.fn<Parameters<typeof receptionistLoginHandler>[0]['resolve']>(async()=>({allowed:true,login_email:synthetic}))
  const signIn=vi.fn<Parameters<typeof receptionistLoginHandler>[0]['signIn']>(async()=>({access_token:'access-token',refresh_token:'refresh-token'}))
  const handler=receptionistLoginHandler({url:'https://test.supabase.co',secret:'test-key',resolve,signIn})
  const call=(body:object,origin='https://lodgeledger-tz.vercel.app')=>handler(new Request('https://test.supabase.co/functions/v1/receptionist-login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}))
  return {resolve,signIn,call}
}
describe('short receptionist login',()=>{
  it('normalizes case and returns only authenticated session tokens',async()=>{
    const {resolve,signIn,call}=setup()
    const response=await call({loginId:' m2026-r001 ',password:'Example8'})
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({access_token:'access-token',refresh_token:'refresh-token'})
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(resolve).toHaveBeenCalledWith(code,expect.stringMatching(/^[a-f0-9]{64}$/),expect.stringMatching(/^[a-f0-9]{64}$/))
    expect(signIn).toHaveBeenCalledWith(synthetic,'Example8')
  })
  it('accepts an owner ID and signs in with its resolved email',async()=>{
    const {resolve,signIn,call}=setup()
    resolve.mockResolvedValueOnce({allowed:true,login_email:'owner@example.test'})
    expect((await call({loginId:'m2026-own-001',password:'Example8'})).status).toBe(200)
    expect(resolve).toHaveBeenCalledWith('M2026-OWN-001',expect.any(String),expect.any(String))
    expect(signIn).toHaveBeenCalledWith('owner@example.test','Example8')
  })
  it('does not reveal inactive or unknown accounts and blocks rate-limited attempts',async()=>{
    const {resolve,signIn,call}=setup()
    resolve.mockResolvedValueOnce({allowed:true,login_email:null})
    const unknown=await call({loginId:code,password:'Example8'})
    expect(unknown.status).toBe(401)
    expect(await unknown.json()).toEqual({error:'Invalid login ID or password.'})
    expect(signIn).toHaveBeenCalledWith('unassigned-reception-login@lodgeledger.invalid','Example8')
    signIn.mockResolvedValueOnce(null)
    const wrong=await call({loginId:code,password:'WrongPass'})
    expect(wrong.status).toBe(401)
    expect(await wrong.json()).toEqual({error:'Invalid login ID or password.'})
    resolve.mockResolvedValueOnce({allowed:false,login_email:null})
    expect((await call({loginId:code,password:'Example8'})).status).toBe(429)
    expect(signIn).toHaveBeenCalledTimes(2)
  })
  it('rejects invalid input, attempts to choose an email, and untrusted origins',async()=>{
    const {resolve,signIn,call}=setup()
    expect((await call({loginId:synthetic,password:'Example8'})).status).toBe(401)
    expect((await call({loginId:code,password:'Example8',email:synthetic})).status).toBe(401)
    expect((await call({loginId:code,password:'Example8'},'https://untrusted.example')).status).toBe(403)
    expect(resolve).not.toHaveBeenCalled()
    expect(signIn).not.toHaveBeenCalled()
  })
})
