import {renderAuthShell,escapeHtml} from '../../../../isiyalo-email/templates.mjs';
import {providerOutcome,networkOutcome} from '../../../../isiyalo-email/supabase/functions/_shared/email.mjs';

export function invitationDestination(value){
 if(typeof value!=='string'||value.length>1100||/[\u0000-\u0020\u007f]/u.test(value))throw new TypeError('Invalid invitation destination');
 const url=new URL(value),params=new URLSearchParams(url.hash.slice(1));
 if(url.origin!=='https://spirit2k5.co.za'||url.pathname!=='/previews/isiyalo/staff.html'||url.search||url.username||url.password||url.port
  ||[...params].length!==2||params.get('type')!=='invite'||!/^[A-Za-z0-9_-]{16,512}$/.test(params.get('token_hash')??''))throw new TypeError('Invalid invitation destination');
 const expected=new URL('https://spirit2k5.co.za/previews/isiyalo/staff.html');expected.hash=new URLSearchParams({token_hash:params.get('token_hash'),type:'invite'}).toString();
 if(expected.href!==url.href)throw new TypeError('Invalid invitation destination');
 return expected.href;
}

export function renderInvitationEmail(destination){
 const link=invitationDestination(destination),title='Set up your Isiyalo practitioner login';
 const body='<p>Your administrator has added you to Isiyalo Wellness Centre. Open your private invitation below and choose your own password to activate your staff login.</p>'
  +'<p><a href="'+escapeHtml(link)+'" style="display:inline-block;padding:13px 22px;background-color:#242424;color:#ffffff;text-decoration:none;border-radius:5px;font-weight:bold">Create your password</a></p>'
  +'<p>Keep this link private. If it has expired, contact your administrator for help. Never send your password to the centre or anyone else.</p>'
  +'<p style="font-size:12px;overflow-wrap:anywhere">If the button does not open, copy this address into your browser:<br>'+escapeHtml(link)+'</p>';
 return {from:'Isiyalo Wellness Centre <noreply@isiyalowellness.co.za>',subject:'Your practitioner login invitation | Isiyalo',html:renderAuthShell(title,body),text:'Isiyalo Wellness Centre\n\n'+title+'\n\nYour administrator has added you to Isiyalo Wellness Centre. Open this private invitation and choose your own password:\n'+link+'\n\nKeep this link private. If it has expired, contact your administrator. Never send your password to anyone.'};
}

/** The short-lived Auth token exists only in request memory and the recipient's email. */
export async function sendInvitationEmail({admin,apiKey,invitationId,destination},send=fetch){
 if(!apiKey)return 'unavailable';
 const rendered=renderInvitationEmail(destination);
 const started=await admin.rpc('isiyalo_email_invitation_start',{p_invitation_id:invitationId});
 if(started.error||!started.data)return 'unavailable';
 const record=started.data;
 let outcome=networkOutcome();
 try{
  const response=await send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':record.idempotency_key},body:JSON.stringify({...rendered,to:[record.recipient],...(record.reply_to?{reply_to:record.reply_to}:{})}),signal:AbortSignal.timeout(15000)});
  let result=null;try{result=await response.json();}catch{/* An ambiguous result is held for review, never retried automatically. */}
  outcome=providerOutcome(response.status,result);
 }catch{/* No credentials, activation tokens, bodies or provider errors are logged. */}
 const status=outcome.providerId?'sent':outcome.retryable?'needs_review':'failed';
 try{
  const recorded=await admin.from('isiyalo_email_history').update({provider_id:outcome.providerId,status,updated_at:new Date().toISOString()}).eq('id',record.id).in('status',['sending','queued']);
  if(recorded.error)return 'pending';
 }catch{return 'pending';}
 return status==='needs_review'?'pending':status;
}
