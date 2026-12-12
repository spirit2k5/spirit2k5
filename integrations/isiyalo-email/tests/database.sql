-- Transactional, synthetic .invalid recipients only. NO network calls. Always ROLLBACK.
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous) values
 ('81000000-0000-4000-8000-000000000001','admin@email-test.invalid',now(),now(),now(),false),
 ('81000000-0000-4000-8000-000000000002','staff@email-test.invalid',now(),now(),now(),false),
 ('81000000-0000-4000-8000-000000000003','outsider@email-test.invalid',now(),now(),now(),false);
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('82000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001',now(),now()),
 ('82000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000002',now(),now()),
 ('82000000-0000-4000-8000-000000000003','81000000-0000-4000-8000-000000000003',now(),now());
insert into public.isiyalo_practitioners(id,display_name,profession) values('83000000-0000-4000-8000-000000000001','Synthetic email practitioner','Counsellor');
insert into public.isiyalo_team_members(user_id,role,practitioner_id) values
 ('81000000-0000-4000-8000-000000000001','admin',null),
 ('81000000-0000-4000-8000-000000000002','practitioner','83000000-0000-4000-8000-000000000001');
insert into public.isiyalo_booking_requests(id,practitioner_id,room_id,starts_at,ends_at)
 select '84000000-0000-4000-8000-000000000001','83000000-0000-4000-8000-000000000001',id,now()+interval '100 days',now()+interval '100 days 30 minutes' from public.isiyalo_rooms where name='Room 1';
update public.isiyalo_email_settings set enabled=false,reply_to='reply@email-test.invalid',admin_recipient='admin@email-test.invalid',test_recipient='test@email-test.invalid',test_recipient_confirmed=false,delivery_verified_at=null where singleton;
set local role anon;
do $$ begin
 if has_table_privilege(current_user,'public.isiyalo_email_history','select,insert,update,delete') or has_table_privilege(current_user,'public.isiyalo_email_settings','select,insert,update,delete') then raise exception 'FAIL anonymous email table grants'; end if;
 if has_function_privilege(current_user,'public.isiyalo_email_claim(uuid)','execute') or has_function_privilege(current_user,'public.isiyalo_email_webhook(text,text,text)','execute') then raise exception 'FAIL anonymous RPC grants'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"81000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"82000000-0000-4000-8000-000000000002"}',true);
set local role authenticated;
do $$ begin
 if exists(select 1 from public.isiyalo_email_settings) or exists(select 1 from public.isiyalo_email_history) then raise exception 'FAIL practitioner read email administration'; end if;
 if has_table_privilege(current_user,'public.isiyalo_email_settings','update') or has_function_privilege(current_user,'public.isiyalo_email_enqueue(text,uuid,text)','execute') or has_table_privilege(current_user,'isiyalo_private.email_outbox','select') then raise exception 'FAIL authenticated writes/private outbox'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"81000000-0000-4000-8000-000000000003","role":"authenticated","session_id":"82000000-0000-4000-8000-000000000003","user_metadata":{"role":"admin"}}',true);
set local role authenticated;
do $$ begin if exists(select 1 from public.isiyalo_email_settings) then raise exception 'FAIL metadata spoof'; end if; end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"81000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"82000000-0000-4000-8000-000000000001"}',true);
set local role authenticated;
do $$ begin if (select count(*) from public.isiyalo_email_settings)<>1 then raise exception 'FAIL active administrator settings read'; end if; end $$;
reset role;
set local role service_role;
do $$ declare email_id uuid; claimed jsonb; again jsonb; i integer; begin
 begin
  perform public.isiyalo_email_enqueue('test',null,'test');raise exception 'FAIL unconfirmed test recipient accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.isiyalo_email_enqueue('request','84000000-0000-4000-8000-000000000001','practitioner');raise exception 'FAIL disabled staff dispatch accepted';
 exception when invalid_parameter_value then null; end;
 update public.isiyalo_email_settings set test_recipient_confirmed=true;
 email_id:=public.isiyalo_email_enqueue('test',null,'test');
 if public.isiyalo_email_enqueue('test',null,'test')<>email_id then raise exception 'FAIL duplicate test enqueue'; end if;
 claimed:=public.isiyalo_email_claim(email_id);
 if claimed is null or claimed->>'recipient'<>'test@email-test.invalid' then raise exception 'FAIL authoritative configured test recipient'; end if;
 again:=public.isiyalo_email_claim(email_id);
 if again is not null then raise exception 'FAIL double claim'; end if;
 if not public.isiyalo_email_prepare(email_id,(claimed->>'lease_id')::uuid,repeat('a',64),'Synthetic delivery test') then raise exception 'FAIL prepare'; end if;
 perform public.isiyalo_email_finish(email_id,(claimed->>'lease_id')::uuid,null,'network',true);
 if not public.isiyalo_email_retry(email_id) then raise exception 'FAIL bounded temporary retry'; end if;
 claimed:=public.isiyalo_email_claim(email_id);
 if not public.isiyalo_email_prepare(email_id,(claimed->>'lease_id')::uuid,repeat('a',64),'Synthetic delivery test') then raise exception 'FAIL same idempotent payload'; end if;
 perform public.isiyalo_email_finish(email_id,(claimed->>'lease_id')::uuid,'synthetic-provider-id',null,false);
 if public.isiyalo_email_retry(email_id) then raise exception 'FAIL accepted message retried'; end if;
 if not public.isiyalo_email_webhook('synthetic-event-delivered','synthetic-provider-id','email.delivered') then raise exception 'FAIL verified webhook processing'; end if;
 if public.isiyalo_email_webhook('synthetic-event-delivered','synthetic-provider-id','email.delivered') then raise exception 'FAIL webhook replay'; end if;
 if (select delivery_verified_at from public.isiyalo_email_settings) is null then raise exception 'FAIL delivery verification gate'; end if;
 perform public.isiyalo_email_webhook('synthetic-event-bounce','synthetic-provider-id','email.bounced');
 perform public.isiyalo_email_webhook('synthetic-event-old-sent','synthetic-provider-id','email.sent');
 perform public.isiyalo_email_webhook('synthetic-event-old-delivered','synthetic-provider-id','email.delivered');
 if (select status from public.isiyalo_email_history where id=email_id)<>'bounced' then raise exception 'FAIL out-of-order event resurrected bounce'; end if;
 if (select delivery_verified_at from public.isiyalo_email_settings) is not null then raise exception 'FAIL bounced test retained launch verification'; end if;
 perform public.isiyalo_email_webhook('synthetic-event-complaint','synthetic-provider-id','email.complained');
 perform public.isiyalo_email_webhook('synthetic-event-bounce-again','synthetic-provider-id','email.bounced');
 if (select status from public.isiyalo_email_history where id=email_id)<>'complained' then raise exception 'FAIL complaint downgraded'; end if;
 begin perform public.isiyalo_email_enqueue('test',null,'test');raise exception 'FAIL suppressed test accepted'; exception when invalid_parameter_value then null; end;
 for i in 1..5 loop if not public.isiyalo_email_allow_action('81000000-0000-4000-8000-000000000001') then raise exception 'FAIL initial rate guard'; end if; end loop;
 if public.isiyalo_email_allow_action('81000000-0000-4000-8000-000000000001') then raise exception 'FAIL more than five actions per minute'; end if;
end $$;
do $$ declare email_id uuid; claimed jsonb; begin
 -- Staff recipients require current verified Auth + active authoritative membership.
 update public.isiyalo_email_settings set enabled=true,delivery_verified_at=now();
 email_id:=public.isiyalo_email_enqueue('request','84000000-0000-4000-8000-000000000001','practitioner');
 if (select recipient from public.isiyalo_email_history where id=email_id)<>'staff@email-test.invalid' then raise exception 'FAIL practitioner resolved from source'; end if;
 if (select template_data from isiyalo_private.email_outbox where id=email_id) ?| array['title','private_note','service_label','client','body'] then raise exception 'FAIL private appointment details logged'; end if;
 if public.isiyalo_email_enqueue('request','84000000-0000-4000-8000-000000000001','practitioner')<>email_id then raise exception 'FAIL source dedup'; end if;
 claimed:=public.isiyalo_email_claim(email_id);
 if claimed is null then raise exception 'FAIL exact appointment timestamp source match'; end if;
 if not public.isiyalo_email_prepare(email_id,(claimed->>'lease_id')::uuid,repeat('b',64),'Synthetic staff request') then raise exception 'FAIL initial staff payload preparation'; end if;
 perform public.isiyalo_email_finish(email_id,(claimed->>'lease_id')::uuid,null,'network',true);
 perform public.isiyalo_email_retry(email_id);
 claimed:=public.isiyalo_email_claim(email_id);
 if claimed is null then raise exception 'FAIL temporary staff message reclaim'; end if;
 if public.isiyalo_email_prepare(email_id,(claimed->>'lease_id')::uuid,repeat('c',64),'Changed template') then raise exception 'FAIL changed payload under existing idempotency key'; end if;
 if (select status from public.isiyalo_email_history where id=email_id)<>'needs_review' then raise exception 'FAIL payload-change manual review'; end if;
 email_id:=public.isiyalo_email_enqueue('request','84000000-0000-4000-8000-000000000001','admin');
 claimed:=public.isiyalo_email_claim(email_id);
 perform public.isiyalo_email_finish(email_id,(claimed->>'lease_id')::uuid,null,'provider_rejected',false);
 if public.isiyalo_email_retry(email_id) then raise exception 'FAIL permanent failure retried'; end if;
end $$;
reset role;
update public.isiyalo_team_members set active=false where user_id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin if exists(select 1 from public.isiyalo_email_settings) or exists(select 1 from public.isiyalo_email_history) then raise exception 'FAIL revoked admin still has access'; end if; end $$;
reset role;
rollback;
