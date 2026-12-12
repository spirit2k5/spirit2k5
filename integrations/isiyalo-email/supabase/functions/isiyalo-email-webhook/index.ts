import {createClient} from 'npm:@supabase/supabase-js@2.120.0';
import {verifyWebhook,webhookEvent,InputError,BodyTooLarge,readBoundedText} from '../_shared/email.mjs';
const reply=(status:number)=>new Response(JSON.stringify({ok:status===200}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return reply(405);
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),secret=Deno.env.get('RESEND_WEBHOOK_SECRET');
 if(!url||!key||!secret)return reply(503);
 if(Number(req.headers.get('content-length')??0)>65536)return reply(413);
 try{
  const raw=await readBoundedText(req,65536);
  const eventId=await verifyWebhook(raw,req.headers,secret);
  let event;try{event=webhookEvent(JSON.parse(raw));}catch{throw new InputError('Invalid event');}
  if(!event)return reply(200);
  const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const applied=await admin.rpc('isiyalo_email_webhook',{p_event_id:eventId,p_provider_id:event.providerId,p_event_type:event.type});
  // A provider event preceding its send response gets retried, not lost.
  return reply(applied.error?503:200);
 }catch(err){
  // No webhook payload, address, signature or upstream error is logged.
  return reply(err instanceof BodyTooLarge?413:err instanceof InputError?400:503);
 }
});
