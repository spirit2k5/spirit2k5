import {sha256,providerOutcome,networkOutcome,SEND_CATEGORIES} from './email.mjs';
import {renderEmail,TEMPLATE_VERSION} from '../../../templates.mjs';

// Every delivery path uses the same durable lease, frozen body and provider key.
export async function dispatchOne(admin,resendKey,id=null,send=fetch){
 const claimed=await admin.rpc('isiyalo_email_claim',{p_id:id});
 if(claimed.error)throw new Error('Claim unavailable');
 const message=claimed.data;
 if(!message)return {claimed:false};
 if(!SEND_CATEGORIES.includes(message.category))throw new Error('Unsupported template');
 const rendered=renderEmail(message.category,message.template_data);
 const payload={from:rendered.from,to:[message.recipient],subject:rendered.subject,html:rendered.html,text:rendered.text,...(message.reply_to?{reply_to:message.reply_to}:{})};
 const serialized=JSON.stringify(payload);
 const digest=await sha256(`${TEMPLATE_VERSION}\n${serialized}`);
 const prepared=await admin.rpc('isiyalo_email_prepare',{p_id:message.id,p_lease_id:message.lease_id,p_hash:digest,p_subject:rendered.subject});
 if(prepared.error)throw new Error('Preparation unavailable');
 if(prepared.data!==true)return {claimed:true,review:true};
 let outcome=networkOutcome();
 try{
  const sent=await send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${resendKey}`,'Content-Type':'application/json','Idempotency-Key':message.idempotency_key},body:serialized,signal:AbortSignal.timeout(15000)});
  let body=null;try{body=await sent.json();}catch{}
  outcome=providerOutcome(sent.status,body);
 }catch{/* Ambiguous results retain the original frozen body and delivery key. */}
 const finished=await admin.rpc('isiyalo_email_finish',{p_id:message.id,p_lease_id:message.lease_id,p_provider_id:outcome.providerId,p_failure:outcome.failure,p_retryable:outcome.retryable});
 if(finished.error)throw new Error('Send result not confirmed');
 return {claimed:true,outcome};
}

export function workerToken(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||typeof value.token!=='string'||!/^[a-f0-9]{64}$/.test(value.token))throw new TypeError('Invalid worker authorization');
 return value.token;
}
