-- Synthetic rollback-only client email/reminder checks. Never calls network wake.
begin;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous) values
 ('a1000000-0000-4000-8000-000000000001','client-admin@email-test.invalid',now(),now(),now(),false),
 ('a1000000-0000-4000-8000-000000000002','client-staff@email-test.invalid',now(),now(),now(),false);
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001',now(),now()),
 ('a2000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000002',now(),now());
insert into public.isiyalo_practitioners(id,display_name,profession) values('a3000000-0000-4000-8000-000000000001','Synthetic client email practitioner','Counsellor');
insert into public.isiyalo_team_members(user_id,role,practitioner_id) values
 ('a1000000-0000-4000-8000-000000000001','admin',null),
 ('a1000000-0000-4000-8000-000000000002','practitioner','a3000000-0000-4000-8000-000000000001');
update public.isiyalo_email_settings set enabled=true,reply_to='reply@email-test.invalid',admin_recipient='client-admin@email-test.invalid',test_recipient='test@email-test.invalid',test_recipient_confirmed=true,delivery_verified_at=now(),preferences='{"booking":true,"practitioner":true,"admin":true,"reminders":true}' where singleton;

do $$begin
 if has_table_privilege('anon','isiyalo_private.email_booking_contacts','select,insert,update,delete') or has_table_privilege('authenticated','isiyalo_private.email_booking_contacts','select,insert,update,delete') then raise exception 'FAIL private client contacts grants';end if;
 if has_function_privilege('anon','public.isiyalo_set_booking_contact(text,uuid,text,text,boolean)','execute') or has_function_privilege('authenticated','public.isiyalo_email_queue_reminders()','execute') then raise exception 'FAIL client/reminder RPC grants';end if;
end $$;

select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"a2000000-0000-4000-8000-000000000002"}',true);
do $$begin
 begin perform public.isiyalo_get_booking_contact('request','a4000000-0000-4000-8000-000000000001');raise exception 'FAIL practitioner read private contact';exception when insufficient_privilege then null;end;
 begin perform public.isiyalo_set_booking_contact('request','a4000000-0000-4000-8000-000000000001','Example Client','client@example.invalid',true);raise exception 'FAIL practitioner wrote private contact';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"a2000000-0000-4000-8000-000000000001"}',true);

do $$
declare request_key uuid;declined_id uuid;event_key uuid;room_key uuid;message_id uuid;old_message uuid;claimed jsonb;count_before bigint;count_after bigint;contact jsonb;
begin
 select id into room_key from public.isiyalo_rooms where active order by name limit 1;
 -- Invalid contact rejects the whole request instead of leaving partial queues.
 select count(*) into count_before from public.isiyalo_booking_requests;
 begin
  perform public.isiyalo_create_client_booking_request('a3000000-0000-4000-8000-000000000001',room_key,now()+interval '210 days',now()+interval '210 days 30 minutes','General consultation','Synthetic Client','invalid email',true);
  raise exception 'FAIL invalid client email accepted';
 exception when invalid_parameter_value then null;end;
 if (select count(*) from public.isiyalo_booking_requests)<>count_before then raise exception 'FAIL invalid contact left request';end if;

 request_key:=public.isiyalo_create_client_booking_request('a3000000-0000-4000-8000-000000000001',room_key,now()+interval '211 days',now()+interval '211 days 30 minutes','General consultation','Synthetic Client','client-one@email-test.invalid',true);
 contact:=public.isiyalo_get_booking_contact('request',request_key);
 if contact->>'name'<>'Synthetic Client' or contact->>'email'<>'client-one@email-test.invalid' or (contact->>'notifications')::boolean is not true then raise exception 'FAIL administrator contact roundtrip';end if;
 select b.id into old_message from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=request_key and h.category='booking_requested';
 if old_message is null then raise exception 'FAIL pending client receipt';end if;
 perform public.isiyalo_set_booking_contact('request',request_key,'Synthetic Client','client-one@email-test.invalid',true);
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=request_key and h.category='booking_requested')<>1 then raise exception 'FAIL unchanged client contact duplicated receipt';end if;
 if exists(select 1 from isiyalo_private.email_outbox where source_id=request_key and (template_data ?| array['name','email','client_name','body','private_note','service_label'] or template_data::text like '%Synthetic Client%')) then raise exception 'FAIL private client fields copied to outbox';end if;

 perform set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"a2000000-0000-4000-8000-000000000002"}',true);
 event_key:=public.isiyalo_respond_booking_request(request_key,true);
 if event_key is null then raise exception 'FAIL client request acceptance';end if;
 if public.isiyalo_email_claim(old_message) is not null then raise exception 'FAIL stale pending client receipt claimed';end if;
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='appointment_confirmed' and h.recipient='client-one@email-test.invalid')<>1 then raise exception 'FAIL acceptance client confirmation';end if;
 if not exists(select 1 from isiyalo_private.email_booking_contacts c where c.request_id=request_key and c.event_id=event_key) then raise exception 'FAIL accepted contact association';end if;

 -- Schedule edits queue fixed client updates; private edits do not.
 select count(*) into count_before from isiyalo_private.email_outbox where source_id=event_key and recipient_kind='client';
 update public.isiyalo_calendar_events set title='Private clinical label',private_note='Confidential counselling content' where id=event_key;
 if (select count(*) from isiyalo_private.email_outbox where source_id=event_key and recipient_kind='client')<>count_before then raise exception 'FAIL clinical edit generated client mail';end if;
 update public.isiyalo_calendar_events set starts_at=now()+interval '20 hours',ends_at=now()+interval '20 hours 30 minutes',created_at=now()-interval '10 minutes' where id=event_key;
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='appointment_rescheduled')<>1 then raise exception 'FAIL rescheduled client notice';end if;
 perform public.isiyalo_email_queue_reminders();perform public.isiyalo_email_queue_reminders();
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='appointment_reminder')<>1 then raise exception 'FAIL client reminder absent/duplicated';end if;
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='practitioner_appointment_reminder')<>1 then raise exception 'FAIL practitioner reminder absent/duplicated';end if;
 select b.id into message_id from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='appointment_reminder';
 claimed:=public.isiyalo_email_claim(message_id);
 if claimed is null then raise exception 'FAIL current client reminder unavailable';end if;
 perform set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"a2000000-0000-4000-8000-000000000001"}',true);
 perform public.isiyalo_set_booking_contact('event',event_key,'Synthetic Client','client-one@email-test.invalid',false);
 if public.isiyalo_email_prepare(message_id,(claimed->>'lease_id')::uuid,repeat('e',64),'Synthetic reminder') then raise exception 'FAIL opted-out client prepared';end if;
 select count(*) into count_before from isiyalo_private.email_outbox where source_id=event_key and recipient_kind='client';
 perform public.isiyalo_email_queue_reminders();
 if (select count(*) from isiyalo_private.email_outbox where source_id=event_key and recipient_kind='client')<>count_before then raise exception 'FAIL opt-out reminder enqueue';end if;
 perform public.isiyalo_set_booking_contact('event',event_key,'Synthetic Client','client-two@email-test.invalid',true);
 perform public.isiyalo_email_queue_reminders();
 select b.id into old_message from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='appointment_reminder' and h.recipient='client-two@email-test.invalid';
 if old_message is null then raise exception 'FAIL new contact reminder';end if;
 update public.isiyalo_calendar_events set status='cancelled' where id=event_key;
 if public.isiyalo_email_claim(old_message) is not null then raise exception 'FAIL cancelled reminder claimed';end if;
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=event_key and h.category='appointment_cancelled' and h.recipient='client-two@email-test.invalid')<>1 then raise exception 'FAIL cancellation client mail';end if;

 -- Declines remain a declined request, never an appointment confirmation.
 declined_id:=public.isiyalo_create_client_booking_request('a3000000-0000-4000-8000-000000000001',room_key,now()+interval '212 days',now()+interval '212 days 30 minutes','General consultation','Declined Client','declined@email-test.invalid',true);
 perform set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated","session_id":"a2000000-0000-4000-8000-000000000002"}',true);
 perform public.isiyalo_respond_booking_request(declined_id,false);
 if (select count(*) from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id=declined_id and h.category='booking_declined')<>1 then raise exception 'FAIL declined client mail';end if;

 perform set_config('request.jwt.claims','{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"a2000000-0000-4000-8000-000000000001"}',true);
 perform public.isiyalo_set_booking_contact('request',declined_id,'','',false);
 if public.isiyalo_get_booking_contact('request',declined_id) is not null then raise exception 'FAIL private contact removal';end if;
 request_key:=public.isiyalo_create_client_booking_request('a3000000-0000-4000-8000-000000000001',room_key,now()+interval '213 days',now()+interval '213 days 30 minutes','General consultation');
 if exists(select 1 from isiyalo_private.email_booking_contacts c where c.request_id=request_key) then raise exception 'FAIL optional empty contact stored';end if;
 insert into isiyalo_private.email_suppressions(recipient,reason) values('suppressed@email-test.invalid','bounced');
 request_key:=public.isiyalo_create_client_booking_request('a3000000-0000-4000-8000-000000000001',room_key,now()+interval '214 days',now()+interval '214 days 30 minutes','General consultation','Suppressed Client','suppressed@email-test.invalid',true);
 if exists(select 1 from isiyalo_private.email_outbox where source_id=request_key and recipient_kind='client') then raise exception 'FAIL suppressed client queued';end if;
 update public.isiyalo_email_settings set preferences=jsonb_set(preferences,'{reminders}','false');
 select count(*) into count_before from public.isiyalo_email_history where category in ('appointment_reminder','practitioner_appointment_reminder');
 perform public.isiyalo_email_queue_reminders();
 select count(*) into count_after from public.isiyalo_email_history where category in ('appointment_reminder','practitioner_appointment_reminder');
 if count_before<>count_after then raise exception 'FAIL disabled reminder preference';end if;
end $$;
rollback;
