import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchOne,workerToken} from '../supabase/functions/_shared/dispatch.mjs';

const message={id:'email-1',lease_id:'lease-1',recipient:'staff@example.invalid',category:'appointment_assigned',idempotency_key:'isiyalo/email-1',template_data:{reference:'request-1',startsAt:'2026-12-15T10:00:00.123456+00:00'},reply_to:'office@example.invalid'};
test('scheduled worker tokens reject public keys, arbitrary payloads and malformed values',()=>{
 assert.equal(workerToken({token:'a'.repeat(64)}),'a'.repeat(64));
 for(const v of [null,[],{token:'sb_publishable_test'},{token:'a'.repeat(63)},{token:'A'.repeat(64)},{token:'a'.repeat(64),recipient:'outsider@example.invalid'}])assert.throws(()=>workerToken(v));
});
test('dispatch never contacts provider after source/payload preparation is rejected',async()=>{
 let networkCalls=0;
 const admin={rpc:async name=>name==='isiyalo_email_claim'?{data:message}:{data:false}};
 const result=await dispatchOne(admin,'fixture',null,async()=>{networkCalls++;});
 assert.equal(result.review,true);assert.equal(networkCalls,0);
});
test('provider requests freeze exact body and original idempotency key; ambiguous retry retains it',async()=>{
 const bodies=[],keys=[],results=[];
 const admin={rpc:async(name,args)=>{
  if(name==='isiyalo_email_claim')return {data:message};
  if(name==='isiyalo_email_prepare'){assert.match(args.p_hash,/^[a-f0-9]{64}$/);return {data:true};}
  results.push(args);return {data:null};
 }};
 const send=async(url,request)=>{assert.equal(url,'https://api.resend.com/emails');keys.push(request.headers['Idempotency-Key']);bodies.push(request.body);if(bodies.length===1)throw new TypeError('Network timeout');return new Response('{"id":"resend-fixture"}',{status:200});};
 assert.equal((await dispatchOne(admin,'fixture',null,send)).outcome.retryable,true);
 assert.equal((await dispatchOne(admin,'fixture',null,send)).outcome.providerId,'resend-fixture');
 assert.equal(keys[0],keys[1]);assert.equal(bodies[0],bodies[1]);
 assert.equal(results[0].p_retryable,true);assert.equal(results[1].p_retryable,false);
 assert.ok(!bodies[0].includes('private_note'));
});
