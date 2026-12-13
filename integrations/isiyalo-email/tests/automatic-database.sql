-- Hosted rollback verification. Synthetic .invalid addresses, no HTTP calls.
-- The cron worker cannot see uncommitted fixtures. Every change is rolled back.
begin;
update public.isiyalo_email_settings set enabled=false where singleton;
insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,is_anonymous) values
 ('91000000-0000-4000-8000-000000000001','staff-one@automatic-test.invalid',now(),now(),now(),false),
 ('91000000-0000-4000-8000-000000000002','staff-two@automatic-test.invalid',now(),now(),now(),false),
 ('91000000-0000-4000-8000-000000000003','unverified@automatic-test.invalid',null,now(),now(),false);
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001',now(),now());
insert into public.isiyalo_practitioners(id,display_name,profession) values
 ('93000000-0000-4000-8000-000000000001','Synthetic automatic practitioner one','Counsellor'),
 ('93000000-0000-4000-8000-000000000002','Synthetic automatic practitioner two','Counsellor'),
 ('93000000-0000-4000-8000-000000000003','Synthetic unverified practitioner','Counsellor');
insert into public.isiyalo_team_members(user_id,role,practitioner_id) values
 ('91000000-0000-4000-8000-000000000001','practitioner','93000000-0000-4000-8000-000000000001'),
 ('91000000-0000-4000-8000-000000000002','practitioner','93000000-0000-4000-8000-000000000002'),
 ('91000000-0000-4000-8000-000000000003','practitioner','93000000-0000-4000-8000-000000000003');
update public.isiyalo_email_settings set reply_to='operations@automatic-test.invalid',
 admin_recipient='operations@automatic-test.invalid',test_recipient='operations@automatic-test.invalid',
 test_recipient_confirmed=true,delivery_verified_at=now(),
 preferences='{"booking":true,"practitioner":true,"admin":true,"reminders":false}' where singleton;

-- Resolve private object names as the migration owner; inspect each role's actual
-- grants without granting that role schema access just to run the assertion.
do $$ begin
 if has_function_privilege('anon','public.isiyalo_email_worker_authorize(text)','execute')
 or has_function_privilege('anon','isiyalo_private.email_worker_wake()','execute')
 or has_function_privilege('anon','public.isiyalo_email_invitation_start(uuid)','execute')
 or has_table_privilege('anon','isiyalo_private.email_worker_tokens','select,insert,update,delete') then
  raise exception 'FAIL anonymous worker access'; end if;
end $$;
do $$ begin
 if has_function_privilege('authenticated','public.isiyalo_email_worker_authorize(text)','execute')
 or has_function_privilege('authenticated','isiyalo_private.email_worker_wake()','execute')
 or has_function_privilege('authenticated','public.isiyalo_email_enqueue(text,uuid,text)','execute')
 or has_function_privilege('authenticated','public.isiyalo_email_invitation_start(uuid)','execute')
 or has_table_privilege('authenticated','isiyalo_private.email_worker_tokens','select,insert,update,delete') then
  raise exception 'FAIL authenticated worker access'; end if;
end $$;

do $$
declare room_one uuid; room_two uuid; message_id uuid; newer_id uuid; event_id uuid;
 claimed jsonb; before_count integer; old_revision text; token text:=repeat('a',64);
begin
 select id into room_one from public.isiyalo_rooms where active order by name limit 1;
 select id into room_two from public.isiyalo_rooms where active order by name limit 1 offset 1;
 if room_one is null or room_two is null then raise exception 'Two consulting rooms required'; end if;

 -- Disabled means no automatic enqueue, even for a valid source.
 insert into public.isiyalo_booking_requests(id,practitioner_id,room_id,starts_at,ends_at)
 values('94000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001',room_one,now()+interval '200 days',now()+interval '200 days 30 minutes');
 if exists(select 1 from isiyalo_private.email_outbox where source_id='94000000-0000-4000-8000-000000000001') then raise exception 'FAIL disabled automatic enqueue'; end if;
 -- Disabled wake is a strict no-op with no network request or token.
 select count(*) into before_count from isiyalo_private.email_worker_tokens;
 perform isiyalo_private.email_worker_wake();
 if (select count(*) from isiyalo_private.email_worker_tokens)<>before_count then raise exception 'FAIL disabled worker wake'; end if;

 update public.isiyalo_email_settings set enabled=true where singleton;
 if isiyalo_private.email_admin_recipient()<>'operations@automatic-test.invalid' then raise exception 'FAIL owner-confirmed operations mailbox'; end if;
 insert into public.isiyalo_booking_requests(id,practitioner_id,room_id,starts_at,ends_at)
 values('94000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000001',room_one,now()+interval '201 days',now()+interval '201 days 30 minutes');
 if (select count(*) from isiyalo_private.email_outbox where source_id='94000000-0000-4000-8000-000000000002')<>2 then raise exception 'FAIL pending request practitioner/admin notifications'; end if;
 select b.id,b.source_revision into message_id,old_revision from isiyalo_private.email_outbox b where source_id='94000000-0000-4000-8000-000000000002' and recipient_kind='practitioner';
 if old_revision is null or old_revision<>isiyalo_private.email_source_revision('request','94000000-0000-4000-8000-000000000002') then raise exception 'FAIL full source fingerprint captured'; end if;
 if public.isiyalo_email_enqueue('request','94000000-0000-4000-8000-000000000002','practitioner')<>message_id then raise exception 'FAIL explicit/automatic source deduplication'; end if;
 -- Neither no-op writes nor a service label edit create another notification.
 update public.isiyalo_booking_requests set starts_at=starts_at,service_label='Counselling' where id='94000000-0000-4000-8000-000000000002';
 if (select count(*) from isiyalo_private.email_outbox where source_id='94000000-0000-4000-8000-000000000002')<>2 then raise exception 'FAIL irrelevant request edit queued duplicate'; end if;
 -- End/room edits without a start-time change still invalidate old payloads.
 update public.isiyalo_booking_requests set ends_at=ends_at+interval '5 minutes',room_id=room_two where id='94000000-0000-4000-8000-000000000002';
 if isiyalo_private.email_source_revision('request','94000000-0000-4000-8000-000000000002')=old_revision then raise exception 'FAIL room/end missing from fingerprint'; end if;
 if public.isiyalo_email_claim(message_id) is not null then raise exception 'FAIL stale request claimed'; end if;
 if (select failure_code from isiyalo_private.email_outbox where id=message_id)<>'source_changed' then raise exception 'FAIL stale source not retired'; end if;
 select b.id into newer_id from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where source_id='94000000-0000-4000-8000-000000000002' and recipient_kind='practitioner' and h.status='queued';
 if newer_id is null or newer_id=message_id then raise exception 'FAIL relevant edit not enqueued'; end if;
 claimed:=public.isiyalo_email_claim(newer_id);
 if claimed is null then raise exception 'FAIL current revised request claim'; end if;
 -- A change after claim must fail the final prepare guard as well.
 update public.isiyalo_booking_requests set practitioner_id='93000000-0000-4000-8000-000000000002' where id='94000000-0000-4000-8000-000000000002';
 if public.isiyalo_email_prepare(newer_id,(claimed->>'lease_id')::uuid,repeat('b',64),'Synthetic current request') then raise exception 'FAIL reassigned request prepared for previous practitioner'; end if;
 if (select failure_code from isiyalo_private.email_outbox where id=newer_id)<>'source_changed' then raise exception 'FAIL prepare stale source not retired'; end if;

 -- Actual practitioner response RPC creates one appointment and one admin result.
 insert into public.isiyalo_booking_requests(id,practitioner_id,room_id,starts_at,ends_at)
 values('94000000-0000-4000-8000-000000000003','93000000-0000-4000-8000-000000000001',room_one,now()+interval '202 days',now()+interval '202 days 30 minutes');
 perform set_config('request.jwt.claims','{"sub":"91000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"92000000-0000-4000-8000-000000000001"}',true);
 event_id:=public.isiyalo_respond_booking_request('94000000-0000-4000-8000-000000000003',true);
 if event_id is null then raise exception 'FAIL accepted request did not create event'; end if;
 if (select count(*) from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id=event_id and h.category='appointment_assigned')<>1 then raise exception 'FAIL accepted request assignment count'; end if;
 if (select count(*) from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id='94000000-0000-4000-8000-000000000003' and h.category='admin_booking_accepted')<>1 then raise exception 'FAIL accepted result administrator notice'; end if;
 insert into public.isiyalo_booking_requests(id,practitioner_id,room_id,starts_at,ends_at)
 values('94000000-0000-4000-8000-000000000004','93000000-0000-4000-8000-000000000001',room_one,now()+interval '203 days',now()+interval '203 days 30 minutes');
 perform public.isiyalo_respond_booking_request('94000000-0000-4000-8000-000000000004',false);
 if (select count(*) from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id='94000000-0000-4000-8000-000000000004' and h.category='admin_booking_declined')<>1 then raise exception 'FAIL declined result administrator notice'; end if;
 if exists(select 1 from public.isiyalo_calendar_events where id=(select r.event_id from public.isiyalo_booking_requests r where r.id='94000000-0000-4000-8000-000000000004')) then raise exception 'FAIL declined request booked'; end if;

 select count(*) into before_count from isiyalo_private.email_outbox where source_id=event_id;
 update public.isiyalo_calendar_events set title='Private client name must stay out',private_note='Private clinical note must stay out' where id=event_id;
 if (select count(*) from isiyalo_private.email_outbox where source_id=event_id)<>before_count then raise exception 'FAIL private edit generated notification'; end if;
 if exists(select 1 from isiyalo_private.email_outbox where source_id=event_id and template_data ?| array['title','private_note','service_label','client','body']) then raise exception 'FAIL private content in outbox'; end if;
 update public.isiyalo_calendar_events set ends_at=ends_at+interval '5 minutes' where id=event_id;
 if (select count(*) from isiyalo_private.email_outbox where source_id=event_id)<>before_count+1 then raise exception 'FAIL changed event not notified'; end if;
 update public.isiyalo_calendar_events set status='cancelled' where id=event_id;
 if (select count(*) from public.isiyalo_email_history h join isiyalo_private.email_outbox b on b.id=h.id where b.source_id=event_id and h.category='practitioner_appointment_cancelled')<>1 then raise exception 'FAIL cancellation notice'; end if;

 insert into public.isiyalo_calendar_events(id,practitioner_id,starts_at,ends_at,status)
 values('95000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001',now()+interval '204 days',now()+interval '204 days 30 minutes','blocked');
 update public.isiyalo_calendar_events set status='cancelled' where id='95000000-0000-4000-8000-000000000001';
 if exists(select 1 from isiyalo_private.email_outbox where source_id='95000000-0000-4000-8000-000000000001') then raise exception 'FAIL blocked time treated as appointment'; end if;

 -- A -> B -> A is a new transition even when A was previously delivered.
 insert into public.isiyalo_calendar_events(id,practitioner_id,room_id,starts_at,ends_at,status)
 values('95000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000001',room_one,now()+interval '208 days',now()+interval '208 days 30 minutes','booked');
 select b.id,b.source_revision into message_id,old_revision from isiyalo_private.email_outbox b where source_id='95000000-0000-4000-8000-000000000002';
 update public.isiyalo_email_history set status='delivered' where id=message_id;
 update public.isiyalo_calendar_events set ends_at=ends_at+interval '5 minutes' where id='95000000-0000-4000-8000-000000000002';
 update public.isiyalo_calendar_events set ends_at=ends_at-interval '5 minutes' where id='95000000-0000-4000-8000-000000000002';
 if isiyalo_private.email_source_revision('event','95000000-0000-4000-8000-000000000002')=old_revision
 or (select count(*) from isiyalo_private.email_outbox where source_id='95000000-0000-4000-8000-000000000002')<>3 then raise exception 'FAIL returned-to-original schedule lost notification'; end if;
 select email_revision::text into old_revision from public.isiyalo_calendar_events where id='95000000-0000-4000-8000-000000000002';
 update public.isiyalo_calendar_events set email_revision=1,title='No semantic change' where id='95000000-0000-4000-8000-000000000002';
 if (select email_revision::text from public.isiyalo_calendar_events where id='95000000-0000-4000-8000-000000000002')<>old_revision then raise exception 'FAIL caller rewrote source version'; end if;

 -- Missing/unverified/suppressed recipients do not reject the booking write.
 insert into isiyalo_private.email_suppressions(recipient,reason) values('staff-one@automatic-test.invalid','bounced');
 insert into public.isiyalo_booking_requests(id,practitioner_id,room_id,starts_at,ends_at)
 values('94000000-0000-4000-8000-000000000005','93000000-0000-4000-8000-000000000001',room_one,now()+interval '205 days',now()+interval '205 days 30 minutes'),
 ('94000000-0000-4000-8000-000000000006','93000000-0000-4000-8000-000000000003',room_one,now()+interval '206 days',now()+interval '206 days 30 minutes');
 if exists(select 1 from isiyalo_private.email_outbox where source_id in ('94000000-0000-4000-8000-000000000005','94000000-0000-4000-8000-000000000006') and recipient_kind='practitioner') then raise exception 'FAIL invalid recipient queued'; end if;
 if (select count(*) from isiyalo_private.email_outbox where source_id in ('94000000-0000-4000-8000-000000000005','94000000-0000-4000-8000-000000000006') and recipient_kind='admin')<>2 then raise exception 'FAIL missing recipient blocked independent admin notice'; end if;

 -- Preference opt-out applies to existing queued rows and last-moment prepare.
 select b.id into message_id from isiyalo_private.email_outbox b join public.isiyalo_email_history h on h.id=b.id where b.source_id='94000000-0000-4000-8000-000000000005' and h.status='queued' and b.recipient_kind='admin';
 claimed:=public.isiyalo_email_claim(message_id);
 if claimed is null then raise exception 'FAIL valid admin source unavailable'; end if;
 update public.isiyalo_email_settings set preferences=jsonb_set(preferences,'{admin}','false');
 if public.isiyalo_email_prepare(message_id,(claimed->>'lease_id')::uuid,repeat('c',64),'Synthetic admin notice') then raise exception 'FAIL preference disabled after claim ignored'; end if;
 select b.id into message_id from isiyalo_private.email_outbox b where b.source_id='94000000-0000-4000-8000-000000000006' and b.recipient_kind='admin';
 if public.isiyalo_email_claim(message_id) is not null then raise exception 'FAIL disabled preference claimed'; end if;

 -- One-use tokens expire, are hashed at rest, and cannot be replayed.
 insert into isiyalo_private.email_worker_tokens(token_hash,expires_at) values(encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),clock_timestamp()+interval '5 minutes');
 if not public.isiyalo_email_worker_authorize(token) then raise exception 'FAIL valid one-use worker token'; end if;
 if public.isiyalo_email_worker_authorize(token) then raise exception 'FAIL replayed worker token'; end if;
 insert into isiyalo_private.email_worker_tokens(token_hash,expires_at) values(encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex'),clock_timestamp()-interval '1 second');
 if public.isiyalo_email_worker_authorize(token) or public.isiyalo_email_worker_authorize('malformed') then raise exception 'FAIL expired/malformed worker token'; end if;
 if (select count(*) from cron.job where jobname='isiyalo-email-worker' and active and schedule='* * * * *')<>1 then raise exception 'FAIL automatic worker schedule'; end if;
end $$;

do $$ declare invitation jsonb; before_count integer; begin
 -- Invitation delivery is a one-shot metadata reservation for an actual newly
 -- invited, unverified practitioner, not a general bypass for unverified users.
 insert into public.isiyalo_team_invitations(id,email,user_id,completed_at)
 values('96000000-0000-4000-8000-000000000001','unverified@automatic-test.invalid','91000000-0000-4000-8000-000000000003',now());
 update public.isiyalo_email_settings set enabled=true,preferences=jsonb_set(preferences,'{practitioner}','true');
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL nonexistent invitation accepted'; end if;
 update public.isiyalo_team_members set active=false where user_id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL inactive invitation member accepted'; end if;
 update public.isiyalo_team_members set active=true where user_id='91000000-0000-4000-8000-000000000003';
 update public.isiyalo_practitioners set active=false where id='93000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL inactive practitioner profile invited'; end if;
 update public.isiyalo_practitioners set active=true where id='93000000-0000-4000-8000-000000000003';
 update auth.users set email_confirmed_at=now() where id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL verified account reinvited'; end if;
 update auth.users set email_confirmed_at=null,created_at=now()-interval '11 minutes' where id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL old pending account invited'; end if;
 update auth.users set created_at=now(),last_sign_in_at=now() where id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL signed-in account reinvited'; end if;
 update auth.users set last_sign_in_at=null where id='91000000-0000-4000-8000-000000000003';
 update public.isiyalo_team_invitations set email='mismatch@automatic-test.invalid' where id='96000000-0000-4000-8000-000000000001';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL mismatched invitation address'; end if;
 update public.isiyalo_team_invitations set email='unverified@automatic-test.invalid' where id='96000000-0000-4000-8000-000000000001';
 invitation:=public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001');
 if invitation is null or invitation->>'recipient'<>'unverified@automatic-test.invalid' then raise exception 'FAIL recent pending practitioner invitation'; end if;
 select count(*) into before_count from public.isiyalo_email_history where idempotency_key='isiyalo/invite/96000000-0000-4000-8000-000000000001';
 if before_count<>1 or public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000001') is not null then raise exception 'FAIL invitation reservation replay'; end if;
 if exists(select 1 from isiyalo_private.email_outbox where id=(invitation->>'id')::uuid) then raise exception 'FAIL invitation token queued'; end if;

 -- Reuse the synthetic unverified account for an administrator invitation.
 -- Administrator mail follows its own preference, independent of practitioner mail.
 update public.isiyalo_team_members set role='admin',practitioner_id=null where user_id='91000000-0000-4000-8000-000000000003';
 update public.isiyalo_team_invitations set id='96000000-0000-4000-8000-000000000002' where id='96000000-0000-4000-8000-000000000001';
 update public.isiyalo_email_settings set preferences=jsonb_set(jsonb_set(preferences,'{practitioner}','false'),'{admin}','false');
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL admin invitation preference ignored'; end if;
 update public.isiyalo_email_settings set preferences=jsonb_set(preferences,'{admin}','true');
 update public.isiyalo_team_members set active=false where user_id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL inactive administrator invited'; end if;
 update public.isiyalo_team_members set active=true where user_id='91000000-0000-4000-8000-000000000003';
 update auth.users set email_confirmed_at=now() where id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL verified administrator reinvited'; end if;
 update auth.users set email_confirmed_at=null,last_sign_in_at=now() where id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL signed-in administrator reinvited'; end if;
 update auth.users set last_sign_in_at=null,created_at=now()-interval '11 minutes' where id='91000000-0000-4000-8000-000000000003';
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL old pending administrator invited'; end if;
 update auth.users set created_at=now() where id='91000000-0000-4000-8000-000000000003';
 insert into isiyalo_private.email_suppressions(recipient,reason) values('unverified@automatic-test.invalid','bounced');
 if public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL suppressed administrator invited'; end if;
 delete from isiyalo_private.email_suppressions where recipient='unverified@automatic-test.invalid';
 invitation:=public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002');
 if invitation is null or invitation->>'recipient'<>'unverified@automatic-test.invalid' then raise exception 'FAIL recent pending administrator invitation'; end if;
 select count(*) into before_count from public.isiyalo_email_history where idempotency_key='isiyalo/invite/96000000-0000-4000-8000-000000000002';
 if before_count<>1 or public.isiyalo_email_invitation_start('96000000-0000-4000-8000-000000000002') is not null then raise exception 'FAIL administrator invitation reservation replay'; end if;
 if exists(select 1 from isiyalo_private.email_outbox where id=(invitation->>'id')::uuid) then raise exception 'FAIL administrator invitation token queued'; end if;
 if not exists(select 1 from public.isiyalo_email_history where id=(invitation->>'id')::uuid and subject='Your staff login invitation | Isiyalo')
 or exists(select 1 from public.isiyalo_email_history h where h.id=(invitation->>'id')::uuid and (to_jsonb(h) ?| array['token_hash','activation_url','html','text'] or to_jsonb(h)::text like '%token_hash=%')) then raise exception 'FAIL administrator invitation retained token or wrong subject'; end if;
end $$;
rollback;
