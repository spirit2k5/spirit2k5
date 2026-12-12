import {createClient} from 'npm:@supabase/supabase-js@2.120.0';
import {validateInvitation,activationUrl,InputError} from './validation.mjs';
import {sendInvitationEmail} from './invite-email.mjs';

const ALLOWED_ORIGIN='https://spirit2k5.co.za';
const reply=(status:number,body:Record<string,unknown>,origin:string|null)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff',...(origin===ALLOWED_ORIGIN?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})}});
const reject=(status:number,code:string,message:string,origin:string|null)=>reply(status,{ok:false,code,message},origin);

Deno.serve(async(req:Request)=>{
  const origin=req.headers.get('origin');
  if(origin!==ALLOWED_ORIGIN)return reject(403,'origin_not_allowed','This admin action is unavailable here.',null);
  if(req.method==='OPTIONS')return reply(200,{ok:true},origin);
  if(req.method!=='POST')return reject(405,'method_not_allowed','Use the staff administration form.',origin);
  if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length')??0)>4096)return reject(400,'invalid_input','Check the invitation fields.',origin);
  const bearer=req.headers.get('authorization')??'';
  if(!/^Bearer [^\s]+$/i.test(bearer))return reject(401,'sign_in_required','Please sign in again.',origin);
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!key)return reject(503,'unavailable','Invitations are unavailable.',origin);
  const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const scoped=createClient(url,key,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
  let reservationId:string|null=null,createdUserId:string|null=null;
  let generationStarted=false;
  const startedAt=Date.now();
  async function release(cleanupAuth:boolean) {
    if(cleanupAuth&&generationStarted&&!createdUserId)return false;
    if(cleanupAuth&&createdUserId){
      const {data:member}=await admin.from('isiyalo_team_members').select('user_id').eq('user_id',createdUserId).maybeSingle();
      if(member)return false;
      const {data:current,error}=await admin.auth.admin.getUserById(createdUserId);
      const u=current?.user;
      if(error||!u||u.email_confirmed_at||u.last_sign_in_at||Date.parse(u.created_at)<startedAt-2000)return false;
      const deleted=await admin.auth.admin.deleteUser(createdUserId);
      if(deleted.error)return false;
    }
    if(reservationId)await admin.from('isiyalo_team_invitations').delete().eq('id',reservationId).is('completed_at',null);
    return true;
  }
  try{
    // Remote Auth verification, followed by authoritative active/verified-session RLS.
    const {data:auth,error:authError}=await admin.auth.getUser(bearer.replace(/^Bearer /i,''));
    if(authError||!auth.user?.email_confirmed_at||auth.user.is_anonymous)return reject(401,'sign_in_required','Please sign in again.',origin);
    const {data:membership,error:memberError}=await scoped.from('isiyalo_team_members').select('role,active').eq('user_id',auth.user.id).maybeSingle();
    if(memberError||membership?.role!=='admin'||!membership.active)return reject(403,'admin_required','An active administrator account is required.',origin);
    const text=await req.text();
    if(new TextEncoder().encode(text).byteLength>4096)return reject(400,'invalid_input','Check the invitation fields.',origin);
    let input;try{input=validateInvitation(JSON.parse(text));}catch{return reject(400,'invalid_input','Check the invitation fields.',origin);}
    const id=crypto.randomUUID();
    const reserved=await admin.from('isiyalo_team_invitations').insert({id,email:input.email});
    if(reserved.error)return reject(reserved.error.code==='23505'?409:503,'invitation_conflict','This email is already invited, or another invitation is being processed.',origin);
    reservationId=id;
    // Do not reassign any existing Auth account, including an inactive/pending member.
    for(let page=1;;page++){
      if(page>100)throw new Error('Auth lookup limit');
      const listed=await admin.auth.admin.listUsers({page,perPage:200});
      if(listed.error)throw new Error('Auth lookup failed');
      if(listed.data.users.some(u=>u.email?.toLowerCase()===input.email)){await release(false);return reject(409,'account_exists','This email already has an account. Ask the owner to review its membership; it will not be reassigned.',origin);}
      if(listed.data.users.length<200)break;
    }
    generationStarted=true;
    const generated=await admin.auth.admin.generateLink({type:'invite',email:input.email});
    if(generated.error||!generated.data.user?.id)throw new Error('Invite generation failed');
    const newUser=generated.data.user;
    if(newUser.email_confirmed_at||newUser.last_sign_in_at||Date.parse(newUser.created_at)<startedAt-2000)throw new Error('Existing account refused');
    createdUserId=newUser.id;
    if(!generated.data.properties?.hashed_token)throw new Error('Invite token missing');
    const link=activationUrl(generated.data.properties.hashed_token);
    const finalized=await admin.rpc('isiyalo_complete_team_invitation',{invitation_id:id,new_user_id:newUser.id,member_role:input.role,member_display_name:input.displayName,member_profession:input.profession});
    if(finalized.error)throw new Error('Membership creation failed');
    reservationId=null;createdUserId=null;
    // Membership is committed. Email failure must retain the account and private
    // fallback link; repeating account creation would produce a conflicting user.
    let emailStatus='unavailable';
    try{emailStatus=await sendInvitationEmail({admin,apiKey:Deno.env.get('RESEND_API_KEY'),invitationId:id,destination:link});}catch{/* Keep the successful invitation available for manual handoff. */}
    return reply(201,{ok:true,userId:newUser.id,practitionerId:finalized.data,activationUrl:link,emailStatus},origin);
  }catch(err){
    try{await release(true);}catch{/* Retain reservation for trusted owner review. */}
    // No tokens, email addresses, profiles or upstream errors are logged/returned.
    return reject(err instanceof InputError?400:503,'invitation_not_confirmed','The invitation was not confirmed. Ask the owner to check the account before trying again.',origin);
  }
});
