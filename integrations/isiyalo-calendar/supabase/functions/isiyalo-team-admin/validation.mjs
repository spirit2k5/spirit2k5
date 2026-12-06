export class InputError extends Error {}
export function validateInvitation(value) {
  if (!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(k=>!['email','displayName','profession','role'].includes(k))) throw new InputError('Check the invitation fields.');
  const out={};
  for(const [key,max] of Object.entries({email:254,displayName:120,profession:160,role:20})) {
    if(typeof value[key]!=='string'||value[key].length>max||/[\u0000-\u001f]/.test(value[key]))throw new InputError('Check the invitation fields.');
    out[key]=value[key].trim();
  }
  out.email=out.email.toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)||out.displayName.length<2||!['admin','practitioner'].includes(out.role)||(out.role==='practitioner'&&out.profession.length<2))throw new InputError('Enter a valid email, name, profession and role.');
  return out;
}
export function activationUrl(hashedToken) {
  if(typeof hashedToken!=='string'||!hashedToken||hashedToken.length>512)throw new Error('Missing activation token');
  const url=new URL('https://spirit2k5.co.za/previews/isiyalo/staff.html');
  url.hash=new URLSearchParams({token_hash:hashedToken,type:'invite'}).toString();return url.href;
}
