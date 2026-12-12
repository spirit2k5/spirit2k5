(() => {
 'use strict';
 const $=id=>document.getElementById(id),config=window.ISIYALO_CALENDAR;
 let sdk=null,busy=false,recoveryToken=null,verified=false;
 const feedback=(text,error=false)=>{$('reset-status').textContent=text;$('reset-status').classList.toggle('error',error);};
 const panel=id=>{for(const key of ['reset-request','reset-verify','reset-password-panel'])$(key).hidden=key!==id;};
 function client(){if(!sdk){if(!config?.enabled||!window.supabase)throw Error('The account connection is unavailable. Please contact the centre.');sdk=window.supabase.createClient(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});}return sdk;}
 async function run(action){if(busy)return;busy=true;const controls=[...document.querySelectorAll('button,input')];controls.forEach(n=>n.disabled=true);try{await action();}catch(error){feedback(error.message||'Unable to continue. Request a new link or contact the centre.',true);}finally{controls.forEach(n=>n.disabled=false);busy=false;}}
 // Remove credential-bearing fragments before any asynchronous work or SDK setup.
 let fragment=location.hash;if(fragment){history.replaceState(null,'',location.pathname);try{const params=new URLSearchParams(fragment.slice(1));if([...params].length!==2||params.get('type')!=='recovery'||!/^[A-Za-z0-9_-]{16,512}$/.test(params.get('token_hash')||''))throw Error();recoveryToken=params.get('token_hash');panel('reset-verify');feedback('Your private reset link is ready to verify.');}catch{feedback('This reset link is invalid. Request a new reset email.',true);}}fragment='';
 $('reset-start-again').addEventListener('click',()=>{if(busy)return;recoveryToken=null;verified=false;panel('reset-request');feedback('');$('reset-email').focus();});
 $('reset-request-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{
  if(!config?.enabled)throw Error('The account connection is unavailable. Please contact the centre.');
  const response=await fetch(config.url+'/functions/v1/isiyalo-password-reset',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey},body:JSON.stringify({email:$('reset-email').value.trim()}),credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error('Unable to request a reset email. Check the address or contact the centre.');
  event.target.reset();feedback('If an eligible account uses that email address, a password-reset email will arrive shortly. Check your inbox and spam folder. For help, contact the centre.');
 });});
 $('reset-verify-button').addEventListener('click',()=>run(async()=>{
  if(!recoveryToken)throw Error('Request a new reset email.');
  const token=recoveryToken;recoveryToken=null;
  const result=await client().auth.verifyOtp({token_hash:token,type:'recovery'});
  if(result.error||!result.data?.session){panel('reset-request');throw Error('This reset link has expired or was already used. Request a new reset email.');}
  verified=true;panel('reset-password-panel');feedback('Link verified. Choose a private password.');$('reset-new-password').focus();
 }));
 $('reset-password-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{
  if(!verified)throw Error('Verify a new reset link before choosing a password.');
  const password=$('reset-new-password').value;
  if(password.length<12||password!==$('reset-confirm-password').value)throw Error('Enter matching passwords with at least 12 characters.');
  const result=await client().auth.updateUser({password});
  $('reset-new-password').value='';$('reset-confirm-password').value='';
  if(result.error)throw Error('Unable to save that password. Choose a different password or request a new link.');
  verified=false;const signedOut=await client().auth.signOut({scope:'global'});
  panel('reset-request');
  feedback(signedOut.error?'Your password was saved. Sign out of any other open Isiyalo sessions, then sign in with your new password.':'Your password was saved and your account sessions were signed out. Sign in with your new password.');
 });});
})();
