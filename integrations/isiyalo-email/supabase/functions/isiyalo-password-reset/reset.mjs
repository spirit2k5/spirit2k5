import {email,providerOutcome,networkOutcome} from '../_shared/email.mjs';
import {renderAuthShell,escapeHtml} from '../../../templates.mjs';

export const RESET_MESSAGE='If an eligible account uses that email address, a password-reset email will arrive shortly. Check your inbox and spam folder. For help, contact the centre.';
export function resetInput(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'email'))throw new TypeError('Enter your email address.');
 const address=email(value.email);if(!address)throw new TypeError('Enter your email address.');return address;
}
export function recoveryDestination(hashedToken){
 if(typeof hashedToken!=='string'||!/^[A-Za-z0-9_-]{16,512}$/.test(hashedToken))throw new TypeError('Invalid recovery token');
 const url=new URL('https://spirit2k5.co.za/previews/isiyalo/reset-password.html');
 url.hash=new URLSearchParams({token_hash:hashedToken,type:'recovery'}).toString();return url.href;
}
export function renderResetEmail(hashedToken){
 const link=recoveryDestination(hashedToken),title='Choose a new password';
 const body='<p>We received a request to reset the password for your Isiyalo account. If you made this request, open the private link below, verify it and choose a new password.</p>'
 +'<p><a href="'+escapeHtml(link)+'" style="display:inline-block;padding:13px 22px;background-color:#242424;color:#ffffff;text-decoration:none;border-radius:5px;font-weight:bold">Reset my password</a></p>'
 +'<p>If you did not request this, you can ignore this email. Your password will stay the same. Never share this link or your password with anyone.</p>'
 +'<p style="font-size:12px;overflow-wrap:anywhere">If the button does not open, copy this address into your browser:<br>'+escapeHtml(link)+'</p>';
 return {from:'Isiyalo Wellness Centre <noreply@isiyalowellness.co.za>',subject:'Reset your Isiyalo password | Isiyalo',html:renderAuthShell(title,body),text:'Isiyalo Wellness Centre\n\nChoose a new password\n\nWe received a request to reset your account password. If you requested this, open this private link, verify it and choose a new password:\n'+link+'\n\nIf you did not request this, ignore this email. Your password will stay the same. Never share the link or your password.'};
}

async function record(admin,id,outcome){
 const status=outcome.providerId?'sent':outcome.retryable?'needs_review':'failed';
 await admin.from('isiyalo_email_history').update({provider_id:outcome.providerId,status,updated_at:new Date().toISOString()}).eq('id',id).in('status',['sending','queued']);
}

// Returning no account/delivery result is intentional: the public caller always
// receives RESET_MESSAGE. Token-bearing links never enter the database outbox.
export async function sendPasswordReset({admin,apiKey,address},send=fetch){
 if(!apiKey)return;
 const started=await admin.rpc('isiyalo_password_reset_begin',{p_email:address});
 if(started.error||!started.data)return;
 const target=started.data;
 let outcome=networkOutcome();
 try{
  const generated=await admin.auth.admin.generateLink({type:'recovery',email:target.email});
  if(generated.error||generated.data?.user?.id!==target.user_id||generated.data?.user?.email?.toLowerCase()!==target.email||!generated.data?.properties?.hashed_token){
   outcome={providerId:null,retryable:false};await record(admin,target.id,outcome);return;
  }
  const rendered=renderResetEmail(generated.data.properties.hashed_token);
  const response=await send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':target.idempotency_key},body:JSON.stringify({...rendered,to:[target.email],...(target.reply_to?{reply_to:target.reply_to}:{})}),signal:AbortSignal.timeout(15000)});
  let result=null;try{result=await response.json();}catch{}
  outcome=providerOutcome(response.status,result);
 }catch{/* No request body, email address, auth link or upstream error is logged. */}
 try{await record(admin,target.id,outcome);}catch{/* Preserve ambiguous metadata for trusted review. */}
}
