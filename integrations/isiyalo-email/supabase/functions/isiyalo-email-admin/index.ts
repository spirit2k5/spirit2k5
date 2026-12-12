import {createClient} from 'npm:@supabase/supabase-js@2.120.0';
import {validateInput,InputError,BodyTooLarge,readBoundedText,sha256,providerOutcome,networkOutcome,SEND_CATEGORIES} from '../_shared/email.mjs';
import {renderEmail,TEMPLATE_VERSION} from '../../../templates.mjs';

const ORIGINS=new Set(['https://spirit2k5.co.za','https://isiyalowellness.co.za','https://www.isiyalowellness.co.za']);
const reply=(status:number,body:Record<string,unknown>,origin:string|null)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff',...(origin&&ORIGINS.has(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})}});
const reject=(status:number,code:string,message:string,origin:string|null)=>reply(status,{ok:false,code,message},origin);

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin');
 if(!origin||!ORIGINS.has(origin))return reject(403,'origin_not_allowed','Email administration is unavailable here.',null);
 if(req.method==='OPTIONS')return reply(200,{ok:true},origin);
 if(req.method!=='POST')return reject(405,'method_not_allowed','Use the email administration form.',origin);
 if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length')??0)>4096)return reject(400,'invalid_input','Check the email settings.',origin);
 const bearer=req.headers.get('authorization')??'';
 if(!/^Bearer [^\s]+$/i.test(bearer))return reject(401,'sign_in_required','Please sign in again.',origin);
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 const resendKey=Deno.env.get('RESEND_API_KEY'),webhookSecret=Deno.env.get('RESEND_WEBHOOK_SECRET');
 if(!url||!key)return reject(503,'unavailable','Email administration is unavailable.',origin);
 const configured=Boolean(resendKey&&webhookSecret);
 const authOptions={auth:{persistSession:false,autoRefreshToken:false}};
 const admin=createClient(url,key,authOptions);
 const scoped=createClient(url,key,{...authOptions,global:{headers:{Authorization:bearer}}});
 try{
  // A service-role key is never accepted as proof that the caller is an admin.
  const {data:auth,error:authError}=await admin.auth.getUser(bearer.replace(/^Bearer /i,''));
  if(authError||!auth.user?.email_confirmed_at||auth.user.is_anonymous)return reject(401,'sign_in_required','Please sign in again.',origin);
  const {data:membership,error:memberError}=await scoped.from('isiyalo_team_members').select('role,active').eq('user_id',auth.user.id).maybeSingle();
  if(memberError||membership?.role!=='admin'||!membership.active)return reject(403,'admin_required','An active administrator account is required.',origin);
  const raw=await readBoundedText(req,4096);
  let input;try{input=validateInput(JSON.parse(raw));}catch{throw new InputError('Check the email settings or filters.');}
  async function state(){
   const {data:settings,error}=await scoped.from('isiyalo_email_settings').select('enabled,reply_to,admin_recipient,test_recipient,test_recipient_confirmed,delivery_verified_at,preferences').single();
   if(error||!settings)throw new Error('Settings unavailable');
   let query=scoped.from('isiyalo_email_history').select('id,recipient,category,subject,status,created_at,attempts').order('created_at',{ascending:false}).limit(100);
   if(input.action==='history'){
    if(input.search){const search=input.search.replace(/[_%\\]/g,'\\$&');query=query.or(`recipient.ilike.%${search}%,subject.ilike.%${search}%`);}
    if(input.status)query=query.eq('status',input.status);
    if(input.category)query=query.eq('category',input.category);
   }
   const {data:history,error:historyError}=await query;if(historyError)throw new Error('History unavailable');
   return {ok:true,settings,history:history??[],credentialsConfigured:configured,testRecipientConfirmed:settings.test_recipient_confirmed,deliveryVerifiedAt:settings.delivery_verified_at};
  }
  if(input.action==='status'||input.action==='history')return reply(200,await state(),origin);
  const limited=await admin.rpc('isiyalo_email_allow_action',{p_user_id:auth.user.id});
  if(limited.error)throw new Error('Rate guard unavailable');
  if(limited.data!==true)return reject(429,'rate_limited','Wait one minute before another email action.',origin);
  if(input.action==='settings'){
   if(input.enabled&&!configured)return reject(409,'credentials_required','Configure the server credentials and verify a delivery test before enabling email.',origin);
   const result=await admin.rpc('isiyalo_email_update_settings',{p_reply_to:input.replyTo,p_admin_recipient:input.adminRecipient,p_test_recipient:input.testRecipient,p_preferences:input.preferences,p_enabled:input.enabled});
   if(result.error)return reject(409,'settings_not_saved','Check the addresses. Enabling email requires a verified delivery test for the current settings.',origin);
   return reply(200,await state(),origin);
  }
  if(!configured)return reject(409,'credentials_required','The server email credentials are not configured. No email was sent.',origin);
  if(input.action==='dispatch'){
   const {data:settings,error}=await scoped.from('isiyalo_email_settings').select('enabled').single();
   if(error)throw new Error('Settings unavailable');
   if(!settings?.enabled)return reject(409,'email_disabled','Email dispatch is disabled. Use a controlled delivery test before enabling it.',origin);
  }
  let id:string|null=null;
  if(input.action==='test'||input.action==='dispatch'&&input.sourceType){
   const queued=await admin.rpc('isiyalo_email_enqueue',{p_source_type:input.action==='test'?'test':input.sourceType,p_source_id:input.sourceId??null,p_recipient_kind:input.action==='test'?'test':input.recipientKind});
   if(queued.error)return reject(409,'notification_unavailable','Check the confirmed recipient, email settings and current staff booking. No message was queued.',origin);
   id=queued.data;
  }else if(input.action==='retry'){
   const retried=await admin.rpc('isiyalo_email_retry',{p_id:input.id});
   if(retried.error)throw new Error('Retry unavailable');
   if(retried.data!==true)return reject(409,'retry_not_safe','Only a recent temporary failure can be retried safely. Review this entry before sending another message.',origin);
   id=input.id;
  }
  // One claimed message per user action. No untested background scheduler.
  const claimed=await admin.rpc('isiyalo_email_claim',{p_id:id});
  if(claimed.error)throw new Error('Claim unavailable');
  const message=claimed.data;
  if(!message)return reply(200,{...await state(),message:'No eligible message is waiting to send.'},origin);
  if(!SEND_CATEGORIES.includes(message.category))throw new Error('Unsupported template');
  const rendered=renderEmail(message.category,message.template_data);
  const payload={from:rendered.from,to:[message.recipient],subject:rendered.subject,html:rendered.html,text:rendered.text,...(message.reply_to?{reply_to:message.reply_to}:{})};
  const serialized=JSON.stringify(payload);
  // Hash the exact provider request including a version marker. Changed templates
  // cannot silently alter the body under an existing provider idempotency key.
  const digest=await sha256(`${TEMPLATE_VERSION}\n${serialized}`);
  const prepared=await admin.rpc('isiyalo_email_prepare',{p_id:message.id,p_lease_id:message.lease_id,p_hash:digest,p_subject:rendered.subject});
  if(prepared.error)throw new Error('Preparation unavailable');
  if(prepared.data!==true)return reject(409,'review_required','This email needs review before it can be sent.',origin);
  let outcome=networkOutcome();
  try{
   const sent=await fetch('https://api.resend.com/emails',{method:'POST',headers:{'Authorization':`Bearer ${resendKey}`,'Content-Type':'application/json','Idempotency-Key':message.idempotency_key},body:serialized,signal:AbortSignal.timeout(15000)});
   let body=null;try{body=await sent.json();}catch{/* An ambiguous response retains the original key for a safe bounded retry. */}
   outcome=providerOutcome(sent.status,body);
  }catch{/* Never log request bodies, recipients, credentials or provider errors. */}
  const finished=await admin.rpc('isiyalo_email_finish',{p_id:message.id,p_lease_id:message.lease_id,p_provider_id:outcome.providerId,p_failure:outcome.failure,p_retryable:outcome.retryable});
  if(finished.error)return reject(503,'send_not_confirmed','The send result could not be recorded. Review history before retrying; the original delivery key is retained.',origin);
  return reply(200,{...await state(),message:outcome.providerId?'Email accepted by the provider. Delivery is pending verification.':outcome.retryable?'Delivery is not confirmed. A safe retry is available for a limited time.':'The provider rejected this email. Review configuration before attempting a new message.'},origin);
 }catch(err){
  return reject(err instanceof BodyTooLarge?413:err instanceof InputError?400:503,err instanceof InputError?'invalid_input':'email_unavailable',err instanceof InputError?err.message:'Email administration is temporarily unavailable. Review history before retrying.',origin);
 }
});
