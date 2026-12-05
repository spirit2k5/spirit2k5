import { validatePayload, ValidationError, POLICY_VERSION } from './validation.mjs';
import { APPOINTMENT_POLICY } from './policy.mjs';

const MAX_BYTES = 24576;
const encoder = new TextEncoder();
const response = (status:number, body:Record<string,unknown>, origin:string|null) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Vary':'Origin', ...(origin ? { 'Access-Control-Allow-Origin':origin, 'Access-Control-Allow-Methods':'POST, OPTIONS', 'Access-Control-Allow-Headers':'content-type, apikey, authorization', 'Access-Control-Max-Age':'600' } : {}) }});
const error = (status:number, code:string, message:string, origin:string|null) => response(status,{ok:false,code,message},origin);
async function limitedBody(req:Request) {
  const declared = req.headers.get('content-length');
  if (declared && Number(declared) > MAX_BYTES) throw new ValidationError('too_large','Please shorten your answers.');
  if (!req.body) throw new ValidationError('invalid_input','Please check the form.');
  const reader = req.body.getReader(); let size=0; const chunks:Uint8Array[]=[];
  try { while (true) { const {done,value}=await reader.read(); if(done)break; size+=value.byteLength; if(size>MAX_BYTES) { await reader.cancel(); throw new ValidationError('too_large','Please shorten your answers.'); } chunks.push(value); } }
  finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset=0; for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); } catch { throw new ValidationError('invalid_input','Please check the form and try again.'); }
}

Deno.serve(async (req:Request) => {
  const allowed = (Deno.env.get('ISIYALO_ALLOWED_ORIGINS') ?? '').split(',').map(v=>v.trim()).filter(Boolean);
  const rawOrigin = req.headers.get('origin');
  const origin = rawOrigin && allowed.includes(rawOrigin) ? rawOrigin : null;
  if (!origin) return error(403,'origin_not_allowed','This form is unavailable from this address.',null);
  if(req.method==='OPTIONS') return response(200,{ok:true},origin);
  if(req.method!=='POST') return error(405,'method_not_allowed','Use the website form to submit a request.',origin);
  if (Deno.env.get('ISIYALO_INTAKE_ENABLED') !== 'true') return error(503,'intake_unavailable','Online submissions are not active yet. Please contact the centre.',origin);
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return error(415,'invalid_content_type','Please use the website form.',origin);
  const url=Deno.env.get('SUPABASE_URL'), secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url || !secret || POLICY_VERSION!=='2026-12-04-v1' || !APPOINTMENT_POLICY) return error(503,'intake_unavailable','Online submissions are temporarily unavailable.',origin);
  try {
    const payload=validatePayload(await limitedBody(req));
    const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(payload)));
    const hash=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
    const headers={apikey:secret,Authorization:`Bearer ${secret}`,'Content-Type':'application/json'};
    const endpoint=`${url}/rest/v1/isiyalo_intakes`;
    // Read only this cryptographically random submission ID. Never return intake data.
    const existing=await fetch(`${endpoint}?id=eq.${payload.submissionId}&select=reference,payload_hash`,{headers,signal:AbortSignal.timeout(10000)});
    if(!existing.ok) return error(503,'intake_unavailable','Your request was not confirmed. Please try again later.',origin);
    const records=await existing.json();
    if(records.length){
      if(records[0].payload_hash!==hash) return error(409,'submission_changed','Please start a new request after changing a submitted form.',origin);
      return response(200,{ok:true,reference:records[0].reference,duplicate:true},origin);
    }
    const reference=`ISI-${crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase()}`;
    const {consentText,consentVersion,policyVersion,signatureName,signatureDate,submissionId,...requestData}=payload;
    const record={id:submissionId,reference,provider:payload.provider,service:payload.service,full_name:payload.fullName,preferred_contact:payload.preferredContact,request_data:requestData,consent_version:consentVersion,consent_text:consentText,policy_version:policyVersion,policy_text:APPOINTMENT_POLICY,signature_name:signatureName,signature_date:signatureDate,payload_hash:hash};
    const inserted=await fetch(endpoint,{method:'POST',headers:{...headers,Prefer:'return=minimal'},body:JSON.stringify(record),signal:AbortSignal.timeout(10000)});
    if(inserted.status===409){
      const retry=await fetch(`${endpoint}?id=eq.${submissionId}&select=reference,payload_hash`,{headers,signal:AbortSignal.timeout(10000)});
      if(retry.ok){const rows=await retry.json();if(rows[0]?.payload_hash===hash)return response(200,{ok:true,reference:rows[0].reference,duplicate:true},origin);}
      return error(409,'submission_conflict','Please retry your original request without changing the form.',origin);
    }
    if(!inserted.ok) return error(503,'request_not_confirmed','Your request was not confirmed. Please try again later.',origin);
    return response(201,{ok:true,reference,duplicate:false},origin);
  } catch(err) {
    if(err instanceof ValidationError) return error(err.code==='too_large'?413:400,err.code,err.message,origin);
    // Deliberately do not log payloads, contact details, health data, or DB errors.
    return error(503,'request_not_confirmed','Your request was not confirmed. Please try again later.',origin);
  }
});
