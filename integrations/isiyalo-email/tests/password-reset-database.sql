-- Synthetic recipients; no provider calls. Always ROLLBACK.
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous) values
 ('a1000000-0000-4000-8000-000000000001','client@recovery-test.invalid',now(),now(),now(),false),
 ('a1000000-0000-4000-8000-000000000002','unverified@recovery-test.invalid',null,now(),now(),false),
 ('a1000000-0000-4000-8000-000000000003','inactive@recovery-test.invalid',now(),now(),now(),false),
 ('a1000000-0000-4000-8000-000000000004','admin@recovery-test.invalid',now(),now(),now(),false),
 ('a1000000-0000-4000-8000-000000000005','suppressed@recovery-test.invalid',now(),now(),now(),false),
 ('a1000000-0000-4000-8000-000000000006','anonymous@recovery-test.invalid',now(),now(),now(),true);
insert into public.isiyalo_client_profiles(user_id,full_name) values
 ('a1000000-0000-4000-8000-000000000001','Recovery test client'),
 ('a1000000-0000-4000-8000-000000000002','Unverified recovery test'),
 ('a1000000-0000-4000-8000-000000000005','Suppressed recovery test'),
 ('a1000000-0000-4000-8000-000000000006','Anonymous recovery test');
insert into public.isiyalo_team_members(user_id,role,active) values
 ('a1000000-0000-4000-8000-000000000003','admin',false),
 ('a1000000-0000-4000-8000-000000000004','admin',true);
insert into isiyalo_private.email_suppressions(recipient,reason) values('suppressed@recovery-test.invalid','bounced');
update public.isiyalo_email_settings set enabled=false,reply_to='office@recovery-test.invalid',delivery_verified_at=now() where singleton;
-- Run deterministic quota tests without depending on prior real requests.
delete from isiyalo_private.password_reset_rate;
do $$ declare result jsonb; begin
 if has_table_privilege('anon','isiyalo_private.password_reset_rate','select,insert,update,delete')
 or has_function_privilege('anon','public.isiyalo_password_reset_begin(text)','execute')
 or has_function_privilege('authenticated','public.isiyalo_password_reset_begin(text)','execute')
 or has_function_privilege('anon','isiyalo_private.password_reset_begin(text)','execute')
 or has_function_privilege('authenticated','isiyalo_private.password_reset_begin(text)','execute') then raise exception 'FAIL recovery grants'; end if;
 if public.isiyalo_password_reset_begin('missing@recovery-test.invalid') is not null
 or public.isiyalo_password_reset_begin('unverified@recovery-test.invalid') is not null
 or public.isiyalo_password_reset_begin('inactive@recovery-test.invalid') is not null
 or public.isiyalo_password_reset_begin('suppressed@recovery-test.invalid') is not null
 or public.isiyalo_password_reset_begin('anonymous@recovery-test.invalid') is not null then raise exception 'FAIL ineligible account recovery'; end if;
 result:=public.isiyalo_password_reset_begin('client@recovery-test.invalid');
 if result is null or result->>'user_id' is distinct from 'a1000000-0000-4000-8000-000000000001' or result->>'email' is distinct from 'client@recovery-test.invalid' then raise exception 'FAIL verified client recovery while bookings paused'; end if;
 if exists(select 1 from isiyalo_private.email_outbox where id=(result->>'id')::uuid) then raise exception 'FAIL recovery token was queued'; end if;
 if public.isiyalo_password_reset_begin('CLIENT@RECOVERY-TEST.INVALID') is not null then raise exception 'FAIL recipient cooldown'; end if;
 result:=public.isiyalo_password_reset_begin('admin@recovery-test.invalid');
 if result is null or result->>'user_id' is distinct from 'a1000000-0000-4000-8000-000000000004' then raise exception 'FAIL active administrator recovery'; end if;
end $$;
delete from isiyalo_private.password_reset_rate;
insert into isiyalo_private.password_reset_rate(recipient_hash) select encode(extensions.digest(convert_to('quota-'||n::text,'UTF8'),'sha256'),'hex') from generate_series(1,20) n;
do $$begin if public.isiyalo_password_reset_begin('client@recovery-test.invalid') is not null then raise exception 'FAIL global recovery quota'; end if; end $$;
rollback;
