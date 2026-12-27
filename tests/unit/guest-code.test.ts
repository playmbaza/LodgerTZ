import { describe,expect,it } from 'vitest'
import { generateGuestAccessCode,guestAccessToUUID,isGuestCode,isGuestReference } from '../../src/lib/guestCode'
describe('guest reference and private access code',()=>{
  it('generates independently random codes and consistently derives private UUID credentials',async()=>{
    const a=generateGuestAccessCode(),b=generateGuestAccessCode()
    expect(a).toMatch(/^[2-9A-HJ-NP-Z]{4}(?:-[2-9A-HJ-NP-Z]{4}){3}$/)
    expect(a).not.toBe(b)
    const result=await guestAccessToUUID(a)
    expect(isGuestCode(result)).toBe(true)
    expect(await guestAccessToUUID(a.toLowerCase().replaceAll('-',' '))).toBe(result)
    expect(await guestAccessToUUID(b)).not.toBe(result)
    expect(await guestAccessToUUID(result)).toBe(result)
  })
  it('rejects a public reference as a private code',async()=>{
    expect(isGuestReference('M20261227-R001')).toBe(true)
    expect(isGuestReference('M20261227-R001-02')).toBe(true)
    await expect(guestAccessToUUID('M20261227-R001')).rejects.toThrow(/private access code/)
  })
})
