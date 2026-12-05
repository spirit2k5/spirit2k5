import {readFileSync,writeFileSync} from 'node:fs';
const policy=readFileSync(new URL('./appointment-policy.txt',import.meta.url),'utf8').replace(/\r\n/g,'\n').trim();
writeFileSync(new URL('./supabase/functions/submit-isiyalo-intake/policy.mjs',import.meta.url),'// Owner-supplied policy. Update its version when this text changes.\nexport const APPOINTMENT_POLICY = '+JSON.stringify(policy)+';\n');
