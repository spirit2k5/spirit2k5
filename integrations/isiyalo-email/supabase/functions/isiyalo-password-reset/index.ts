import {createClient} from 'npm:@supabase/supabase-js@2.120.0';
import {readBoundedText} from '../_shared/email.mjs';
import {RESET_MESSAGE,resetInput,sendPasswordReset} from './reset.mjs';

const ORIGINS=new Set(['https://spirit2k5.co.za','https://isiyalowellness.co.za','https://www.isiyalowellness.co.za']);
const reply=(status:number,body:Record<string,unknown>,origin:string|null)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff',...(origin&&ORIGINS.has(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})}});
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin');
 if(!origin||!ORIGINS.has(origin))return reply(403,{ok:false,message:'Open password reset from the Isiyalo website.'},null);
 if(req.method==='OPTIONS')return reply(200,{ok:true},origin);
 if(req.method!=='POST')return reply(405,{ok:false,message:'Use the password-reset form.'},origin);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return reply(400,{ok:false,message:'Enter your email address.'},origin);
 let address;try{address=resetInput(JSON.parse(await readBoundedText(req,512)));}catch{return reply(400,{ok:false,message:'Enter a valid email address.'},origin);}
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),resendKey=Deno.env.get('RESEND_API_KEY');
 if(url&&key&&resendKey){
  // The public response does not wait for account lookup or provider delivery,
  // preventing provider timing from revealing whether an account exists.
  EdgeRuntime.waitUntil(sendPasswordReset({admin:createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}),apiKey:resendKey,address}).catch(()=>{}));
 }
 return reply(200,{ok:true,message:RESET_MESSAGE},origin);
});
