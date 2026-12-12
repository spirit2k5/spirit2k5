import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationInput,registrationDestination,renderRegistrationEmail,sendClientRegistration,PRIVACY_VERSION} from '../supabase/functions/isiyalo-client-registration/registration.mjs';
const token='b'.repeat(64),target={intent_id:'intent-fixture',attempt_id:'attempt-fixture',reserved_at:'2026-12-12T10:00:00.000Z',user_id:null,email:'client@registration-test.invalid',id:'history-fixture',idempotency_key:'registration-fixture'};
function fixture({eligible=true,bound=true,staff=false}={}){
 const updates=[],calls=[];
 const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:name.endsWith('_begin')?(eligible?target:null):bound};},auth:{admin:{generateLink:async value=>{calls.push({generation:value});return {data:{user:{id:'user-fixture',email:target.email,created_at:'2026-12-12T10:00:01.123456Z',user_metadata:{isiyalo_registration_intent:target.intent_id},...(staff?{invited_at:'2026-12-12T10:00:01Z'}:{})},properties:{hashed_token:token}}};}}},from:()=>({update:value=>({eq:()=>({in:async()=>{updates.push(value);return {};}})})})};
 return {admin,updates,calls};
}
test('registration requires the exact adult/current-notice email-only request',()=>{
 assert.equal(registrationInput({email:' Client@Registration-Test.invalid ',adult:true,privacyVersion:PRIVACY_VERSION}),target.email);
 for(const v of [null,{email:target.email,adult:false,privacyVersion:PRIVACY_VERSION},{email:target.email,adult:true,privacyVersion:'old'},{email:target.email,adult:true,privacyVersion:PRIVACY_VERSION,password:'bad'},{email:target.email,adult:true,privacyVersion:PRIVACY_VERSION,role:'admin'},{email:'a@b.invalid\r\nBcc:x@y.invalid',adult:true,privacyVersion:PRIVACY_VERSION}])assert.throws(()=>registrationInput(v));
});
test('verification links have one token at the fixed client route and never accept redirect markup',()=>{
 const url=new URL(registrationDestination(token));assert.equal(url.pathname,'/previews/isiyalo/client.html');assert.equal(url.search,'');assert.equal(new URLSearchParams(url.hash.slice(1)).get('type'),'email');
 for(const v of ['',null,'<script>','a'.repeat(513),'a'.repeat(32)+'&redirect=evil'])assert.throws(()=>registrationDestination(v));
 const email=renderRegistrationEmail(token);assert.ok(email.html.includes(token));assert.ok(email.text.includes(url.href));assert.ok(!email.subject.includes(token));
});
test('known/ineligible accounts, invited accounts and failed binding cannot receive a registration email',async()=>{
 for(const options of [{eligible:false},{staff:true},{bound:false}]){
  const f=fixture(options);let sent=0;await sendClientRegistration({admin:f.admin,apiKey:'fixture',address:target.email},async()=>{sent++;});assert.equal(sent,0);
 }
});
test('registration binds Auth before sending and records only delivery metadata',async()=>{
 const f=fixture();await sendClientRegistration({admin:f.admin,apiKey:'fixture',address:target.email},async(url,request)=>{
  assert.equal(f.calls.at(-1).name,'isiyalo_client_registration_bind');assert.equal(request.headers['Idempotency-Key'],target.idempotency_key);
  const generated=f.calls.find(x=>x.generation).generation;assert.ok(generated.password.length>=40&&generated.password.length<=72);
  const body=JSON.parse(request.body);assert.deepEqual(body.to,[target.email]);assert.ok(!request.body.includes(generated.password));return new Response('{"id":"provider-fixture"}',{status:200});
 });assert.equal(f.updates[0].status,'sent');assert.ok(!JSON.stringify(f.updates).includes(token));
 const ambiguous=fixture();await sendClientRegistration({admin:ambiguous.admin,apiKey:'fixture',address:target.email},async()=>{throw Error('Network failure');});assert.equal(ambiguous.updates[0].status,'needs_review');
});
