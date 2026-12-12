import test from 'node:test';
import assert from 'node:assert/strict';
import {email,validateInput,sha256,providerOutcome,networkOutcome,canRetry,constantTimeEqual,verifyWebhook,webhookEvent,readBoundedText,BodyTooLarge} from '../supabase/functions/_shared/email.mjs';

test('body reader bounds chunked requests before buffering beyond the limit',async()=>{
 let cancelled=false,pulls=0;
 const body=new ReadableStream({pull(controller){pulls++;controller.enqueue(new TextEncoder().encode('1234'));},cancel(){cancelled=true;}});
 const request=new Request('https://local.invalid',{method:'POST',body,duplex:'half'});
 await assert.rejects(()=>readBoundedText(request,6),BodyTooLarge);
 assert.equal(cancelled,true);assert.ok(pulls<=3);
 assert.equal(await readBoundedText(new Request('https://local.invalid',{method:'POST',body:'é'}),2),'é');
 await assert.rejects(()=>readBoundedText(new Request('https://local.invalid',{method:'POST',headers:{'Content-Length':'9000'},body:'a'}),4096),BodyTooLarge);
 await assert.rejects(()=>readBoundedText(new Request('https://local.invalid',{method:'POST',body:new Uint8Array([255])}),4));
});

test('settings accept plain normalized addresses and exactly four boolean preferences',()=>{
 assert.equal(email(' Person+tag@Example.co.za '),'person+tag@example.co.za');
 assert.equal(email(''),null);
 for(const value of ['Person <p@example.co.za>','a@example.co.za\r\nBcc:b@evil.co.za','.a@example.co.za','a..b@example.co.za','a@localhost','a@evil..co.za',42])assert.throws(()=>email(value));
 assert.equal(validateInput({action:'settings',replyTo:'reply@example.co.za',adminRecipient:'',testRecipient:'',enabled:false}).preferences.reminders,false);
 for(const value of [
  {action:'test',to:'arbitrary@example.co.za'},
  {action:'test',body:'secret'},
  {action:'settings',enabled:false,testRecipientConfirmed:true},
  {action:'settings',enabled:'false'},
  {action:'settings',enabled:false,preferences:{booking:true,practitioner:true,admin:true,reminders:'yes'}},
  {action:'settings',enabled:false,preferences:{booking:true,practitioner:true,admin:true,reminders:true,anything:true}}
 ])assert.throws(()=>validateInput(value));
});
test('dispatch has only existing source identifiers, never arbitrary recipient or clinical data',()=>{
 const id='80000000-0000-4000-8000-000000000001';
 assert.deepEqual(validateInput({action:'dispatch'}),{action:'dispatch'});
 for(const category of ['booking_requested','appointment_confirmed','appointment_rescheduled','appointment_cancelled','appointment_reminder','practitioner_appointment_reminder','practitioner_invitation','password_reset'])assert.equal(validateInput({action:'history',category}).category,category);
 assert.deepEqual(validateInput({action:'dispatch',sourceType:'request',sourceId:id,recipientKind:'practitioner'}),{action:'dispatch',sourceType:'request',sourceId:id,recipientKind:'practitioner'});
 for(const value of [
  {action:'dispatch',sourceType:'client',sourceId:id,recipientKind:'client'},
  {action:'dispatch',sourceType:'event',sourceId:id,recipientKind:'admin'},
  {action:'dispatch',sourceType:'event',sourceId:'bad',recipientKind:'practitioner'},
  {action:'dispatch',sourceType:'event',sourceId:id,recipientKind:'practitioner',message:'Clinical notes'},
  {action:'history',search:'%),(status.eq.sent'},
  {action:'retry',id:'not-a-uuid'}
 ])assert.throws(()=>validateInput(value));
});
test('provider decisions retain idempotency for ambiguous responses and stop permanent failures',()=>{
 assert.deepEqual(providerOutcome(200,{id:'provider-id_1'}),{providerId:'provider-id_1',failure:null,retryable:false});
 assert.equal(providerOutcome(200,{}).retryable,true);
 assert.equal(providerOutcome(429,{}).retryable,true);
 assert.equal(providerOutcome(503,{}).retryable,true);
 assert.equal(providerOutcome(409,{name:'concurrent_idempotent_requests'}).retryable,true);
 assert.equal(providerOutcome(409,{name:'invalid_idempotent_request'}).retryable,false);
 for(const status of [400,401,403,404,422])assert.equal(providerOutcome(status,{}).retryable,false);
 assert.deepEqual(networkOutcome(),{providerId:null,failure:'network',retryable:true});
});
test('retry window is bounded below provider 24-hour key retention',()=>{
 const now=Date.parse('2026-12-11T12:00:00Z');
 const base={status:'queued',retryable:true,attempts:1,firstAttemptAt:'2026-12-10T14:00:00Z'};
 assert.equal(canRetry(base,now),true);
 for(const value of [{...base,firstAttemptAt:'2026-12-10T13:00:00Z'},{...base,status:'sent'},{...base,status:'bounced'},{...base,retryable:false},{...base,attempts:5},{...base,firstAttemptAt:'bad'}])assert.equal(canRetry(value,now),false);
});
test('SHA-256 payload fingerprint changes when any payload byte changes',async()=>{
 const value=await sha256('1\n{"to":["test@example.co.za"]}');
 assert.match(value,/^[a-f0-9]{64}$/);
 assert.equal(await sha256('1\n{"to":["test@example.co.za"]}'),value);
 assert.notEqual(await sha256('2\n{"to":["test@example.co.za"]}'),value);
});

const now=Date.parse('2026-12-11T12:00:00Z');
const secretBytes=Uint8Array.from({length:32},(_,i)=>i+1);
const secret='whsec_'+btoa(String.fromCharCode(...secretBytes));
async function signed(raw,timestamp=String(now/1000),id='msg_test-1'){
 const key=await crypto.subtle.importKey('raw',secretBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${id}.${timestamp}.${raw}`)));
 return new Headers({'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+btoa(String.fromCharCode(...bytes))});
}
test('Svix verifies exact raw bytes, ID, timestamp and multiple rotation signatures',async()=>{
 const raw='{"type":"email.delivered","data":{"email_id":"provider-1"}}';
 const headers=await signed(raw);
 assert.equal(await verifyWebhook(raw,headers,secret,now),'msg_test-1');
 headers.set('svix-signature','v1,AAAA v2,unsupported '+headers.get('svix-signature')+' v1,malformed!');
 assert.equal(await verifyWebhook(raw,headers,secret,now),'msg_test-1');
 await assert.rejects(()=>verifyWebhook(raw+' ',headers,secret,now));
 const wrongId=new Headers(headers);wrongId.set('svix-id','msg_other');
 await assert.rejects(()=>verifyWebhook(raw,wrongId,secret,now));
 await assert.rejects(()=>verifyWebhook(raw,headers,secret,now+301000));
 await assert.rejects(()=>verifyWebhook(raw,headers,secret,now-301000));
 await assert.rejects(()=>verifyWebhook(raw,headers,'whsec_invalid!',now));
 await assert.rejects(()=>verifyWebhook(raw,new Headers(),secret,now));
});
test('signature comparison includes byte lengths and event extraction discards private provider fields',()=>{
 assert.equal(constantTimeEqual(new Uint8Array([1,2]),new Uint8Array([1,2])),true);
 assert.equal(constantTimeEqual(new Uint8Array([1,2]),new Uint8Array([1,3])),false);
 assert.equal(constantTimeEqual(new Uint8Array([1,2]),new Uint8Array([1,2,0])),false);
 assert.deepEqual(webhookEvent({type:'email.bounced',data:{email_id:'provider-1',to:['private@example.co.za'],subject:'Private',html:'Private'}}),{providerId:'provider-1',type:'email.bounced'});
 assert.equal(webhookEvent({type:'email.opened',data:{email_id:'provider-1'}}),null);
 assert.throws(()=>webhookEvent({type:'email.sent',data:{email_id:'bad\nvalue'}}));
});
