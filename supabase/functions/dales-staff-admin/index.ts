import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const origins = new Set(["https://dealsatdales.com","https://www.dealsatdales.com"]);
const url = Deno.env.get("SUPABASE_URL");
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const admin = url && key ? createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}) : null;
const staffRedirect = "https://dealsatdales.com/staff/";
const roles = new Set(["manager","technician","time_manager"]);
const errorText = (e: unknown) => e && typeof e === "object" && "message" in e ? String(e.message).slice(0,250) : "Operation failed";

Deno.serve(async (req) => {
 const origin=req.headers.get("origin");
 const headers: Record<string,string> = {"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
 if(origin && origins.has(origin)) headers["Access-Control-Allow-Origin"]=origin;
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(origin && !origins.has(origin)) return reply({error:"Origin not allowed"},403);
 if(req.method==="OPTIONS") return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 if(!admin) return reply({error:"Staff administration is unavailable"},503);
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 const {data:userData,error:userError}=await admin.auth.getUser(token);
 if(userError||!userData.user) return reply({error:"Invalid or expired session"},401);
 const actor=userData.user.id;
 const manage=(action:string,email?:string,role?:string,enabled?:boolean)=>admin.rpc("dales_manage_staff",{p_actor:actor,p_action:action,p_email:email??null,p_role:role??null,p_enabled:enabled??null});
 // The database verifies that the current Auth identity is a confirmed, enabled manager on every call.
 const permission=await manage("list");
 if(permission.error)return reply({error:"Manager access required"},403);
 try{
   const raw=await req.text(); if(raw.length>10000)return reply({error:"Request too large"},413);
   const b=JSON.parse(raw);
   if(b.action==="list")return reply({staff:permission.data});
   const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return reply({error:"Enter a valid email address"},400);
   if(email===userData.user.email?.toLowerCase())return reply({error:"You cannot change or remove your own access"},400);
   if(b.action==="delete"){
      if(b.confirm_email!==email)return reply({error:"Type the exact employee email to confirm permanent deletion."},400);
      const prepared=await manage("prepare_delete",email);
      if(prepared.error)return reply({error:errorText(prepared.error)},400);
      const id=prepared.data?.user_id;
      if(id){
         const deleted=await admin.auth.admin.deleteUser(id,false);
         if(deleted.error)return reply({error:"Access is suspended; login deletion failed. Retry Delete account. "+errorText(deleted.error)},400);
      }
      const done=await manage("finish_delete",email);
      if(done.error)return reply({error:"Access is suspended; deletion cleanup failed. Retry Delete account. "+errorText(done.error)},400);
      return reply({ok:true});
   }
   if(b.action==="resend"){
      const prepared=await manage("prepare_resend",email);
      if(prepared.error)return reply({error:errorText(prepared.error)},400);
      if(prepared.data?.confirmed){
         const r=await admin.auth.resetPasswordForEmail(email,{redirectTo:staffRedirect});
         if(r.error)return reply({error:errorText(r.error)},400);
         return reply({ok:true,email_type:"password_reset",enabled:prepared.data.enabled});
      }
      const r=await admin.auth.admin.inviteUserByEmail(email,{redirectTo:staffRedirect});
      if(r.error)return reply({error:errorText(r.error)},400);
      return reply({ok:true,email_type:"invite",enabled:prepared.data.enabled});
   }
   if(b.action==="set"){
      if(b.role!=null&&!roles.has(b.role)||b.enabled!=null&&typeof b.enabled!=="boolean")return reply({error:"Invalid access settings"},400);
      const r=await manage("set",email,b.role,b.enabled);return r.error?reply({error:errorText(r.error)},400):reply({ok:true});
   }
   if(b.action!=="add_existing"&&b.action!=="create"&&b.action!=="invite")return reply({error:"Invalid action"},400);
   if(!roles.has(b.role))return reply({error:"Select a staff role"},400);
   if(permission.data?.some((s:{email:string})=>s.email===email))return reply({error:"Staff entry already exists; use its access controls."},409);
   const name=typeof b.name==="string"?b.name.trim().slice(0,100):"";
   if(b.action==="create"){
      if(b.confirmed!==true||typeof b.password!=="string"||b.password.length<12||b.password.length>128)return reply({error:"Confirm the staff email and use a temporary password of at least 12 characters."},400);
      const r=await admin.auth.admin.createUser({email,password:b.password,email_confirm:true,user_metadata:{full_name:name}});
      if(r.error)return reply({error:errorText(r.error)},400);
   }else if(b.action==="invite"){
      const r=await admin.auth.admin.inviteUserByEmail(email,{redirectTo:staffRedirect,data:{full_name:name}});
      if(r.error)return reply({error:errorText(r.error)},400);
   }
   const r=await manage("add",email,b.role);
   if(r.error)return reply({error:b.action==="add_existing"?errorText(r.error):"Account was created or invited, but staff access was not added. A manager can authorize the existing account."},400);
   return reply({ok:true});
 }catch{return reply({error:"Invalid request or staff administration failed"},400)}
});
