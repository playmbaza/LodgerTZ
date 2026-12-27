import { createClient } from "@supabase/supabase-js";
import { receptionistLoginHandler } from "./handler.ts";

Deno.serve(async (request: Request) => {
  const url=Deno.env.get("SUPABASE_URL")??"";
  const secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
  const anon=Deno.env.get("SUPABASE_ANON_KEY")??"";
  return receptionistLoginHandler({
    url,secret:anon?secret:"",
    resolve:async (code,codeHash,networkHash)=>{
      const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data,error}=await admin.rpc("resolve_receptionist_login",{p_code:code,p_code_hash:codeHash,p_network_hash:networkHash}).single();
      if(error||!data)throw new Error("Login resolution unavailable");
      return data as {allowed:boolean;login_email:string|null};
    },
    signIn:async (email,password)=>{
      const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error?.status===429)throw new Error("Auth rate limit");
      if(error||!data.session)return null;
      return {access_token:data.session.access_token,refresh_token:data.session.refresh_token};
    }
  })(request);
});
