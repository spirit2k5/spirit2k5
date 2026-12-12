(() => {
'use strict';
const CLIENT_ACCOUNTS_ENABLED=true;
const PRIVACY_VERSION='client-privacy-v2-2026-12-12';
const $=id=>document.getElementById(id);
const panelIds=['signup-panel','login-panel','verification-panel','password-setup-panel','profile-panel','client-home'];
let client=null,user=null,operation=null,expectedAuth=null,epoch=0,linkToken=null,passwordSetup=false,signedOutPanel='login-panel';
let invalidLink=false;

// Remove a link credential before SDK setup or asynchronous work. Only the
// explicit verification button may consume the token, retained in memory.
if(location.hash){
  let fragment=location.hash;
  history.replaceState(null,'',location.pathname+location.search);
  try{
    const params=new URLSearchParams(fragment.slice(1));
    if([...params].length!==2||params.get('type')!=='email'||!/^[A-Za-z0-9_-]{16,512}$/.test(params.get('token_hash')||''))throw Error();
    linkToken=params.get('token_hash');
  }catch{invalidLink=true;}
  fragment='';
}

const message=(text,error=false)=>{$('client-status').textContent=text;$('client-status').classList.toggle('error',error);};
const current=op=>operation===op&&op.epoch===epoch;
function show(id){
  for(const panel of panelIds)$(panel).hidden=panel!==id;
  $('show-signup').setAttribute('aria-selected',String(id==='signup-panel'||id==='verification-panel'));
  $('show-login').setAttribute('aria-selected',String(id==='login-panel'));
  document.querySelector('.client-tabs').hidden=['password-setup-panel','profile-panel','client-home'].includes(id);
  $('client-logout').hidden=!user;
  $('verify-registration-button').hidden=!linkToken;
}
function controls(disabled){
  // Navigation and sign-out can cancel a pending request.
  document.querySelectorAll('form button,form input,#verify-registration-button').forEach(node=>{if(!node.closest?.('#client-booking-form'))node.disabled=disabled;});
}
function clearPasswords(){for(const id of ['client-password','setup-password','setup-confirm'])$(id).value='';}
function clearLocal(){
  window.IsiyaloClientBooking?.reset();
  epoch++;operation=null;expectedAuth=null;user=null;passwordSetup=false;linkToken=null;
  document.querySelectorAll('form').forEach(form=>form.reset());
  clearPasswords();$('client-welcome').textContent='Your account';controls(false);
}
async function run(action){
  if(operation||!CLIENT_ACCOUNTS_ENABLED)return;
  const op={epoch};operation=op;controls(true);
  try{await action(op);}
  catch(error){if(current(op)){clearPasswords();message(error.message||'Unable to continue. Please try again or contact the centre.',true);}}
  finally{if(current(op)){operation=null;controls(false);}}
}
async function authChange(op,action,signOut=false){
  const expected={op,signOut};expectedAuth=expected;
  try{return await action();}finally{if(expectedAuth===expected)expectedAuth=null;}
}
function sdk(){
  if(!CLIENT_ACCOUNTS_ENABLED)throw Error('Registration is not open yet.');
  if(!client){
    const config=window.ISIYALO_CALENDAR;
    if(!config?.enabled||!window.supabase)throw Error('The account connection is unavailable. Please contact the centre.');
    client=window.supabase.createClient(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});
    client.auth.onAuthStateChange((event,session)=>{
      if(event==='INITIAL_SESSION')return;
      if(expectedAuth&&current(expectedAuth.op)&&(event!=='SIGNED_OUT'||expectedAuth.signOut))return;
      const previousId=user?.id,keepPasswordSetup=passwordSetup;
      clearLocal();show(signedOutPanel);
      if(event==='SIGNED_OUT')return;
      // Events are hints: recheck the authoritative user and staff RLS before
      // restoring an existing account. Never admit a new event identity.
      if(previousId&&session?.user?.id===previousId){
        message('Checking your account…');
        Promise.resolve().then(()=>run(async op=>{if(await loadProfile(op,keepPasswordSetup,previousId))message('');}));
      }else{
        message('Please sign in again to continue.',true);
        Promise.resolve().then(()=>run(op=>authChange(op,()=>client.auth.signOut({scope:'local'}),true)));
      }
    });
  }
  return client;
}
async function signOutTo(panel,text,error=false){
  signedOutPanel=panel;clearLocal();show(panel);message(text,error);
  if(client)await run(async op=>{
    const result=await authChange(op,()=>client.auth.signOut({scope:'local'}),true);
    if(current(op)&&result.error)message('Unable to finish signing out. Close this page and sign in again.',true);
  });
}
async function rejectSession(op,text){
  if(current(op))await signOutTo('login-panel',text,true);
  return null;
}
async function verifiedClient(op,requiredId=null){
  const auth=sdk(),result=await auth.auth.getUser();
  if(!current(op))return null;
  const candidate=result.data?.user;
  if(result.error||!candidate?.email_confirmed_at||candidate.is_anonymous||(requiredId&&candidate.id!==requiredId))return rejectSession(op,'Verify your email before signing in.');
  const staff=await auth.from('isiyalo_team_members').select('role').eq('user_id',candidate.id).maybeSingle();
  if(!current(op))return null;
  if(staff.error||staff.data)return rejectSession(op,'Use the staff sign-in, or contact the centre if you need help.');
  return candidate;
}
async function loadProfile(op,choosePassword=false,requiredId=null){
  const candidate=await verifiedClient(op,requiredId);
  if(!candidate||!current(op))return false;
  if(choosePassword){user=candidate;passwordSetup=true;show('password-setup-panel');return true;}
  const result=await sdk().from('isiyalo_client_profiles').select('full_name').eq('user_id',candidate.id).maybeSingle();
  if(!current(op))return false;
  if(result.error)throw Error('Unable to access your account. Contact the centre.');
  user=candidate;passwordSetup=false;
  if(result.data){$('client-welcome').textContent='Welcome, '+result.data.full_name;show('client-home');window.IsiyaloClientBooking?.connect({client:sdk(),userId:candidate.id});}
  else show('profile-panel');
  return true;
}
async function requestEmail(op,prefix,form){
  if(!$(prefix+'-adult').checked||!$(prefix+'-privacy').checked)throw Error('Please confirm the registration and privacy statements.');
  const config=window.ISIYALO_CALENDAR,email=$(prefix+'-email').value.trim();
  if(!config?.enabled)throw Error('The account connection is unavailable. Please contact the centre.');
  const response=await fetch(config.url+'/functions/v1/isiyalo-client-registration',{
    method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey},
    body:JSON.stringify({email,adult:true,privacyVersion:PRIVACY_VERSION}),credentials:'omit',referrerPolicy:'no-referrer'
  });
  if(!current(op))return;
  if(!response.ok)throw Error('Unable to request a verification email. Please try again or contact the centre.');
  form.reset();linkToken=null;$('resend-email').value=email;show('verification-panel');
  message('If registration is available for this address, a verification email will arrive shortly. Check your inbox and spam folder. Existing account holders can sign in or reset their password.');
}

$('show-signup').addEventListener('click',()=>signOutTo('signup-panel',''));
$('show-login').addEventListener('click',()=>signOutTo('login-panel',''));
$('signup-form').addEventListener('submit',event=>{event.preventDefault();run(op=>requestEmail(op,'signup',event.target));});
$('resend-registration-form').addEventListener('submit',event=>{event.preventDefault();run(op=>requestEmail(op,'resend',event.target));});
$('verify-registration-button').addEventListener('click',()=>run(async op=>{
  if(!linkToken)throw Error('Request a new verification email.');
  const token=linkToken;linkToken=null;$('verify-registration-button').hidden=true;
  const result=await authChange(op,()=>sdk().auth.verifyOtp({token_hash:token,type:'email'}));
  if(!current(op))return;
  if(result.error||!result.data?.session){show('verification-panel');throw Error('This verification link has expired or was already used. Request a new verification email below.');}
  const verifiedId=result.data.user?.id||result.data.session.user?.id;
  if(!verifiedId){await rejectSession(op,'Unable to verify this account. Request a new verification email.');return;}
  if(await loadProfile(op,true,verifiedId)){message('Email verified. Choose your own private password.');$('setup-password').focus();}
}));
$('password-setup-form').addEventListener('submit',event=>{event.preventDefault();run(async op=>{
  if(!user||!passwordSetup)throw Error('Verify a new email link before choosing a password.');
  const password=$('setup-password').value,confirmation=$('setup-confirm').value;
  clearPasswords();
  if(password.length<12||password!==confirmation)throw Error('Enter matching passwords with at least 12 characters.');
  const candidate=await verifiedClient(op,user.id);
  if(!candidate||!current(op))return;
  const result=await authChange(op,()=>sdk().auth.updateUser({password}));
  if(!current(op))return;
  if(result.error)throw Error('Unable to save that password. Choose a different password or request a new verification link.');
  passwordSetup=false;
  if(await loadProfile(op,false,candidate.id))message('Your password is saved. Complete your profile to finish registration.');
});});
$('client-login').addEventListener('submit',event=>{event.preventDefault();run(async op=>{
  const email=$('client-email').value.trim(),password=$('client-password').value;
  clearPasswords();
  const result=await authChange(op,()=>sdk().auth.signInWithPassword({email,password}));
  if(!current(op))return;
  if(result.error)throw Error('Unable to sign in. Check your details and email verification.');
  const signedInId=result.data?.user?.id||result.data?.session?.user?.id;
  if(!signedInId){await rejectSession(op,'Unable to sign in. Please try again.');return;}
  if(await loadProfile(op,false,signedInId))message('');
});});
$('profile-form').addEventListener('submit',event=>{event.preventDefault();run(async op=>{
  if(!user||passwordSetup||!$('profile-adult').checked||!$('profile-privacy').checked)throw Error('Please confirm the registration and privacy statements.');
  const fullName=$('client-name').value.trim();
  if(fullName.length<2||fullName.length>120||/[\u0000-\u001f\u007f]/.test(fullName))throw Error('Enter your full name.');
  const candidate=await verifiedClient(op,user.id);
  if(!candidate||!current(op))return;
  const result=await sdk().rpc('isiyalo_complete_client_registration',{p_full_name:fullName,p_adult:true,p_privacy_version:PRIVACY_VERSION});
  if(!current(op))return;
  if(result.error)throw Error('Unable to save your profile. Contact the centre.');
  event.target.reset();
  if(await loadProfile(op,false,candidate.id))message('Your profile is ready. Registration does not confirm an appointment.');
});});
$('client-logout').addEventListener('click',()=>signOutTo('login-panel','Signed out.'));

if(CLIENT_ACCOUNTS_ENABLED){
  document.querySelectorAll('[data-account-fields]').forEach(fieldset=>fieldset.disabled=false);
  if(linkToken){show('verification-panel');message('Your private email link is ready. Select Verify email to continue.');}
  else{
    if(invalidLink)message('This verification link is invalid. Request a new verification email.',true);
    run(async op=>{
      const result=await sdk().auth.getSession();
      if(!current(op))return;
      if(result.error)throw Error('Unable to check your account. Please sign in again.');
      if(result.data?.session)await loadProfile(op);
    });
  }
}
})();
