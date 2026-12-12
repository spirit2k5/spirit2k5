import {createClient} from 'npm:@supabase/supabase-js@2.120.0';
import {readBoundedText} from '../_shared/email.mjs';
import {dispatchOne,workerToken} from '../_shared/dispatch.mjs';

const response=(status:number)=>new Response(JSON.stringify({ok:status===200}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return response(405);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return response(400);
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),resendKey=Deno.env.get('RESEND_API_KEY'),webhookSecret=Deno.env.get('RESEND_WEBHOOK_SECRET');
 if(!url||!key||!resendKey||!webhookSecret)return response(503);
 let token;try{token=workerToken(JSON.parse(await readBoundedText(req,256)));}catch{return response(401);}
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  // Short-lived, single-use tokens are minted only by the private database job.
  // A publishable key or arbitrary source/recipient cannot authorize this worker.
  const authorized=await admin.rpc('isiyalo_email_worker_authorize',{p_token:token});
  if(authorized.error)return response(503);
  if(authorized.data!==true)return response(401);
  const reminders=await admin.rpc('isiyalo_email_queue_reminders');
  if(reminders.error)return response(503);
  const started=Date.now();
  for(let i=0;i<10&&Date.now()-started<40000;i++){
   const sent=await dispatchOne(admin,resendKey);
   // A null claim can mean a stale row was retired. Continue the bounded batch
   // so cancelled/changed appointments cannot delay valid messages behind them.
   if(sent.outcome?.retryable)break;
  }
  return response(200);
 }catch{/* Do not log tokens, recipients or payloads. Durable leases recover on the next run. */return response(503);}
});
