import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateInvitation,activationUrl} from '../supabase/functions/isiyalo-team-admin/validation.mjs';
const input={email:' New@Example.com ',displayName:'New Practitioner',profession:'Counsellor',role:'practitioner'};
test('normalizes only permitted invitation fields',()=>{assert.equal(validateInvitation(input).email,'new@example.com');assert.throws(()=>validateInvitation({...input,user_metadata:{role:'admin'}}));assert.throws(()=>validateInvitation({...input,role:'owner'}));assert.throws(()=>validateInvitation({...input,email:'wrong'}));assert.throws(()=>validateInvitation({...input,profession:''}));});
test('activation token stays in fragment, with fixed destination and safe encoding',()=>{const url=new URL(activationUrl('token+hash/&?'));assert.equal(url.origin,'https://spirit2k5.co.za');assert.equal(url.pathname,'/previews/isiyalo/staff.html');assert.equal(url.search,'');const fragment=new URLSearchParams(url.hash.slice(1));assert.equal(fragment.get('token_hash'),'token+hash/&?');assert.equal(fragment.get('type'),'invite');assert.throws(()=>activationUrl(''));});
