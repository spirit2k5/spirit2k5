import test from 'node:test';
import assert from 'node:assert/strict';
import {invitationDestination,renderInvitationEmail,sendInvitationEmail} from '../supabase/functions/isiyalo-team-admin/invite-email.mjs';

const destination='https://spirit2k5.co.za/previews/isiyalo/staff.html#token_hash='+('a'.repeat(64))+'&type=invite';
test('invitation links allow only the existing staff route and one private invite token',()=>{
 assert.equal(invitationDestination(destination),destination);
 for(const value of [destination.replace('spirit2k5.co.za','evil.example'),destination.replace('/staff.html','/else.html'),destination.replace('#','?'),destination+'&next=https://evil.example',destination+'&type=invite',destination.replace('type=invite','type=recovery'),destination.replace('a'.repeat(64),'%22%3E%3Cscript%3E'),destination.replace('https://','https://user:pw@')])assert.throws(()=>invitationDestination(value));
 const email=renderInvitationEmail(destination);assert.match(email.html,/Create your password/);assert.ok(email.html.includes('&amp;type=invite'));assert.ok(email.text.includes(destination));assert.match(email.from,/<noreply@isiyalowellness.co.za>/);
});

function database(result={data:{id:'history-id',recipient:'practitioner@example.invalid',reply_to:'owner@example.invalid',idempotency_key:'isiyalo/invite/invitation-id'},error:null}){
 const writes=[];let calls=0;
 return {writes,get calls(){return calls;},rpc:async()=>{calls++;return result;},from:()=>({update:row=>({eq:(name,id)=>({in:async(name,statuses)=>{writes.push({row,id,statuses});return {error:null};}})})})};
}
test('invitation subject and title suit administrator and practitioner logins',()=>{
 const email=renderInvitationEmail(destination);
 assert.equal(email.subject,'Your staff login invitation | Isiyalo');
 assert.match(email.html,/Set up your Isiyalo staff login/);
 assert.match(email.text,/Set up your Isiyalo staff login/);
 assert.doesNotMatch(email.subject+email.html+email.text,/practitioner login/);
});
test('disabled/missing-key invitations cannot invoke the provider',async()=>{
 for(const [admin,apiKey] of [[database({data:null,error:null}),'key'],[database(),null]]){
  let sent=false;assert.equal(await sendInvitationEmail({admin,apiKey,invitationId:'invitation-id',destination},async()=>{sent=true;}),'unavailable');assert.equal(sent,false);assert.equal(admin.writes.length,0);
 }
});
test('provider acceptance records delivery metadata without retaining the token',async()=>{
 const admin=database();let payload;
 const status=await sendInvitationEmail({admin,apiKey:'sending-test-key',invitationId:'invitation-id',destination},async(url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');assert.equal(options.headers['Idempotency-Key'],'isiyalo/invite/invitation-id');payload=JSON.parse(options.body);return new Response(JSON.stringify({id:'provider-1'}),{status:200});
 });
 assert.equal(status,'sent');assert.deepEqual(payload.to,['practitioner@example.invalid']);assert.equal(payload.reply_to,'owner@example.invalid');assert.equal(admin.writes[0].row.provider_id,'provider-1');assert.equal(admin.writes[0].row.status,'sent');assert.deepEqual(admin.writes[0].statuses,['sending','queued']);assert.ok(!JSON.stringify(admin.writes).includes('token_hash'));
});
test('provider permanent rejection stops; network ambiguity requires review without resending',async()=>{
 for(const [send,expectedStatus,response] of [[async()=>new Response('{}',{status:422}),'failed','failed'],[async()=>{throw Error('network');},'needs_review','pending']]){
  const admin=database();let attempts=0;assert.equal(await sendInvitationEmail({admin,apiKey:'key',invitationId:'invitation-id',destination},async(...args)=>{attempts++;return send(...args);}),response);assert.equal(attempts,1);assert.equal(admin.writes[0].row.status,expectedStatus);
 }
});
