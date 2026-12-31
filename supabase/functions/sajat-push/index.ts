import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { isWithinReminderWindow } from "./core.ts";
const cors={"Access-Control-Allow-Origin":"https://kissjanos18-arch.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-myshift-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const out=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{...cors,"Content-Type":"application/json"}});
const secretKeys=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}");
const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||secretKeys.default;
if(!serviceKey)throw new Error("Supabase server-side secret key is unavailable.");
const admin=createClient(Deno.env.get("SUPABASE_URL")!,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const vapidPublic=Deno.env.get("VAPID_PUBLIC_KEY")||"",vapidPrivate=Deno.env.get("VAPID_PRIVATE_KEY")||"",vapidSubject=Deno.env.get("VAPID_SUBJECT")||"",cronSecret=Deno.env.get("SAJAT_PUSH_CRON_SECRET")||"";
async function send(sub:unknown,payload:unknown){if(!vapidPublic||!vapidPrivate||!vapidSubject.startsWith("mailto:"))throw new Error("VAPID secrets or VAPID_SUBJECT are not configured.");webpush.setVapidDetails(vapidSubject,vapidPublic,vapidPrivate);return webpush.sendNotification(sub as webpush.PushSubscription,JSON.stringify(payload));}
function localParts(date:Date,zone:string){return Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date).map(p=>[p.type,p.value]));}
async function scheduled(){
 const {data:rows,error}=await admin.from("sajat_push_subscriptions").select("id,user_id,subscription,timezone,last_missing_work_reminder_date");if(error)throw error;
 const cache=new Map<string,Record<string,unknown>>();let sent=0,skipped=0;
 for(const row of rows||[]){
  let p;try{p=localParts(new Date(),row.timezone||"Europe/Budapest");}catch{skipped++;continue;}
  if(!["Mon","Tue","Wed","Thu","Fri"].includes(p.weekday)){skipped++;continue;}
  const day=p.year+"-"+p.month+"-"+p.day;if(row.last_missing_work_reminder_date===day){skipped++;continue;}
  let snap=cache.get(row.user_id);
  if(!snap){const r=await admin.from("myshift_user_data").select("data").eq("user_id",row.user_id).maybeSingle();if(r.error||!r.data?.data){skipped++;continue;}snap=r.data.data as Record<string,unknown>;cache.set(row.user_id,snap);}
  const settings=(snap.settings||{}) as Record<string,unknown>;
  if(settings.missingWorkReminderEnabled===false||!isWithinReminderWindow(p.hour+":"+p.minute,String(settings.reminderTime||"18:00"),15)){skipped++;continue;}
  const works=Array.isArray(snap.works)?snap.works as Array<Record<string,unknown>>:[];
  if(works.some(w=>w?.date===day)){skipped++;continue;}
  const claim=await admin.from("sajat_push_subscriptions").update({last_missing_work_reminder_date:day,updated_at:new Date().toISOString()}).eq("id",row.id).or("last_missing_work_reminder_date.is.null,last_missing_work_reminder_date.neq."+day).select("id").maybeSingle();
  if(claim.error||!claim.data){skipped++;continue;}
  try{await send(row.subscription,{title:"MYSHIFT – hiányzó munkanap",body:"Ma még nem rögzítettél munkaidőt. Ne felejtsd el kitölteni a mai napot!",tag:"myshift-missing-"+day,url:"./index.html"});sent++;}
  catch(e){const code=(e as {statusCode?:number}).statusCode;if(code===404||code===410)await admin.from("sajat_push_subscriptions").delete().eq("id",row.id);else await admin.from("sajat_push_subscriptions").update({last_missing_work_reminder_date:null}).eq("id",row.id);}
 }
 return out({checked:rows?.length||0,sent,skipped});
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return out({error:"Method not allowed"},405);
 try{
  const body=await req.json().catch(()=>({}));
  if(body.action==="scheduled-check"){if(!cronSecret||req.headers.get("x-myshift-cron-secret")!==cronSecret)return out({error:"Unauthorized"},401);return await scheduled();}
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)return out({error:"Sign-in required"},401);
  const auth=await admin.auth.getUser(token);if(auth.error||!auth.data.user)return out({error:"Invalid session"},401);
  const user=auth.data.user;
  if(body.action==="public-key"){if(!vapidPublic)return out({error:"Push is not configured"},503);return out({publicKey:vapidPublic});}
  if(body.action==="subscribe"){
   const sub=body.subscription,endpoint=sub?.endpoint;
   if(typeof endpoint!=="string"||!endpoint.startsWith("https://")||typeof sub?.keys?.p256dh!=="string"||typeof sub?.keys?.auth!=="string")return out({error:"Invalid subscription"},400);
   const existing=await admin.from("sajat_push_subscriptions").select("user_id").eq("endpoint",endpoint).maybeSingle();
   if(existing.error)throw existing.error;if(existing.data&&existing.data.user_id!==user.id)return out({error:"This push endpoint belongs to another account."},409);
   const {error}=await admin.from("sajat_push_subscriptions").upsert({user_id:user.id,endpoint,subscription:sub,timezone:typeof body.timezone==="string"?body.timezone:"Europe/Budapest",updated_at:new Date().toISOString()},{onConflict:"endpoint"});if(error)throw error;return out({success:true});
  }
  if(body.action==="unsubscribe"){
   if(typeof body.endpoint!=="string")return out({error:"Missing endpoint"},400);
   const {error}=await admin.from("sajat_push_subscriptions").delete().eq("user_id",user.id).eq("endpoint",body.endpoint);if(error)throw error;return out({success:true});
  }
  if(body.action==="test"){
   const {data,error}=await admin.from("sajat_push_subscriptions").select("id,subscription").eq("user_id",user.id);if(error)throw error;if(!data?.length)return out({error:"No push subscription found"},404);
   let count=0;for(const row of data){try{await send(row.subscription,{title:"MYSHIFT teszt",body:"A telefonos push értesítés működik.",tag:"myshift-push-test",url:"./index.html"});count++;}catch(e){const code=(e as {statusCode?:number}).statusCode;if(code===404||code===410)await admin.from("sajat_push_subscriptions").delete().eq("id",row.id);}}
   return out({success:count>0,sent:count});
  }
  return out({error:"Unknown action"},400);
 }catch(e){console.error("SAJAT push",e);return out({error:e instanceof Error?e.message:"Internal error"},500);}
});
