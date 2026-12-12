-- Synthetic accounts only. No network calls. Every change is rolled back.
begin;
do $$begin
 if has_function_privilege('anon','public.isiyalo_client_registration_begin(text)','execute') or has_function_privilege('authenticated','public.isiyalo_client_registration_bind(uuid,uuid,uuid,timestamptz)','execute') then raise exception 'FAIL registration server RPC grants';end if;
 if has_table_privilege('authenticated','isiyalo_private.client_registration_intents','select') or has_table_privilege('anon','isiyalo_private.client_registration_rate','select') or has_column_privilege('authenticated','public.isiyalo_client_profiles','full_name','insert') then raise exception 'FAIL private registration grants';end if;
 if has_function_privilege('anon','public.isiyalo_complete_client_registration(text,boolean,text)','execute') then raise exception 'FAIL anonymous profile completion';end if;
end $$;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous,invited_at) values
 ('b1000000-0000-4000-8000-000000000001','staff@registration-test.invalid',now(),now(),now(),false,null),
 ('b1000000-0000-4000-8000-000000000002','invited@registration-test.invalid',null,now(),now(),false,now()),
 ('b1000000-0000-4000-8000-000000000003','other@registration-test.invalid',null,now(),now(),false,null),
 ('b1000000-0000-4000-8000-000000000005','outsider@registration-test.invalid',now(),now(),now(),false,null);
insert into public.isiyalo_team_members(user_id,role) values('b1000000-0000-4000-8000-000000000001','admin');
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001',now(),now()),
 ('b2000000-0000-4000-8000-000000000005','b1000000-0000-4000-8000-000000000005',now(),now());
do $$declare intent jsonb;second_attempt jsonb;profile jsonb;created timestamptz;recovery jsonb;begin
 if public.isiyalo_client_registration_begin('staff@registration-test.invalid') is not null or public.isiyalo_client_registration_begin('invited@registration-test.invalid') is not null or public.isiyalo_client_registration_begin('other@registration-test.invalid') is not null then raise exception 'FAIL existing account reassignment';end if;
 intent:=public.isiyalo_client_registration_begin('new@registration-test.invalid');if intent is null then raise exception 'FAIL new intent';end if;
 if public.isiyalo_client_registration_begin('new@registration-test.invalid') is not null then raise exception 'FAIL duplicate reservation/rate';end if;
 insert into auth.users(id,email,created_at,updated_at,is_anonymous,raw_user_meta_data) values('b1000000-0000-4000-8000-000000000004','new@registration-test.invalid',clock_timestamp(),clock_timestamp(),false,jsonb_build_object('isiyalo_registration_intent',intent->>'intent_id')) returning created_at into created;
 if public.isiyalo_client_registration_bind((intent->>'intent_id')::uuid,gen_random_uuid(),'b1000000-0000-4000-8000-000000000004',created) then raise exception 'FAIL wrong attempt binding';end if;
 if not public.isiyalo_client_registration_bind((intent->>'intent_id')::uuid,(intent->>'attempt_id')::uuid,'b1000000-0000-4000-8000-000000000004',created) then raise exception 'FAIL valid registration binding';end if;
 update public.isiyalo_email_history set status='delivered' where id=(intent->>'id')::uuid;
 update isiyalo_private.client_registration_rate set created_at=clock_timestamp()-interval '11 minutes' where recipient_hash=encode(extensions.digest(convert_to('new@registration-test.invalid','UTF8'),'sha256'),'hex');
 second_attempt:=public.isiyalo_client_registration_begin('new@registration-test.invalid');
 if second_attempt is null or second_attempt->>'user_id'<>'b1000000-0000-4000-8000-000000000004' or second_attempt->>'attempt_id'=intent->>'attempt_id' then raise exception 'FAIL owned unverified resend';end if;
 insert into auth.sessions(id,user_id,created_at,updated_at) values('b2000000-0000-4000-8000-000000000004','b1000000-0000-4000-8000-000000000004',now(),now());
 perform set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000004","role":"authenticated","session_id":"b2000000-0000-4000-8000-000000000004"}',true);
 begin perform public.isiyalo_complete_client_registration('Client fixture',true,'client-privacy-v2-2026-12-12');raise exception 'FAIL unverified completion';exception when insufficient_privilege then null;end;
 update auth.users set email_confirmed_at=clock_timestamp() where id='b1000000-0000-4000-8000-000000000004';
 recovery:=public.isiyalo_password_reset_begin('new@registration-test.invalid');if recovery is null then raise exception 'FAIL verified unfinished recovery';end if;
 begin perform public.isiyalo_complete_client_registration('Client fixture',true,'client-privacy-v2-2026-12-12');raise exception 'FAIL completion before password';exception when insufficient_privilege then null;end;
 update auth.users set encrypted_password=extensions.crypt('Synthetic-password-123',extensions.gen_salt('bf')) where id='b1000000-0000-4000-8000-000000000004';
 begin perform public.isiyalo_complete_client_registration('Client fixture',false,'client-privacy-v2-2026-12-12');raise exception 'FAIL adult acknowledgement';exception when invalid_parameter_value then null;end;
 begin perform public.isiyalo_complete_client_registration('Client fixture',true,'old');raise exception 'FAIL privacy version';exception when invalid_parameter_value then null;end;
 profile:=public.isiyalo_complete_client_registration('Client fixture',true,'client-privacy-v2-2026-12-12');
 if profile->>'full_name'<>'Client fixture' or profile->>'privacy_notice_version'<>'client-privacy-v2-2026-12-12' or profile->>'adult_acknowledged_at' is null or profile->>'privacy_acknowledged_at' is null then raise exception 'FAIL server-owned profile acknowledgement';end if;
 if public.isiyalo_complete_client_registration('Changed name',true,'client-privacy-v2-2026-12-12')->>'full_name'<>'Client fixture' then raise exception 'FAIL duplicate completion rewrote profile';end if;
 if exists(select 1 from public.isiyalo_team_members where user_id='b1000000-0000-4000-8000-000000000004') then raise exception 'FAIL registration granted membership';end if;
 perform set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"b2000000-0000-4000-8000-000000000001"}',true);
 begin perform public.isiyalo_complete_client_registration('Staff fixture',true,'client-privacy-v2-2026-12-12');raise exception 'FAIL staff completion';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"b1000000-0000-4000-8000-000000000005","role":"authenticated","session_id":"b2000000-0000-4000-8000-000000000005"}',true);
set local role authenticated;
do $$begin if exists(select 1 from public.isiyalo_client_profiles) then raise exception 'FAIL another client profile visible';end if;end $$;
reset role;
rollback;
