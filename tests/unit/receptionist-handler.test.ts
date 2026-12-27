import { describe, expect, it, vi } from 'vitest'
import { createReceptionistHandler } from '../../supabase/functions/create-receptionist/handler'

const owner='30000000-0000-4000-8000-000000000001'
const lodge='10000000-0000-4000-8000-000000000001'
const requestId='50000000-0000-4000-8000-000000000001'
const staff='30000000-0000-4000-8000-000000000002'
const loginId='M2026-R001'
const payload={lodgeId:lodge,idempotencyKey:requestId,fullName:'Test Receptionist',jobTitle:'Receptionist',employeeNumber:'AB-1',password:'Example-strong123!',phone:'0712345678',idType:'NIDA',idNumber:'TEST-ID-12345'}
function request(body=payload, token:string|null='owner-session-token', origin='https://lodgeledger-tz.vercel.app') {
  const headers: Record<string,string> = {'content-type':'application/json',origin}
  if(token)headers.authorization='Bearer '+token
  return new Request('https://test.supabase.co/functions/v1/create-receptionist',{method:'POST',headers,body:JSON.stringify(body)})
}
function setup() {
  const getUser=vi.fn<Parameters<typeof createReceptionistHandler>[0]['getUser']>(async ()=>owner)
  const finish=vi.fn<Parameters<typeof createReceptionistHandler>[0]['finish']>(async ()=>({data:null,errorCode:null}))
  const createUser=vi.fn<Parameters<typeof createReceptionistHandler>[0]['createUser']>(async ()=>({errorCode:null}))
  const authorizeReset=vi.fn(async (...args:[string,string,string]):Promise<{data:string|null;errorCode:string|null}>=>({data:args[2],errorCode:null}))
  const resetPassword=vi.fn(async (...args:[string,string]):Promise<{errorCode:string|null}>=>({errorCode:args[1] ? null : "unknown"}))
  const handler=createReceptionistHandler({url:'https://test.supabase.co',secret:'test-secret',getUser,finish,createUser,authorizeReset,resetPassword})
  return {handler,getUser,finish,createUser,authorizeReset,resetPassword}
}
describe('create-receptionist verified authorization and identity details',()=>{
  it('rejects missing or invalid bearer tokens before reading or creating an account',async()=>{
    const {handler,getUser,finish,createUser}=setup()
    expect((await handler(request(payload,null))).status).toBe(401)
    expect(getUser).not.toHaveBeenCalled()
    getUser.mockResolvedValueOnce(null)
    expect((await handler(request(payload,'fake-token'))).status).toBe(401)
    expect(finish).not.toHaveBeenCalled();expect(createUser).not.toHaveBeenCalled()
  })
  it('uses only the verified owner ID, validates staff details, and denies cross-lodge access before provisioning',async()=>{
    const {handler,finish,createUser}=setup()
    const spoof={...payload,actorId:staff}
    expect((await handler(request(spoof))).status).toBe(400)
    expect((await handler(request({...payload,idNumber:''}))).status).toBe(400)
    expect((await handler(request({...payload,phone:'not a number'}))).status).toBe(400)
    finish.mockResolvedValueOnce({data:null,errorCode:'42501'})
    expect((await handler(request())).status).toBe(403)
    expect(finish.mock.calls[0][0]).toMatchObject({p_actor:owner,p_lodge:lodge,p_phone:'+255712345678',p_id_type:'NIDA',p_id_number:'TEST-ID-12345'})
    expect(createUser).not.toHaveBeenCalled()
  })
  it('provisions and finalizes exactly once, returning the same login when retried',async()=>{
    const {handler,getUser,finish,createUser}=setup()
    finish.mockResolvedValueOnce({data:null,errorCode:null})
      .mockResolvedValueOnce({data:loginId,errorCode:null})
      .mockResolvedValueOnce({data:loginId,errorCode:null})
    const res=await handler(request())
    expect(res.status).toBe(201)
    const login='reception-'+requestId.replaceAll('-','')+'@lodgeledger.invalid'
    expect(await res.json()).toEqual({login,loginId})
    expect(res.headers.get('access-control-allow-origin')).toBe('https://lodgeledger-tz.vercel.app')
    const again=await handler(request())
    expect(again.status).toBe(200);expect(await again.json()).toEqual({login,loginId})
    expect(getUser).toHaveBeenCalledWith('owner-session-token')
    expect(createUser).toHaveBeenCalledTimes(1)
    const first=finish.mock.calls[0][0]
    expect(first.p_fingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(finish.mock.calls[1][0]).toEqual(first)
    expect(finish.mock.calls[2][0]).toEqual(first)
    expect(createUser).toHaveBeenCalledWith(login,payload.password,first.p_fingerprint)
    expect(JSON.stringify(first)).not.toContain(payload.password)
    expect((await handler(request(payload,'owner-session-token','https://untrusted.example'))).status).toBe(403)
    expect(createUser).toHaveBeenCalledTimes(1)
  })
  it('changes request fingerprint if a password or ID changes',async()=>{
    const {handler,finish}=setup()
    finish.mockResolvedValue({data:loginId,errorCode:null})
    await handler(request())
    await handler(request({...payload,password:'Different-strong123!'}))
    await handler(request({...payload,idNumber:'OTHER-ID'}))
    const fingerprints=finish.mock.calls.map(([args])=>args.p_fingerprint)
    expect(new Set(fingerprints).size).toBe(3)
  })
  it('resets credentials only after the verified owner is authorized for the target lodge', async()=>{
    const {handler,getUser,authorizeReset,resetPassword,createUser}=setup()
    const body={action:'resetPassword',lodgeId:lodge,userId:staff,password:'Example8'}
    expect((await handler(request(body as unknown as typeof payload,null))).status).toBe(401)
    authorizeReset.mockResolvedValueOnce({data:null,errorCode:'42501'})
    expect((await handler(request(body as unknown as typeof payload))).status).toBe(403)
    expect(resetPassword).not.toHaveBeenCalled()
    const response=await handler(request(body as unknown as typeof payload))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({success:true})
    expect(getUser).toHaveBeenCalledWith('owner-session-token')
    expect(authorizeReset).toHaveBeenCalledWith(owner,lodge,staff)
    expect(resetPassword).toHaveBeenCalledWith(staff,'Example8')
    expect(createUser).not.toHaveBeenCalled()
    for(const invalid of [{...body,password:'short'}, {...body,actorId:owner}]){
      expect((await handler(request(invalid as unknown as typeof payload))).status).toBe(400)
    }
    resetPassword.mockResolvedValueOnce({errorCode:'weak_password'})
    expect((await handler(request(body as unknown as typeof payload))).status).toBe(400)
  })

})
