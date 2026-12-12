const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../previews/isiyalo/client-account.js'),'utf8');const html=fs.readFileSync(require.resolve('../previews/isiyalo/client.html'),'utf8');
const flush=async()=>{for(let i=0;i<14;i++)await new Promise(setImmediate);};
function harness({link=false,staff=false,fetcher=async()=>({ok:true})}={}){
 const nodes={},calls=[];let profile=null;
 for(const [,id]of html.matchAll(/id="([^"]+)"/g))nodes[id]={value:'',checked:false,hidden:false,disabled:false,textContent:'',listeners:{},classList:{toggle(){}},setAttribute(){},focus(){},reset(){for(const p of ['signup','resend','profile','setup','client'])for(const [id,n]of Object.entries(nodes))if(id.startsWith(p+'-')){n.value='';n.checked=false;}},addEventListener(type,fn){this.listeners[type]=fn;}};
 const user={id:'client-fixture',email_confirmed_at:'2026-12-12T10:00:00Z',is_anonymous:false};
 const sdk={auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user}}),verifyOtp:async v=>{calls.push(['verify',v]);return {data:{user,session:{user}}};},updateUser:async v=>{calls.push(['password',v]);return {};},signInWithPassword:async()=>({data:{user,session:{user}}}),signOut:async()=>{calls.push(['signout']);return {};}} ,from:table=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:table==='isiyalo_team_members'?(staff?{role:'practitioner'}:null):profile})})})}),rpc:async(name,v)=>{calls.push(['profile',name,v]);profile={full_name:v.p_full_name};return {data:profile};}};
 const tabs={hidden:false};const document={getElementById:id=>nodes[id],querySelector:()=>tabs,querySelectorAll:selector=>selector==='form'?Object.entries(nodes).filter(([id])=>id.endsWith('-form')||id==='client-login').map(([,n])=>n):selector==='[data-account-fields]'?[]:Object.values(nodes)};
 const context={document,window:{ISIYALO_CALENDAR:{enabled:true,url:'https://project.invalid',publishableKey:'public'},supabase:{createClient:()=>sdk}},location:{hash:link?'#token_hash='+('b'.repeat(64))+'&type=email':'',pathname:'/previews/isiyalo/client.html',search:''},history:{replaceState(){calls.push(['clear-fragment']);context.location.hash='';}},URLSearchParams,fetch:async(...args)=>{calls.push(['request',JSON.parse(args[1].body)]);return fetcher(...args);}};
 vm.runInNewContext(source,context);return {nodes,calls,context};
}
test('signup submits email and acknowledgements without collecting a password',async()=>{
 const h=harness();await flush();h.nodes['signup-email'].value='client@example.invalid';h.nodes['signup-adult'].checked=true;h.nodes['signup-privacy'].checked=true;
 h.nodes['signup-form'].listeners.submit({preventDefault(){},target:h.nodes['signup-form']});await flush();
 const request=h.calls.find(x=>x[0]==='request')[1];assert.deepEqual(Object.keys(request).sort(),['adult','email','privacyVersion']);assert.equal(h.nodes['verification-panel'].hidden,false);assert.ok(!html.includes('id="signup-password"'));
});
test('email link is cleared, explicitly verified, then password and private profile are completed',async()=>{
 const h=harness({link:true});await flush();assert.equal(h.calls[0][0],'clear-fragment');assert.ok(!h.calls.some(x=>x[0]==='verify'));
 await h.nodes['verify-registration-button'].listeners.click();await flush();assert.equal(h.nodes['password-setup-panel'].hidden,false);
 h.nodes['setup-password'].value='Fixture-password-123';h.nodes['setup-confirm'].value='Fixture-password-123';h.nodes['password-setup-form'].listeners.submit({preventDefault(){},target:h.nodes['password-setup-form']});await flush();assert.equal(h.nodes['profile-panel'].hidden,false);assert.equal(h.nodes['setup-password'].value,'');
 h.nodes['client-name'].value='Client fixture';h.nodes['profile-adult'].checked=true;h.nodes['profile-privacy'].checked=true;h.nodes['profile-form'].listeners.submit({preventDefault(){},target:h.nodes['profile-form']});await flush();assert.equal(h.nodes['client-home'].hidden,false);assert.equal(h.calls.find(x=>x[0]==='profile')[1],'isiyalo_complete_client_registration');
});
test('staff identities cannot enter the client password/profile panels',async()=>{
 const h=harness({link:true,staff:true});await h.nodes['verify-registration-button'].listeners.click();await flush();assert.equal(h.nodes['login-panel'].hidden,false);assert.ok(h.calls.some(x=>x[0]==='signout'));assert.ok(!h.calls.some(x=>x[0]==='password'||x[0]==='profile'));
});
test('a registration response after navigation cannot reopen private setup panels',async()=>{
 let release;const pending=new Promise(resolve=>{release=resolve;});const h=harness({fetcher:()=>pending});await flush();h.nodes['signup-email'].value='client@example.invalid';h.nodes['signup-adult'].checked=true;h.nodes['signup-privacy'].checked=true;h.nodes['signup-form'].listeners.submit({preventDefault(){},target:h.nodes['signup-form']});await flush();await h.nodes['show-login'].listeners.click();release({ok:true});await flush();assert.equal(h.nodes['login-panel'].hidden,false);assert.equal(h.nodes['verification-panel'].hidden,true);
});
