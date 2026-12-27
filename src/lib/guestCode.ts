// Guest IDs are private UUIDv4 bearer credentials, never an account login.
export const isGuestCode = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

// 16 independent base32 symbols give 80 bits of entropy. The displayed reference
// is predictable; only the private access code derives the existing UUID credential.
const alphabet='23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const generateGuestAccessCode=()=>{
  const raw=crypto.getRandomValues(new Uint8Array(16))
  return Array.from(raw,byte=>alphabet[byte&31]).join('').match(/.{4}/g)!.join('-')
}
export const isGuestReference=(value:string)=>/^[A-Z][0-9]{8}-R[A-Z0-9]{1,20}(?:-[0-9]{2,19})?$/i.test(value)
export async function guestAccessToUUID(value:string):Promise<string>{
  const raw=value.trim()
  if(isGuestCode(raw))return raw.toLowerCase() // existing guests keep their original UUID
  const compact=raw.replace(/[\s-]/g,'').toUpperCase()
  if(compact.length!==16||Array.from(compact).some(c=>!alphabet.includes(c)))throw new Error('Enter the private access code provided at check-in.')
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('LodgeLedger-Guest-Access-v1:'+compact))).slice(0,16)
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
}
