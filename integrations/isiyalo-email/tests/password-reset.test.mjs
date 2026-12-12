import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {resetInput,recoveryDestination,renderResetEmail,sendPasswordReset,RESET_MESSAGE} from '../supabase/functions/isiyalo-password-reset/reset.mjs';

const token='a'.repeat(64),target={user_id:'user-fixture',email:'account@recovery-test.invalid',reply_to:'office@recovery-test.invalid',id:'history-fixture',idempotency_key:'isiyalo/recovery/history-fixture'};
function fixture({eligible=true,generatedUser='user-fixture'}={}){
 const updates=[],calls=[];
 const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:eligible?target:null};},auth:{admin:{generateLink:async input=>{calls.push({generate:input});return {data:{user:{id:generatedUser,email:target.email},properties:{hashed_token:token}}};}}},from:table=>({update:value=>({eq:()=>({in:async()=>{updates.push({table,...value});return {};}})})})};
 return {admin,updates,calls};
}
test('recovery accepts only a plain email; redirects, subjects and header injection are rejected',()=>{
 assert.equal(resetInput({email:' Account@Recovery-Test.invalid '}),target.email);
 for(const value of [null,[],{email:''},{email:'a@example.invalid',redirect:'https://evil.invalid'},{email:'a@example.invalid',subject:'other'},{email:'Person <a@example.invalid>'},{email:'a@example.invalid\r\nBcc:other@example.invalid'}])assert.throws(()=>resetInput(value));
 assert.ok(!RESET_MESSAGE.includes('exists'));
});
test('recovery links are fixed to the existing preview, use one token in the fragment and escape no arbitrary input',()=>{
 const link=new URL(recoveryDestination(token));
 assert.equal(link.origin,'https://spirit2k5.co.za');assert.equal(link.pathname,'/previews/isiyalo/reset-password.html');assert.equal(link.search,'');
 assert.deepEqual([...new URLSearchParams(link.hash.slice(1))],[['token_hash',token],['type','recovery']]);
 for(const bad of ['',null,'x'.repeat(513),'a'.repeat(64)+'#evil','<script>alert(1)</script>','token&redirect=evil'])assert.throws(()=>renderResetEmail(bad));
 const rendered=renderResetEmail(token);assert.ok(rendered.text.includes(link.href));assert.ok(rendered.html.includes('referrer')===false);assert.equal(rendered.subject,'Reset your Isiyalo password | Isiyalo');assert.match(rendered.html,/Isiyalo Wellness Centre/);
});
test('unknown accounts and absent credentials send nothing and reveal no result',async()=>{
 const f=fixture({eligible:false});let sends=0;
 assert.equal(await sendPasswordReset({admin:f.admin,apiKey:'fixture',address:target.email},async()=>{sends++;}),undefined);
 assert.equal(sends,0);assert.equal(f.calls.some(x=>x.generate),false);assert.equal(f.updates.length,0);
 const keyless=fixture();await sendPasswordReset({admin:keyless.admin,address:target.email});assert.equal(keyless.calls.length,0);
});
test('generated account must match the eligible account before any reset email is submitted',async()=>{
 const f=fixture({generatedUser:'unexpected-user'});let sends=0;
 await sendPasswordReset({admin:f.admin,apiKey:'fixture',address:target.email},async()=>{sends++;});
 assert.equal(sends,0);assert.equal(f.updates[0].status,'failed');assert.ok(!JSON.stringify(f.updates).includes(token));
});
test('successful recovery uses provider idempotency and stores only metadata; ambiguity requires review',async()=>{
 const f=fixture();
 await sendPasswordReset({admin:f.admin,apiKey:'fixture',address:target.email},async(url,request)=>{
  assert.equal(url,'https://api.resend.com/emails');assert.equal(request.headers['Idempotency-Key'],target.idempotency_key);
  const body=JSON.parse(request.body);assert.deepEqual(body.to,[target.email]);assert.ok(body.html.includes(token));assert.ok(body.text.includes(token));return new Response('{"id":"provider-reset-fixture"}',{status:200});
 });
 assert.equal(f.updates[0].status,'sent');assert.equal(f.updates[0].provider_id,'provider-reset-fixture');assert.ok(!JSON.stringify(f.updates).includes(token));
 const ambiguous=fixture();await sendPasswordReset({admin:ambiguous.admin,apiKey:'fixture',address:target.email},async()=>{throw Error('Network failure');});assert.equal(ambiguous.updates[0].status,'needs_review');
 const rejected=fixture();await sendPasswordReset({admin:rejected.admin,apiKey:'fixture',address:target.email},async()=>new Response('{}',{status:422}));assert.equal(rejected.updates[0].status,'failed');
});
test('reset page clears the fragment before SDK work, requires a deliberate verify click and signs out after saving',async()=>{
 const html=readFileSync(new URL('../../../previews/isiyalo/reset-password.html',import.meta.url),'utf8');
 const source=readFileSync(new URL('../../../previews/isiyalo/reset-password.js',import.meta.url),'utf8');
 const elements=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,{hidden:false,value:'',disabled:false,textContent:'',handlers:{},classList:{toggle(){}},addEventListener(name,handler){this.handlers[name]=handler;},focus(){},reset(){}}]));
 const calls=[],location={hash:'#token_hash='+token+'&type=recovery',pathname:'/previews/isiyalo/reset-password.html'};
 const auth={verifyOtp:async args=>{calls.push({verify:args});return {data:{session:{}}};},updateUser:async args=>{calls.push({password:args.password});return {};},signOut:async args=>{calls.push({signOut:args.scope});return {};}};
 const context={document:{getElementById:id=>{assert.ok(elements.has(id),id);return elements.get(id);},querySelectorAll:()=>[...elements.values()]},location,history:{replaceState(){calls.push({cleared:true});location.hash='';}},URLSearchParams,window:{ISIYALO_CALENDAR:{enabled:true,url:'https://project.invalid',publishableKey:'public-fixture'},supabase:{createClient(url,key,options){calls.push({sdk:options});return {auth};}}}};
 runInNewContext(source,context);
 assert.equal(location.hash,'');assert.deepEqual(calls,[{cleared:true}]);
 assert.equal(elements.get('reset-verify').hidden,false);assert.ok(!elements.get('reset-status').textContent.includes(token));
 await elements.get('reset-verify-button').handlers.click();
 assert.equal(calls[1].sdk.auth.persistSession,false);assert.equal(calls[1].sdk.auth.detectSessionInUrl,false);
 assert.equal(calls[2].verify.type,'recovery');assert.equal(calls[2].verify.token_hash,token);
 assert.equal(elements.get('reset-password-panel').hidden,false);
 elements.get('reset-new-password').value='a new private password';elements.get('reset-confirm-password').value='a new private password';
 elements.get('reset-password-form').handlers.submit({preventDefault(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.at(-1).signOut,'global');assert.equal(elements.get('reset-new-password').value,'');assert.equal(elements.get('reset-confirm-password').value,'');
 assert.equal(elements.get('reset-password-panel').hidden,true);assert.match(elements.get('reset-status').textContent,/password was saved/);
});
