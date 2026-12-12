import {email,providerOutcome,networkOutcome} from '../_shared/email.mjs';
import {renderAuthShell,escapeHtml} from '../../../templates.mjs';

export const PRIVACY_VERSION='client-privacy-v2-2026-12-12';
export const REGISTRATION_MESSAGE='If this email can be used for a new adult client account, a verification email will arrive shortly. Check your inbox and spam folder. Already registered? Sign in or reset your password. For help, contact the centre.';
export function registrationInput(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==3||!['email','adult','privacyVersion'].every(k=>Object.hasOwn(value,k))||value.adult!==true||value.privacyVersion!==PRIVACY_VERSION)throw new TypeError('Check your registration details.');
 const address=email(value.email);if(!address)throw new TypeError('Enter your email address.');return address;
}
export function registrationDestination(hashedToken){
 if(typeof hashedToken!=='string'||!/^[A-Za-z0-9_-]{16,512}$/.test(hashedToken))throw new TypeError('Invalid verification token');
 const url=new URL('https://spirit2k5.co.za/previews/isiyalo/client.html');
 url.hash=new URLSearchParams({token_hash:hashedToken,type:'email'}).toString();return url.href;
}
export function renderRegistrationEmail(hashedToken){
 const link=registrationDestination(hashedToken);
 const body='<p>You asked to create an adult client account with Isiyalo Wellness Centre. Open the private link below, verify your email, then choose your own password and complete your profile.</p>'
 +'<p><a href="'+escapeHtml(link)+'" style="display:inline-block;padding:13px 22px;background-color:#242424;color:#ffffff;text-decoration:none;border-radius:5px;font-weight:bold">Verify my email</a></p>'
 +'<p>If you did not request this account, ignore this email. Never share this link or your password. This email does not confirm a booking.</p>'
 +'<p style="font-size:12px;overflow-wrap:anywhere">If the button does not open, copy this address into your browser:<br>'+escapeHtml(link)+'</p>';
 return {from:'Isiyalo Wellness Centre <noreply@isiyalowellness.co.za>',subject:'Verify your client email | Isiyalo',html:renderAuthShell('Verify your email',body),text:'Isiyalo Wellness Centre\n\nVerify your email\n\nYou asked to create an adult client account. Open this private link, verify your email, choose your own password and complete your profile:\n'+link+'\n\nIf you did not request this account, ignore this email. Never share this link or your password. This email does not confirm a booking.'};
}
function bootstrapPassword(){
 const bytes=crypto.getRandomValues(new Uint8Array(24));
 return 'Aa1!'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
}
function validGeneratedUser(user,target){
 if(!user||typeof user.id!=='string'||user.email?.toLowerCase()!==target.email||user.email_confirmed_at||user.confirmed_at||user.invited_at||user.is_anonymous===true)return false;
 const created=Date.parse(user.created_at),reserved=Date.parse(target.reserved_at);
 if(!Number.isFinite(created)||!Number.isFinite(reserved))return false;
 if(target.user_id)return user.id===target.user_id&&created===Date.parse(target.auth_created_at);
 return created>=reserved&&user.user_metadata?.isiyalo_registration_intent===target.intent_id;
}
async function record(admin,id,outcome){
 const status=outcome.providerId?'sent':outcome.retryable?'needs_review':'failed';
 await admin.from('isiyalo_email_history').update({provider_id:outcome.providerId,status,updated_at:new Date().toISOString()}).eq('id',id).in('status',['sending','queued']);
}
// Tokens and the random bootstrap password exist only in Edge memory and Auth.
// A successful binding, checked against current Auth state, precedes every send.
export async function sendClientRegistration({admin,apiKey,address},send=fetch){
 if(!apiKey)return;
 const started=await admin.rpc('isiyalo_client_registration_begin',{p_email:address});
 if(started.error||!started.data)return;
 const target=started.data;let outcome={providerId:null,retryable:false};
 try{
  const generated=await admin.auth.admin.generateLink({type:'signup',email:target.email,password:bootstrapPassword(),options:{data:{isiyalo_registration_intent:target.intent_id}}});
  if(generated.error||!validGeneratedUser(generated.data?.user,target)||!generated.data?.properties?.hashed_token){await record(admin,target.id,outcome);return;}
  const bound=await admin.rpc('isiyalo_client_registration_bind',{p_intent_id:target.intent_id,p_attempt_id:target.attempt_id,p_user_id:generated.data.user.id,p_user_created_at:generated.data.user.created_at});
  if(bound.error||bound.data!==true){await record(admin,target.id,outcome);return;}
  const rendered=renderRegistrationEmail(generated.data.properties.hashed_token);
  outcome=networkOutcome();
  const response=await send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':target.idempotency_key},body:JSON.stringify({...rendered,to:[target.email],...(target.reply_to?{reply_to:target.reply_to}:{})}),signal:AbortSignal.timeout(15000)});
  let result=null;try{result=await response.json();}catch{}
  outcome=providerOutcome(response.status,result);
 }catch{/* Never log request bodies, addresses, passwords, tokens or Auth/provider errors. */}
 try{await record(admin,target.id,outcome);}catch{/* Existing sending metadata remains for trusted review. */}
}
