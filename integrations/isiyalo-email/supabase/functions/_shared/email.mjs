export class InputError extends Error {}
export class BodyTooLarge extends InputError {}
export async function readBoundedText(request,limit){
 if(Number(request.headers.get('content-length')??0)>limit)throw new BodyTooLarge('Request is too large.');
 if(!request.body)return '';
 const reader=request.body.getReader(),chunks=[];let length=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   length+=value.byteLength;
   if(length>limit){await reader.cancel();throw new BodyTooLarge('Request is too large.');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(length);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new InputError('Invalid UTF-8.');}
}
export const STATUSES=Object.freeze(['queued','sending','sent','delivered','delayed','failed','bounced','complained','suppressed','needs_review']);
export const SEND_CATEGORIES=Object.freeze(['test','practitioner_booking_requested','admin_booking_requested','appointment_assigned','practitioner_appointment_cancelled','admin_booking_accepted','admin_booking_declined','booking_requested','booking_declined','appointment_confirmed','appointment_rescheduled','appointment_cancelled','appointment_reminder','practitioner_appointment_reminder']);
export const HISTORY_CATEGORIES=Object.freeze([...SEND_CATEGORIES,'practitioner_invitation','password_reset','client_verification']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
function object(value){if(!value||Array.isArray(value)||typeof value!=='object')throw new InputError('Invalid fields.');return value;}
function keys(value,allowed){if(Object.keys(value).some(k=>!allowed.includes(k)))throw new InputError('Unsupported field.');}
export function email(value){
 if(value==null||value==='')return null;
 if(typeof value!=='string')throw new InputError('Enter an email address.');
 const result=value.trim().toLowerCase();
 const local=result.split('@')[0];
 if(result.length>254||local.length>64||local.startsWith('.')||local.endsWith('.')||local.includes('..')||!EMAIL.test(result))throw new InputError('Enter a plain email address.');
 return result;
}
export function validateInput(value){
 const v=object(value);
 if(['status','test'].includes(v.action)){keys(v,['action']);return {action:v.action};}
 if(v.action==='history'){
  keys(v,['action','search','status','category']);
  const search=v.search??'';
  if(typeof search!=='string'||search.length>80||!/^[a-zA-Z0-9@. +_\-]*$/.test(search))throw new InputError('Search by recipient email.');
  if(v.status&&!STATUSES.includes(v.status))throw new InputError('Unknown delivery status.');
  if(v.category&&!HISTORY_CATEGORIES.includes(v.category))throw new InputError('Unknown email category.');
  return {action:v.action,search:search.trim(),status:v.status||null,category:v.category||null};
 }
 if(v.action==='settings'){
  keys(v,['action','replyTo','adminRecipient','testRecipient','enabled','preferences']);
  if(typeof v.enabled!=='boolean')throw new InputError('Choose whether email is enabled.');
  const preferences=v.preferences??{booking:true,practitioner:true,admin:true,reminders:false};
  object(preferences);keys(preferences,['booking','practitioner','admin','reminders']);
  if(['booking','practitioner','admin','reminders'].some(k=>typeof preferences[k]!=='boolean'))throw new InputError('Check notification preferences.');
  return {action:v.action,replyTo:email(v.replyTo),adminRecipient:email(v.adminRecipient),testRecipient:email(v.testRecipient),enabled:v.enabled,preferences};
 }
 if(v.action==='retry'){
  keys(v,['action','id']);if(!UUID.test(v.id??''))throw new InputError('Choose a history entry.');return {action:v.action,id:v.id};
 }
 if(v.action==='dispatch'){
  keys(v,['action','sourceType','sourceId','recipientKind']);
  if(v.sourceType==null&&v.sourceId==null&&v.recipientKind==null)return {action:v.action};
  if(!['request','event'].includes(v.sourceType)||!UUID.test(v.sourceId??'')||!['practitioner','admin'].includes(v.recipientKind)||(v.sourceType==='event'&&v.recipientKind!=='practitioner'))throw new InputError('Choose an existing staff notification source.');
  return {action:v.action,sourceType:v.sourceType,sourceId:v.sourceId,recipientKind:v.recipientKind};
 }
 throw new InputError('Unknown email action.');
}
export async function sha256(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');}
export function providerOutcome(status,body){
 if(status>=200&&status<300&&typeof body?.id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(body.id))return {providerId:body.id,failure:null,retryable:false};
 if(status===409&&body?.name==='concurrent_idempotent_requests')return {providerId:null,failure:'provider_temporary',retryable:true};
 if(status===429)return {providerId:null,failure:'rate_limited',retryable:true};
 if(status>=500||status===408||status>=200&&status<300)return {providerId:null,failure:'provider_temporary',retryable:true};
 return {providerId:null,failure:'provider_rejected',retryable:false};
}
export function canRetry({status,retryable,attempts,firstAttemptAt},now=Date.now()){
 const started=Date.parse(firstAttemptAt);
 return status==='queued'&&retryable===true&&attempts<5&&Number.isFinite(started)&&started<=now&&now-started<23*60*60*1000;
}
export const networkOutcome=()=>({providerId:null,failure:'network',retryable:true});
function decode64(value){
 if(typeof value!=='string'||!value||value.length>512||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw new InputError('Invalid signature.');
 try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{throw new InputError('Invalid signature.');}
}
export function constantTimeEqual(a,b){
 let difference=a.length^b.length;
 for(let i=0;i<Math.max(a.length,b.length);i++)difference|=(a[i]??0)^(b[i]??0);
 return difference===0;
}
export async function verifyWebhook(raw,headers,secret,now=Date.now()){
 const id=headers.get('svix-id'),timestamp=headers.get('svix-timestamp'),signatures=headers.get('svix-signature');
 if(!id||!/^[A-Za-z0-9_-]{1,200}$/.test(id)||!timestamp||!/^\d{1,12}$/.test(timestamp)||!signatures||signatures.length>4096||typeof secret!=='string'||!secret.startsWith('whsec_'))throw new InputError('Invalid signature.');
 if(Math.abs(now/1000-Number(timestamp))>300)throw new InputError('Expired signature.');
 const keyBytes=decode64(secret.slice(6));if(keyBytes.length<16)throw new InputError('Invalid signing secret.');
 const key=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${id}.${timestamp}.${raw}`)));
 let valid=0;
 for(const entry of signatures.split(/\s+/)){
  const [version,encoded,...extra]=entry.split(',');
  if(version!=='v1'||!encoded||extra.length)continue;
  try{valid|=Number(constantTimeEqual(signature,decode64(encoded)));}catch{/* Ignore malformed alternatives; verify all valid v1 signatures. */}
 }
 if(!valid)throw new InputError('Invalid signature.');
 return id;
}
export function webhookEvent(value){
 const v=object(value);
 const types=['email.sent','email.delivered','email.delivery_delayed','email.failed','email.bounced','email.complained','email.suppressed'];
 if(!types.includes(v.type))return null;
 if(!v.data||typeof v.data.email_id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(v.data.email_id))throw new InputError('Invalid event.');
 // Deliberately discard recipient, subject, content and all other provider data.
 return {providerId:v.data.email_id,type:v.type};
}
