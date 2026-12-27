// Public sign-in endpoint: resolve the code privately, and let Supabase Auth
// verify the password. Neither account information nor internal emails are returned.
type Dependencies = {
  url: string; secret: string;
  resolve: (code: string, codeHash: string, networkHash: string) => Promise<{allowed: boolean; login_email: string | null}>;
  signIn: (email: string, password: string) => Promise<{access_token: string; refresh_token: string} | null>;
}
const origins = new Set(["https://lodgeledger-tz.vercel.app", "https://lodgeledger-tz-dmbazzas-projects.vercel.app"]);
const encoder = new TextEncoder();
const codePattern = /^[A-Z][0-9]{4}-(R[0-9]{3,19}|OWN-[0-9]{3,19})$/;
const MAX_BODY=2048;
const dummyEmail="unassigned-reception-login@lodgeledger.invalid";
export function receptionistLoginHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const origin=request.headers.get("origin");
    const headers=new Headers({"Cache-Control":"no-store", Vary:"Origin"});
    const local=/^http:\/\/(localhost|127\.0\.0\.1|kong)(:\d+)?(\/|$)/.test(deps.url);
    if(origin && (origins.has(origin) || (local && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)))) {
      headers.set("Access-Control-Allow-Origin",origin);
      headers.set("Access-Control-Allow-Headers","authorization, apikey, x-client-info, content-type, x-region, x-supabase-api-version");
      headers.set("Access-Control-Allow-Methods","POST, OPTIONS");
    }
    const reply=(status:number,body:object)=>Response.json(body,{status,headers});
    const invalid=()=>reply(401,{error:"Invalid login ID or password."});
    if(origin && !headers.has("Access-Control-Allow-Origin"))return reply(403,{error:"Origin not allowed."});
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
    if(request.method!=="POST")return reply(405,{error:"Method not allowed."});
    if(!deps.url || !deps.secret)return reply(503,{error:"Sign-in temporarily unavailable."});
    if(Number(request.headers.get("content-length"))>MAX_BODY)return reply(413,{error:"Request is too large."});
    let input:unknown;
    try{
      const reader=request.body?.getReader();
      if(!reader)return invalid();
      let size=0,raw="";const decoder=new TextDecoder();
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;
        if(size>MAX_BODY){await reader.cancel();return reply(413,{error:"Request is too large."});}
        raw+=decoder.decode(value,{stream:true});
      }
      input=JSON.parse(raw+decoder.decode());
    } catch {return invalid();}
    if(!input || typeof input!=="object" || Array.isArray(input) || Object.keys(input).some(k=>!["loginId","password"].includes(k)))return invalid();
    const b=input as Record<string,unknown>;
    const code=typeof b.loginId==="string"?b.loginId.trim().toUpperCase():"";
    const password=typeof b.password==="string"?b.password:"";
    if(!codePattern.test(code)||!password||encoder.encode(password).length>72)return invalid();
    try{
      const key=await crypto.subtle.importKey("raw",encoder.encode(deps.secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
      const hash=async (value:string)=>Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode(value))),n=>n.toString(16).padStart(2,"0")).join("");
      // Network metadata is a supplementary abuse limit, not authentication.
      const network=(request.headers.get("cf-connecting-ip")||request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()||"unknown").slice(0,100);
      const result=await deps.resolve(code,await hash("code:"+code),await hash("network:"+network));
      if(!result.allowed)return reply(429,{error:"Too many sign-in attempts. Try again in a few minutes."});
      const session=await deps.signIn(result.login_email ?? dummyEmail,password);
      // Unknown, suspended and removed accounts use the same generic failure.
      if(!result.login_email || !session)return invalid();
      return reply(200,{access_token:session.access_token,refresh_token:session.refresh_token});
    }catch{return reply(503,{error:"Sign-in temporarily unavailable. Please try again."});}
  };
}
