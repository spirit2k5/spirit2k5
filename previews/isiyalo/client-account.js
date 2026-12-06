(() => {
'use strict';
// Enable only after client privacy approval, verified-email signup/redirect configuration,
// abuse controls and end-to-end authentication tests. No preview credentials are submitted.
const CLIENT_ACCOUNTS_ENABLED=false;
const $=id=>document.getElementById(id);
const panelIds=['signup-panel','login-panel','profile-panel','client-home'];
let client=null,busy=false,user=null;
const message=(text,error=false)=>{$('client-status').textContent=text;$('client-status').classList.toggle('error',error);};
function show(id){for(const panel of panelIds)$(panel).hidden=panel!==id;$('show-signup').setAttribute('aria-selected',String(id==='signup-panel'));$('show-login').setAttribute('aria-selected',String(id==='login-panel'));document.querySelector('.client-tabs').hidden=['profile-panel','client-home'].includes(id);$('client-logout').hidden=!user;}
function sdk(){if(!CLIENT_ACCOUNTS_ENABLED)throw Error('Registration is not open yet.');if(!client){const config=window.ISIYALO_CALENDAR;if(!config?.enabled||!window.supabase)throw Error('The account connection is unavailable.');client=window.supabase.createClient(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:true}});}return client;}
async function run(fn){if(busy||!CLIENT_ACCOUNTS_ENABLED)return;busy=true;const controls=[...document.querySelectorAll('button,input')].map(b=>[b,b.disabled]);controls.forEach(([b])=>b.disabled=true);try{await fn();}catch(e){message(e.message||'Please try again.',true);}finally{controls.forEach(([b,d])=>b.disabled=d);busy=false;}}
async function loadProfile(){
const auth=sdk(),{data,error}=await auth.auth.getUser();
if(error||!data.user?.email_confirmed_at||data.user.is_anonymous){await auth.auth.signOut({scope:'local'});user=null;show('login-panel');throw Error('Verify your email before signing in.');}
const staff=await auth.from('isiyalo_team_members').select('role').eq('user_id',data.user.id).maybeSingle();
if(staff.error||staff.data){await auth.auth.signOut({scope:'local'});user=null;show('login-panel');throw Error('Use the staff login, or contact the centre if you need help.');}
const result=await auth.from('isiyalo_client_profiles').select('full_name').eq('user_id',data.user.id).maybeSingle();
if(result.error)throw Error('Unable to access your account. Contact the centre.');
user=data.user;
if(result.data){$('client-welcome').textContent='Welcome, '+result.data.full_name;show('client-home');}else show('profile-panel');
}
$('show-signup').addEventListener('click',()=>{message('');show('signup-panel');});
$('show-login').addEventListener('click',()=>{message('');show('login-panel');});
$('signup-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
if(!$('signup-adult').checked||!$('signup-privacy').checked)throw Error('Please confirm the registration and privacy statements.');
const password=$('signup-password').value;if(password.length<12||password!==$('signup-confirm').value)throw Error('Enter matching passwords of at least 12 characters.');
const result=await sdk().auth.signUp({email:$('signup-email').value.trim(),password,options:{emailRedirectTo:location.origin+location.pathname}});
$('signup-password').value='';$('signup-confirm').value='';
if(result.error)throw Error('Unable to register. Try again or contact the centre.');
if(result.data.session){await sdk().auth.signOut({scope:'local'});throw Error('Email verification must be configured before registration can continue.');}
e.target.reset();show('login-panel');message('If registration is available for this address, check your email for a verification link.');});});
$('client-login').addEventListener('submit',e=>{e.preventDefault();run(async()=>{const result=await sdk().auth.signInWithPassword({email:$('client-email').value.trim(),password:$('client-password').value});$('client-password').value='';if(result.error)throw Error('Unable to sign in. Check your details and email verification.');await loadProfile();message('');});});
$('profile-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{if(!user||!$('profile-adult').checked||!$('profile-privacy').checked)throw Error('Please confirm the registration and privacy statements.');const full_name=$('client-name').value.trim();if(full_name.length<2)throw Error('Enter your full name.');const result=await sdk().from('isiyalo_client_profiles').insert({user_id:user.id,full_name});if(result.error)throw Error('Unable to save your profile. Contact the centre.');e.target.reset();await loadProfile();message('Your profile is ready.');});});
$('client-logout').addEventListener('click',()=>run(async()=>{await sdk().auth.signOut({scope:'local'});user=null;$('client-welcome').textContent='Your account';document.querySelectorAll('form').forEach(f=>f.reset());show('login-panel');message('Signed out.');}));
if(CLIENT_ACCOUNTS_ENABLED){$('client-preview').hidden=true;document.querySelectorAll('[data-account-fields]').forEach(f=>f.disabled=false);run(async()=>{const {data}=await sdk().auth.getSession();if(data.session)await loadProfile();});}
})();